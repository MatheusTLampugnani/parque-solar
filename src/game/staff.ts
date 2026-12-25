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

/** Backoff (s) antes de reavaliar tarefa paga sem saldo — sem loop por frame. */
const NO_FUNDS_BACKOFF_SEC = 4;

/**
 * Campo transitório (não persistido) para avisar "sem saldo" uma vez por
 * prédio, em vez de flutuar o aviso a cada reavaliação.
 */
type StaffWithWarnState = StaffMember & { noFundsWarnedFor?: string | null };

/** Custo do reparo do mecânico (mesma fórmula na atribuição e na conclusão). */
function mechanicRepairCost(world: StaffWorldAdapter, ride: BuildingInstance): number {
  const full = getRepairCostForCondition(
    ride.kind as Exclude<BuildingInstance['kind'], 'entrance'>,
    ride.condition,
    world.serviceUpgrades,
    true
  );
  return ride.broken ? full : Math.round(full * 0.5);
}

/** Custo da reposição do estoquista (idem). */
function stockerRestockCost(world: StaffWorldAdapter, shop: BuildingInstance): number {
  return getRestockCostForStock(
    shop.kind as Exclude<BuildingInstance['kind'], 'entrance'>,
    shop.stock,
    shop.maxStock,
    world.serviceUpgrades
  );
}

function canAfford(world: StaffWorldAdapter, cost: number): boolean {
  return world.isDemoMode || world.money >= cost;
}

/**
 * Sem saldo para a tarefa paga: não atribui, aplica backoff e avisa uma vez
 * por prédio pelo canal já existente (texto flutuante). O aviso é rearmado
 * quando o funcionário consegue uma tarefa paga (ver tryAssignUrgentTask).
 */
