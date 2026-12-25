export type GameScreen = 'TITLE_MENU' | 'PLAYING' | 'PAUSED';

export type GameMode = 'career' | 'sandbox';

export type BuildingRotation = 0 | 1 | 2 | 3;

export type PathStyle = 'stone' | 'brick' | 'wood' | 'bridge';

export type WeatherType = 'sunny' | 'rainy' | 'snowy';

export type ParkEventKind =
  | 'busy_weekend'
  | 'quality_inspection'
  | 'food_festival'
  | 'family_day'
  | 'winter_festival'
  | 'halloween_night';

export interface ActiveParkEvent {
  kind: ParkEventKind;
  title: string;
  description: string;
  day: number;
  goalLabel?: string;
  current?: number;
  target?: number;
  rewardMoney?: number;
  rewardXp?: number;
  completed?: boolean;
}

export interface DailyFinanceRecord {
  day: number;
  entranceIncome: number;
  rideIncome: number;
  shopIncome: number;
  bonusIncome: number;
  upkeepExpense: number;
  staffWages: number;
  repairAndRestockExpense: number;
  constructionExpense: number;
}

export interface MissionProgress {
  id: string;
  title: string;
  description: string;
  current: number;
  target: number;
  completed: boolean;
  rewardMoney: number;
  rewardXp: number;
}

export interface LandPlotDef {
  id: string;
  px: number; // 0..2
  py: number; // 0..2
  x: number;
  y: number;
  width: number;
  height: number;
  name: string;
  cost: number;
  minLevel?: number;
  starterUnlocked: boolean;
}

export interface SaveSlotSummary {
  slot: number;
  exists: boolean;
  mode: GameMode;
  day: number;
  money: number;
  parkLevel: number;
  parkRating: number;
  parkStars: number;
  prestigeCount: number;
  buildingCount: number;
  savedAt: number | null;
}

export type BuildingKind =
  | 'entrance'
  // Rides (19)
  | 'carousel'
  | 'teacups'
  | 'rainbow_slide'
  | 'mirror_maze'
  | 'mini_train'
  | 'ferris_wheel'
  | 'bumper_cars'
  | 'wave_swinger'
  | 'samba_disc'
  | 'haunted_house'
  | 'viking_ship'
  | 'panoramic_tower'
  | 'cinema_4d'
  | 'drop_tower'
  | 'kamikaze'
  | 'water_splash'
  | 'space_simulator'
  | 'roller_coaster'
  | 'mega_looping'
  // Services & Shops (7)
  | 'food_stall'
  | 'drink_stall'
  | 'ice_cream_stall'
  | 'souvenir_shop'
  | 'pizzeria'
  | 'restroom'
  | 'trash_bin'
  // Scenery / Paisagens (15)
  | 'flower_bed'
  | 'park_tree'
  | 'bench'
  | 'picnic_table'
  | 'food_court_umbrella'
  | 'hedge_fence'
  | 'park_map'
  | 'lamp_post'
  | 'park_arch'
  | 'cherry_tree'
  | 'koi_pond'
  | 'fountain'
  | 'festival_banners'
  | 'garden_gazebo'
  | 'sun_obelisk'
  | 'statue'
  | 'light_fountain';

export type BuildableKind = Exclude<BuildingKind, 'entrance'>;

export type ToolId = 'select' | 'path' | BuildableKind | 'move' | 'demolish';

export type ToolbarCategory = 'ride' | 'service' | 'scenery';

export type BuildingCategory = 'path' | 'ride' | 'shop' | 'utility' | 'scenery';

export type GameSpeed = 0 | 1 | 2 | 4;

export type StaffRole = 'janitor' | 'mechanic' | 'stocker';

export type ServiceUpgradeKey = 'maintenance' | 'logistics' | 'training';

export interface ServiceUpgrades {
  maintenance: number; // 0..3 (reduces ride wear & speeds repairs)
  logistics: number; // 0..3 (increases shop stock & reduces restock cost)
  training: number; // 0..3 (increases staff speed & efficiency)
}

export type ResearchKey =
  | 'solar_grid'
  | 'national_marketing'
  | 'express_lanes'
  | 'vip_academy';

export interface ParkResearchState {
  solar_grid: number; // 0..5 (-12% daily upkeep per level)
  national_marketing: number; // 0..5 (+12% visitor flow & cap per level)
  express_lanes: number; // 0..4 (+10% ride revenue & faster ride cycles)
  vip_academy: number; // 0..4 (+15% staff speed & -10% wear per level)
}

export type ThematicZoneId =
  | 'food_plaza'
  | 'thrill_zone'
  | 'garden_avenue'
  | 'family_village';

export interface ThematicZoneStatus {
  id: ThematicZoneId;
  name: string;
  description: string;
  bonusLabel: string;
  completed: boolean;
  progressText: string;
  buildingIds: string[];
}

