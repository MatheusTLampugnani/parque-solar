import {
  BUILDING_CATALOG,
  ENTRANCE_POS,
  getEffectiveBaseQuality,
  getRepairCostForCondition,
  getRestockCostForStock,
  GRID_SIZE,
  isRideKind,
  isShopKind,
  STAFF_CATALOG,
} from './catalog';
import { PathCache, tileKey } from './pathfinding';
import { BuildingInstance, GridPoint, ServiceUpgrades, StaffMember } from './types';

export interface StaffWorldAdapter {
  money: number;
  isDemoMode: boolean;
  paths: Set<string>;
  reachablePathList: GridPoint[];
  litter: Map<string, number>;
  buildings: BuildingInstance[];
  staff: StaffMember[];
  serviceUpgrades: ServiceUpgrades;
  staffSpeedMult?: number;
  pathCache: PathCache;
  buildingAccessMap: Map<string, { tiles: GridPoint[]; keys: Set<string> }>;
  spendMoney: (amount: number) => boolean;
  spawnBurst: (gx: number, gy: number, color: string, count: number) => void;
  spawnFloatingText: (gx: number, gy: number, text: string, color: string, zOffset?: number) => void;
  recomputeRating: () => void;
  playWorkSound: () => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getTrainingSpeedMultiplier(upgrades: ServiceUpgrades): number {
  if (upgrades.training === 1) return 1.25;
  if (upgrades.training === 2) return 1.5;
  if (upgrades.training >= 3) return 1.8;
  return 1;
}

function getWorkDurationMultiplier(upgrades: ServiceUpgrades): number {
  if (upgrades.training === 1) return 0.8;
  if (upgrades.training === 2) return 0.62;
  if (upgrades.training >= 3) return 0.45;
  return 1;
}

export function updateAllStaff(world: StaffWorldAdapter, simDt: number): void {
  const speedMult = getTrainingSpeedMultiplier(world.serviceUpgrades) * (world.staffSpeedMult ?? 1);
  const workDurMult = getWorkDurationMultiplier(world.serviceUpgrades);

  for (const member of world.staff) {
    const def = STAFF_CATALOG[member.role];

    if (member.state === 'WORKING') {
      member.workTimer -= simDt;
      if (member.workTimer <= 0) {
        completeStaffTask(world, member);
      }
      continue;
    }

    if (member.taskCheckTimer > 0) member.taskCheckTimer -= simDt;

    // Opportunistic check while patrolling, throttled to ~0.35s per member
    // (antes: filter+sort de todos os prédios a cada frame, por funcionário).
    if (member.state === 'PATROLLING' && member.taskCheckTimer <= 0) {
      member.taskCheckTimer = 0.35 + Math.random() * 0.2;
      if (tryAssignUrgentTask(world, member)) {
        continue;
      }
    }

    // Move along path
    if (member.path.length > 0 && member.pathIndex < member.path.length) {
      const wp = member.path[member.pathIndex];
      const tx = wp.x + 0.5;
      const ty = wp.y + 0.5;
      const dx = tx - member.x;
      const dy = ty - member.y;
      const dist = Math.hypot(dx, dy);
      const stepDist = def.baseSpeed * speedMult * simDt;

      member.walkPhase += simDt * 12;

      if (dist <= stepDist) {
        member.x = tx;
        member.y = ty;
        member.pathIndex += 1;
      } else {
        member.x += (dx / dist) * stepDist;
        member.y += (dy / dist) * stepDist;
      }
      continue;
    }

    // Reached destination
    if (member.state === 'MOVING_TO_TASK') {
      beginStaffWork(world, member, workDurMult);
      continue;
    }

    // Pick new task or patrol route. Sem rota de patrulha (isolado), o
    // backoff de 1s evita BFS repetido a cada frame poluindo o PathCache.
    if (member.taskCheckTimer > 0) {
      if (!assignPatrolRoute(world, member)) {
        member.taskCheckTimer = 1;
      }
    } else {
      member.taskCheckTimer = 0.35 + Math.random() * 0.2;
      if (!tryAssignUrgentTask(world, member) && !assignPatrolRoute(world, member)) {
        member.taskCheckTimer = 1;
      }
    }
  }
}

function tryAssignUrgentTask(world: StaffWorldAdapter, member: StaffMember): boolean {
  const currTile: GridPoint = {
    x: clamp(Math.floor(member.x), -12, GRID_SIZE + 11),
    y: clamp(Math.floor(member.y), -12, GRID_SIZE - 1),
  };

  if (member.role === 'janitor') {
    if (world.litter.size === 0) return false;
    const claimed = new Set(
      world.staff
        .filter((s) => s.id !== member.id && s.targetLitterKey)
        .map((s) => s.targetLitterKey!)
    );

    let bestKey: string | null = null;
    let bestDist = Infinity;

    world.litter.forEach((_count, key) => {
      if (claimed.has(key) && world.litter.size > claimed.size) return;
      const [lx, ly] = key.split(',').map(Number);
      const d = Math.abs(lx - currTile.x) + Math.abs(ly - currTile.y);
      if (d < bestDist) {
        bestDist = d;
        bestKey = key;
      }
    });

    if (!bestKey) return false;
    const path = world.pathCache.findPath(
      currTile,
      `tile_${bestKey}`,
      new Set([bestKey]),
      world.paths,
      ENTRANCE_POS
    );
    if (!path || path.length === 0) return false;

    member.state = 'MOVING_TO_TASK';
    member.targetLitterKey = bestKey;
    member.targetBuildingId = null;
    member.path = path;
    member.pathIndex = 0;
    member.taskLabel = 'Indo limpar lixo';
    return true;
  }

  if (member.role === 'mechanic') {
    const claimed = new Set(
      world.staff
        .filter((s) => s.id !== member.id && s.targetBuildingId)
        .map((s) => s.targetBuildingId!)
    );

    // Prioritize broken rides first, then rides worn below 68% condition
    const candidates = world.buildings
      .filter((b) => b.connected && isRideKind(b.kind) && (b.broken || b.condition < 68))
      .sort((a, b) => {
        if (a.broken !== b.broken) return a.broken ? -1 : 1;
        return a.condition - b.condition;
      });

    for (const ride of candidates) {
      if (claimed.has(ride.id) && candidates.length > claimed.size) continue;
      const access = world.buildingAccessMap.get(ride.id);
      if (!access) continue;
      const path = world.pathCache.findPath(
        currTile,
        `bld_${ride.id}`,
        access.keys,
        world.paths,
        ENTRANCE_POS
      );
      if (!path || path.length === 0) continue;

      member.state = 'MOVING_TO_TASK';
      member.targetBuildingId = ride.id;
      member.targetLitterKey = null;
      member.path = path;
      member.pathIndex = 0;
      const name = ride.kind === 'entrance' ? '' : BUILDING_CATALOG[ride.kind].shortName;
      member.taskLabel = ride.broken ? `Consertando ${name}` : `Revisando ${name}`;
      return true;
    }
    return false;
  }

  if (member.role === 'stocker') {
    const claimed = new Set(
      world.staff
        .filter((s) => s.id !== member.id && s.targetBuildingId)
        .map((s) => s.targetBuildingId!)
    );

    // Prioritize empty shops first, then shops below 40% stock
    const candidates = world.buildings
      .filter(
        (b) =>
          b.connected &&
          isShopKind(b.kind) &&
          b.maxStock > 0 &&
          (b.stock <= 0 || b.stock <= Math.max(8, Math.floor(b.maxStock * 0.4)))
      )
      .sort((a, b) => a.stock / Math.max(1, a.maxStock) - b.stock / Math.max(1, b.maxStock));

    for (const shop of candidates) {
      if (claimed.has(shop.id) && candidates.length > claimed.size) continue;
      const access = world.buildingAccessMap.get(shop.id);
      if (!access) continue;
      const path = world.pathCache.findPath(
        currTile,
        `bld_${shop.id}`,
        access.keys,
        world.paths,
        ENTRANCE_POS
      );
      if (!path || path.length === 0) continue;

      member.state = 'MOVING_TO_TASK';
      member.targetBuildingId = shop.id;
      member.targetLitterKey = null;
      member.path = path;
      member.pathIndex = 0;
      const name = shop.kind === 'entrance' ? '' : BUILDING_CATALOG[shop.kind].shortName;
      member.taskLabel = `Reabastecendo ${name}`;
      return true;
    }
    return false;
  }

  return false;
}

function beginStaffWork(
  world: StaffWorldAdapter,
  member: StaffMember,
  workDurMult: number
): void {
  if (member.role === 'janitor') {
    if (!member.targetLitterKey || !world.litter.has(member.targetLitterKey)) {
      member.targetLitterKey = null;
      member.state = 'PATROLLING';
      member.taskLabel = 'Patrulhando caminhos';
      return;
    }
    member.state = 'WORKING';
    member.workTimer = 0.85 * workDurMult;
    member.taskLabel = 'Varrendo lixo...';
    return;
  }

  if (member.role === 'mechanic') {
    const ride = world.buildings.find((b) => b.id === member.targetBuildingId);
    if (!ride || (!ride.broken && ride.condition >= 95)) {
      member.targetBuildingId = null;
      member.state = 'PATROLLING';
      member.taskLabel = 'Patrulhando atrações';
      return;
    }
    const maintSpeed =
      world.serviceUpgrades.maintenance === 0
        ? 1
        : world.serviceUpgrades.maintenance === 1
          ? 0.85
          : world.serviceUpgrades.maintenance === 2
            ? 0.7
            : 0.55;
    member.state = 'WORKING';
    member.workTimer = (ride.broken ? 2.2 : 1.3) * workDurMult * maintSpeed;
    member.taskLabel = ride.broken ? 'Consertando atração...' : 'Manutenção preventiva...';
    return;
  }

  if (member.role === 'stocker') {
    const shop = world.buildings.find((b) => b.id === member.targetBuildingId);
    if (!shop || shop.stock >= shop.maxStock) {
      member.targetBuildingId = null;
      member.state = 'PATROLLING';
      member.taskLabel = 'Verificando lojas';
      return;
    }
    member.state = 'WORKING';
    member.workTimer = 1.25 * workDurMult;
    member.taskLabel = 'Repondo estoque...';
  }
}

function completeStaffTask(world: StaffWorldAdapter, member: StaffMember): void {
  if (member.role === 'janitor' && member.targetLitterKey) {
    if (world.litter.has(member.targetLitterKey)) {
      const [lx, ly] = member.targetLitterKey.split(',').map(Number);
      world.litter.delete(member.targetLitterKey);
      member.tasksCompleted += 1;
      world.spawnBurst(lx + 0.5, ly + 0.5, '#38BDF8', 7);
      world.recomputeRating();
    }
    member.targetLitterKey = null;
    member.state = 'PATROLLING';
    member.taskLabel = 'Patrulhando caminhos';
    return;
  }

  if (member.role === 'mechanic' && member.targetBuildingId) {
    const ride = world.buildings.find((b) => b.id === member.targetBuildingId);
    if (ride && ride.kind !== 'entrance' && isRideKind(ride.kind)) {
      const wasBroken = ride.broken;
      const cost = wasBroken
        ? getRepairCostForCondition(ride.kind, ride.condition, world.serviceUpgrades, true)
        : Math.round(
            getRepairCostForCondition(ride.kind, ride.condition, world.serviceUpgrades, true) * 0.5
          );

      if (world.isDemoMode || world.spendMoney(cost)) {
        ride.condition = 100;
        ride.broken = false;
        ride.quality = getEffectiveBaseQuality(ride.kind, ride.level);
        member.tasksCompleted += 1;
        const cx = ride.x + ride.width * 0.5;
        const cy = ride.y + ride.height * 0.5;
        world.spawnBurst(cx, cy, '#FACC15', 10);
        if (!world.isDemoMode) {
          world.spawnFloatingText(
            cx,
            cy,
            wasBroken ? `Consertada -R$ ${cost}` : `Revisada -R$ ${cost}`,
            '#2563EB',
            38
          );
          world.playWorkSound();
        }
        world.recomputeRating();
      }
    }
    member.targetBuildingId = null;
    member.state = 'PATROLLING';
    member.taskLabel = 'Patrulhando atrações';
    return;
  }

  if (member.role === 'stocker' && member.targetBuildingId) {
    const shop = world.buildings.find((b) => b.id === member.targetBuildingId);
    if (shop && shop.kind !== 'entrance' && isShopKind(shop.kind) && shop.stock < shop.maxStock) {
      const cost = getRestockCostForStock(
        shop.kind,
        shop.stock,
        shop.maxStock,
        world.serviceUpgrades
      );
      if (world.isDemoMode || world.spendMoney(cost)) {
        shop.stock = shop.maxStock;
        member.tasksCompleted += 1;
        world.spawnBurst(shop.x + 0.5, shop.y + 0.5, '#22A06B', 9);
        if (!world.isDemoMode) {
          world.spawnFloatingText(
            shop.x + 0.5,
            shop.y + 0.5,
            `Reposto -R$ ${cost}`,
            '#0D9488',
            30
          );
          world.playWorkSound();
        }
        world.recomputeRating();
      }
    }
    member.targetBuildingId = null;
    member.state = 'PATROLLING';
    member.taskLabel = 'Verificando lojas';
  }
}

function assignPatrolRoute(world: StaffWorldAdapter, member: StaffMember): boolean {
  if (world.reachablePathList.length === 0) return false;
  const currTile: GridPoint = {
    x: clamp(Math.floor(member.x), -12, GRID_SIZE + 11),
    y: clamp(Math.floor(member.y), -12, GRID_SIZE - 1),
  };
  const pick = world.reachablePathList[Math.floor(Math.random() * world.reachablePathList.length)];
  const pickK = tileKey(pick.x, pick.y);
  const path = world.pathCache.findPath(
    currTile,
    `tile_${pickK}`,
    new Set([pickK]),
    world.paths,
    ENTRANCE_POS
  );
  if (path && path.length > 0) {
    member.state = 'PATROLLING';
    member.path = path;
    member.pathIndex = 0;
    member.taskLabel =
      member.role === 'janitor'
        ? 'Patrulhando caminhos'
        : member.role === 'mechanic'
          ? 'Patrulhando atrações'
          : 'Verificando lojas';
    return true;
  }
  return false;
}