function deferForNoFunds(
  world: StaffWorldAdapter,
  member: StaffMember,
  building: BuildingInstance,
  label: string
): void {
  member.taskCheckTimer = Math.max(member.taskCheckTimer, NO_FUNDS_BACKOFF_SEC);
  member.taskLabel = label;
  const m = member as StaffWithWarnState;
  if (!world.isDemoMode && m.noFundsWarnedFor !== building.id) {
    m.noFundsWarnedFor = building.id;
    world.spawnFloatingText(
      building.x + building.width * 0.5,
      building.y + building.height * 0.5,
      'Sem saldo para o serviço!',
      '#DC2626',
      36
    );
  }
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

    // Pick new task or patrol route. Com backoff ativo (sem saldo, isolado
    // sem rota), espera o timer em vez de tentar BFS a cada frame.
    if (member.taskCheckTimer > 0) {
      continue;
    } else {
      member.taskCheckTimer = 0.35 + Math.random() * 0.2;
      if (!tryAssignUrgentTask(world, member) && !assignPatrolRoute(world, member)) {
        // Preserva backoff maior (ex.: sem saldo) em vez de voltar a 1s.
        member.taskCheckTimer = Math.max(member.taskCheckTimer, 1);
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
    // Claimed só dentro do papel: outro zelador no mesmo lixo = trabalho
    // duplicado; sem a antiga exceção que duplicava quando só havia 1 alvo.
    const claimed = new Set(
      world.staff
        .filter((s) => s.id !== member.id && s.role === 'janitor' && s.targetLitterKey)
        .map((s) => s.targetLitterKey!)
    );

    // Candidatos do mais perto ao mais longe; se o mais perto for
    // inalcançável, tenta o próximo em vez de desistir.
    const candidates: Array<{ key: string; dist: number }> = [];
    world.litter.forEach((_count, key) => {
      if (claimed.has(key)) return;
      const [lx, ly] = key.split(',').map(Number);
      candidates.push({
        key,
        dist: Math.abs(lx - currTile.x) + Math.abs(ly - currTile.y),
      });
    });
    candidates.sort((a, b) => a.dist - b.dist);

    for (const cand of candidates) {
      const path = world.pathCache.findPath(
        currTile,
        `tile_${cand.key}`,
        new Set([cand.key]),
        world.paths,
        ENTRANCE_POS
      );
      if (!path || path.length === 0) continue;
      member.state = 'MOVING_TO_TASK';
      member.targetLitterKey = cand.key;
      member.targetBuildingId = null;
      member.path = path;
      member.pathIndex = 0;
      member.taskLabel = 'Indo limpar lixo';
      return true;
    }
    return false;
  }

  if (member.role === 'mechanic') {
    // Claimed só entre mecânicos e sem exceção: 1 atração quebrada + 2
    // mecânicos não gera um segundo reparo (preventivo sobre condição 100).
    const claimed = new Set(
      world.staff
        .filter((s) => s.id !== member.id && s.role === 'mechanic' && s.targetBuildingId)
        .map((s) => s.targetBuildingId!)
    );

    // Prioritize broken rides first, then rides worn below 68% condition
    const candidates = world.buildings
      .filter((b) => b.connected && isRideKind(b.kind) && (b.broken || b.condition < 68))
      .sort((a, b) => {
        if (a.broken !== b.broken) return a.broken ? -1 : 1;
        return a.condition - b.condition;
      });

    let unaffordable: BuildingInstance | null = null;
    for (const ride of candidates) {
      if (claimed.has(ride.id)) continue;
      // Saldo checado ANTES de atribuir: sem dinheiro, nem sai da patrulha.
      if (!canAfford(world, mechanicRepairCost(world, ride))) {
        unaffordable = unaffordable ?? ride;
        continue;
      }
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
      (member as StaffWithWarnState).noFundsWarnedFor = null;
      const name = ride.kind === 'entrance' ? '' : BUILDING_CATALOG[ride.kind].shortName;
      member.taskLabel = ride.broken ? `Consertando ${name}` : `Revisando ${name}`;
      return true;
    }
    if (unaffordable) {
      deferForNoFunds(world, member, unaffordable, 'Sem saldo para reparo');
    }
    return false;
  }

  if (member.role === 'stocker') {
    // Claimed só entre estoquistas, sem duplicar a mesma loja.
    const claimed = new Set(
      world.staff
        .filter((s) => s.id !== member.id && s.role === 'stocker' && s.targetBuildingId)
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

    let unaffordable: BuildingInstance | null = null;
    for (const shop of candidates) {
      if (claimed.has(shop.id)) continue;
      if (!canAfford(world, stockerRestockCost(world, shop))) {
        unaffordable = unaffordable ?? shop;
        continue;
      }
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
      (member as StaffWithWarnState).noFundsWarnedFor = null;
      const name = shop.kind === 'entrance' ? '' : BUILDING_CATALOG[shop.kind].shortName;
      member.taskLabel = `Reabastecendo ${name}`;
      return true;
    }
    if (unaffordable) {
      deferForNoFunds(world, member, unaffordable, 'Sem saldo para reposição');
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
    // Revalida a necessidade ao chegar: outro mecânico/manual já reparou.
    if (!ride || !ride.connected || (!ride.broken && ride.condition >= 95)) {
      member.targetBuildingId = null;
      member.state = 'PATROLLING';
      member.taskLabel = 'Patrulhando atrações';
      return;
    }
    if (!canAfford(world, mechanicRepairCost(world, ride))) {
      member.targetBuildingId = null;
      member.state = 'PATROLLING';
      deferForNoFunds(world, member, ride, 'Sem saldo para reparo');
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
    if (!shop || !shop.connected || shop.stock >= shop.maxStock) {
      member.targetBuildingId = null;
      member.state = 'PATROLLING';
      member.taskLabel = 'Verificando lojas';
      return;
    }
    if (!canAfford(world, stockerRestockCost(world, shop))) {
      member.targetBuildingId = null;
      member.state = 'PATROLLING';
      deferForNoFunds(world, member, shop, 'Sem saldo para reposição');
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
    // Revalida na conclusão: se já foi reparada (outro mecânico, reparo
    // manual, upgrade), não cobra de novo por condição já restaurada.
    if (
      ride &&
      ride.kind !== 'entrance' &&
      isRideKind(ride.kind) &&
      (ride.broken || ride.condition < 95)
    ) {
      const wasBroken = ride.broken;
      const cost = mechanicRepairCost(world, ride);

      if (world.isDemoMode || world.spendMoney(cost)) {
        if (!world.isDemoMode) world.money -= cost;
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
      } else {
        // Saldo caiu durante o serviço: backoff + aviso, sem reatribuir já.
        deferForNoFunds(world, member, ride, 'Sem saldo para reparo');
      }
    }
    member.targetBuildingId = null;
    member.state = 'PATROLLING';
    if (member.taskLabel !== 'Sem saldo para reparo') {
      member.taskLabel = 'Patrulhando atrações';
    }
    return;
  }

  if (member.role === 'stocker' && member.targetBuildingId) {
    const shop = world.buildings.find((b) => b.id === member.targetBuildingId);
    if (shop && shop.kind !== 'entrance' && isShopKind(shop.kind) && shop.stock < shop.maxStock) {
      const cost = stockerRestockCost(world, shop);
      if (world.isDemoMode || world.spendMoney(cost)) {
        if (!world.isDemoMode) world.money -= cost;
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
      } else {
        deferForNoFunds(world, member, shop, 'Sem saldo para reposição');
      }
    }
    member.targetBuildingId = null;
    member.state = 'PATROLLING';
    if (member.taskLabel !== 'Sem saldo para reposição') {
      member.taskLabel = 'Verificando lojas';
    }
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
