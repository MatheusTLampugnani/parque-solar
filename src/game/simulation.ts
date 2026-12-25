import { sound } from './audio';
import {
  ALL_DRINK_KINDS,
  ALL_FOOD_KINDS,
  ALL_RESEARCH_KEYS,
  ALL_RIDE_KINDS,
  BUILDING_CATALOG,
  canPlaceOnPath,
  DAY_DURATION_SEC,
  ENTRANCE_DEFAULT_PRICE,
  ENTRANCE_POS,
  ENTRANCE_PRICE_MAX,
  ENTRANCE_PRICE_MIN,
  getBuildingUpgradeCost,
  getEffectiveBaseQuality,
  getEffectiveCapacity,
  getEffectiveFairPrice,
  getEffectiveMaxStock,
  getEffectiveWearPerCycle,
  getNextParkLevelDef,
  getParkLevelDefForXp,
  getPlotById,
  getPlotForTile,
  getRepairCostForCondition,
  getRestockCostForStock,
  getVisiblePlots,
  GRID_SIZE,
  HAIR_PALETTE,
  isRideKind,
  isSceneryKind,
  isShopKind,
  LAND_PLOTS,
  MAX_PARK_LEVEL,
  PANTS_PALETTE,
  PARK_EVENTS_CATALOG,
  PARK_LEVELS,
  PATH_COST,
  RESEARCH_CATALOG,
  SANDBOX_STARTING_MONEY,
  SERVICE_UPGRADES_CATALOG,
  SHIRT_PALETTE,
  SKIN_PALETTE,
  STAFF_CATALOG,
  STAFF_NAMES,
  STARTING_MONEY,
  THEMATIC_ZONES_CATALOG,
  VISITOR_FIRST_NAMES,
} from './catalog';
import { evaluateMissions, getMissionById, pickReplacementMissions } from './missions';
import {
  computeReachablePaths,
  getBuildingAccessTiles,
  isInBounds,
  isRemainingPathValid,
  PathCache,
  tileKey,
} from './pathfinding';
import { generateExitReview } from './reviews';
import { updateAllStaff } from './staff';
import { listSaveSlots, readSlotData, writeSlotData } from './storage';
import {
  ActiveParkEvent,
  BuildableKind,
  BuildingInstance,
  BuildingKind,
  BuildingRotation,
  DailyFinanceRecord,
  FloatingText,
  GameMode,
  GameSpeed,
  GridPoint,
  HudSnapshot,
  LevelUpEvent,
  ParkEventKind,
  ParkResearchState,
  ParkReview,
  ParkStarCriteria,
  ParkStarTierStatus,
  Particle,
  PathStyle,
  PriceGroupSummary,
  ResearchKey,
  SaveDataV3,
  SelectionTarget,
  ServiceUpgradeKey,
  ServiceUpgrades,
  StaffMember,
  StaffRole,
  ThematicZoneStatus,
  ToolId,
  TreeProp,
  Visitor,
  WeatherType,
} from './types';