export interface ParkStarCriteria {
  label: string;
  met: boolean;
  currentText: string;
}

export interface ParkStarTierStatus {
  stars: number;
  title: string;
  unlocked: boolean;
  criteria: ParkStarCriteria[];
}

export interface ParkLevelDef {
  level: number;
  title: string;
  minXp: number;
  rewardMoney: number;
  maxVisitorCapBonus: number;
  unlocks: string[];
}

export interface LevelUpEvent {
  level: number;
  title: string;
  rewardMoney: number;
  unlocks: string[];
  triggeredAt: number;
}

export interface GridPoint {
  x: number;
  y: number;
}

export interface BuildingDef {
  kind: BuildableKind;
  name: string;
  shortName: string;
  category: Exclude<BuildingCategory, 'path'>;
  unlockLevel: number;
  cost: number;
  width: number;
  height: number;
  defaultPrice: number;
  minPrice: number;
  maxPrice: number;
  fairPrice: number;
  upkeepPerDay: number;
  capacity: number;
  maxQueue: number;
  cycleDuration: number; // seconds
  excitement: number; // 0..100 for rides
  baseQuality: number; // 0..100 for rides
  wearPerCycle: number; // condition lost per cycle for rides
  repairCost: number; // full repair cost for broken ride
  maxStock: number; // >0 for shops
  restockCost: number; // full restock cost for shops
  coverageRadius?: number; // for trash_bin and scenery
  beautyValue?: number; // for scenery
  restores: {
    fun?: number;
    hunger?: number;
    thirst?: number;
    bladder?: number;
    happiness?: number;
  };
  hotkey: string;
  description: string;
  accentColor: string;
}

export interface BuildingInstance {
  id: string;
  kind: BuildingKind;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: BuildingRotation;
  level: 1 | 2 | 3;
  price: number;
  totalRevenue: number;
  dailyRevenue: number;
  totalUses: number;
  currentRiders: string[];
  queue: string[];
  cycleTimer: number;
  animPhase: number;
  builtAt: number;
  connected: boolean;
  // Ride wear & quality
  quality: number;
  condition: number;
  broken: boolean;
  // Shop inventory
  stock: number;
  maxStock: number;
}

export interface StaffMember {
  id: string;
  role: StaffRole;
  name: string;
  x: number;
  y: number;
  path: GridPoint[];
  pathIndex: number;
  state: 'PATROLLING' | 'MOVING_TO_TASK' | 'WORKING';
  targetBuildingId: string | null;
  targetLitterKey: string | null;
  workTimer: number;
  /** Throttle da reavaliação de tarefas urgentes (segundos restantes). */
  taskCheckTimer: number;
  taskLabel: string;
  tasksCompleted: number;
  /** Dia da contratação (isenta do salário na primeira virada). */
  hiredOnDay?: number;
  walkPhase: number;
}

export interface TreeProp {
  x: number;
  y: number;
  variant: 0 | 1 | 2;
  scale: number;
}

export type VisitorState = 'WALKING' | 'QUEUING' | 'USING_BUILDING' | 'LEAVING';

export type UrgentNeed =
  | 'none'
  | 'hunger'
  | 'thirst'
  | 'bladder'
  | 'fun'
  | 'queue'
  | 'angry'
  | 'happy';

export interface Visitor {
  id: string;
  name: string;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  speed: number;
  shirtColor: string;
  pantsColor: string;
  hairColor: string;
  skinColor: string;
  hasBalloon: boolean;
  balloonColor: string;
  hasUmbrella: boolean;
  umbrellaColor: string;
  money: number;
  /** Gerado sem pagar entrada (starter/demo/pós-load): orçamento limitado. */
  freeSpawn?: boolean;
  hunger: number;
  thirst: number;
  fun: number;
  bladder: number;
  happiness: number;
  state: VisitorState;
  targetBuildingId: string | null;
  usingBuildingId: string | null;
  queuingBuildingId: string | null;
  queueWaitTime: number;
  useTimer: number;
  path: GridPoint[];
  pathIndex: number;
  thought: string;
  urgentNeed: UrgentNeed;
  ridesTaken: number;
  timeInPark: number;
  walkPhase: number;
  lastVisitedIds: string[];
  carryingTrash: boolean;
  maxQueueWait: number;
  overpricedCount: number;
  sawLitterCount: number;
  sawBrokenCount: number;
  sawOutOfStockCount: number;
  unmetNeedCount: number;
  /** Espera antes de redecidir objetivo sem rota (evita BFS todo frame). */
  goalRetryTimer: number;
  /** Cooldown entre penalidades de necessidade/preço/quebra (segundos). */
  penaltyCooldownTimer: number;
  favoriteRideName: string | null;
}