function createEmptyFinanceRecord(day: number): DailyFinanceRecord {
  return {
    day,
    entranceIncome: 0,
    rideIncome: 0,
    shopIncome: 0,
    bonusIncome: 0,
    upkeepExpense: 0,
    staffWages: 0,
    repairAndRestockExpense: 0,
    constructionExpense: 0,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function randomItem<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export interface PlacementCheck {
  valid: boolean;
  reason?: string;
  cost: number;
  width: number;
  height: number;
}

export class ParkSimulation {
  public gameMode: GameMode = 'career';
  public activeSlot = 1;
  public money = STARTING_MONEY;
  public day = 1;
  public dayTime = 0; // 0..DAY_DURATION_SEC per day (08:00..22:00)
  public simTime = 0;
  public speed: GameSpeed = 1;
  public totalEntered = 0;
  public parkXp = 0;
  public parkLevel = 1;
  public recentLevelUp: LevelUpEvent | null = null;
  public weather: WeatherType = 'sunny';
  public activeEvent: ActiveParkEvent | null = null;
  public lastSavedAt: number | null = null;

  public paths = new Set<string>();
  public pathStyles = new Map<string, PathStyle>();
  public unlockedPlots = new Set<string>();
  public reachablePaths = new Set<string>();
  public reachablePathList: GridPoint[] = [];
  public binCoveredPaths = new Set<string>();
  public benchCoveredPaths = new Set<string>();
  public lampCoveredPaths = new Set<string>();
  public sceneryCoveredPaths = new Map<string, number>();
  public totalSceneryScore = 0;
  public litter = new Map<string, number>();

  public buildings: BuildingInstance[] = [];
  public trees: TreeProp[] = [];
  public visitors: Visitor[] = [];
  public staff: StaffMember[] = [];
  public serviceUpgrades: ServiceUpgrades = { maintenance: 0, logistics: 0, training: 0 };
  public research: ParkResearchState = {
    solar_grid: 0,
    national_marketing: 0,
    express_lanes: 0,
    vip_academy: 0,
  };
  public parkStars = 0;
  public prestigeCount = 0;
  public eventBonusDayUntil = 0;
  public eventRidesToday = 0;
  public eventShopSalesToday = 0;
  /** Embarques vitalícios em atrações (missões total_uses_*). */
  public lifetimeRideUses = 0;
  /** Prédios que já chegaram ao nível 2+ / nível 3 (missões de upgrade). */
  public lifetimeUpgradedBuildings = 0;
  public lifetimeMaxLevelBuildings = 0;
  public thematicZones: ThematicZoneStatus[] = [];
  private zoneBoostedBuildingIds = new Map<string, number>();
  public reviews: ParkReview[] = [];
  public floatingTexts: FloatingText[] = [];
  public particles: Particle[] = [];

  public currentDayFinance: DailyFinanceRecord = createEmptyFinanceRecord(1);
  public financeHistory: DailyFinanceRecord[] = [];
  public completedMissionIds = new Set<string>();
  public activeMissionIds: string[] = [];

  public selection: SelectionTarget = null;
  public isDemoMode = false;

  public pathCache = new PathCache();
  public buildingAccessMap = new Map<string, { tiles: GridPoint[]; keys: Set<string> }>();
  private entranceTargetKeys = new Set<string>([tileKey(ENTRANCE_POS.x, ENTRANCE_POS.y)]);
  private visitorMap = new Map<string, Visitor>();

  private nextId = 1;
  private nextFloatId = 1;
  private spawnTimer = 0;
  private autoSaveTimer = 0;
  private ratingTimer = 0;
  private smokeTimer = 0;
  private cachedRating = 68;
  private cachedBreakdown = { rides: 12, needs: 30, prices: 16, cleanliness: 10 };

  constructor() {
    this.setupDemoPark();
  }

  private genId(prefix: string): string {
    return `${prefix}_${this.nextId++}`;
  }

  /**
   * Restaura o contador de IDs ao carregar um save. Saves novos trazem
   * `nextId`; saves antigos não, então derivamos um valor seguro a partir
   * do maior sufixo numérico já usado (prédios, staff e reviews), para que
   * entidades novas nunca colidam com IDs carregados.
   */
  private restoreNextIdCounter(data: SaveDataV3): void {
    let highest = 0;
    const scan = (id: unknown): void => {
      if (typeof id !== 'string') return;
      const match = /_(\d+)$/.exec(id);
      if (match) highest = Math.max(highest, Number(match[1]));
    };
    for (const b of data.buildings || []) scan(b.id);
    for (const s of data.staff || []) scan(s.id);
    for (const r of data.reviews || []) scan(r.id);
    const saved =
      typeof data.nextId === 'number' && Number.isFinite(data.nextId)
        ? Math.floor(data.nextId)
        : 0;
    this.nextId = Math.max(1, saved, highest + 1);
  }

  public getParkRating(): number {
    return this.cachedRating;
  }

  public hasSavedGame(): boolean {
    return listSaveSlots().some((s) => s.exists);
  }

  public getDayFraction(): number {
    return clamp(this.dayTime / DAY_DURATION_SEC, 0, 1);
  }

  public isNightOrDusk(): boolean {
    return this.getDayFraction() >= 0.72;
  }

  public isTileUnlocked(gx: number, gy: number): boolean {
    if (!isInBounds(gx, gy)) return false;
    if (this.isDemoMode || this.gameMode === 'sandbox') return true;
    const plot = getPlotForTile(gx, gy);
    if (!plot) return false;
    return this.unlockedPlots.has(plot.id);
  }

  public isPlotAdjacentToUnlocked(plotId: string): boolean {
    const plot = getPlotById(plotId);
    if (!plot) return false;
    for (const unlockedId of this.unlockedPlots) {
      const other = getPlotById(unlockedId);
      if (!other) continue;
      if (Math.abs(other.px - plot.px) + Math.abs(other.py - plot.py) === 1) {
        return true;
      }
    }
    return false;
  }

  public buyPlot(plotId: string): boolean {
    const plot = getPlotById(plotId);
    if (!plot || this.unlockedPlots.has(plot.id)) return false;
    if (plot.minLevel && this.parkLevel < plot.minLevel) {
      sound.playError();
      this.spawnFloatingText(
        plot.x + plot.width * 0.5,
        plot.y + plot.height * 0.5,
        `Requer Nível ${plot.minLevel}!`,
        '#D97706',
        34
      );
      return false;
    }
    if (this.money < plot.cost) {
      sound.playError();
      this.spawnFloatingText(
        plot.x + plot.width * 0.5,
        plot.y + plot.height * 0.5,
        'Sem dinheiro!',
        '#DC2626',
        32
      );
      return false;
    }

    const prevVisibleCount = getVisiblePlots(this.unlockedPlots).length;
    this.money -= plot.cost;
    this.currentDayFinance.constructionExpense += plot.cost;
    this.unlockedPlots.add(plot.id);
    const nextVisibleCount = getVisiblePlots(this.unlockedPlots).length;
    this.selection = null;
    this.addParkXp(25);
    this.spawnBurst(plot.x + plot.width * 0.5, plot.y + plot.height * 0.5, '#22C55E', 22);
    this.spawnFloatingText(
      plot.x + plot.width * 0.5,
      plot.y + plot.height * 0.5,
      nextVisibleCount > prevVisibleCount
        ? `${plot.name} liberado! Novos terrenos ao redor!`
        : `${plot.name} liberado!`,
      '#15803D',
      38
    );
    sound.playLevelUp();
    return true;
  }

  public getEntrance(): BuildingInstance {
    const found = this.buildings.find((b) => b.kind === 'entrance');
    if (found) return found;
    const entrance: BuildingInstance = {
      id: 'entrance_main',
      kind: 'entrance',
      x: ENTRANCE_POS.x,
      y: ENTRANCE_POS.y,
      width: 1,
      height: 1,
      rotation: 0,
      level: 1,
      price: ENTRANCE_DEFAULT_PRICE,
      totalRevenue: 0,
      dailyRevenue: 0,
      totalUses: 0,
      currentRiders: [],
      queue: [],
      cycleTimer: 0,
      animPhase: 0,
      builtAt: -10,
      connected: true,
      quality: 100,
      condition: 100,
      broken: false,
      stock: 0,
      maxStock: 0,
    };
    this.buildings.unshift(entrance);
    return entrance;
  }

  private createBuildingInstance(
    kind: Exclude<BuildingKind, 'entrance'>,
    x: number,
    y: number,
    builtAt: number,
    overrides?: Partial<BuildingInstance>
  ): BuildingInstance {
    const def = BUILDING_CATALOG[kind];
    const level: 1 | 2 | 3 = overrides?.level ?? 1;
    const rotation: BuildingRotation = overrides?.rotation ?? 0;
    // O footprint precisa refletir a rotação: quem constrói já valida e passa
    // width/height girados; no load de save (inclusive saves antigos, que só
    // guardam a rotação) derivamos o tamanho girado a partir dela.
    const rotatedSize = this.getRotatedSize(kind, rotation);
    const maxStock = getEffectiveMaxStock(kind, level, this.serviceUpgrades);
    const baseQuality = getEffectiveBaseQuality(kind, level);
    return {
      id: overrides?.id || this.genId(kind),
      kind,
      x,
      y,
      width: overrides?.width ?? rotatedSize.width,
      height: overrides?.height ?? rotatedSize.height,
      rotation,
      level,
      price: overrides?.price ?? def.defaultPrice,
      totalRevenue: overrides?.totalRevenue ?? 0,
      dailyRevenue: overrides?.dailyRevenue ?? 0,
      totalUses: overrides?.totalUses ?? 0,
      currentRiders: [],
      queue: [],
      cycleTimer: 0,
      animPhase: Math.random() * Math.PI * 2,
      builtAt,
      connected: false,
      quality: overrides?.quality ?? baseQuality,
      condition: overrides?.condition ?? 100,
      broken: overrides?.broken ?? false,
      stock: overrides?.stock ?? maxStock,
      maxStock,
    };
  }

  private resetBaseState(): void {
    this.money = STARTING_MONEY;
    this.day = 1;
    this.dayTime = 16;
    this.simTime = 0;
    this.speed = 1;
    this.totalEntered = 0;
    this.parkXp = 0;
    this.parkLevel = 1;
    this.recentLevelUp = null;
    this.weather = 'sunny';
    this.activeEvent = null;
    this.paths.clear();
    this.pathStyles.clear();
    this.unlockedPlots.clear();
    for (const p of LAND_PLOTS) {
      if (p.starterUnlocked) this.unlockedPlots.add(p.id);
    }
    this.reachablePaths.clear();
    this.reachablePathList = [];
    this.binCoveredPaths.clear();
    this.benchCoveredPaths.clear();
    this.lampCoveredPaths.clear();
    this.sceneryCoveredPaths.clear();
    this.totalSceneryScore = 0;
    this.litter.clear();
    this.buildings = [];
    this.trees = [];
    this.visitors = [];
    this.visitorMap.clear();
    this.staff = [];
    this.serviceUpgrades = { maintenance: 0, logistics: 0, training: 0 };
    this.research = {
      solar_grid: 0,
      national_marketing: 0,
      express_lanes: 0,
      vip_academy: 0,
    };
    this.parkStars = 0;
    this.eventBonusDayUntil = 0;
    this.eventRidesToday = 0;
    this.eventShopSalesToday = 0;
    this.lifetimeRideUses = 0;
    this.lifetimeUpgradedBuildings = 0;
    this.lifetimeMaxLevelBuildings = 0;
    this.thematicZones = [];
    this.zoneBoostedBuildingIds.clear();
    this.reviews = [];
    this.floatingTexts = [];
    this.particles = [];
    this.currentDayFinance = createEmptyFinanceRecord(1);
    this.financeHistory = [];
    this.completedMissionIds.clear();
    this.activeMissionIds = pickReplacementMissions(this.completedMissionIds, [], 1, 3);
    this.selection = null;
    // Jogo novo/demo começa do zero; no load, restoreNextIdCounter avança
    // o contador para além dos IDs do save antes de gerar qualquer ID novo.
    this.nextId = 1;
    this.nextFloatId = 1;
    this.spawnTimer = 1.0;
    this.autoSaveTimer = 0;
    this.ratingTimer = 0;
    this.pathCache.clear();
    this.buildingAccessMap.clear();
  }

  public addParkXp(amount: number): void {
    if (this.isDemoMode || amount <= 0) return;
    const prestigeXpMult = 1 + this.prestigeCount * 0.15;
    this.parkXp = Math.round((this.parkXp + amount * prestigeXpMult) * 10) / 10;

    const targetDef = getParkLevelDefForXp(this.parkXp);
    if (targetDef.level > this.parkLevel) {
      let totalReward = 0;
      const combinedUnlocks: string[] = [];
      for (let lvl = this.parkLevel + 1; lvl <= targetDef.level; lvl++) {
        const def = PARK_LEVELS.find((d) => d.level === lvl);
        if (def) {
          totalReward += def.rewardMoney;
          combinedUnlocks.push(...def.unlocks);
        }
      }
      this.parkLevel = targetDef.level;
      if (totalReward > 0) {
        this.money += totalReward;
        this.currentDayFinance.bonusIncome += totalReward;
      }
      this.activeMissionIds = pickReplacementMissions(
        this.completedMissionIds,
        this.activeMissionIds,
        this.parkLevel,
        3
      );
      this.recentLevelUp = {
        level: targetDef.level,
        title: targetDef.title,
        rewardMoney: totalReward,
        unlocks: combinedUnlocks,
        triggeredAt: Date.now(),
      };
      this.spawnBurst(ENTRANCE_POS.x + 0.5, ENTRANCE_POS.y - 0.5, '#F2A922', 24);
      this.spawnFloatingText(
        ENTRANCE_POS.x + 0.5,
        ENTRANCE_POS.y - 0.5,
        `NÍVEL ${targetDef.level}! +R$ ${totalReward}`,
        '#D97706',
        48
      );
      sound.playLevelUp();
    }
  }

  public dismissLevelUp(): void {
    this.recentLevelUp = null;
  }

  public claimMission(missionId: string): boolean {
    if (!this.activeMissionIds.includes(missionId)) return false;
    const def = getMissionById(missionId);
    if (!def) return false;
    // minLevel vale também no claim (ex.: missão ativa vinda de save antigo).
    if (def.minLevel && this.parkLevel < def.minLevel) return false;
    const progress = def.evaluate(this);
    if (progress < def.target) return false;

    this.completedMissionIds.add(missionId);
    this.activeMissionIds = this.activeMissionIds.filter((id) => id !== missionId);
    this.money += def.rewardMoney;
    this.currentDayFinance.bonusIncome += def.rewardMoney;
    this.addParkXp(def.rewardXp);
    this.activeMissionIds = pickReplacementMissions(
      this.completedMissionIds,
      this.activeMissionIds,
      this.parkLevel,
      3
    );

    this.spawnBurst(ENTRANCE_POS.x + 0.5, ENTRANCE_POS.y - 1, '#22C55E', 18);
    this.spawnFloatingText(
      ENTRANCE_POS.x + 0.5,
      ENTRANCE_POS.y - 1,
      `Missão! +R$ ${def.rewardMoney}`,
      '#15803D',
      42
    );
    sound.playLevelUp();
    return true;
  }

  private scatterPerimeterTrees(): void {
    const candidates: Array<[number, number, 0 | 1 | 2]> = [
      [1, 1, 0],
      [2, 1, 1],
      [1, 3, 2],
      [4, 1, 0],
      [14, 1, 1],
      [16, 1, 0],
      [16, 2, 2],
      [16, 5, 1],
      [1, 14, 0],
      [2, 15, 1],
      [1, 16, 2],
      [4, 16, 0],
      [13, 16, 1],
      [15, 15, 0],
      [16, 16, 2],
      [16, 12, 1],
      [1, 8, 2],
      [15, 8, 0],
    ];
    for (const [x, y, variant] of candidates) {
      if (!this.isTileOccupied(x, y)) {
        this.trees.push({
          x,
          y,
          variant,
          scale: 0.88 + ((x * 7 + y * 13) % 5) * 0.06,
        });
      }
    }
  }

  public setupStarterPark(
    slot = this.activeSlot,
    mode: GameMode = 'career',
    keepPrestige = false
  ): void {
    this.isDemoMode = false;
    this.activeSlot = slot;
    this.gameMode = mode;
    if (!keepPrestige) {
      this.prestigeCount = 0;
    }
    this.resetBaseState();
    if (keepPrestige && this.prestigeCount > 0 && mode === 'career') {
      this.money = STARTING_MONEY + this.prestigeCount * 500;
    }

    if (mode === 'sandbox') {
      this.money = SANDBOX_STARTING_MONEY;
      this.parkLevel = MAX_PARK_LEVEL;
      this.parkXp = PARK_LEVELS[PARK_LEVELS.length - 1].minXp;
      for (const p of LAND_PLOTS) {
        this.unlockedPlots.add(p.id);
      }
      this.activeMissionIds = pickReplacementMissions(this.completedMissionIds, [], this.parkLevel, 3);
    }

    this.getEntrance();

    for (let y = 16; y >= 11; y--) {
      this.paths.add(tileKey(8, y));
      this.pathStyles.set(tileKey(8, y), 'stone');
    }
    const starterBranches: GridPoint[] = [
      { x: 7, y: 13 },
      { x: 9, y: 13 },
      { x: 7, y: 11 },
      { x: 9, y: 11 },
    ];
    for (const pt of starterBranches) {
      this.paths.add(tileKey(pt.x, pt.y));
      this.pathStyles.set(tileKey(pt.x, pt.y), 'stone');
    }

    this.scatterPerimeterTrees();
    this.recomputeConnectivity();
    this.cleanupStrandedVisitors();
    this.recomputeRating();

    for (let i = 0; i < 4; i++) {
      this.spawnVisitor(true, { x: 8, y: 12 + (i % 4) });
    }
  }

  public setupDemoPark(): void {
    this.isDemoMode = true;
    this.gameMode = 'career';
    this.resetBaseState();
    for (const p of LAND_PLOTS) this.unlockedPlots.add(p.id);
    this.money = 4280;
    this.getEntrance();

    for (let y = 16; y >= 5; y--) {
      const k = tileKey(8, y);
      this.paths.add(k);
      this.pathStyles.set(k, 'brick');
    }
    for (let x = 4; x <= 12; x++) {
      this.paths.add(tileKey(x, 11));
      this.pathStyles.set(tileKey(x, 11), 'stone');
      this.paths.add(tileKey(x, 6));
      this.pathStyles.set(tileKey(x, 6), 'stone');
    }
    for (let y = 6; y <= 11; y++) {
      this.paths.add(tileKey(4, y));
      this.pathStyles.set(tileKey(4, y), 'wood');
      this.paths.add(tileKey(12, y));
      this.pathStyles.set(tileKey(12, y), 'wood');
    }

    this.buildings.push(this.createBuildingInstance('carousel', 5, 12, -10));
    this.buildings.push(this.createBuildingInstance('ferris_wheel', 10, 12, -10));
    this.buildings.push(this.createBuildingInstance('roller_coaster', 5, 7, -10));
    this.buildings.push(this.createBuildingInstance('drop_tower', 10, 7, -10));
    this.buildings.push(this.createBuildingInstance('teacups', 13, 8, -10));
    this.buildings.push(this.createBuildingInstance('food_stall', 9, 10, -10));
    this.buildings.push(this.createBuildingInstance('ice_cream_stall', 10, 10, -10));
    this.buildings.push(this.createBuildingInstance('restroom', 11, 10, -10));
    this.buildings.push(this.createBuildingInstance('trash_bin', 7, 12, -10));
    this.buildings.push(this.createBuildingInstance('fountain', 7, 10, -10));
    this.buildings.push(this.createBuildingInstance('flower_bed', 7, 14, -10));
    this.buildings.push(this.createBuildingInstance('flower_bed', 9, 14, -10));
    this.buildings.push(this.createBuildingInstance('bench', 7, 13, -10));
    this.buildings.push(this.createBuildingInstance('park_arch', 9, 13, -10));
    this.buildings.push(this.createBuildingInstance('lamp_post', 9, 12, -10));
    this.buildings.push(this.createBuildingInstance('statue', 8, 4, -10));

    this.scatterPerimeterTrees();
    this.recomputeConnectivity();
    this.cleanupStrandedVisitors();
    this.recomputeRating();

    // Showcase patrolling employees in live diorama
    this.spawnStaffInstance('janitor', 'Carlos', { x: 8, y: 13 });
    this.spawnStaffInstance('mechanic', 'Fernanda', { x: 8, y: 9 });
    this.spawnStaffInstance('stocker', 'Marcos', { x: 9, y: 11 });

    for (let i = 0; i < 24 && this.reachablePathList.length > 0; i++) {
      const spot = this.reachablePathList[i % this.reachablePathList.length];
      this.spawnVisitor(true, spot);
    }
  }

  public saveToStorage(slot = this.activeSlot): boolean {
    if (this.isDemoMode) return false;
    this.activeSlot = slot;
    const litterArr: Array<{ x: number; y: number; count: number }> = [];
    this.litter.forEach((count, key) => {
      const [x, y] = key.split(',').map(Number);
      litterArr.push({ x, y, count });
    });

    const data: SaveDataV3 = {
      version: 5,
      savedAt: Date.now(),
      nextId: this.nextId,
      gameMode: this.gameMode,
      money: Math.round(this.money),
      day: this.day,
      dayTime: this.dayTime,
      weather: this.weather,
      activeEvent: this.activeEvent ? this.getEventLiveState(this.activeEvent) : null,
      totalEntered: this.totalEntered,
      parkXp: Math.round(this.parkXp),
      parkLevel: this.parkLevel,
      unlockedPlots: Array.from(this.unlockedPlots),
      currentDayFinance: { ...this.currentDayFinance },
      financeHistory: this.financeHistory.slice(-10),
      completedMissionIds: Array.from(this.completedMissionIds),
      activeMissionIds: [...this.activeMissionIds],
      paths: Array.from(this.paths).map((k) => {
        const [x, y] = k.split(',').map(Number);
        return { x, y, style: this.pathStyles.get(k) ?? 'stone' };
      }),
      trees: this.trees,
      litter: litterArr,
      reviews: this.reviews.slice(0, 30),
      serviceUpgrades: { ...this.serviceUpgrades },
      research: { ...this.research },
      parkStars: this.parkStars,
      parkRating: Math.round(this.cachedRating),
      prestigeCount: this.prestigeCount,
      eventBonusDayUntil: this.eventBonusDayUntil,
      // Progresso do evento do dia e contadores vitalícios de missões:
      // sem isso, o load zerava o evento em andamento e demolir apagava
      // progresso já feito. Campos opcionais (saves antigos sem eles).
      eventRidesToday: this.eventRidesToday,
      eventShopSalesToday: this.eventShopSalesToday,
      lifetimeRideUses: this.lifetimeRideUses,
      lifetimeUpgradedBuildings: this.lifetimeUpgradedBuildings,
      lifetimeMaxLevelBuildings: this.lifetimeMaxLevelBuildings,
      staff: this.staff.map((s) => ({
        id: s.id,
        role: s.role,
        name: s.name,
        tasksCompleted: s.tasksCompleted,
        hiredOnDay: s.hiredOnDay,
      })),
      buildings: this.buildings.map((b) => ({
        id: b.id,
        kind: b.kind,
        x: b.x,
        y: b.y,
        rotation: b.rotation,
        level: b.level,
        price: b.price,
        totalRevenue: b.totalRevenue,
        dailyRevenue: b.dailyRevenue,
        totalUses: b.totalUses,
        quality: b.quality,
        condition: b.condition,
        broken: b.broken,
        stock: b.stock,
      })),
    };
    const ok = writeSlotData(slot, data);
    if (ok) {
      this.lastSavedAt = data.savedAt;
    }
    return ok;
  }

  public loadFromStorage(slot = this.activeSlot): boolean {
    const data = readSlotData(slot) as SaveDataV3 | null;
    if (!data) return false;

    this.isDemoMode = false;
    this.activeSlot = slot;
    this.resetBaseState();
    this.restoreNextIdCounter(data);
    this.gameMode = data.gameMode === 'sandbox' ? 'sandbox' : 'career';
    this.money = typeof data.money === 'number' ? data.money : STARTING_MONEY;
    this.day = typeof data.day === 'number' ? Math.max(1, data.day) : 1;
    this.dayTime =
      typeof data.dayTime === 'number' ? clamp(data.dayTime, 0, DAY_DURATION_SEC) : 16;
    this.weather =
      data.weather === 'snowy' ? 'snowy' : data.weather === 'rainy' ? 'rainy' : 'sunny';
    this.activeEvent = data.activeEvent ?? null;
    this.totalEntered = typeof data.totalEntered === 'number' ? data.totalEntered : 0;
    this.parkStars = typeof data.parkStars === 'number' ? clamp(data.parkStars, 0, 5) : 0;
    this.prestigeCount =
      typeof data.prestigeCount === 'number' ? Math.max(0, data.prestigeCount) : 0;
    this.eventBonusDayUntil =
      typeof data.eventBonusDayUntil === 'number' ? data.eventBonusDayUntil : 0;
    // Contadores do evento do dia: saves antigos não têm (começam em 0,
    // como antes); saves novos restauram o progresso em andamento.
    this.eventRidesToday =
      typeof data.eventRidesToday === 'number' && Number.isFinite(data.eventRidesToday)
        ? Math.max(0, Math.floor(data.eventRidesToday))
        : 0;
    this.eventShopSalesToday =
      typeof data.eventShopSalesToday === 'number' &&
      Number.isFinite(data.eventShopSalesToday)
        ? Math.max(0, Math.floor(data.eventShopSalesToday))
        : 0;
    this.lastSavedAt = data.savedAt ?? Date.now();

    if (data.serviceUpgrades) {
      this.serviceUpgrades = {
        maintenance: clamp(data.serviceUpgrades.maintenance ?? 0, 0, 3),
        logistics: clamp(data.serviceUpgrades.logistics ?? 0, 0, 3),
        training: clamp(data.serviceUpgrades.training ?? 0, 0, 3),
      };
    }

    if (data.research) {
      this.research = {
        solar_grid: clamp(data.research.solar_grid ?? 0, 0, RESEARCH_CATALOG.solar_grid.maxLevel),
        national_marketing: clamp(
          data.research.national_marketing ?? 0,
          0,
          RESEARCH_CATALOG.national_marketing.maxLevel
        ),
        express_lanes: clamp(
          data.research.express_lanes ?? 0,
          0,
          RESEARCH_CATALOG.express_lanes.maxLevel
        ),
        vip_academy: clamp(
          data.research.vip_academy ?? 0,
          0,
          RESEARCH_CATALOG.vip_academy.maxLevel
        ),
      };
    }

    for (const p of data.paths || []) {
      if (isInBounds(p.x, p.y)) {
        const k = tileKey(p.x, p.y);
        this.paths.add(k);
        const st: PathStyle =
          p.style === 'brick' || p.style === 'wood' || p.style === 'bridge'
            ? p.style
            : 'stone';
        this.pathStyles.set(k, st);
      }
    }

    this.trees = Array.isArray(data.trees) ? data.trees : [];
    this.reviews = Array.isArray(data.reviews) ? data.reviews.slice(0, 30) : [];

    if (Array.isArray(data.litter)) {
      for (const item of data.litter) {
        const k = tileKey(item.x, item.y);
        if (this.paths.has(k) && item.count > 0) {
          this.litter.set(k, clamp(item.count, 1, 3));
        }
      }
    }

    for (const b of data.buildings || []) {
      if (b.kind === 'entrance') {
        this.buildings.push({
          id: b.id || 'entrance_main',
          kind: 'entrance',
          x: ENTRANCE_POS.x,
          y: ENTRANCE_POS.y,
          width: 1,
          height: 1,
          rotation: 0,
          level: 1,
          price: clamp(b.price ?? ENTRANCE_DEFAULT_PRICE, ENTRANCE_PRICE_MIN, ENTRANCE_PRICE_MAX),
          totalRevenue: b.totalRevenue ?? 0,
          dailyRevenue: b.dailyRevenue ?? 0,
          totalUses: b.totalUses ?? 0,
          currentRiders: [],
          queue: [],
          cycleTimer: 0,
          animPhase: 0,
          builtAt: -10,
          connected: true,
          quality: 100,
          condition: 100,
          broken: false,
          stock: 0,
          maxStock: 0,
        });
      } else if (BUILDING_CATALOG[b.kind]) {
        const def = BUILDING_CATALOG[b.kind];
        const level: 1 | 2 | 3 = b.level === 2 || b.level === 3 ? b.level : 1;
        const rot: BuildingRotation =
          b.rotation === 1 || b.rotation === 2 || b.rotation === 3 ? b.rotation : 0;
        const maxStock = getEffectiveMaxStock(b.kind, level, this.serviceUpgrades);
        this.buildings.push(
          this.createBuildingInstance(b.kind, b.x, b.y, -10, {
            id: b.id,
            rotation: rot,
            level,
            price: clamp(b.price ?? def.defaultPrice, def.minPrice, def.maxPrice),
            totalRevenue: b.totalRevenue ?? 0,
            dailyRevenue: b.dailyRevenue ?? 0,
            totalUses: b.totalUses ?? 0,
            quality: b.quality ?? getEffectiveBaseQuality(b.kind, level),
            condition: clamp(b.condition ?? 100, 0, 100),
            broken: Boolean(b.broken),
            stock: clamp(b.stock ?? maxStock, 0, maxStock),
          })
        );
      }
    }

    // Restore or migrate unlocked plots
    if (this.gameMode === 'sandbox') {
      for (const p of LAND_PLOTS) this.unlockedPlots.add(p.id);
    } else if (Array.isArray(data.unlockedPlots) && data.unlockedPlots.length > 0) {
      this.unlockedPlots = new Set(data.unlockedPlots);
    } else {
      // Legacy save migration: unlock every plot that already contains a building or path
      for (const b of this.buildings) {
        const plot = getPlotForTile(b.x, b.y);
        if (plot) this.unlockedPlots.add(plot.id);
      }
      for (const k of this.paths) {
        const [px, py] = k.split(',').map(Number);
        const plot = getPlotForTile(px, py);
        if (plot) this.unlockedPlots.add(plot.id);
      }
    }

    if (data.currentDayFinance) {
      this.currentDayFinance = { ...createEmptyFinanceRecord(this.day), ...data.currentDayFinance };
    } else {
      this.currentDayFinance = createEmptyFinanceRecord(this.day);
    }
    this.financeHistory = Array.isArray(data.financeHistory)
      ? data.financeHistory.slice(-10)
      : [];

    this.getEntrance();
    this.recomputeConnectivity();

    if (Array.isArray(data.staff)) {
      for (const s of data.staff) {
        if (s.role === 'janitor' || s.role === 'mechanic' || s.role === 'stocker') {
          const spot =
            this.reachablePathList.length > 0
              ? randomItem(this.reachablePathList)
              : ENTRANCE_POS;
          const spawned = this.spawnStaffInstance(s.role, s.name, spot, s.id);
          spawned.tasksCompleted = s.tasksCompleted ?? 0;
          if (typeof s.hiredOnDay === 'number' && Number.isFinite(s.hiredOnDay)) {
            spawned.hiredOnDay = s.hiredOnDay;
          }
        }
      }
    }

    // Restore or gracefully migrate Park XP & Park Level for older saves
    if (this.gameMode === 'sandbox') {
      this.parkLevel = MAX_PARK_LEVEL;
      this.parkXp = PARK_LEVELS[PARK_LEVELS.length - 1].minXp;
    } else if (typeof data.parkXp === 'number') {
      this.parkXp = Math.max(0, data.parkXp);
      this.parkLevel = getParkLevelDefForXp(this.parkXp).level;
    } else {
      let minRequiredLevel = 1;
      for (const b of this.buildings) {
        if (b.kind !== 'entrance') {
          minRequiredLevel = Math.max(minRequiredLevel, BUILDING_CATALOG[b.kind].unlockLevel);
        }
      }
      for (const s of this.staff) {
        minRequiredLevel = Math.max(minRequiredLevel, STAFF_CATALOG[s.role].unlockLevel);
      }
      const levelDef = PARK_LEVELS.find((l) => l.level === minRequiredLevel) ?? PARK_LEVELS[0];
      this.parkXp = Math.max(levelDef.minXp, this.totalEntered * 5);
      this.parkLevel = getParkLevelDefForXp(this.parkXp).level;
    }

    this.completedMissionIds = new Set(data.completedMissionIds ?? []);
    this.activeMissionIds =
      Array.isArray(data.activeMissionIds) && data.activeMissionIds.length > 0
        ? data.activeMissionIds
        : pickReplacementMissions(this.completedMissionIds, [], this.parkLevel, 3);

    // Contadores vitalícios: usa o salvo quando existe; em saves antigos,
    // deriva do estado atual (embarques/prédios evoluídos ainda de pé), que
    // é o melhor piso disponível — nunca abaixo do progresso visível.
    const savedCounter = (value: unknown): number =>
      typeof value === 'number' && Number.isFinite(value)
        ? Math.max(0, Math.floor(value))
        : 0;
    this.lifetimeRideUses = Math.max(
      savedCounter(data.lifetimeRideUses),
      this.buildings
        .filter((b) => b.kind !== 'entrance' && isRideKind(b.kind))
        .reduce((acc, b) => acc + (b.totalUses || 0), 0)
    );
    this.lifetimeUpgradedBuildings = Math.max(
      savedCounter(data.lifetimeUpgradedBuildings),
      this.buildings.filter((b) => b.kind !== 'entrance' && b.level >= 2).length
    );
    this.lifetimeMaxLevelBuildings = Math.max(
      savedCounter(data.lifetimeMaxLevelBuildings),
      this.buildings.filter((b) => b.kind !== 'entrance' && b.level >= 3).length
    );

    this.recomputeRating();

    const initialGuests = Math.min(24, 4 + this.getConnectedRideCount() * 4);
    for (let i = 0; i < initialGuests && this.reachablePathList.length > 0; i++) {
      const spot = this.reachablePathList[i % this.reachablePathList.length];
      this.spawnVisitor(true, spot);
    }

    return true;
  }

  private spawnStaffInstance(
    role: StaffRole,
    name: string,
    spawnPt: GridPoint,
    id?: string
  ): StaffMember {
    const member: StaffMember = {
      id: id || this.genId(`staff_${role}`),
      role,
      name,
      x: spawnPt.x + 0.5,
      y: spawnPt.y + 0.5,
      path: [],
      pathIndex: 0,
      state: 'PATROLLING',
      targetBuildingId: null,
      targetLitterKey: null,
      workTimer: 0,
      taskCheckTimer: Math.random() * 0.35,
      taskLabel:
        role === 'janitor'
          ? 'Patrulhando caminhos'
          : role === 'mechanic'
            ? 'Patrulhando atrações'
            : 'Verificando lojas',
      tasksCompleted: 0,
      walkPhase: Math.random() * Math.PI * 2,
    };
    this.staff.push(member);
    return member;
  }

  public hireStaff(role: StaffRole): boolean {
    const def = STAFF_CATALOG[role];
    if (this.parkLevel < def.unlockLevel) {
      sound.playError();
      return false;
    }
    if (this.money < def.hireCost) {
      sound.playError();
      return false;
    }
    // O custo de contratação já é lançado como despesa de equipe hoje; por
    // isso o funcionário novo não paga salário de novo na primeira virada
    // de dia (ver chargeDailyUpkeepAndResetDailyRevenue).
    this.money -= def.hireCost;
    this.currentDayFinance.staffWages += def.hireCost;
    const usedNames = new Set(this.staff.map((s) => s.name));
    const available = STAFF_NAMES.filter((n) => !usedNames.has(n));
    const name = available.length > 0 ? randomItem(available) : randomItem(STAFF_NAMES);
    const spawnPt = this.reachablePathList.length > 0 ? this.reachablePathList[0] : ENTRANCE_POS;
    const hired = this.spawnStaffInstance(role, name, spawnPt);
    hired.hiredOnDay = this.day;

    this.spawnBurst(spawnPt.x + 0.5, spawnPt.y + 0.5, def.uniformColor, 10);
    this.spawnFloatingText(
      spawnPt.x + 0.5,
      spawnPt.y + 0.5,
      `+${def.title} -R$ ${def.hireCost}`,
      '#2563EB',
      28
    );
    sound.playBuildStructure();
    return true;
  }

  public fireStaff(id: string): boolean {
    const idx = this.staff.findIndex((s) => s.id === id);
    if (idx === -1) return false;
    const removed = this.staff[idx];
    this.staff.splice(idx, 1);
    if (this.selection?.type === 'staff' && this.selection.id === id) {
      this.selection = null;
    }
    this.spawnBurst(removed.x, removed.y, '#94A3B8', 8);
    sound.playDemolish();
    return true;
  }

  public getDailyStaffWages(): number {
    let total = 0;
    for (const s of this.staff) {
      total += STAFF_CATALOG[s.role].dailyWage;
    }
    return total;
  }

  public upgradeService(key: ServiceUpgradeKey): boolean {
    const currentLvl = this.serviceUpgrades[key];
    if (currentLvl >= 3) return false;
    const def = SERVICE_UPGRADES_CATALOG[key];
    if (this.parkLevel < def.unlockLevel) {
      sound.playError();
      return false;
    }
    const cost = def.costs[currentLvl];
    if (this.money < cost) {
      sound.playError();
      return false;
    }

    this.money -= cost;
    this.currentDayFinance.constructionExpense += cost;
    this.serviceUpgrades = {
      ...this.serviceUpgrades,
      [key]: currentLvl + 1,
    };

    // Apply immediate benefits to existing shops if Logistics was upgraded
    if (key === 'logistics') {
      for (const b of this.buildings) {
        if (b.kind !== 'entrance' && isShopKind(b.kind)) {
          const newMax = getEffectiveMaxStock(b.kind, b.level, this.serviceUpgrades);
          const added = Math.max(0, newMax - b.maxStock);
          b.maxStock = newMax;
          b.stock = Math.min(newMax, b.stock + added);
        }
      }
    }

    this.spawnFloatingText(
      ENTRANCE_POS.x + 0.5,
      ENTRANCE_POS.y - 1,
      `${def.name} Nv.${currentLvl + 1}!`,
      '#2563EB',
      44
    );
    sound.playBuildStructure();
    this.recomputeRating();
    return true;
  }

  public buyResearch(key: ResearchKey): boolean {
    const def = RESEARCH_CATALOG[key];
    const currentLvl = this.research[key] ?? 0;
    if (currentLvl >= def.maxLevel) return false;
    const cost = def.costs[currentLvl];
    if (this.money < cost) {
      sound.playError();
      return false;
    }

    this.money -= cost;
    this.currentDayFinance.constructionExpense += cost;
    this.research = {
      ...this.research,
      [key]: currentLvl + 1,
    };

    this.spawnBurst(ENTRANCE_POS.x + 0.5, ENTRANCE_POS.y - 1, '#3B82F6', 16);
    this.spawnFloatingText(
      ENTRANCE_POS.x + 0.5,
      ENTRANCE_POS.y - 1,
      `${def.name} Nv.${currentLvl + 1}!`,
      '#2563EB',
      46
    );
    sound.playLevelUp();
    this.recomputeRating();
    this.saveToStorage();
    return true;
  }

  public activatePrestige(): boolean {
    if (this.gameMode !== 'career') return false;
    this.evaluateStarTiers();
    if (this.parkStars < 5) return false;

    this.prestigeCount += 1;
    this.setupStarterPark(this.activeSlot, 'career', true);
    this.spawnBurst(ENTRANCE_POS.x + 0.5, ENTRANCE_POS.y - 1, '#F59E0B', 28);
    this.spawnFloatingText(
      ENTRANCE_POS.x + 0.5,
      ENTRANCE_POS.y - 1,
      `Prestígio ${this.prestigeCount}★! +${this.prestigeCount * 15}% Receita & XP`,
      '#B45309',
      52
    );
    sound.playLevelUp();
    this.saveToStorage();
    return true;
  }

  private buildingDist(a: BuildingInstance, b: BuildingInstance): number {
    const ax = a.x + a.width * 0.5;
    const ay = a.y + a.height * 0.5;
    const bx = b.x + b.width * 0.5;
    const by = b.y + b.height * 0.5;
    return Math.hypot(ax - bx, ay - by);
  }

  public recomputeThematicZones(): void {
    this.zoneBoostedBuildingIds.clear();

    const connectedShops = this.buildings.filter((b) => b.connected && isShopKind(b.kind));
    const seats = this.buildings.filter(
      (b) => b.kind === 'bench' || b.kind === 'picnic_table' || b.kind === 'food_court_umbrella'
    );
    const bins = this.buildings.filter((b) => b.kind === 'trash_bin');

    // 1. Praça de Alimentação
    let foodCompleted = false;
    const foodIds = new Set<string>();
    let bestFoodShops = 0;
    let bestFoodSeat = false;
    let bestFoodBin = false;
    for (const anchor of connectedShops) {
      const nearShops = connectedShops.filter((s) => this.buildingDist(anchor, s) <= 5.5);
      const distinctKinds = new Set(nearShops.map((s) => s.kind)).size;
      const hasSeat = seats.some((s) => this.buildingDist(anchor, s) <= 5.5);
      const hasBin = bins.some((t) => this.buildingDist(anchor, t) <= 5.5);
      const score = Math.min(2, distinctKinds) + (hasSeat ? 1 : 0) + (hasBin ? 1 : 0);
      const bestScore = Math.min(2, bestFoodShops) + (bestFoodSeat ? 1 : 0) + (bestFoodBin ? 1 : 0);
      if (score > bestScore) {
        bestFoodShops = distinctKinds;
        bestFoodSeat = hasSeat;
        bestFoodBin = hasBin;
      }
      if (distinctKinds >= 2 && hasSeat && hasBin) {
        foodCompleted = true;
        for (const s of nearShops) {
          foodIds.add(s.id);
          this.zoneBoostedBuildingIds.set(
            s.id,
            Math.max(this.zoneBoostedBuildingIds.get(s.id) ?? 1, 1.2)
          );
        }
      }
    }

    // 2. Zona Radical
    const thrillKinds = new Set([
      'drop_tower',
      'roller_coaster',
      'viking_ship',
      'kamikaze',
      'mega_looping',
      'space_simulator',
      'water_splash',
    ]);
    const connectedThrill = this.buildings.filter(
      (b) => b.connected && thrillKinds.has(b.kind)
    );
    let thrillCompleted = false;
    const thrillIds = new Set<string>();
    let bestThrillCount = connectedThrill.length > 0 ? 1 : 0;
    for (const anchor of connectedThrill) {
      const near = connectedThrill.filter((r) => this.buildingDist(anchor, r) <= 6.5);
      if (near.length > bestThrillCount) bestThrillCount = near.length;
      if (near.length >= 3) {
        thrillCompleted = true;
        for (const r of near) {
          thrillIds.add(r.id);
          this.zoneBoostedBuildingIds.set(
            r.id,
            Math.max(this.zoneBoostedBuildingIds.get(r.id) ?? 1, 1.2)
          );
        }
      }
    }

    // 3. Alameda Jardim
    const centerpieces = this.buildings.filter(
      (b) => b.kind === 'fountain' || b.kind === 'statue'
    );
    const gardenAccents = this.buildings.filter(
      (b) =>
        b.kind === 'flower_bed' ||
        b.kind === 'park_tree' ||
        b.kind === 'hedge_fence' ||
        b.kind === 'lamp_post' ||
        b.kind === 'park_arch'
    );
    let gardenCompleted = false;
    const gardenIds = new Set<string>();
    let bestGardenAccents = 0;
    for (const anchor of centerpieces) {
      const near = gardenAccents.filter((g) => this.buildingDist(anchor, g) <= 5.5);
      if (near.length > bestGardenAccents) bestGardenAccents = near.length;
      if (near.length >= 4) {
        gardenCompleted = true;
        gardenIds.add(anchor.id);
        for (const g of near) gardenIds.add(g.id);
      }
    }

    // 4. Vila Família
    const familyKinds = new Set([
      'carousel',
      'teacups',
      'ferris_wheel',
      'mini_train',
      'bumper_cars',
      'wave_swinger',
      'rainbow_slide',
      'mirror_maze',
      'samba_disc',
      'panoramic_tower',
      'cinema_4d',
      'haunted_house',
    ]);
    const connectedFamily = this.buildings.filter(
      (b) => b.connected && familyKinds.has(b.kind)
    );
    let familyCompleted = false;
    const familyIds = new Set<string>();
    let bestFamilyCount = connectedFamily.length > 0 ? 1 : 0;
    for (const anchor of connectedFamily) {
      const near = connectedFamily.filter((r) => this.buildingDist(anchor, r) <= 6.5);
      if (near.length > bestFamilyCount) bestFamilyCount = near.length;
      if (near.length >= 3) {
        familyCompleted = true;
        for (const r of near) {
          familyIds.add(r.id);
          this.zoneBoostedBuildingIds.set(
            r.id,
            Math.max(this.zoneBoostedBuildingIds.get(r.id) ?? 1, 1.15)
          );
        }
      }
    }

    this.thematicZones = [
      {
        ...THEMATIC_ZONES_CATALOG.food_plaza,
        completed: foodCompleted,
        progressText: foodCompleted
          ? 'Ativa!'
          : `${Math.min(2, bestFoodShops)}/2 lojas · ${bestFoodSeat ? '1/1' : '0/1'} mesa/banco · ${bestFoodBin ? '1/1' : '0/1'} lixeira`,
        buildingIds: Array.from(foodIds),
      },
      {
        ...THEMATIC_ZONES_CATALOG.thrill_zone,
        completed: thrillCompleted,
        progressText: thrillCompleted
          ? 'Ativa!'
          : `${Math.min(3, bestThrillCount)}/3 atrações radicais próximas`,
        buildingIds: Array.from(thrillIds),
      },
      {
        ...THEMATIC_ZONES_CATALOG.garden_avenue,
        completed: gardenCompleted,
        progressText: gardenCompleted
          ? 'Ativa!'
          : `${centerpieces.length > 0 ? '1/1' : '0/1'} fonte/estátua · ${Math.min(4, bestGardenAccents)}/4 decorações`,
        buildingIds: Array.from(gardenIds),
      },
      {
        ...THEMATIC_ZONES_CATALOG.family_village,
        completed: familyCompleted,
        progressText: familyCompleted
          ? 'Ativa!'
          : `${Math.min(3, bestFamilyCount)}/3 atrações familiares próximas`,
        buildingIds: Array.from(familyIds),
      },
    ];
  }

  public evaluateStarTiers(): ParkStarTierStatus[] {
    const connectedRides = this.getConnectedRideCount();
    const connectedShops = this.buildings.filter((b) => b.connected && isShopKind(b.kind)).length;
    const completedZones = this.thematicZones.filter((z) => z.completed).length;
    const boughtPlots = Math.max(0, this.unlockedPlots.size - 2);
    const rating = this.cachedRating;

    const defs: Array<{
      stars: number;
      title: string;
      criteria: ParkStarCriteria[];
    }> = [
      {
        stars: 1,
        title: 'Parque Emergente',
        criteria: [
          {
            label: '3 atrações conectadas',
            met: connectedRides >= 3,
            currentText: `${connectedRides}/3`,
          },
          {
            label: 'Nota do parque ≥ 65',
            met: rating >= 65,
            currentText: `${rating}/65`,
          },
          {
            label: '60 visitantes totais',
            met: this.totalEntered >= 60,
            currentText: `${this.totalEntered}/60`,
          },
        ],
      },
      {
        stars: 2,
        title: 'Ponto Turístico',
        criteria: [
          {
            label: '6 atrações conectadas',
            met: connectedRides >= 6,
            currentText: `${connectedRides}/6`,
          },
          {
            label: '3 lojas conectadas',
            met: connectedShops >= 3,
            currentText: `${connectedShops}/3`,
          },
          {
            label: 'Paisagismo ≥ 55',
            met: this.totalSceneryScore >= 55,
            currentText: `${this.totalSceneryScore}/55`,
          },
          {
            label: 'Nota ≥ 74',
            met: rating >= 74,
            currentText: `${rating}/74`,
          },
        ],
      },
      {
        stars: 3,
        title: 'Grande Parque',
        criteria: [
          {
            label: '10 atrações conectadas',
            met: connectedRides >= 10,
            currentText: `${connectedRides}/10`,
          },
          {
            label: '2 novos terrenos comprados',
            met: boughtPlots >= 2,
            currentText: `${boughtPlots}/2`,
          },
          {
            label: '200 visitantes totais',
            met: this.totalEntered >= 200,
            currentText: `${this.totalEntered}/200`,
          },
          {
            label: 'Nota ≥ 80',
            met: rating >= 80,
            currentText: `${rating}/80`,
          },
        ],
      },
      {
        stars: 4,
        title: 'Referência Nacional',
        criteria: [
          {
            label: '14 atrações conectadas',
            met: connectedRides >= 14,
            currentText: `${connectedRides}/14`,
          },
          {
            label: '1 Zona Temática ativa',
            met: completedZones >= 1,
            currentText: `${completedZones}/1`,
          },
          {
            label: '500 visitantes totais',
            met: this.totalEntered >= 500,
            currentText: `${this.totalEntered}/500`,
          },
          {
            label: 'Nota ≥ 86',
            met: rating >= 86,
            currentText: `${rating}/86`,
          },
        ],
      },
      {
        stars: 5,
        title: 'Parque Lendário',
        criteria: [
          {
            label: '18 atrações conectadas',
            met: connectedRides >= 18,
            currentText: `${connectedRides}/18`,
          },
          {
            label: '3 Zonas Temáticas ativas',
            met: completedZones >= 3,
            currentText: `${completedZones}/3`,
          },
          {
            label: 'Nível 8+ e Nota ≥ 90',
            met: this.parkLevel >= 8 && rating >= 90,
            currentText: `Nv.${this.parkLevel} · ${rating}`,
          },
          {
            label: '1.000 visitantes totais',
            met: this.totalEntered >= 1000,
            currentText: `${this.totalEntered}/1000`,
          },
        ],
      },
    ];

    let earned = 0;
    const tiers: ParkStarTierStatus[] = defs.map((d) => {
      const allMet = d.criteria.every((c) => c.met);
      if (allMet && earned === d.stars - 1) {
        earned = d.stars;
      }
      return {
        stars: d.stars,
        title: d.title,
        unlocked: this.parkStars >= d.stars || (allMet && earned >= d.stars),
        criteria: d.criteria,
      };
    });

    if (earned > this.parkStars) {
      this.parkStars = earned;
    }
    return tiers;
  }

  public upgradeBuilding(id: string): boolean {
    const b = this.buildings.find((item) => item.id === id);
    if (!b || b.kind === 'entrance' || b.level >= 3) return false;

    const cost = getBuildingUpgradeCost(b.kind, b.level);
    if (cost === null) return false;
    if (this.money < cost) {
      sound.playError();
      this.spawnFloatingText(
        b.x + b.width * 0.5,
        b.y + b.height * 0.5,
        'Sem dinheiro!',
        '#DC2626',
        36
      );
      return false;
    }

    this.money -= cost;
    this.currentDayFinance.constructionExpense += cost;
    b.level = (b.level + 1) as 2 | 3;
    // Contadores vitalícios das missões de upgrade (demolir não apaga).
    if (b.level === 2) this.lifetimeUpgradedBuildings += 1;
    if (b.level === 3) this.lifetimeMaxLevelBuildings += 1;

    if (isRideKind(b.kind)) {
      b.condition = 100;
      b.broken = false;
      b.quality = getEffectiveBaseQuality(b.kind, b.level);
    } else if (isShopKind(b.kind)) {
      b.maxStock = getEffectiveMaxStock(b.kind, b.level, this.serviceUpgrades);
      b.stock = b.maxStock;
    }

    const cx = b.x + b.width * 0.5;
    const cy = b.y + b.height * 0.5;
    this.spawnBurst(cx, cy, '#F2A922', 16);
    this.spawnFloatingText(cx, cy, `Nível ${b.level}! -R$ ${cost}`, '#D97706', 40);
    sound.playBuildStructure();
    this.recomputeRating();
    return true;
  }

  public getBuildingAt(
    gx: number,
    gy: number,
    ignoreBuildingId?: string
  ): BuildingInstance | null {
    for (const b of this.buildings) {
      if (ignoreBuildingId && b.id === ignoreBuildingId) continue;
      if (gx >= b.x && gx < b.x + b.width && gy >= b.y && gy < b.y + b.height) {
        return b;
      }
    }
    return null;
  }

  public isTileOccupied(
    gx: number,
    gy: number,
    ignoreBuildingId?: string,
    allowOnPath = false
  ): boolean {
    if (!allowOnPath && this.paths.has(tileKey(gx, gy))) return true;
    if (this.getBuildingAt(gx, gy, ignoreBuildingId)) return true;
    return false;
  }

  private getRotatedSize(kind: BuildableKind, rotation: BuildingRotation): { width: number; height: number } {
    const def = BUILDING_CATALOG[kind];
    if (rotation % 2 === 1) {
      return { width: def.height, height: def.width };
    }
    return { width: def.width, height: def.height };
  }

  public checkPlacement(
    tool: ToolId,
    gx: number,
    gy: number,
    pathStyle: PathStyle = 'stone',
    rotation: BuildingRotation = 0
  ): PlacementCheck {
    if (tool === 'select' || tool === 'demolish' || tool === 'move') {
      return { valid: true, cost: 0, width: 1, height: 1 };
    }

    if (tool === 'path') {
      if (!isInBounds(gx, gy)) {
        return { valid: false, reason: 'Fora do terreno', cost: PATH_COST, width: 1, height: 1 };
      }
      if (!this.isTileUnlocked(gx, gy)) {
        return { valid: false, reason: 'Lote bloqueado', cost: PATH_COST, width: 1, height: 1 };
      }
      const k = tileKey(gx, gy);
      if (this.paths.has(k)) {
        // Allow repainting an existing path with a different style for free!
        if ((this.pathStyles.get(k) ?? 'stone') !== pathStyle) {
          return { valid: true, cost: 0, width: 1, height: 1 };
        }
        return { valid: false, reason: 'Já existe caminho', cost: PATH_COST, width: 1, height: 1 };
      }
      const existingBuilding = this.getBuildingAt(gx, gy);
      if (existingBuilding && !canPlaceOnPath(existingBuilding.kind)) {
        return { valid: false, reason: 'Espaço ocupado', cost: PATH_COST, width: 1, height: 1 };
      }
      if (this.money < PATH_COST) {
        return { valid: false, reason: 'Dinheiro insuficiente', cost: PATH_COST, width: 1, height: 1 };
      }
      return { valid: true, cost: PATH_COST, width: 1, height: 1 };
    }

    const def = BUILDING_CATALOG[tool];
    const { width: w, height: h } = this.getRotatedSize(tool, rotation);
    if (this.gameMode !== 'sandbox' && def.unlockLevel > this.parkLevel) {
      return {
        valid: false,
        reason: `Desbloqueia no Nível ${def.unlockLevel}`,
        cost: def.cost,
        width: w,
        height: h,
      };
    }

    const allowOnPath = canPlaceOnPath(tool);

    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        const tx = gx + dx;
        const ty = gy + dy;
        if (!isInBounds(tx, ty)) {
          return {
            valid: false,
            reason: 'Fora do terreno',
            cost: def.cost,
            width: w,
            height: h,
          };
        }
        if (!this.isTileUnlocked(tx, ty)) {
          return {
            valid: false,
            reason: 'Lote bloqueado',
            cost: def.cost,
            width: w,
            height: h,
          };
        }
        if (this.isTileOccupied(tx, ty, undefined, allowOnPath)) {
          return {
            valid: false,
            reason: 'Espaço ocupado',
            cost: def.cost,
            width: w,
            height: h,
          };
        }
      }
    }

    if (this.money < def.cost) {
      return {
        valid: false,
        reason: 'Dinheiro insuficiente',
        cost: def.cost,
        width: w,
        height: h,
      };
    }

    return {
      valid: true,
      cost: def.cost,
      width: w,
      height: h,
    };
  }

  public checkMovePlacement(
    buildingId: string,
    gx: number,
    gy: number,
    rotation?: BuildingRotation
  ): PlacementCheck {
    const b = this.buildings.find((item) => item.id === buildingId);
    if (!b || b.kind === 'entrance') {
      return { valid: false, reason: 'Não pode mover', cost: 0, width: 1, height: 1 };
    }

    const effRot = rotation ?? b.rotation ?? 0;
    const { width: w, height: h } = this.getRotatedSize(b.kind, effRot);

    const allowOnPath = canPlaceOnPath(b.kind);

    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        const tx = gx + dx;
        const ty = gy + dy;
        if (!isInBounds(tx, ty)) {
          return {
            valid: false,
            reason: 'Fora do terreno',
            cost: 0,
            width: w,
            height: h,
          };
        }
        if (!this.isTileUnlocked(tx, ty)) {
          return {
            valid: false,
            reason: 'Lote bloqueado',
            cost: 0,
            width: w,
            height: h,
          };
        }
        if (this.isTileOccupied(tx, ty, b.id, allowOnPath)) {
          return {
            valid: false,
            reason: 'Espaço ocupado',
            cost: 0,
            width: w,
            height: h,
          };
        }
      }
    }

    return {
      valid: true,
      cost: 0,
      width: w,
      height: h,
    };
  }

  public rotateBuildingById(buildingId: string): boolean {
    const b = this.buildings.find((item) => item.id === buildingId);
    if (!b || b.kind === 'entrance') return false;
    const nextRot = ((b.rotation + 1) % 4) as BuildingRotation;
    const check = this.checkMovePlacement(b.id, b.x, b.y, nextRot);
    if (!check.valid) {
      sound.playError();
      this.spawnFloatingText(
        b.x + b.width * 0.5,
        b.y + b.height * 0.5,
        check.reason ?? 'Sem espaço para girar',
        '#DC2626',
        32
      );
      return false;
    }
    b.rotation = nextRot;
    b.width = check.width;
    b.height = check.height;
    this.removeTreesInRect(b.x, b.y, b.width, b.height);
    this.recomputeConnectivity();
    this.cleanupStrandedVisitors();
    sound.playClick();
    return true;
  }

  /**
   * Reset único de ocupantes ao mover/demolir um prédio (antes os dois
   * caminhos divergiam: demolir não zerava queueWaitTime, mover não
   * zerava workTimer/taskLabel do staff etc.).
   */
  private releaseBuildingOccupants(b: BuildingInstance): void {
    for (const v of this.visitors) {
      if (
        v.usingBuildingId === b.id ||
        v.queuingBuildingId === b.id ||
        v.targetBuildingId === b.id
      ) {
        v.usingBuildingId = null;
        v.queuingBuildingId = null;
        v.targetBuildingId = null;
        v.queueWaitTime = 0;
        v.useTimer = 0;
        v.state = 'WALKING';
        v.path = [];
        v.pathIndex = 0;
        v.goalRetryTimer = Math.max(v.goalRetryTimer, 0.25);
      }
    }

    for (const s of this.staff) {
      if (s.targetBuildingId === b.id) {
        s.targetBuildingId = null;
        s.state = 'PATROLLING';
        s.path = [];
        s.pathIndex = 0;
        s.workTimer = 0;
        s.taskCheckTimer = Math.max(s.taskCheckTimer, 0.35);
        s.taskLabel =
          s.role === 'janitor'
            ? 'Patrulhando caminhos'
            : s.role === 'mechanic'
              ? 'Patrulhando atrações'
              : 'Verificando lojas';
      }
    }

    b.currentRiders = [];
    b.queue = [];
    b.cycleTimer = 0;
  }

  public moveBuilding(
    buildingId: string,
    gx: number,
    gy: number,
    rotation?: BuildingRotation
  ): boolean {
    const b = this.buildings.find((item) => item.id === buildingId);
    if (!b || b.kind === 'entrance') return false;

    const effRot = rotation ?? b.rotation ?? 0;
    const check = this.checkMovePlacement(buildingId, gx, gy, effRot);
    if (!check.valid) return false;

    if (b.x === gx && b.y === gy) {
      b.rotation = effRot;
      b.width = check.width;
      b.height = check.height;
      this.selection = null;
      // Girar no lugar muda os tiles de acesso: revalida conexão/rotas.
      this.recomputeConnectivity();
      this.cleanupStrandedVisitors();
      sound.playClick();
      return true;
    }

    this.releaseBuildingOccupants(b);

    this.removeTreesInRect(gx, gy, check.width, check.height);
    b.x = gx;
    b.y = gy;
    b.width = check.width;
    b.height = check.height;
    if (rotation !== undefined) {
      b.rotation = rotation;
    }
    b.builtAt = this.simTime;

    this.selection = null;
    this.recomputeConnectivity();
    this.cleanupStrandedVisitors();
    this.recomputeRating();

    const def = BUILDING_CATALOG[b.kind];
    const cx = gx + b.width / 2;
    const cy = gy + b.height / 2;
    this.spawnBurst(cx, cy, def.accentColor, 14);
    this.spawnFloatingText(cx, cy, 'Movido!', '#2563EB', 30);
    sound.playBuildStructure();
    return true;
  }

  private removeTreesInRect(x: number, y: number, w: number, h: number): void {
    this.trees = this.trees.filter((t) => {
      const hit = t.x >= x && t.x < x + w && t.y >= y && t.y < y + h;
      if (hit) {
        this.spawnBurst(t.x + 0.5, t.y + 0.5, '#58A83B', 6);
      }
      return !hit;
    });
  }

  public placeWithTool(
    tool: ToolId,
    gx: number,
    gy: number,
    rotation: BuildingRotation = 0,
    pathStyle: PathStyle = 'stone'
  ): boolean {
    const check = this.checkPlacement(tool, gx, gy, pathStyle, rotation);
    if (!check.valid) return false;

    if (tool === 'path') {
      const k = tileKey(gx, gy);
      const isRepaint = this.paths.has(k);
      if (!isRepaint) {
        this.money -= PATH_COST;
        this.currentDayFinance.constructionExpense += PATH_COST;
        this.paths.add(k);
        this.removeTreesInRect(gx, gy, 1, 1);
      }
      this.pathStyles.set(k, pathStyle);
      this.recomputeConnectivity();
      this.spawnBurst(gx + 0.5, gy + 0.5, '#E6DEC8', 5);
      sound.playPlacePath();
      return true;
    }

    if (tool !== 'select' && tool !== 'demolish' && tool !== 'move') {
      const def = BUILDING_CATALOG[tool];
      this.money -= def.cost;
      this.currentDayFinance.constructionExpense += def.cost;
      this.removeTreesInRect(gx, gy, check.width, check.height);

      const building = this.createBuildingInstance(tool, gx, gy, this.simTime, {
        rotation,
        width: check.width,
        height: check.height,
      });
      this.buildings.push(building);
      this.recomputeConnectivity();
      this.recomputeRating();

      const cx = gx + check.width / 2;
      const cy = gy + check.height / 2;
      this.spawnBurst(cx, cy, def.accentColor, 14);
      this.spawnFloatingText(cx, cy, `-R$ ${def.cost}`, '#DC2626', 28);
      sound.playBuildStructure();
      return true;
    }

    return false;
  }

  public demolishAt(gx: number, gy: number): boolean {
    if (!isInBounds(gx, gy)) return false;

    const building = this.getBuildingAt(gx, gy);
    if (building) {
      if (building.kind === 'entrance') {
        sound.playError();
        return false;
      }
      return this.demolishBuildingById(building.id);
    }

    const k = tileKey(gx, gy);
    if (this.paths.has(k)) {
      this.paths.delete(k);
      this.pathStyles.delete(k);
      this.litter.delete(k);
      const refund = Math.round(PATH_COST * 0.5);
      this.money += refund;
      // Reembolso com lançamento: abate a despesa de construção do dia
      // (pode ficar negativa se a obra foi em dia anterior — o líquido do
      // painel continua batendo com o caixa).
      this.currentDayFinance.constructionExpense -= refund;
      this.recomputeConnectivity();
      this.cleanupStrandedVisitors();
      this.spawnBurst(gx + 0.5, gy + 0.5, '#D2C6AC', 7);
      this.spawnFloatingText(gx + 0.5, gy + 0.5, `+R$ ${refund}`, '#16A34A', 18);
      sound.playDemolish();
      return true;
    }

    return false;
  }

  /** Tile onde um ator pode estar: caminho alcançável ou o tile da entrada. */
  private isValidActorTile(gx: number, gy: number): boolean {
    const k = tileKey(gx, gy);
    return k === tileKey(ENTRANCE_POS.x, ENTRANCE_POS.y) || this.reachablePaths.has(k);
  }

  private routeVisitorToExit(v: Visitor): boolean {
    const currTile: GridPoint = {
      x: clamp(Math.floor(v.x), -12, GRID_SIZE + 11),
      y: clamp(Math.floor(v.y), -12, GRID_SIZE - 1),
    };
    const exitPath = this.pathCache.findPath(
      currTile,
      'entrance_exit',
      this.entranceTargetKeys,
      this.paths,
      ENTRANCE_POS
    );
    if (exitPath && exitPath.length > 0) {
      v.state = 'LEAVING';
      v.targetBuildingId = null;
      v.path = exitPath;
      v.pathIndex = 0;
      return true;
    }
    return false;
  }

  /**
   * Invalida/re-roteia rotas após mudança de conectividade (demolir/mover
   * caminho ou prédio, girar, construir). Ninguém é removido: visitante que
   * pagou é re-roteado ao alvo, redecide objetivo, é mandado para a saída
   * ou espera no lugar (com timer, sem redecisão por frame) até haver
   * caminho de novo. O tile da entrada é válido (spawn recém-chegado).
   * `removedKeys`, quando informado, limita a checagem cara de waypoints
   * aos atores atingidos; sem ele, faz a checagem completa.
   */
  private rerouteInvalidRoutes(removedKeys?: Set<string>): void {
    const entranceK = tileKey(ENTRANCE_POS.x, ENTRANCE_POS.y);

    for (const v of this.visitors) {
      if (v.state === 'USING_BUILDING' || v.state === 'QUEUING') continue;
      const currK = tileKey(Math.floor(v.x), Math.floor(v.y));
      const onValidTile = this.isValidActorTile(Math.floor(v.x), Math.floor(v.y));
      const target = v.targetBuildingId
        ? this.buildings.find((b) => b.id === v.targetBuildingId)
        : undefined;
      const targetInvalid = Boolean(v.targetBuildingId && (!target || !target.connected));
      const remainingInvalid =
        v.path.length > v.pathIndex &&
        !isRemainingPathValid(v.path, v.pathIndex, this.reachablePaths, ENTRANCE_POS);
      const removedHit =
        removedKeys !== undefined &&
        (removedKeys.has(currK) ||
          v.path.slice(v.pathIndex).some((pt) => removedKeys.has(tileKey(pt.x, pt.y))));
      const needsReroute =
        removedKeys === undefined
          ? remainingInvalid ||
            targetInvalid ||
            !onValidTile ||
            (v.state === 'LEAVING' && v.path.length === 0 && currK !== entranceK)
          : removedHit || targetInvalid;
      if (!needsReroute) continue;

      if (v.state === 'LEAVING') {
        if (this.routeVisitorToExit(v)) continue;
        v.path = [];
        v.pathIndex = 0;
        v.goalRetryTimer = Math.max(v.goalRetryTimer, 1.5);
        v.thought = 'Estou sem caminho para a saída...';
        continue;
      }

      // Alvo ainda conectado: tenta rota nova até ele.
      if (target && target.connected) {
        const access = this.buildingAccessMap.get(target.id);
        const currTile: GridPoint = {
          x: clamp(Math.floor(v.x), -12, GRID_SIZE + 11),
          y: clamp(Math.floor(v.y), -12, GRID_SIZE - 1),
        };
        const path = access
          ? this.pathCache.findPath(
              currTile,
              `bld_${target.id}`,
              access.keys,
              this.paths,
              ENTRANCE_POS
            )
          : null;
        if (path && path.length > 0) {
          v.path = path;
          v.pathIndex = 0;
          continue;
        }
      }

      // Redecide objetivo (outro prédio, passeio ou saída).
      v.targetBuildingId = null;
      v.path = [];
      v.pathIndex = 0;
      this.chooseNextGoal(v);
      if (v.path.length > 0) continue;

      // Sem objetivo alcançável: manda para a saída se houver rota.
      if (this.routeVisitorToExit(v)) {
        v.thought = 'O caminho mudou, vou sair do parque.';
        continue;
      }

      // Isolado (ex.: demoliram todos os caminhos): espera no lugar com
      // backoff. Quando um caminho voltar, o retry do step redecide.
      v.path = [];
      v.pathIndex = 0;
      v.goalRetryTimer = Math.max(v.goalRetryTimer, 1.5);
      v.thought = 'Estou sem caminho... esperando o parque se reconectar.';
    }

    for (const s of this.staff) {
      const currK = tileKey(Math.floor(s.x), Math.floor(s.y));
      const onValidTile = this.isValidActorTile(Math.floor(s.x), Math.floor(s.y));
      const target = s.targetBuildingId
        ? this.buildings.find((b) => b.id === s.targetBuildingId)
        : undefined;
      const targetInvalid = Boolean(
        (s.targetBuildingId && (!target || !target.connected)) ||
          (s.targetLitterKey && !this.litter.has(s.targetLitterKey))
      );
      const remainingInvalid =
        s.path.length > s.pathIndex &&
        !isRemainingPathValid(s.path, s.pathIndex, this.reachablePaths, ENTRANCE_POS);
      const removedHit =
        removedKeys !== undefined &&
        (removedKeys.has(currK) ||
          s.path.slice(s.pathIndex).some((pt) => removedKeys.has(tileKey(pt.x, pt.y))));
      const needsReroute =
        removedKeys === undefined
          ? remainingInvalid || targetInvalid
          : removedHit || targetInvalid;
      if (!needsReroute) continue;
      // Trabalhando em alvo ainda válido: termina o serviço (a cobrança só
      // acontece na conclusão, com revalidação em staff.ts).
      if (s.state === 'WORKING' && !targetInvalid) continue;

      const currTile: GridPoint = {
        x: clamp(Math.floor(s.x), -12, GRID_SIZE + 11),
        y: clamp(Math.floor(s.y), -12, GRID_SIZE - 1),
      };
      let rerouted = false;
      if (target && target.connected) {
        const access = this.buildingAccessMap.get(target.id);
        const path = access
          ? this.pathCache.findPath(
              currTile,
              `bld_${target.id}`,
              access.keys,
              this.paths,
              ENTRANCE_POS
            )
          : null;
        if (path && path.length > 0) {
          s.path = path;
          s.pathIndex = 0;
          s.state = 'MOVING_TO_TASK';
          rerouted = true;
        }
      } else if (s.targetLitterKey && this.litter.has(s.targetLitterKey)) {
        const path = this.pathCache.findPath(
          currTile,
          `tile_${s.targetLitterKey}`,
          new Set([s.targetLitterKey]),
          this.paths,
          ENTRANCE_POS
        );
        if (path && path.length > 0) {
          s.path = path;
          s.pathIndex = 0;
          s.state = 'MOVING_TO_TASK';
          rerouted = true;
        }
      }
      if (rerouted) continue;

      // Sem rota ao alvo: cancela a tarefa e volta à patrulha com backoff
      // (updateAllStaff reatribui quando houver caminho, sem BFS por frame).
      s.targetBuildingId = null;
      s.targetLitterKey = null;
      s.state = 'PATROLLING';
      s.path = [];
      s.pathIndex = 0;
      s.workTimer = 0;
      s.taskCheckTimer = Math.max(s.taskCheckTimer, 0.75);
      s.taskLabel = onValidTile
        ? s.role === 'janitor'
          ? 'Patrulhando caminhos'
          : s.role === 'mechanic'
            ? 'Patrulhando atrações'
            : 'Verificando lojas'
        : 'Sem caminho no momento';
    }
  }

  /**
   * Nome mantido para os chamadores existentes; não remove mais ninguém —
   * apenas re-roteia quem ficou com rota inválida (ver rerouteInvalidRoutes).
   */
  private cleanupStrandedVisitors(): void {
    this.rerouteInvalidRoutes();
  }

  public demolishBuildingById(id: string): boolean {
    const idx = this.buildings.findIndex((b) => b.id === id);
    if (idx === -1) return false;
    const b = this.buildings[idx];
    if (b.kind === 'entrance') return false;

    this.releaseBuildingOccupants(b);

    const def = BUILDING_CATALOG[b.kind];
    const refund = Math.round(def.cost * 0.5);
    this.money += refund;
    this.currentDayFinance.constructionExpense -= refund;
    this.buildings.splice(idx, 1);

    if (this.selection?.type === 'building' && this.selection.id === b.id) {
      this.selection = null;
    }

    this.recomputeConnectivity();
    this.cleanupStrandedVisitors();
    this.recomputeRating();
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    this.spawnBurst(cx, cy, '#B0A490', 14);
    this.spawnFloatingText(cx, cy, `+R$ ${refund}`, '#16A34A', 26);
    sound.playDemolish();
    return true;
  }

  public repairBuilding(id: string): boolean {
    const b = this.buildings.find((item) => item.id === id);
    if (!b || b.kind === 'entrance' || !isRideKind(b.kind)) return false;
    if (!b.broken && b.condition >= 95) return false;

    const cost = getRepairCostForCondition(b.kind, b.condition, this.serviceUpgrades, false);
    if (this.money < cost) {
      sound.playError();
      this.spawnFloatingText(
        b.x + b.width * 0.5,
        b.y + b.height * 0.5,
        'Sem dinheiro!',
        '#DC2626',
        36
      );
      return false;
    }

    this.money -= cost;
    this.currentDayFinance.repairAndRestockExpense += cost;
    b.condition = 100;
    b.broken = false;
    b.quality = getEffectiveBaseQuality(b.kind, b.level);
    const cx = b.x + b.width * 0.5;
    const cy = b.y + b.height * 0.5;
    this.spawnBurst(cx, cy, '#F2A922', 14);
    this.spawnFloatingText(cx, cy, `Reparado -R$ ${cost}`, '#2563EB', 38);
    sound.playBuildStructure();
    this.recomputeRating();
    return true;
  }

  public restockBuilding(id: string): boolean {
    const b = this.buildings.find((item) => item.id === id);
    if (!b || b.kind === 'entrance' || !isShopKind(b.kind)) return false;
    if (b.stock >= b.maxStock) return false;

    const cost = getRestockCostForStock(b.kind, b.stock, b.maxStock, this.serviceUpgrades);
    if (this.money < cost) {
      sound.playError();
      this.spawnFloatingText(b.x + 0.5, b.y + 0.5, 'Sem dinheiro!', '#DC2626', 30);
      return false;
    }

    this.money -= cost;
    this.currentDayFinance.repairAndRestockExpense += cost;
    b.stock = b.maxStock;
    this.spawnBurst(b.x + 0.5, b.y + 0.5, '#22A06B', 10);
    this.spawnFloatingText(b.x + 0.5, b.y + 0.5, `Estoque -R$ ${cost}`, '#2563EB', 32);
    sound.playBuildStructure();
    this.recomputeRating();
    return true;
  }

  public cleanLitterAt(gx: number, gy: number): boolean {
    const k = tileKey(gx, gy);
    if (!this.litter.has(k)) return false;
    this.litter.delete(k);
    this.spawnBurst(gx + 0.5, gy + 0.5, '#38BDF8', 8);
    this.spawnFloatingText(gx + 0.5, gy + 0.5, 'Limpo!', '#16A34A', 20);
    sound.playPlacePath();
    this.recomputeRating();
    return true;
  }

  public setBuildingPrice(id: string, newPrice: number): void {
    const b = this.buildings.find((item) => item.id === id);
    if (!b) return;
    if (b.kind === 'entrance') {
      b.price = clamp(Math.round(newPrice), ENTRANCE_PRICE_MIN, ENTRANCE_PRICE_MAX);
    } else {
      const def = BUILDING_CATALOG[b.kind];
      b.price = clamp(Math.round(newPrice), def.minPrice, def.maxPrice);
    }
    this.recomputeRating();
  }

  public setCategoryKindPrice(kind: BuildableKind, newPrice: number): void {
    const def = BUILDING_CATALOG[kind];
    const clamped = clamp(Math.round(newPrice), def.minPrice, def.maxPrice);
    for (const b of this.buildings) {
      if (b.kind === kind) {
        b.price = clamped;
      }
    }
    this.recomputeRating();
  }

  public applyFairPricesAll(): void {
    const entrance = this.getEntrance();
    entrance.price = clamp(this.getFairEntrancePrice(), ENTRANCE_PRICE_MIN, ENTRANCE_PRICE_MAX);
    for (const b of this.buildings) {
      if (b.kind === 'entrance') continue;
      if (!isRideKind(b.kind) && !isShopKind(b.kind)) continue;
      b.price = getEffectiveFairPrice(b.kind, b.level);
    }
    this.recomputeRating();
  }

  public recomputeConnectivity(): void {
    const prevReachable = this.reachablePaths;
    this.pathCache.clear();
    this.buildingAccessMap.clear();
    this.reachablePaths = computeReachablePaths(ENTRANCE_POS, this.paths);

    const entranceK = tileKey(ENTRANCE_POS.x, ENTRANCE_POS.y);
    this.reachablePathList = [];
    this.reachablePaths.forEach((k) => {
      if (k !== entranceK) {
        const [x, y] = k.split(',').map(Number);
        this.reachablePathList.push({ x, y });
      }
    });

    this.binCoveredPaths.clear();
    const bins = this.buildings.filter((b) => b.kind === 'trash_bin');
    const radius = BUILDING_CATALOG.trash_bin.coverageRadius ?? 3.5;
    const radiusSq = radius * radius;
    for (const bin of bins) {
      const bx = bin.x + 0.5;
      const by = bin.y + 0.5;
      for (const pt of this.reachablePathList) {
        const dx = pt.x + 0.5 - bx;
        const dy = pt.y + 0.5 - by;
        if (dx * dx + dy * dy <= radiusSq) {
          this.binCoveredPaths.add(tileKey(pt.x, pt.y));
        }
      }
    }

    // Scenery beauty aura on nearby paths + benches + evening lamps + overall scenery score
    this.sceneryCoveredPaths.clear();
    this.benchCoveredPaths.clear();
    this.lampCoveredPaths.clear();
    let scenerySum = 0;
    for (const b of this.buildings) {
      if (b.kind !== 'entrance' && isSceneryKind(b.kind)) {
        const def = BUILDING_CATALOG[b.kind];
        const r = def.coverageRadius ?? 2.8;
        const rSq = r * r;
        const val = def.beautyValue ?? 8;
        const bx = b.x + b.width * 0.5;
        const by = b.y + b.height * 0.5;
        let touchedPath = false;
        for (const pt of this.reachablePathList) {
          const dx = pt.x + 0.5 - bx;
          const dy = pt.y + 0.5 - by;
          if (dx * dx + dy * dy <= rSq) {
            touchedPath = true;
            const pk = tileKey(pt.x, pt.y);
            this.sceneryCoveredPaths.set(
              pk,
              Math.min(45, (this.sceneryCoveredPaths.get(pk) ?? 0) + val)
            );
            if (
            b.kind === 'bench' ||
            b.kind === 'picnic_table' ||
            b.kind === 'food_court_umbrella'
          ) {
            this.benchCoveredPaths.add(pk);
          }
            if (b.kind === 'lamp_post' || b.kind === 'park_arch') this.lampCoveredPaths.add(pk);
          }
        }
        b.connected = touchedPath;
        scenerySum += touchedPath ? val : val * 0.35;
      }
    }
    this.totalSceneryScore = clamp(Math.round(scenerySum), 0, 100);

    for (const b of this.buildings) {
      if (b.kind === 'entrance') {
        b.connected = true;
        continue;
      }
      if (b.kind === 'trash_bin') {
        const bx = b.x + 0.5;
        const by = b.y + 0.5;
        b.connected = this.reachablePathList.some(
          (pt) => (pt.x + 0.5 - bx) ** 2 + (pt.y + 0.5 - by) ** 2 <= radiusSq
        );
        continue;
      }
      if (isSceneryKind(b.kind)) {
        continue;
      }
      const access = getBuildingAccessTiles(b, this.paths).filter((pt) =>
        this.reachablePaths.has(tileKey(pt.x, pt.y))
      );
      b.connected = access.length > 0;
      if (access.length > 0) {
        this.buildingAccessMap.set(b.id, {
          tiles: access,
          keys: new Set(access.map((pt) => tileKey(pt.x, pt.y))),
        });
      }
    }

    this.recomputeThematicZones();
    if (this.thematicZones.some((z) => z.id === 'garden_avenue' && z.completed)) {
      this.totalSceneryScore = clamp(this.totalSceneryScore + 15, 0, 100);
    }

    // Rotas em andamento que passavam por tiles que deixaram de ser
    // alcançáveis (ou cujo alvo desconectou) são invalidadas/re-roteadas
    // aqui, em qualquer mudança de conectividade — não só na demolição.
    const removedKeys = new Set<string>();
    prevReachable.forEach((k) => {
      if (!this.reachablePaths.has(k)) removedKeys.add(k);
    });
    this.rerouteInvalidRoutes(removedKeys);
  }

  public getConnectedRideCount(): number {
    return this.buildings.filter((b) => b.connected && isRideKind(b.kind)).length;
  }

  public getTotalLitterCount(): number {
    let total = 0;
    this.litter.forEach((c) => {
      total += c;
    });
    return total;
  }

  public getTargetVisitorCap(): number {
    let cap = 7;
    const rideTypes = new Set<BuildingKind>();
    for (const b of this.buildings) {
      if (!b.connected || b.kind === 'entrance' || b.broken) continue;
      const lvlBonus = (b.level - 1) * 3;
      if (isRideKind(b.kind)) {
        const def = BUILDING_CATALOG[b.kind];
        cap += Math.round(def.excitement * 0.24) + lvlBonus;
        rideTypes.add(b.kind);
      } else if (isShopKind(b.kind) || b.kind === 'restroom') {
        cap += 3;
      }
    }
    cap += rideTypes.size * 5;
    cap += Math.round(this.totalSceneryScore * 0.1);
    const levelDef = PARK_LEVELS.find((l) => l.level === this.parkLevel) ?? PARK_LEVELS[0];
    const levelSoftMax = 24 + levelDef.maxVisitorCapBonus;
    const ratingFactor = 0.55 + (this.cachedRating / 100) * 0.68;
    const eventMult =
      this.activeEvent?.kind === 'busy_weekend'
        ? 1.4
        : this.eventBonusDayUntil >= this.day
          ? 1.35
          : 1;
    const weatherMult = this.weather === 'rainy' ? 0.78 : 1;
    const marketingMult = 1 + this.research.national_marketing * 0.12;
    const hardMax = Math.round(130 * marketingMult);
    return clamp(
      Math.round(cap * ratingFactor * eventMult * weatherMult * marketingMult),
      6,
      Math.min(hardMax, Math.round(levelSoftMax * eventMult * marketingMult))
    );
  }

  public getFairEntrancePrice(): number {
    const rides = this.getConnectedRideCount();
    const sceneryBonus = Math.min(5, Math.floor(this.totalSceneryScore / 20));
    return Math.min(52, 8 + rides * 4 + sceneryBonus);
  }

  public getFormattedTime(): string {
    const totalMinutes = Math.floor((this.dayTime / DAY_DURATION_SEC) * 14 * 60);
    const hour = 8 + Math.floor(totalMinutes / 60);
    const minute = Math.floor((totalMinutes % 60) / 5) * 5;
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }

  public recomputeRating(): void {
    const connectedRides = this.buildings.filter((b) => b.connected && isRideKind(b.kind));
    const workingRides = connectedRides.filter((b) => !b.broken);

    const uniqueRideKinds = new Set(workingRides.map((r) => r.kind)).size;
    let excitementWeighted = 0;
    for (const r of workingRides) {
      if (r.kind !== 'entrance') {
        const def = BUILDING_CATALOG[r.kind];
        excitementWeighted +=
          def.excitement * (0.65 + 0.35 * (r.condition / 100)) * (1 + (r.level - 1) * 0.08);
      }
    }
    const brokenPenalty = (connectedRides.length - workingRides.length) * 6;
    const ridesScore = clamp(
      Math.round(Math.min(23, excitementWeighted * 0.095) + uniqueRideKinds * 2.5 - brokenPenalty),
      0,
      35
    );

    const hasFood = this.buildings.some(
      (b) =>
        b.connected &&
        (b.kind === 'food_stall' || b.kind === 'pizzeria' || b.kind === 'ice_cream_stall') &&
        b.stock > 0
    );
    const hasDrink = this.buildings.some(
      (b) =>
        b.connected &&
        (b.kind === 'drink_stall' || b.kind === 'ice_cream_stall') &&
        b.stock > 0
    );
    const hasRestroom = this.buildings.some((b) => b.connected && b.kind === 'restroom');
    const amenityBonus = (hasFood ? 3 : 0) + (hasDrink ? 3 : 0) + (hasRestroom ? 3 : 0);

    let avgHappy = 72;
    if (this.visitors.length > 0) {
      let sum = 0;
      for (const v of this.visitors) sum += v.happiness;
      avgHappy = sum / this.visitors.length;
    }
    const needsScore = clamp(Math.round((avgHappy / 100) * 26 + amenityBonus), 0, 35);

    const entrance = this.getEntrance();
    const fairEntry = this.getFairEntrancePrice();
    let pricePenalty = 0;
    if (entrance.price > fairEntry * 1.2) {
      pricePenalty += Math.min(8, (entrance.price - fairEntry * 1.2) * 0.6);
    }
    for (const b of this.buildings) {
      if (b.kind === 'entrance' || b.kind === 'trash_bin' || isSceneryKind(b.kind) || !b.connected) {
        continue;
      }
      const fairPrice = getEffectiveFairPrice(b.kind, b.level);
      if (b.price > fairPrice * 1.1) {
        pricePenalty += Math.min(5, (b.price - fairPrice * 1.1) * 0.55);
      }
    }
    const pricesScore = clamp(Math.round(15 - pricePenalty), 0, 15);

    const litterCount = this.getTotalLitterCount();
    const sceneryBonus = Math.min(4, this.totalSceneryScore * 0.08);
    const cleanlinessScore = clamp(11 + sceneryBonus - litterCount * 1.4, 0, 15);

    this.cachedBreakdown = {
      rides: ridesScore,
      needs: needsScore,
      prices: pricesScore,
      cleanliness: Math.round(cleanlinessScore),
    };
    this.cachedRating = clamp(
      Math.round(ridesScore + needsScore + pricesScore + cleanlinessScore),
      10,
      100
    );
  }

  private spawnVisitor(freeSpawn = false, startTile?: GridPoint): void {
    const entrance = this.getEntrance();
    if (this.reachablePaths.size <= 1) return;

    if (!freeSpawn) {
      const fairEntry = this.getFairEntrancePrice();
      const maxWilling = fairEntry * (1.2 + Math.random() * 0.45);
      if (entrance.price > maxWilling) {
        if (Math.random() < 0.3) {
          this.spawnFloatingText(
            ENTRANCE_POS.x + 0.5,
            ENTRANCE_POS.y + 0.3,
            'Entrada cara!',
            '#DC2626',
            26
          );
        }
        return;
      }

      if (entrance.price > 0) {
        this.money += entrance.price;
        this.currentDayFinance.entranceIncome += entrance.price;
        entrance.totalRevenue += entrance.price;
        entrance.dailyRevenue += entrance.price;
      }
      entrance.totalUses += 1;
      this.totalEntered += 1;
      this.addParkXp(0.5);
    }

    const spawnPt = startTile ?? { x: ENTRANCE_POS.x, y: ENTRANCE_POS.y };
    // Visitante gratuito (starter/demo/pós-load) não pagou entrada nem é
    // contado em totalEntered: orçamento bem menor e origem marcada, para
    // save/load repetido não virar farm de receita com até 24 carteiras
    // cheias a cada reload. Quem paga entra com o orçamento normal.
    const startingBudget = freeSpawn
      ? Math.round(14 + Math.random() * 18)
      : Math.round(88 + (this.parkLevel - 1) * 18 + Math.random() * 95 - entrance.price);

    const visitor: Visitor = {
      freeSpawn,
      id: this.genId('guest'),
      name: randomItem(VISITOR_FIRST_NAMES),
      x: spawnPt.x + 0.5,
      y: spawnPt.y + 0.5,
      offsetX: (Math.random() - 0.5) * 0.38,
      offsetY: (Math.random() - 0.5) * 0.38,
      speed: 1.45 + Math.random() * 0.4,
      shirtColor: randomItem(SHIRT_PALETTE),
      pantsColor: randomItem(PANTS_PALETTE),
      hairColor: randomItem(HAIR_PALETTE),
      skinColor: randomItem(SKIN_PALETTE),
      hasBalloon: Math.random() < 0.2,
      balloonColor: randomItem(SHIRT_PALETTE),
      hasUmbrella: this.weather === 'rainy' && Math.random() < 0.22,
      umbrellaColor: randomItem(SHIRT_PALETTE),
      money: freeSpawn ? startingBudget : Math.max(24, startingBudget),
      hunger: 66 + Math.random() * 30,
      thirst: 64 + Math.random() * 30,
      fun: 48 + Math.random() * 28,
      bladder: 74 + Math.random() * 22,
      happiness: 78,
      state: 'WALKING',
      targetBuildingId: null,
      usingBuildingId: null,
      queuingBuildingId: null,
      queueWaitTime: 0,
      useTimer: 0,
      path: [],
      pathIndex: 0,
      thought: 'Que dia lindo para curtir o parque!',
      urgentNeed: 'none',
      ridesTaken: 0,
      timeInPark: 0,
      walkPhase: Math.random() * Math.PI * 2,
      lastVisitedIds: [],
      carryingTrash: false,
      maxQueueWait: 0,
      overpricedCount: 0,
      sawLitterCount: 0,
      sawBrokenCount: 0,
      sawOutOfStockCount: 0,
      unmetNeedCount: 0,
      goalRetryTimer: 0,
      penaltyCooldownTimer: 0,
      favoriteRideName: null,
    };

    this.visitors.push(visitor);
    this.visitorMap.set(visitor.id, visitor);
    this.chooseNextGoal(visitor);
  }

  /**
   * Penalidade de frustração com cooldown de 5s por visitante: sem isso,
   * redecidir objetivo todo frame zerava a felicidade em frações de
   * segundo e travava a review em <=2 estrelas.
   */
  private registerFrustration(v: Visitor, apply: () => void): void {
    if (v.penaltyCooldownTimer > 0) return;
    v.penaltyCooldownTimer = 5;
    apply();
  }

  private chooseNextGoal(v: Visitor): void {
    const currTile: GridPoint = {
      x: clamp(Math.floor(v.x), -12, GRID_SIZE + 11),
      y: clamp(Math.floor(v.y), -12, GRID_SIZE - 1),
    };

    const shouldLeave =
      !this.isDemoMode &&
      (v.money < 6 ||
        v.happiness < 16 ||
        (v.timeInPark > 210 && v.ridesTaken >= 2 && Math.random() < 0.45) ||
        v.timeInPark > 320);

    if (shouldLeave) {
      const exitPath = this.pathCache.findPath(
        currTile,
        'entrance_exit',
        this.entranceTargetKeys,
        this.paths,
        ENTRANCE_POS
      );
      if (exitPath && exitPath.length > 0) {
        v.state = 'LEAVING';
        v.targetBuildingId = null;
        v.path = exitPath;
        v.pathIndex = 0;
        v.thought =
          v.happiness >= 60 ? 'Hora de ir! Foi um ótimo passeio.' : 'Estou indo embora...';
        return;
      }
    }

    const needCandidates: Array<{ need: 'bladder' | 'hunger' | 'thirst' | 'fun'; val: number }> = [
      { need: 'bladder', val: v.bladder },
      { need: 'hunger', val: v.hunger },
      { need: 'thirst', val: v.thirst },
      { need: 'fun', val: v.fun },
    ];
    const urgentChecks = needCandidates.filter((n) =>
      n.need === 'hunger' ? n.val < 48 : n.val < 40
    );
    urgentChecks.sort((a, b) => a.val - b.val);

    for (const check of urgentChecks) {
      if (check.need === 'bladder') {
        if (this.tryRouteToKind(v, currTile, ['restroom'])) {
          v.thought = 'Indo ao banheiro!';
          return;
        }
        this.registerFrustration(v, () => {
          v.unmetNeedCount += 1;
        });
        v.thought = 'Preciso de um banheiro!';
        v.urgentNeed = 'bladder';
      } else if (check.need === 'hunger') {
        if (this.tryRouteToKind(v, currTile, ALL_FOOD_KINDS)) {
          v.thought = 'Vou comer alguma coisa!';
          return;
        }
        const hasStockedFood = this.buildings.some(
          (b) => b.connected && b.kind !== 'entrance' && ALL_FOOD_KINDS.includes(b.kind) && b.stock > 0
        );
        if (!hasStockedFood) {
          this.registerFrustration(v, () => {
            v.unmetNeedCount += 1;
          });
        }
        if (v.hunger < 28) {
          v.thought = 'Estou com fome!';
          v.urgentNeed = 'hunger';
        }
      } else if (check.need === 'thirst') {
        if (this.tryRouteToKind(v, currTile, ALL_DRINK_KINDS)) {
          v.thought = 'Preciso de uma bebida gelada!';
          return;
        }
        this.registerFrustration(v, () => {
          v.unmetNeedCount += 1;
        });
        v.thought = 'Estou com muita sede!';
        v.urgentNeed = 'thirst';
      } else if (check.need === 'fun') {
        if (this.tryRouteToKind(v, currTile, ALL_RIDE_KINDS)) {
          return;
        }
        v.thought = 'Quero uma atração divertida!';
        v.urgentNeed = 'fun';
      }
    }

    // In rain, guests without an umbrella eagerly seek souvenir shops to buy one!
    if (this.weather === 'rainy' && !v.hasUmbrella && v.money >= 15 && Math.random() < 0.65) {
      if (this.tryRouteToKind(v, currTile, ['souvenir_shop'])) {
        v.thought = 'Está chovendo! Vou comprar um guarda-chuva.';
        return;
      }
    }

    // Happy visitors with spare money love visiting souvenir shops
    if (v.happiness >= 58 && v.money >= 20 && !v.hasBalloon && Math.random() < 0.28) {
      if (this.tryRouteToKind(v, currTile, ['souvenir_shop'])) {
        v.thought = 'Vou levar uma lembrança do parque!';
        return;
      }
    }

    // In rain without umbrella, visitors sometimes prefer cozy food/drink stalls over outdoor rides
    if (this.weather === 'rainy' && !v.hasUmbrella && Math.random() < 0.35) {
      if (this.tryRouteToKind(v, currTile, [...ALL_FOOD_KINDS, ...ALL_DRINK_KINDS])) {
        v.thought = 'Vou me abrigar da chuva em um quiosque!';
        return;
      }
    }

    if (v.fun < 82) {
      if (this.tryRouteToKind(v, currTile, ALL_RIDE_KINDS)) {
        return;
      }
    }

    if (this.reachablePathList.length > 0) {
      const pick = randomItem(this.reachablePathList);
      const pickK = tileKey(pick.x, pick.y);
      const path = this.pathCache.findPath(
        currTile,
        `tile_${pickK}`,
        new Set([pickK]),
        this.paths,
        ENTRANCE_POS
      );
      if (path && path.length > 0) {
        v.targetBuildingId = null;
        v.path = path;
        v.pathIndex = 0;
        if (this.getConnectedRideCount() === 0) {
          v.thought = 'Esperando novas atrações!';
        }
        return;
      }
    }

    v.path = [];
    // Sem rota/objetivo: espera 0,75–1,25s antes de redecidir (antes era
    // todo frame, com BFS e chave nova de cache a cada tentativa).
    v.goalRetryTimer = 0.75 + Math.random() * 0.5;
  }

  private tryRouteToKind(
    v: Visitor,
    currTile: GridPoint,
    kinds: Array<BuildableKind>
  ): boolean {
    const candidates = this.buildings.filter(
      (b) => b.connected && b.kind !== 'entrance' && kinds.includes(b.kind)
    );
    if (candidates.length === 0) return false;

    let sawTooExpensive = false;
    let sawBroken = false;
    let sawOutOfStock = false;

    const scored: Array<{ b: BuildingInstance; score: number }> = [];

    for (const b of candidates) {
      if (b.kind === 'entrance') continue;
      const def = BUILDING_CATALOG[b.kind];
      const fairPrice = getEffectiveFairPrice(b.kind, b.level);
      if (b.broken) {
        sawBroken = true;
        continue;
      }
      if (isShopKind(b.kind) && b.stock <= 0) {
        sawOutOfStock = true;
        continue;
      }
      if (isRideKind(b.kind) && b.queue.length >= def.maxQueue) {
        continue;
      }
      if (v.money < b.price) continue;
      const isFoodEventBoost =
        this.activeEvent?.kind === 'food_festival' && isShopKind(b.kind) ? 1.2 : 1;
      const isRainUmbrellaBoost =
        this.weather === 'rainy' && b.kind === 'souvenir_shop' && !v.hasUmbrella ? 1.25 : 1;
      const wearPriceTolerance = isRideKind(b.kind) && b.condition < 65 ? 0.9 : 1;
      if (b.price > fairPrice * 1.35 * wearPriceTolerance * isFoodEventBoost * isRainUmbrellaBoost) {
        sawTooExpensive = true;
        continue;
      }

      const recentPenalty = v.lastVisitedIds.includes(b.id) ? -28 : 0;
      const priceBonus = b.price <= fairPrice ? 12 : -18;
      const queuePenalty = b.queue.length * 4.5;
      const qualityBonus = isRideKind(b.kind) ? b.quality * 0.25 : 0;
      const isOutdoorRide =
        isRideKind(b.kind) &&
        b.kind !== 'bumper_cars' &&
        b.kind !== 'teacups' &&
        b.kind !== 'mirror_maze' &&
        b.kind !== 'haunted_house' &&
        b.kind !== 'cinema_4d' &&
        b.kind !== 'space_simulator';
      const rainRidePenalty =
        this.weather === 'rainy' && isOutdoorRide ? (v.hasUmbrella ? -8 : -22) : 0;
      const sunnySplashBonus =
        this.weather === 'sunny' && b.kind === 'water_splash' ? 12 : 0;
      const score =
        (def.excitement || 50) +
        qualityBonus +
        recentPenalty +
        priceBonus +
        rainRidePenalty +
        sunnySplashBonus -
        queuePenalty +
        Math.random() * 22;
      scored.push({ b, score });
    }

    if (scored.length === 0) {
      if (sawTooExpensive) {
        this.registerFrustration(v, () => {
          v.overpricedCount += 1;
          v.happiness = Math.max(0, v.happiness - 6);
        });
        v.thought = 'Achei os preços caros demais!';
        v.urgentNeed = 'angry';
      } else if (sawBroken) {
        this.registerFrustration(v, () => {
          v.sawBrokenCount += 1;
          v.happiness = Math.max(0, v.happiness - 5);
        });
        v.thought = 'Que pena, a atração está quebrada!';
      } else if (sawOutOfStock) {
        this.registerFrustration(v, () => {
          v.sawOutOfStockCount += 1;
          v.happiness = Math.max(0, v.happiness - 5);
        });
        v.thought = 'A loja está sem estoque!';
      }
      return false;
    }

    scored.sort((a, b) => b.score - a.score);

    for (const item of scored) {
      const access = this.buildingAccessMap.get(item.b.id);
      if (!access) continue;
      const path = this.pathCache.findPath(
        currTile,
        `bld_${item.b.id}`,
        access.keys,
        this.paths,
        ENTRANCE_POS
      );
      if (path && path.length > 0) {
        v.targetBuildingId = item.b.id;
        v.path = path;
        v.pathIndex = 0;
        if (isRideKind(item.b.kind) && item.b.kind !== 'entrance') {
          const def = BUILDING_CATALOG[item.b.kind];
          v.thought = `Indo para: ${def.name}!`;
        }
        return true;
      }
    }

    return false;
  }

  private arriveAtBuilding(v: Visitor, b: BuildingInstance): void {
    if (b.kind === 'entrance' || b.kind === 'trash_bin' || isSceneryKind(b.kind)) return;
    const def = BUILDING_CATALOG[b.kind];
    // Desconectou no caminho: não entra na fila nem é cobrado.
    if (!b.connected) {
      v.targetBuildingId = null;
      v.path = [];
      v.pathIndex = 0;
      v.thought = `${def.name} está sem caminho até o parque!`;
      v.goalRetryTimer = Math.max(v.goalRetryTimer, 0.5);
      return;
    }
    const fairPrice = getEffectiveFairPrice(b.kind, b.level);
    const capacity = getEffectiveCapacity(b.kind, b.level);

    if (b.broken) {
      v.sawBrokenCount += 1;
      v.targetBuildingId = null;
      v.path = [];
      v.thought = `${def.name} quebrou!`;
      v.happiness = Math.max(0, v.happiness - 6);
      return;
    }

    if (isShopKind(b.kind) && b.stock <= 0) {
      v.sawOutOfStockCount += 1;
      v.targetBuildingId = null;
      v.path = [];
      v.thought = `${def.name} está sem estoque!`;
      v.happiness = Math.max(0, v.happiness - 6);
      return;
    }

    if (v.money < b.price) {
      v.targetBuildingId = null;
      v.path = [];
      v.thought = 'Estou sem dinheiro suficiente...';
      return;
    }

    const isFoodEventBoost =
      this.activeEvent?.kind === 'food_festival' && isShopKind(b.kind) ? 1.2 : 1;
    const isRainUmbrellaBoost =
      this.weather === 'rainy' && b.kind === 'souvenir_shop' && !v.hasUmbrella ? 1.25 : 1;
    const wearPriceTolerance = isRideKind(b.kind) && b.condition < 65 ? 0.9 : 1;
    if (b.price > fairPrice * 1.4 * wearPriceTolerance * isFoodEventBoost * isRainUmbrellaBoost) {
      v.overpricedCount += 1;
      v.targetBuildingId = null;
      v.path = [];
      v.thought = `${def.name} está caro demais!`;
      v.urgentNeed = 'angry';
      v.happiness = Math.max(0, v.happiness - 8);
      return;
    }

    if (isRideKind(b.kind)) {
      if (b.currentRiders.length === 0 && b.cycleTimer <= 0) {
        this.boardRiderIntoRide(v, b);
        b.cycleTimer =
          def.cycleDuration * Math.max(0.68, 1 - this.research.express_lanes * 0.08);
        return;
      }

      if (b.queue.length >= def.maxQueue) {
        v.maxQueueWait = Math.max(v.maxQueueWait, 11);
        v.targetBuildingId = null;
        v.path = [];
        v.thought = `A fila de ${def.name} está enorme!`;
        v.happiness = Math.max(0, v.happiness - 5);
        return;
      }

      v.state = 'QUEUING';
      v.queuingBuildingId = b.id;
      v.targetBuildingId = null;
      v.queueWaitTime = 0;
      v.path = [];
      b.queue.push(v.id);
      v.thought = `Na fila: ${def.name}`;
      return;
    }

    if (b.currentRiders.length >= capacity) {
      v.targetBuildingId = null;
      v.path = [];
      v.thought = `${def.name} está lotado agora.`;
      return;
    }

    this.chargeAndServeShop(v, b);
  }

  private getEffectiveRevenue(basePrice: number, b: BuildingInstance): number {
    if (basePrice <= 0) return 0;
    const prestigeMult = 1 + this.prestigeCount * 0.15;
    const zoneMult = this.zoneBoostedBuildingIds.get(b.id) ?? 1;
    const researchMult = isRideKind(b.kind) ? 1 + this.research.express_lanes * 0.1 : 1;
    return Math.round(basePrice * prestigeMult * zoneMult * researchMult);
  }

  private boardRiderIntoRide(v: Visitor, b: BuildingInstance): void {
    if (b.kind === 'entrance') return;
    const def = BUILDING_CATALOG[b.kind];
    // Defesa em profundidade: atração desconectada/quebrada não embarca
    // nem cobra, mesmo se algum chamador esquecer de checar.
    if (!b.connected || b.broken) {
      v.queuingBuildingId = null;
      v.targetBuildingId = null;
      v.state = 'WALKING';
      v.path = [];
      v.pathIndex = 0;
      v.thought = b.broken ? `${def.name} quebrou!` : `${def.name} está sem caminho!`;
      v.goalRetryTimer = Math.max(v.goalRetryTimer, 0.5);
      return;
    }
    const earned = this.getEffectiveRevenue(b.price, b);

    v.money -= b.price;
    if (!this.isDemoMode) {
      this.money += earned;
      this.currentDayFinance.rideIncome += earned;
      this.eventRidesToday += 1;
    }
    b.totalRevenue += earned;
    b.dailyRevenue += earned;
    b.totalUses += 1;
    this.lifetimeRideUses += 1;
    b.currentRiders.push(v.id);

    v.state = 'USING_BUILDING';
    v.usingBuildingId = b.id;
    v.queuingBuildingId = null;
    v.targetBuildingId = null;
    v.useTimer = def.cycleDuration;
    v.urgentNeed = 'none';
    v.path = [];
    v.thought = `Aproveitando: ${def.name}!`;
  }

  private chargeAndServeShop(v: Visitor, b: BuildingInstance): void {
    if (b.kind === 'entrance') return;
    const def = BUILDING_CATALOG[b.kind];
    if (!b.connected) {
      v.targetBuildingId = null;
      v.state = 'WALKING';
      v.path = [];
      v.pathIndex = 0;
      v.thought = `${def.name} está sem caminho até o parque!`;
      v.goalRetryTimer = Math.max(v.goalRetryTimer, 0.5);
      return;
    }

    if (isShopKind(b.kind)) {
      if (b.stock <= 0) return;
      b.stock = Math.max(0, b.stock - 1);
    }

    const earned = this.getEffectiveRevenue(b.price, b);
    v.money -= b.price;
    if (!this.isDemoMode) {
      this.money += earned;
      this.currentDayFinance.shopIncome += earned;
      this.eventShopSalesToday += 1;
    }
    b.totalRevenue += earned;
    b.dailyRevenue += earned;
    b.totalUses += 1;
    b.currentRiders.push(v.id);

    const speedBonus = b.level === 1 ? 1 : b.level === 2 ? 0.8 : 0.65;
    v.state = 'USING_BUILDING';
    v.usingBuildingId = b.id;
    v.targetBuildingId = null;
    v.useTimer = def.cycleDuration * speedBonus;
    v.urgentNeed = 'none';
    v.path = [];

    if (b.kind === 'food_stall') v.thought = 'Comendo um lanche...';
    else if (b.kind === 'pizzeria') v.thought = 'Saboreando uma pizza quentinha...';
    else if (b.kind === 'drink_stall') v.thought = 'Tomando uma bebida gelada...';
    else if (b.kind === 'ice_cream_stall') v.thought = 'Tomando um sorvete delicioso...';
    else if (b.kind === 'souvenir_shop') v.thought = 'Escolhendo uma lembrança...';
    else v.thought = 'Usando o banheiro...';
  }

  private finishShopUse(v: Visitor): void {
    const b = this.buildings.find((item) => item.id === v.usingBuildingId);
    if (b && b.kind !== 'entrance') {
      const def = BUILDING_CATALOG[b.kind];
      b.currentRiders = b.currentRiders.filter((id) => id !== v.id);

      if (def.restores.hunger) v.hunger = clamp(v.hunger + def.restores.hunger, 0, 100);
      if (def.restores.thirst) v.thirst = clamp(v.thirst + def.restores.thirst, 0, 100);
      if (def.restores.bladder) v.bladder = clamp(v.bladder + def.restores.bladder, 0, 100);
      if (def.restores.fun) v.fun = clamp(v.fun + def.restores.fun, 0, 100);
      if (def.restores.happiness) {
        v.happiness = clamp(v.happiness + def.restores.happiness, 0, 100);
      }

      v.lastVisitedIds.push(b.id);
      if (v.lastVisitedIds.length > 3) v.lastVisitedIds.shift();

      if (b.kind === 'food_stall') {
        v.thought = 'Lanche delicioso!';
        v.carryingTrash = true;
        this.addParkXp(0.4);
      } else if (b.kind === 'pizzeria') {
        v.thought = 'A melhor pizza do parque!';
        v.carryingTrash = true;
        this.addParkXp(0.8);
      } else if (b.kind === 'drink_stall') {
        v.thought = 'Que bebida refrescante!';
        v.carryingTrash = true;
        this.addParkXp(0.4);
      } else if (b.kind === 'ice_cream_stall') {
        v.thought = 'Sorvete maravilhoso!';
        v.carryingTrash = true;
        this.addParkXp(0.6);
      } else if (b.kind === 'souvenir_shop') {
        if (this.weather === 'rainy' && !v.hasUmbrella) {
          v.hasUmbrella = true;
          v.thought = 'Que bom! Comprei um guarda-chuva!';
        } else {
          v.hasBalloon = true;
          v.thought = 'Adorei minha lembrança do parque!';
        }
        this.addParkXp(1);
      } else {
        v.thought = 'Muito melhor agora!';
        this.addParkXp(0.2);
      }
    }

    v.usingBuildingId = null;
    v.state = 'WALKING';
    this.chooseNextGoal(v);
  }

  private updateRideCycles(simDt: number): void {
    // Fumaça das atrações quebradas: o reset mora aqui, depois do teste.
    // (Antes o step resetava smokeTimer=0,7 antes de updateRideCycles
    // testar <=0, e a fumaça nunca aparecia.)
    const emitSmoke = this.smokeTimer <= 0;
    if (emitSmoke) this.smokeTimer = 0.7;

    for (const b of this.buildings) {
      if (b.kind === 'fountain') {
        b.animPhase += simDt * 3.4;
        continue;
      }
      if (!isRideKind(b.kind) || b.kind === 'entrance') continue;
      const def = BUILDING_CATALOG[b.kind];
      const capacity = getEffectiveCapacity(b.kind, b.level);

      if (b.broken) {
        if (emitSmoke) {
          this.spawnBurst(b.x + b.width * 0.5, b.y + b.height * 0.5, '#52525B', 2);
        }
        continue;
      }

      // Atração desconectada não embarca nem cobra a fila: quem esperava é
      // liberado para redecidir (sem cobrança). Quem já está no ciclo
      // termina o passeio já pago normalmente, abaixo.
      if (!b.connected && b.queue.length > 0) {
        const waiting = b.queue;
        b.queue = [];
        for (const vid of waiting) {
          const v = this.visitorMap.get(vid);
          if (!v || v.state !== 'QUEUING') continue;
          v.queuingBuildingId = null;
          v.state = 'WALKING';
          v.queueWaitTime = 0;
          v.thought = `${def.name} ficou sem caminho!`;
          this.chooseNextGoal(v);
        }
      }

      const activeMult = b.currentRiders.length > 0 ? 1.7 : 0.38;
      if (b.kind === 'carousel') {
        b.animPhase += simDt * 1.45 * activeMult;
      } else if (b.kind === 'teacups') {
        b.animPhase += simDt * 1.8 * activeMult;
      } else if (b.kind === 'ferris_wheel') {
        b.animPhase += simDt * 0.5 * activeMult;
      } else if (b.kind === 'bumper_cars') {
        b.animPhase += simDt * 1.65 * activeMult;
      } else if (b.kind === 'viking_ship') {
        b.animPhase += simDt * 2.0 * (b.currentRiders.length > 0 ? 1.2 : 0.6);
      } else if (b.kind === 'drop_tower') {
        b.animPhase += simDt * (b.currentRiders.length > 0 ? 0.62 : 0.2);
      } else if (b.kind === 'roller_coaster') {
        b.animPhase += simDt * 0.42 * activeMult;
      } else if (b.kind === 'mini_train') {
        b.animPhase += simDt * 0.95 * activeMult;
      } else if (b.kind === 'wave_swinger') {
        b.animPhase += simDt * 1.55 * activeMult;
      } else if (b.kind === 'haunted_house') {
        b.animPhase += simDt * 1.2 * activeMult;
      } else if (b.kind === 'cinema_4d') {
        b.animPhase += simDt * 1.4 * activeMult;
      } else if (b.kind === 'water_splash') {
        b.animPhase += simDt * 0.72 * activeMult;
      } else if (b.kind === 'rainbow_slide') {
        b.animPhase += simDt * 1.15 * activeMult;
      } else if (b.kind === 'mirror_maze') {
        b.animPhase += simDt * 1.4 * activeMult;
      } else if (b.kind === 'samba_disc') {
        b.animPhase += simDt * 1.9 * activeMult;
      } else if (b.kind === 'panoramic_tower') {
        b.animPhase += simDt * (b.currentRiders.length > 0 ? 0.38 : 0.16);
      } else if (b.kind === 'kamikaze') {
        b.animPhase += simDt * 1.6 * (b.currentRiders.length > 0 ? 1.35 : 0.45);
      } else if (b.kind === 'space_simulator') {
        b.animPhase += simDt * 1.5 * activeMult;
      } else if (b.kind === 'mega_looping') {
        b.animPhase += simDt * 0.48 * activeMult;
      }

      if (b.cycleTimer > 0) {
        b.cycleTimer -= simDt;
        if (b.cycleTimer <= 0) {
          b.cycleTimer = 0;

          const riders = b.currentRiders;
          b.currentRiders = [];
          const qualityMult = 0.72 + 0.28 * (b.quality / 100);

          if (riders.length > 0) {
            const eventXpMult = this.activeEvent?.kind === 'family_day' ? 1.25 : 1;
            const xpPerCycle = Math.max(
              3,
              Math.round(riders.length * (0.9 + def.excitement / 160) * eventXpMult)
            );
            this.addParkXp(xpPerCycle);
          }

          for (const vid of riders) {
            const v = this.visitorMap.get(vid);
            if (!v) continue;
            if (def.restores.fun) {
              v.fun = clamp(v.fun + def.restores.fun * qualityMult, 0, 100);
            }
            v.ridesTaken += 1;
            const eventHappyMult = this.activeEvent?.kind === 'family_day' ? 1.15 : 1;
            const rainPenalty = this.weather === 'rainy' && !v.hasUmbrella ? 0.8 : 1;
            v.happiness = clamp(
              v.happiness + 13 * qualityMult * eventHappyMult * rainPenalty,
              0,
              100
            );
            v.thought = `Adorei: ${def.name}!`;
            v.urgentNeed = 'happy';
            v.favoriteRideName = def.name;
            v.lastVisitedIds.push(b.id);
            if (v.lastVisitedIds.length > 3) v.lastVisitedIds.shift();
            if (!v.hasBalloon && Math.random() < 0.1) v.hasBalloon = true;

            v.usingBuildingId = null;
            v.state = 'WALKING';
            this.chooseNextGoal(v);
          }

          if (!this.isDemoMode && riders.length > 0) {
            const isOutdoorRide =
              b.kind !== 'bumper_cars' &&
              b.kind !== 'teacups' &&
              b.kind !== 'mirror_maze' &&
              b.kind !== 'haunted_house' &&
              b.kind !== 'cinema_4d' &&
              b.kind !== 'space_simulator';
            const weatherWearMult = this.weather === 'rainy' && isOutdoorRide ? 1.35 : 1;
            const academyWearMult = Math.max(0.6, 1 - this.research.vip_academy * 0.1);
            const wear =
              getEffectiveWearPerCycle(b.kind, b.level, this.serviceUpgrades) *
              weatherWearMult *
              academyWearMult;
            b.condition = Math.max(0, b.condition - wear);
            const baseQ = getEffectiveBaseQuality(b.kind, b.level);
            b.quality = Math.max(35, Math.round(baseQ * (0.65 + 0.35 * (b.condition / 100))));

            if (b.condition <= 0) {
              b.broken = true;
              this.spawnFloatingText(
                b.x + b.width * 0.5,
                b.y + b.height * 0.5,
                'Quebrou!',
                '#DC2626',
                44
              );
              sound.playError();

              const waiting = b.queue;
              b.queue = [];
              for (const vid of waiting) {
                const v = this.visitorMap.get(vid);
                if (!v) continue;
                v.sawBrokenCount += 1;
                v.queuingBuildingId = null;
                v.state = 'WALKING';
                v.thought = `${def.name} quebrou!`;
                v.happiness = Math.max(0, v.happiness - 7);
                this.chooseNextGoal(v);
              }
              this.recomputeRating();
              continue;
            }
          }
        }
      }

      if (
        b.connected &&
        !b.broken &&
        b.cycleTimer <= 0 &&
        b.currentRiders.length === 0 &&
        b.queue.length > 0
      ) {
        let boarded = 0;
        while (b.queue.length > 0 && boarded < capacity) {
          const nextId = b.queue.shift()!;
          const v = this.visitorMap.get(nextId);
          if (!v || v.state !== 'QUEUING') continue;
          if (v.money < b.price) {
            v.queuingBuildingId = null;
            v.state = 'WALKING';
            v.thought = 'Fiquei sem dinheiro para a atração.';
            this.chooseNextGoal(v);
            continue;
          }
          this.boardRiderIntoRide(v, b);
          boarded++;
        }
        if (boarded > 0) {
          b.cycleTimer =
            def.cycleDuration * Math.max(0.68, 1 - this.research.express_lanes * 0.08);
        }
      }
    }
  }

  public spawnFloatingText(
    gridX: number,
    gridY: number,
    text: string,
    color: string,
    zOffset = 24
  ): void {
    if (this.floatingTexts.length >= 8) {
      this.floatingTexts.shift();
    }
    this.floatingTexts.push({
      id: this.nextFloatId++,
      gridX,
      gridY,
      zOffset,
      text,
      color,
      age: 0,
      duration: 1.25,
    });
  }

  public spawnBurst(gridX: number, gridY: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 140) this.particles.shift();
      const angle = Math.random() * Math.PI * 2;
      const spd = 0.4 + Math.random() * 1.4;
      this.particles.push({
        gridX,
        gridY,
        z: 4 + Math.random() * 8,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        vz: 24 + Math.random() * 34,
        color,
        size: 2.5 + Math.random() * 3,
        age: 0,
        duration: 0.45 + Math.random() * 0.35,
      });
    }
  }

  public step(rawDt: number): void {
    const dt = Math.min(rawDt, 0.05);
    this.updateVisualEffects(dt);

    const effectiveSpeed = this.isDemoMode ? 1 : this.speed;
    if (effectiveSpeed === 0) return;

    const simDt = dt * effectiveSpeed;
    this.simTime += simDt;

    // Só decrementa; quem reseta é updateRideCycles, ao emitir a fumaça.
    this.smokeTimer -= simDt;

    if (!this.isDemoMode) {
      this.dayTime += simDt;
      if (this.dayTime >= DAY_DURATION_SEC) {
        this.dayTime -= DAY_DURATION_SEC;
        this.day += 1;
        this.chargeDailyUpkeepAndResetDailyRevenue();
      }

      this.autoSaveTimer += dt;
      if (this.autoSaveTimer >= 30) {
        this.autoSaveTimer = 0;
        this.saveToStorage();
      }
    }

    this.updateRideCycles(simDt);

    // Update autonomous staff (janitors, mechanics, stockers)
    updateAllStaff(
      {
        money: this.money,
        isDemoMode: this.isDemoMode,
        paths: this.paths,
        reachablePathList: this.reachablePathList,
        litter: this.litter,
        buildings: this.buildings,
        staff: this.staff,
        serviceUpgrades: this.serviceUpgrades,
        staffSpeedMult: 1 + this.research.vip_academy * 0.15,
        pathCache: this.pathCache,
        buildingAccessMap: this.buildingAccessMap,
        spendMoney: (amount: number) => {
          if (this.money < amount) return false;
          this.money -= amount;
          this.currentDayFinance.repairAndRestockExpense += amount;
          return true;
        },
        spawnBurst: (gx, gy, color, count) => this.spawnBurst(gx, gy, color, count),
        spawnFloatingText: (gx, gy, text, color, zOffset) =>
          this.spawnFloatingText(gx, gy, text, color, zOffset),
        recomputeRating: () => this.recomputeRating(),
        playWorkSound: () => {},
      },
      simDt
    );

    const targetCap = this.getTargetVisitorCap();
    this.spawnTimer -= simDt;
    if (this.spawnTimer <= 0) {
      const rides = this.getConnectedRideCount();
      const eventSpeedMult = this.activeEvent?.kind === 'busy_weekend' ? 0.68 : 1;
      const baseInterval = Math.max(0.7, (5.2 - rides * 0.45) * eventSpeedMult);
      this.spawnTimer = baseInterval;
      if (this.visitors.length < targetCap) {
        this.spawnVisitor(false);
      }
    }

    const toRemove = new Set<string>();
    const entranceK = tileKey(ENTRANCE_POS.x, ENTRANCE_POS.y);
    const isFoodFest = this.activeEvent?.kind === 'food_festival';
    const isNight = this.isNightOrDusk();

    for (const v of this.visitors) {
      v.timeInPark += simDt;
      if (v.goalRetryTimer > 0) v.goalRetryTimer -= simDt;
      if (v.penaltyCooldownTimer > 0) v.penaltyCooldownTimer -= simDt;

      if (v.state === 'USING_BUILDING') {
        const b = this.buildings.find((item) => item.id === v.usingBuildingId);
        if (b && !isRideKind(b.kind)) {
          v.useTimer -= simDt;
          if (v.useTimer <= 0) {
            this.finishShopUse(v);
          }
        }
        continue;
      }

      // Calmer, unhurried need decay so gameplay feels relaxed and strategic
      v.hunger = clamp(v.hunger - simDt * (isFoodFest ? 0.52 : 0.38), 0, 100);
      v.thirst = clamp(v.thirst - simDt * (isFoodFest ? 0.72 : 0.55), 0, 100);
      v.fun = clamp(v.fun - simDt * 0.65, 0, 100);
      v.bladder = clamp(v.bladder - simDt * 0.48, 0, 100);
      if (this.weather === 'rainy' && !v.hasUmbrella) {
        v.happiness = clamp(v.happiness - simDt * 0.5, 0, 100);
      }

      if (v.state === 'QUEUING') {
        v.queueWaitTime += simDt;
        v.maxQueueWait = Math.max(v.maxQueueWait, v.queueWaitTime);

        if (v.queueWaitTime > 3.5) {
          v.happiness = clamp(v.happiness - simDt * 1.75, 0, 100);
          v.urgentNeed = 'queue';
          if (v.queueWaitTime > 8) {
            v.thought = 'A fila está enorme!';
          }
        }

        if (v.queueWaitTime > 18) {
          const qb = this.buildings.find((item) => item.id === v.queuingBuildingId);
          if (qb) {
            qb.queue = qb.queue.filter((id) => id !== v.id);
          }
          v.queuingBuildingId = null;
          v.state = 'WALKING';
          v.happiness = Math.max(0, v.happiness - 6);
          v.thought = 'Desisti da fila, demorou demais!';
          this.chooseNextGoal(v);
        }
        continue;
      }

      const targetB = v.targetBuildingId
        ? this.buildings.find((b) => b.id === v.targetBuildingId)
        : undefined;
      const isHeadingToFood = Boolean(targetB && ALL_FOOD_KINDS.includes(targetB.kind as BuildableKind));
      const minNeed = Math.min(v.bladder, v.hunger, v.thirst, v.fun);
      if (minNeed < 40) {
        if (v.bladder === minNeed) v.urgentNeed = 'bladder';
        else if (v.hunger === minNeed) {
          v.urgentNeed = v.hunger < 28 && !isHeadingToFood ? 'hunger' : 'none';
        } else if (v.thirst === minNeed) v.urgentNeed = 'thirst';
        else v.urgentNeed = 'fun';
      } else if (v.urgentNeed !== 'happy' && v.urgentNeed !== 'angry') {
        v.urgentNeed = 'none';
      }

      const needAvg = v.hunger * 0.24 + v.thirst * 0.24 + v.fun * 0.3 + v.bladder * 0.22;
      v.happiness = clamp(v.happiness + (needAvg - v.happiness) * Math.min(1, simDt * 0.2), 0, 100);

      if (v.path.length > 0 && v.pathIndex < v.path.length) {
        const waypoint = v.path[v.pathIndex];
        const tx = waypoint.x + 0.5 + v.offsetX;
        const ty = waypoint.y + 0.5 + v.offsetY;
        const dx = tx - v.x;
        const dy = ty - v.y;
        const dist = Math.hypot(dx, dy);
        const stepDist = v.speed * simDt;

        v.walkPhase += simDt * 10;

        if (dist <= stepDist) {
          v.x = tx;
          v.y = ty;
          v.pathIndex += 1;

          const tk = tileKey(waypoint.x, waypoint.y);
          if (!this.isDemoMode && tk !== entranceK && this.paths.has(tk)) {
            if (this.litter.has(tk)) {
              v.happiness = Math.max(0, v.happiness - 1.1);
              if (Math.random() < 0.35) v.sawLitterCount += 1;
            }
            const beauty = this.sceneryCoveredPaths.get(tk);
            if (beauty && beauty > 0) {
              v.happiness = clamp(v.happiness + Math.min(1.1, beauty * 0.045), 0, 100);
              if (v.urgentNeed === 'none' && Math.random() < 0.03) {
                v.thought = 'Que paisagem linda neste parque!';
              }
            }
            if (this.benchCoveredPaths.has(tk)) {
              v.happiness = clamp(v.happiness + 0.9, 0, 100);
              if (v.urgentNeed === 'none' && Math.random() < 0.035) {
                v.thought = 'Que bom poder descansar um pouco no banco!';
              }
            }
            if (isNight && this.lampCoveredPaths.has(tk)) {
              v.happiness = clamp(v.happiness + 0.7, 0, 100);
              if (v.urgentNeed === 'none' && Math.random() < 0.03) {
                v.thought = 'O parque fica lindo iluminado à noite!';
              }
            }
            if (v.carryingTrash) {
              if (this.binCoveredPaths.has(tk)) {
                v.carryingTrash = false;
                v.happiness = clamp(v.happiness + 1.5, 0, 100);
              } else if (Math.random() < 0.2) {
                v.carryingTrash = false;
                const prev = this.litter.get(tk) ?? 0;
                if (prev < 3) {
                  this.litter.set(tk, prev + 1);
                }
              }
            }
          }
        } else {
          v.x += (dx / dist) * stepDist;
          v.y += (dy / dist) * stepDist;
        }
      } else {
        if (v.state === 'LEAVING') {
          // Só sai de cena ao chegar à entrada. Se a rota foi demolida no
          // caminho, espera e tenta re-rotear (sem sumir sem explicação).
          const atEntrance =
            Math.floor(v.x) === ENTRANCE_POS.x && Math.floor(v.y) === ENTRANCE_POS.y;
          if (!atEntrance) {
            if (v.goalRetryTimer <= 0 && !this.routeVisitorToExit(v)) {
              v.goalRetryTimer = 1.5;
              v.thought = 'Estou sem caminho para a saída...';
            }
            continue;
          }
          toRemove.add(v.id);
          if (!this.isDemoMode) {
            const rev = generateExitReview(
              v,
              this.day,
              this.getFormattedTime(),
              this.genId('rev')
            );
            this.reviews.unshift(rev);
            if (this.reviews.length > 35) this.reviews.pop();
            if (rev.rating >= 4) {
              this.addParkXp(6);
            } else if (rev.rating >= 3) {
              this.addParkXp(2);
            }
          }
          continue;
        }

        if (v.targetBuildingId) {
          const targetB = this.buildings.find((b) => b.id === v.targetBuildingId);
          if (targetB && targetB.connected) {
            this.arriveAtBuilding(v, targetB);
            continue;
          }
        }

        if (v.goalRetryTimer <= 0) {
          this.chooseNextGoal(v);
        }
      }
    }

    if (toRemove.size > 0) {
      this.visitors = this.visitors.filter((v) => !toRemove.has(v.id));
      toRemove.forEach((id) => this.visitorMap.delete(id));
      if (this.selection?.type === 'visitor' && toRemove.has(this.selection.id)) {
        this.selection = null;
      }
    }

    this.ratingTimer += simDt;
    if (this.ratingTimer >= 0.75) {
      this.ratingTimer = 0;
      this.recomputeRating();
    }
  }

  public getDailyUpkeep(): number {
    let total = 0;
    for (const b of this.buildings) {
      if (b.kind !== 'entrance') {
        total += BUILDING_CATALOG[b.kind].upkeepPerDay;
      }
    }
    const solarMult = Math.max(0.4, 1 - this.research.solar_grid * 0.12);
    return Math.round(total * solarMult);
  }

  private getEventLiveState(ev: ActiveParkEvent): ActiveParkEvent {
    const target = ev.target ?? 1;
    let current = 0;
    let completed = false;
    if (ev.kind === 'quality_inspection') {
      const litter = this.getTotalLitterCount();
      const broken = this.buildings.filter((b) => b.broken).length;
      const checks =
        (this.cachedRating >= 80 ? 1 : 0) + (litter <= 3 ? 1 : 0) + (broken === 0 ? 1 : 0);
      current = checks;
      completed = checks === 3;
    } else if (ev.kind === 'food_festival' || ev.kind === 'winter_festival') {
      current = this.eventShopSalesToday;
      completed = current >= target;
    } else if (ev.kind === 'busy_weekend' || ev.kind === 'halloween_night') {
      current = this.eventRidesToday;
      completed = current >= target;
    } else if (ev.kind === 'family_day') {
      current = this.eventRidesToday;
      completed = current >= target && this.cachedRating >= 78;
    }
    return { ...ev, current, target, completed };
  }

  private chargeDailyUpkeepAndResetDailyRevenue(): void {
    // Evaluate end-of-day special event goal before resetting
    if (this.activeEvent) {
      const evaluated = this.getEventLiveState(this.activeEvent);
      if (evaluated.completed) {
        const bonus = evaluated.rewardMoney ?? 600;
        const xpBonus = evaluated.rewardXp ?? 60;
        this.money += bonus;
        this.currentDayFinance.bonusIncome += bonus;
        this.addParkXp(xpBonus);
        if (evaluated.kind === 'quality_inspection') {
          this.eventBonusDayUntil = this.day + 1;
        }
        this.spawnBurst(ENTRANCE_POS.x + 0.5, ENTRANCE_POS.y - 1, '#22C55E', 22);
        this.spawnFloatingText(
          ENTRANCE_POS.x + 0.5,
          ENTRANCE_POS.y - 1,
          `${evaluated.title}: +R$ ${bonus}!`,
          '#15803D',
          50
        );
        sound.playLevelUp();
      }
    }
    this.eventRidesToday = 0;
    this.eventShopSalesToday = 0;

    const totalUpkeep = this.getDailyUpkeep();
    for (const b of this.buildings) {
      b.dailyRevenue = 0;
    }
    // Salários do dia que terminou (this.day já é o dia novo): quem foi
    // contratado ontem já teve o custo de contratação lançado ontem, então
    // não paga salário de novo nesta primeira virada.
    let wages = 0;
    for (const s of this.staff) {
      if (s.hiredOnDay === this.day - 1) continue;
      wages += STAFF_CATALOG[s.role].dailyWage;
    }
    const totalCost = totalUpkeep + wages;

    // Sem saldo, decisão conservadora (sem inventar falência/saldo
    // negativo): paga o que dá — manutenção primeiro, depois salários — e
    // o restante é perdoado. O lançamento registra só o valor EFETIVAMENTE
    // pago, para o painel financeiro bater com o caixa.
    const paid = Math.min(Math.max(0, this.money), totalCost);
    const upkeepPaid = Math.min(totalUpkeep, paid);
    const wagesPaid = paid - upkeepPaid;
    const forgiven = totalCost - paid;

    this.currentDayFinance.upkeepExpense += upkeepPaid;
    this.currentDayFinance.staffWages += wagesPaid;

    // Archive completed day finance record
    this.financeHistory.push({ ...this.currentDayFinance });
    if (this.financeHistory.length > 10) {
      this.financeHistory.shift();
    }
    this.currentDayFinance = createEmptyFinanceRecord(this.day);

    if (totalCost > 0) {
      this.money = Math.max(0, this.money - paid);
      const baseLabel =
        wages > 0
          ? `Despesas + Salários -R$ ${paid}`
          : `Manutenção -R$ ${paid}`;
      const label =
        forgiven > 0 ? `${baseLabel} (R$ ${forgiven} sem saldo, perdoado)` : baseLabel;
      this.spawnFloatingText(ENTRANCE_POS.x + 0.5, ENTRANCE_POS.y - 0.5, label, '#D97706', 42);
    }

    // Roll new day's weather (~25% rain, ~12% snow from Day 2 onward)
    const wRoll = Math.random();
    this.weather =
      this.day >= 2 && wRoll < 0.25 ? 'rainy' : this.day >= 3 && wRoll < 0.37 ? 'snowy' : 'sunny';

    // Roll optional special event (about every other day from Day 2 onward)
    if (this.day >= 2 && (this.day % 2 === 0 || Math.random() < 0.35)) {
      const kinds: ParkEventKind[] = [
        'busy_weekend',
        'quality_inspection',
        'food_festival',
        'family_day',
        'winter_festival',
        'halloween_night',
      ];
      const pick = randomItem(kinds);
      const evDef = PARK_EVENTS_CATALOG[pick];
      const scale = Math.max(1, this.parkLevel * 0.5);
      if (pick === 'winter_festival') {
        this.weather = 'snowy';
        this.activeEvent = {
          kind: evDef.kind,
          title: evDef.title,
          description: evDef.description,
          day: this.day,
          goalLabel: 'Vendas em lojas na neve',
          current: 0,
          target: Math.round(14 + scale * 6),
          rewardMoney: 1150,
          rewardXp: 110,
        };
      } else if (pick === 'halloween_night') {
        this.activeEvent = {
          kind: evDef.kind,
          title: evDef.title,
          description: evDef.description,
          day: this.day,
          goalLabel: 'Passeios em atrações hoje',
          current: 0,
          target: Math.round(16 + scale * 7),
          rewardMoney: 1300,
          rewardXp: 120,
        };
      } else if (pick === 'quality_inspection') {
        this.activeEvent = {
          kind: evDef.kind,
          title: evDef.title,
          description: evDef.description,
          day: this.day,
          goalLabel: 'Nota ≥ 80, Lixo ≤ 3, 0 quebras',
          current: 0,
          target: 3,
          rewardMoney: 1200,
          rewardXp: 120,
        };
      } else if (pick === 'food_festival') {
        this.activeEvent = {
          kind: evDef.kind,
          title: evDef.title,
          description: evDef.description,
          day: this.day,
          goalLabel: 'Vendas em lojas hoje',
          current: 0,
          target: Math.round(14 + scale * 6),
          rewardMoney: 950,
          rewardXp: 90,
        };
      } else if (pick === 'busy_weekend') {
        this.activeEvent = {
          kind: evDef.kind,
          title: evDef.title,
          description: evDef.description,
          day: this.day,
          goalLabel: 'Passeios em atrações hoje',
          current: 0,
          target: Math.round(18 + scale * 8),
          rewardMoney: 1400,
          rewardXp: 110,
        };
      } else {
        this.activeEvent = {
          kind: evDef.kind,
          title: evDef.title,
          description: evDef.description,
          day: this.day,
          goalLabel: 'Passeios hoje (com nota ≥ 78)',
          current: 0,
          target: Math.round(14 + scale * 6),
          rewardMoney: 1000,
          rewardXp: 100,
        };
      }
    } else {
      this.activeEvent = null;
    }
  }

  private updateVisualEffects(dt: number): void {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const f = this.floatingTexts[i];
      f.age += dt;
      if (f.age >= f.duration) this.floatingTexts.splice(i, 1);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.duration) {
        this.particles.splice(i, 1);
        continue;
      }
      p.gridX += p.vx * dt;
      p.gridY += p.vy * dt;
      p.vz -= 120 * dt;
      p.z = Math.max(0, p.z + p.vz * dt);
    }
  }

  public getHudSnapshot(): HudSnapshot {
    const entrance = this.getEntrance();
    const totalMinutes = Math.floor((this.dayTime / DAY_DURATION_SEC) * 14 * 60);
    const hour = 8 + Math.floor(totalMinutes / 60);
    const minute = Math.floor((totalMinutes % 60) / 5) * 5;

    let selectedBuilding: BuildingInstance | null = null;
    let selectedVisitor: Visitor | null = null;
    let selectedStaff: StaffMember | null = null;
    let selectedPlot = null;

    if (this.selection?.type === 'building') {
      const found = this.buildings.find((b) => b.id === this.selection?.id);
      if (found) {
        selectedBuilding = {
          ...found,
          currentRiders: [...found.currentRiders],
          queue: [...found.queue],
        };
      }
    } else if (this.selection?.type === 'visitor') {
      const found = this.visitorMap.get(this.selection.id);
      if (found) selectedVisitor = { ...found };
    } else if (this.selection?.type === 'staff') {
      const found = this.staff.find((s) => s.id === this.selection?.id);
      if (found) selectedStaff = { ...found };
    } else if (this.selection?.type === 'plot') {
      selectedPlot = getPlotById(this.selection?.id) ?? null;
    }

    let disconnectedCount = 0;
    let brokenCount = 0;
    let outOfStockCount = 0;
    for (const b of this.buildings) {
      if (b.kind === 'entrance' || b.kind === 'trash_bin' || isSceneryKind(b.kind)) continue;
      if (!b.connected) disconnectedCount++;
      if (b.broken) brokenCount++;
      if (isShopKind(b.kind) && b.stock <= 0) outOfStockCount++;
    }

    let avgReview = 0;
    if (this.reviews.length > 0) {
      let s = 0;
      for (const r of this.reviews) s += r.rating;
      avgReview = Math.round((s / this.reviews.length) * 10) / 10;
    }

    const levelDef = getParkLevelDefForXp(this.parkXp);
    const nextLevelDef = getNextParkLevelDef(levelDef.level);
    const missions = evaluateMissions(this, this.activeMissionIds);
    const claimableMissionCount = missions.filter((m) => m.completed).length;

    const groupMap = new Map<
      BuildableKind,
      { count: number; totalPrice: number; totalFair: number; dailyRevenue: number }
    >();
    for (const b of this.buildings) {
      if (b.kind === 'entrance') continue;
      if (!isRideKind(b.kind) && !isShopKind(b.kind)) continue;
      const prev = groupMap.get(b.kind) ?? {
        count: 0,
        totalPrice: 0,
        totalFair: 0,
        dailyRevenue: 0,
      };
      prev.count += 1;
      prev.totalPrice += b.price;
      prev.totalFair += getEffectiveFairPrice(b.kind, b.level);
      prev.dailyRevenue += b.dailyRevenue;
      groupMap.set(b.kind, prev);
    }

    const priceGroups: PriceGroupSummary[] = [];
    for (const [kind, stats] of groupMap.entries()) {
      const def = BUILDING_CATALOG[kind];
      priceGroups.push({
        kind,
        name: def.name,
        category: def.category === 'ride' ? 'ride' : 'shop',
        count: stats.count,
        price: Math.round(stats.totalPrice / stats.count),
        minPrice: def.minPrice,
        maxPrice: def.maxPrice,
        fairPrice: Math.round(stats.totalFair / stats.count),
        dailyRevenue: Math.round(stats.dailyRevenue),
      });
    }
    priceGroups.sort((a, b) => {
      if (a.category !== b.category) return a.category === 'ride' ? -1 : 1;
      return a.name.localeCompare(b.name, 'pt-BR');
    });

    const starTiers = this.evaluateStarTiers();

    return {
      gameMode: this.gameMode,
      activeSlot: this.activeSlot,
      money: Math.round(this.money),
      visitorCount: this.visitors.length,
      parkRating: this.cachedRating,
      ratingBreakdown: { ...this.cachedBreakdown },
      parkLevel: levelDef.level,
      parkLevelTitle: levelDef.title,
      parkXp: Math.floor(this.parkXp),
      currentLevelMinXp: levelDef.minXp,
      nextLevelXp: nextLevelDef ? nextLevelDef.minXp : null,
      sceneryScore: this.totalSceneryScore,
      recentLevelUp: this.recentLevelUp ? { ...this.recentLevelUp } : null,
      day: this.day,
      hour,
      minute,
      dayFraction: this.getDayFraction(),
      weather: this.weather,
      activeEvent: this.activeEvent ? this.getEventLiveState(this.activeEvent) : null,
      speed: this.speed,
      entrancePrice: entrance.price,
      totalEntered: this.totalEntered,
      selectedBuilding,
      selectedVisitor,
      selectedStaff,
      selectedPlot,
      unlockedPlots: Array.from(this.unlockedPlots),
      staff: this.staff.map((s) => ({ ...s })),
      dailyStaffWages: this.getDailyStaffWages(),
      dailyUpkeep: this.getDailyUpkeep(),
      serviceUpgrades: { ...this.serviceUpgrades },
      research: { ...this.research },
      parkStars: this.parkStars,
      prestigeCount: this.prestigeCount,
      starTiers,
      thematicZones: this.thematicZones.map((z) => ({ ...z })),
      eventBonusDayActive: this.eventBonusDayUntil >= this.day,
      currentDayFinance: { ...this.currentDayFinance },
      financeHistory: this.financeHistory.map((r) => ({ ...r })),
      priceGroups,
      missions,
      claimableMissionCount,
      disconnectedCount,
      brokenCount,
      outOfStockCount,
      litterCount: this.getTotalLitterCount(),
      rideCount: this.getConnectedRideCount(),
      reviews: this.reviews.slice(0, 20),
      averageReviewRating: avgReview,
      hasSave: this.hasSavedGame(),
      lastSavedAt: this.lastSavedAt,
    };
  }
}