export interface ParkReview {
  id: string;
  visitorName: string;
  rating: number;
  comment: string;
  day: number;
  timeLabel: string;
  category: 'positive' | 'mixed' | 'negative';
}

export interface FloatingText {
  id: number;
  gridX: number;
  gridY: number;
  zOffset: number;
  text: string;
  color: string;
  age: number;
  duration: number;
}

export interface Particle {
  gridX: number;
  gridY: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  color: string;
  size: number;
  age: number;
  duration: number;
}

export type SelectionTarget =
  | { type: 'building'; id: string }
  | { type: 'visitor'; id: string }
  | { type: 'staff'; id: string }
  | { type: 'plot'; id: string }
  | null;

export interface PriceGroupSummary {
  kind: BuildableKind;
  name: string;
  category: 'ride' | 'shop';
  count: number;
  price: number;
  minPrice: number;
  maxPrice: number;
  fairPrice: number;
  dailyRevenue: number;
}

export interface HudSnapshot {
  gameMode: GameMode;
  activeSlot: number;
  money: number;
  visitorCount: number;
  parkRating: number;
  ratingBreakdown: {
    rides: number;
    needs: number;
    prices: number;
    cleanliness: number;
  };
  parkLevel: number;
  parkLevelTitle: string;
  parkXp: number;
  currentLevelMinXp: number;
  nextLevelXp: number | null;
  sceneryScore: number;
  recentLevelUp: LevelUpEvent | null;
  day: number;
  hour: number;
  minute: number;
  dayFraction: number; // 0..1 across 08:00..22:00
  weather: WeatherType;
  activeEvent: ActiveParkEvent | null;
  speed: GameSpeed;
  entrancePrice: number;
  totalEntered: number;
  selectedBuilding: BuildingInstance | null;
  selectedVisitor: Visitor | null;
  selectedStaff: StaffMember | null;
  selectedPlot: LandPlotDef | null;
  unlockedPlots: string[];
  staff: StaffMember[];
  dailyStaffWages: number;
  dailyUpkeep: number;
  serviceUpgrades: ServiceUpgrades;
  research: ParkResearchState;
  parkStars: number;
  prestigeCount: number;
  starTiers: ParkStarTierStatus[];
  thematicZones: ThematicZoneStatus[];
  eventBonusDayActive: boolean;
  currentDayFinance: DailyFinanceRecord;
  financeHistory: DailyFinanceRecord[];
  priceGroups: PriceGroupSummary[];
  missions: MissionProgress[];
  claimableMissionCount: number;
  disconnectedCount: number;
  brokenCount: number;
  outOfStockCount: number;
  litterCount: number;
  rideCount: number;
  reviews: ParkReview[];
  averageReviewRating: number;
  hasSave: boolean;
  lastSavedAt: number | null;
}

export interface SaveDataV3 {
  version: 1 | 2 | 3 | 4 | 5;
  savedAt: number;
  /** Próximo sufixo numérico para gerar IDs. Ausente em saves antigos. */
  nextId?: number;
  gameMode?: GameMode;
  money: number;
  day: number;
  dayTime: number;
  weather?: WeatherType;
  activeEvent?: ActiveParkEvent | null;
  totalEntered: number;
  parkXp?: number;
  parkLevel?: number;
  unlockedPlots?: string[];
  currentDayFinance?: DailyFinanceRecord;
  financeHistory?: DailyFinanceRecord[];
  completedMissionIds?: string[];
  activeMissionIds?: string[];
  paths: Array<GridPoint & { style?: PathStyle }>;
  trees: TreeProp[];
  litter?: Array<{ x: number; y: number; count: number }>;
  reviews?: ParkReview[];
  serviceUpgrades?: ServiceUpgrades;
  research?: ParkResearchState;
  parkStars?: number;
  /** Nota do parque (0-100) no momento do save, para a tela de slots. */
  parkRating?: number;
  prestigeCount?: number;
  eventBonusDayUntil?: number;
  /** Progresso do evento do dia. Ausente em saves antigos. */
  eventRidesToday?: number;
  eventShopSalesToday?: number;
  /** Contadores vitalícios de missões (demolir não apaga progresso). */
  lifetimeRideUses?: number;
  lifetimeUpgradedBuildings?: number;
  lifetimeMaxLevelBuildings?: number;
  staff?: Array<{
    id: string;
    role: StaffRole;
    name: string;
    tasksCompleted?: number;
    /** Dia da contratação: isenta do salário na primeira virada de dia. */
    hiredOnDay?: number;
  }>;
  buildings: Array<{
    id: string;
    kind: BuildingKind;
    x: number;
    y: number;
    rotation?: BuildingRotation;
    level?: 1 | 2 | 3;
    price: number;
    totalRevenue: number;
    dailyRevenue?: number;
    totalUses: number;
    quality?: number;
    condition?: number;
    broken?: boolean;
    stock?: number;
  }>;
}
