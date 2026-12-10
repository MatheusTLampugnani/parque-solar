import {
  BuildableKind,
  BuildingDef,
  BuildingKind,
  LandPlotDef,
  ParkEventKind,
  ParkLevelDef,
  PathStyle,
  ResearchKey,
  ServiceUpgradeKey,
  ServiceUpgrades,
  StaffRole,
  ThematicZoneId,
} from './types';

export const GRID_SIZE = 18;
export const PLOT_SIZE = 6;
export const ENTRANCE_POS = { x: 8, y: 17 };
export const PATH_COST = 15;
export const STARTING_MONEY = 950;
export const SANDBOX_STARTING_MONEY = 50000;
export const DAY_DURATION_SEC = 180; // Deliberate, relaxed 3-minute days at 1x
export const SAVE_STORAGE_KEY = 'parque_solar_save_v1';
export const SAVE_SLOT_COUNT = 3;

export const PATH_STYLES_CATALOG: Record<
  PathStyle,
  {
    id: PathStyle;
    label: string;
    top: string;
    left: string;
    right: string;
    detail: string;
  }
> = {
  stone: {
    id: 'stone',
    label: 'Pedra',
    top: '#EAE1CC',
    left: '#D5C8AD',
    right: '#C4B596',
    detail: 'rgba(138, 122, 96, 0.24)',
  },
  brick: {
    id: 'brick',
    label: 'Tijolo',
    top: '#D98A6C',
    left: '#BD6E52',
    right: '#A55B41',
    detail: 'rgba(92, 41, 24, 0.26)',
  },
  wood: {
    id: 'wood',
    label: 'Madeira',
    top: '#CFA16E',
    left: '#B28252',
    right: '#986C40',
    detail: 'rgba(92, 56, 22, 0.28)',
  },
  bridge: {
    id: 'bridge',
    label: 'Passarela',
    top: '#C7925B',
    left: '#8B5A2B',
    right: '#6E451F',
    detail: 'rgba(56, 33, 12, 0.32)',
  },
};

export const LAND_PLOTS: LandPlotDef[] = [
  {
    id: 'plot_0_0',
    px: 0,
    py: 0,
    x: 0,
    y: 0,
    width: 6,
    height: 6,
    name: 'Bosque Noroeste',
    cost: 1950,
    minLevel: 4,
    starterUnlocked: false,
  },
  {
    id: 'plot_1_0',
    px: 1,
    py: 0,
    x: 6,
    y: 0,
    width: 6,
    height: 6,
    name: 'Alameda Norte',
    cost: 1450,
    minLevel: 3,
    starterUnlocked: false,
  },
  {
    id: 'plot_2_0',
    px: 2,
    py: 0,
    x: 12,
    y: 0,
    width: 6,
    height: 6,
    name: 'Mirante Nordeste',
    cost: 1950,
    minLevel: 4,
    starterUnlocked: false,
  },
  {
    id: 'plot_0_1',
    px: 0,
    py: 1,
    x: 0,
    y: 6,
    width: 6,
    height: 6,
    name: 'Ala Oeste',
    cost: 1100,
    minLevel: 2,
    starterUnlocked: false,
  },
  {
    id: 'plot_1_1',
    px: 1,
    py: 1,
    x: 6,
    y: 6,
    width: 6,
    height: 6,
    name: 'Praça Central',
    cost: 0,
    starterUnlocked: true,
  },
  {
    id: 'plot_2_1',
    px: 2,
    py: 1,
    x: 12,
    y: 6,
    width: 6,
    height: 6,
    name: 'Ala Leste',
    cost: 1100,
    minLevel: 2,
    starterUnlocked: false,
  },
  {
    id: 'plot_0_2',
    px: 0,
    py: 2,
    x: 0,
    y: 12,
    width: 6,
    height: 6,
    name: 'Jardim Sudoeste',
    cost: 750,
    minLevel: 1,
    starterUnlocked: false,
  },
  {
    id: 'plot_1_2',
    px: 1,
    py: 2,
    x: 6,
    y: 12,
    width: 6,
    height: 6,
    name: 'Portão Principal',
    cost: 0,
    starterUnlocked: true,
  },
  {
    id: 'plot_2_2',
    px: 2,
    py: 2,
    x: 12,
    y: 12,
    width: 6,
    height: 6,
    name: 'Jardim Sudeste',
    cost: 750,
    minLevel: 1,
    starterUnlocked: false,
  },
];

export function buildOuterRingPlots(
  ring: 1 | 2,
  baseCost: number,
  stepCost: number,
  minLevel: number
): LandPlotDef[] {
  const minP = -ring;
  const maxPx = 2 + ring;
  const maxPy = 2;
  const plots: LandPlotDef[] = [];
  let idx = 0;

  for (let py = minP; py <= maxPy; py++) {
    for (let px = minP; px <= maxPx; px++) {
      const onOuterEdge = px === minP || px === maxPx || py === minP;
      if (!onOuterEdge) continue;
      const distFromEntrance = Math.abs(px - 1) + Math.abs(py - 2);
      plots.push({
        id: `plot_${px}_${py}`,
        px,
        py,
        x: px * PLOT_SIZE,
        y: py * PLOT_SIZE,
        width: PLOT_SIZE,
        height: PLOT_SIZE,
        name: `Setor Externo ${ring === 1 ? 'I' : 'II'}-${++idx}`,
        cost: baseCost + distFromEntrance * stepCost,
        minLevel,
        starterUnlocked: false,
      });
    }
  }
  return plots;
}

export const RING_1_PLOTS: LandPlotDef[] = buildOuterRingPlots(1, 2400, 220, 4);
export const RING_2_PLOTS: LandPlotDef[] = buildOuterRingPlots(2, 4200, 300, 6);
export const ALL_LAND_PLOTS: LandPlotDef[] = [...LAND_PLOTS, ...RING_1_PLOTS, ...RING_2_PLOTS];

export function getVisiblePlots(unlockedPlots: Set<string>): LandPlotDef[] {
  const allCoreUnlocked = LAND_PLOTS.every((p) => unlockedPlots.has(p.id));
  if (!allCoreUnlocked) return LAND_PLOTS;
  const allRing1Unlocked = RING_1_PLOTS.every((p) => unlockedPlots.has(p.id));
  if (!allRing1Unlocked) return [...LAND_PLOTS, ...RING_1_PLOTS];
  return ALL_LAND_PLOTS;
}

export function getPlotById(plotId: string): LandPlotDef | null {
  return ALL_LAND_PLOTS.find((p) => p.id === plotId) ?? null;
}

export function getIslandBounds(plots: LandPlotDef[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
} {
  let minX = 0;
  let maxX = GRID_SIZE;
  let minY = 0;
  let maxY = GRID_SIZE;
  for (const p of plots) {
    if (p.x < minX) minX = p.x;
    if (p.x + p.width > maxX) maxX = p.x + p.width;
    if (p.y < minY) minY = p.y;
    if (p.y + p.height > maxY) maxY = p.y + p.height;
  }
  return { minX, maxX, minY, maxY };
}

export function getPlotForTile(
  gx: number,
  gy: number,
  unlockedPlots?: Set<string>
): LandPlotDef | null {
  const px = Math.floor(gx / PLOT_SIZE);
  const py = Math.floor(gy / PLOT_SIZE);
  const pool = unlockedPlots ? getVisiblePlots(unlockedPlots) : ALL_LAND_PLOTS;
  return pool.find((p) => p.px === px && p.py === py) ?? null;
}

export const PARK_EVENTS_CATALOG: Record<
  ParkEventKind,
  { kind: ParkEventKind; title: string; description: string }
> = {
  busy_weekend: {
    kind: 'busy_weekend',
    title: 'Mega Feriado',
    description: '+40% visitantes nos portões! Cumpra a meta de passeios para ganhar bônus.',
  },
  quality_inspection: {
    kind: 'quality_inspection',
    title: 'Visita do Inspetor VIP',
    description: 'Feche o dia com nota ≥ 80, até 3 lixos e 0 quebras para ganhar +R$ 1.200 e bônus!',
  },
  food_festival: {
    kind: 'food_festival',
    title: 'Festival Gastronômico',
    description: 'Lojas aceitam preços +20%! Cumpra a meta de vendas para ganhar bônus extra.',
  },
  family_day: {
    kind: 'family_day',
    title: 'Dia da Família',
    description: '+15% felicidade e +25% XP! Mantenha nota ≥ 78 e receba visitantes para bônus.',
  },
  winter_festival: {
    kind: 'winter_festival',
    title: 'Festival de Inverno ❄️',
    description: 'Neve caindo no parque! +25% vendas nas lojas. Cumpra a meta de vendas para bônus.',
  },
  halloween_night: {
    kind: 'halloween_night',
    title: 'Noite de Halloween 🎃',
    description: 'Clima misterioso! Cumpra a meta de passeios em atrações para ganhar prêmio especial.',
  },
};

export const PARK_LEVELS: ParkLevelDef[] = [
  {
    level: 1,
    title: 'Parque de Bairro',
    minXp: 0,
    rewardMoney: 0,
    maxVisitorCapBonus: 0,
    unlocks: [
      'Carrossel',
      'Lanchonete, Bebidas, Banheiro e Lixeira',
      'Flores, Árvore, Banco e Cerca Viva',
    ],
  },
  {
    level: 2,
    title: 'Parque Familiar',
    minXp: 300,
    rewardMoney: 180,
    maxVisitorCapBonus: 12,
    unlocks: [
      'Xícaras Malucas, Trem do Parque e Roda-Gigante',
      'Sorveteria, Poste Clássico e Arco Decorativo',
      'Funcionários: Zelador e Mecânico',
    ],
  },
  {
    level: 3,
    title: 'Parque da Cidade',
    minXp: 820,
    rewardMoney: 260,
    maxVisitorCapBonus: 24,
    unlocks: [
      'Bate-Bate, Chapéu Mexicano e Casa Mal-Assombrada (coberta)',
      'Loja de Lembranças e Fonte D’Água',
      'Repositor e Upgrade: Logística e Estoque',
    ],
  },
  {
    level: 4,
    title: 'Parque Regional',
    minXp: 1650,
    rewardMoney: 380,
    maxVisitorCapBonus: 38,
    unlocks: [
      'Barco Viking e Cinema 4D (coberto)',
      'Pizzaria Artesanal',
      'Upgrade: Manutenção Preventiva',
    ],
  },
  {
    level: 5,
    title: 'Parque Temático',
    minXp: 2900,
    rewardMoney: 500,
    maxVisitorCapBonus: 54,
    unlocks: [
      'Torre de Queda e Splash Aquático',
      'Estátua Solar',
      'Upgrade: Treinamento da Equipe',
    ],
  },
  {
    level: 6,
    title: 'Parque Solar Lendário',
    minXp: 4600,
    rewardMoney: 750,
    maxVisitorCapBonus: 75,
    unlocks: ['Montanha-Russa (atração principal do parque)'],
  },
];

export const MAX_PARK_LEVEL = PARK_LEVELS[PARK_LEVELS.length - 1].level;

export function getParkLevelDefForXp(xp: number): ParkLevelDef {
  let current = PARK_LEVELS[0];
  for (const def of PARK_LEVELS) {
    if (xp >= def.minXp) {
      current = def;
    } else {
      break;
    }
  }
  return current;
}

export function getNextParkLevelDef(level: number): ParkLevelDef | null {
  return PARK_LEVELS.find((d) => d.level === level + 1) ?? null;
}

export const BUILDING_CATALOG: Record<BuildableKind, BuildingDef> = {
  // === ATRAÇÕES (RIDES) ===
  carousel: {
    kind: 'carousel',
    name: 'Carrossel',
    shortName: 'Carrossel',
    category: 'ride',
    unlockLevel: 1,
    cost: 420,
    width: 2,
    height: 2,
    defaultPrice: 12,
    minPrice: 0,
    maxPrice: 50,
    fairPrice: 14,
    upkeepPerDay: 24,
    capacity: 6,
    maxQueue: 12,
    cycleDuration: 8,
    excitement: 60,
    baseQuality: 76,
    wearPerCycle: 5.5,
    repairCost: 85,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 40 },
    hotkey: '2',
    description: 'Clássico familiar confiável que agrada todos os visitantes.',
    accentColor: '#E54D3C',
  },
  teacups: {
    kind: 'teacups',
    name: 'Xícaras Malucas',
    shortName: 'Xícaras',
    category: 'ride',
    unlockLevel: 2,
    cost: 740,
    width: 2,
    height: 2,
    defaultPrice: 15,
    minPrice: 0,
    maxPrice: 58,
    fairPrice: 18,
    upkeepPerDay: 32,
    capacity: 8,
    maxQueue: 14,
    cycleDuration: 7.5,
    excitement: 68,
    baseQuality: 80,
    wearPerCycle: 6.2,
    repairCost: 110,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 48 },
    hotkey: '3',
    description: 'Xícaras coloridas giratórias que encantam famílias e jovens.',
    accentColor: '#EC4899',
  },
  ferris_wheel: {
    kind: 'ferris_wheel',
    name: 'Roda-Gigante',
    shortName: 'Roda-Gigante',
    category: 'ride',
    unlockLevel: 2,
    cost: 980,
    width: 2,
    height: 2,
    defaultPrice: 19,
    minPrice: 0,
    maxPrice: 68,
    fairPrice: 22,
    upkeepPerDay: 42,
    capacity: 8,
    maxQueue: 14,
    cycleDuration: 9.5,
    excitement: 74,
    baseQuality: 82,
    wearPerCycle: 6.4,
    repairCost: 135,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 54 },
    hotkey: '4',
    description: 'Vista panorâmica do parque com alta capacidade e passeio relaxante.',
    accentColor: '#2E86DE',
  },
  bumper_cars: {
    kind: 'bumper_cars',
    name: 'Bate-Bate',
    shortName: 'Bate-Bate',
    category: 'ride',
    unlockLevel: 3,
    cost: 1450,
    width: 2,
    height: 2,
    defaultPrice: 23,
    minPrice: 0,
    maxPrice: 80,
    fairPrice: 26,
    upkeepPerDay: 54,
    capacity: 10,
    maxQueue: 16,
    cycleDuration: 8.5,
    excitement: 80,
    baseQuality: 85,
    wearPerCycle: 7.4,
    repairCost: 160,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 60 },
    hotkey: '5',
    description: 'Pista elétrica de carrinhos que gera risadas e movimenta grandes filas.',
    accentColor: '#9333EA',
  },
  viking_ship: {
    kind: 'viking_ship',
    name: 'Barco Viking',
    shortName: 'Barco Viking',
    category: 'ride',
    unlockLevel: 4,
    cost: 1850,
    width: 2,
    height: 2,
    defaultPrice: 27,
    minPrice: 0,
    maxPrice: 92,
    fairPrice: 31,
    upkeepPerDay: 66,
    capacity: 8,
    maxQueue: 16,
    cycleDuration: 8.5,
    excitement: 86,
    baseQuality: 88,
    wearPerCycle: 8.2,
    repairCost: 185,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 66 },
    hotkey: '6',
    description: 'Balanço radical em pêndulo que empolga os visitantes.',
    accentColor: '#8B5A2B',
  },
  drop_tower: {
    kind: 'drop_tower',
    name: 'Torre de Queda',
    shortName: 'Torre Queda',
    category: 'ride',
    unlockLevel: 5,
    cost: 2600,
    width: 2,
    height: 2,
    defaultPrice: 34,
    minPrice: 0,
    maxPrice: 110,
    fairPrice: 38,
    upkeepPerDay: 84,
    capacity: 10,
    maxQueue: 18,
    cycleDuration: 8.5,
    excitement: 92,
    baseQuality: 92,
    wearPerCycle: 9.0,
    repairCost: 225,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 72 },
    hotkey: '7',
    description: 'Queda livre de tirar o fôlego que atrai fãs de adrenalina.',
    accentColor: '#0EA5E9',
  },
  roller_coaster: {
    kind: 'roller_coaster',
    name: 'Montanha-Russa',
    shortName: 'Mont. Russa',
    category: 'ride',
    unlockLevel: 6,
    cost: 4100,
    width: 3,
    height: 3,
    defaultPrice: 46,
    minPrice: 0,
    maxPrice: 145,
    fairPrice: 52,
    upkeepPerDay: 120,
    capacity: 12,
    maxQueue: 20,
    cycleDuration: 9,
    excitement: 98,
    baseQuality: 96,
    wearPerCycle: 9.8,
    repairCost: 270,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 82 },
    hotkey: '8',
    description: 'A grande estrela do parque! Atrai multidões e gera o maior lucro.',
    accentColor: '#F29F05',
  },
  mini_train: {
    kind: 'mini_train',
    name: 'Trem do Parque',
    shortName: 'Trem',
    category: 'ride',
    unlockLevel: 2,
    cost: 860,
    width: 2,
    height: 2,
    defaultPrice: 17,
    minPrice: 0,
    maxPrice: 64,
    fairPrice: 20,
    upkeepPerDay: 36,
    capacity: 8,
    maxQueue: 14,
    cycleDuration: 7.5,
    excitement: 70,
    baseQuality: 78,
    wearPerCycle: 5.5,
    repairCost: 115,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 52 },
    hotkey: '4',
    description: 'Maria-fumaça charmosa que passeia por um circuito oval soltando fumaça.',
    accentColor: '#DC2626',
  },
  wave_swinger: {
    kind: 'wave_swinger',
    name: 'Chapéu Mexicano',
    shortName: 'Chapéu',
    category: 'ride',
    unlockLevel: 3,
    cost: 1250,
    width: 2,
    height: 2,
    defaultPrice: 21,
    minPrice: 0,
    maxPrice: 75,
    fairPrice: 24,
    upkeepPerDay: 48,
    capacity: 8,
    maxQueue: 16,
    cycleDuration: 8.0,
    excitement: 79,
    baseQuality: 83,
    wearPerCycle: 6.5,
    repairCost: 145,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 58 },
    hotkey: '6',
    description: 'Cadeirinhas suspensas que giram e inclinam no alto com vista do parque.',
    accentColor: '#F97316',
  },
  haunted_house: {
    kind: 'haunted_house',
    name: 'Casa Mal-Assombrada',
    shortName: 'Assombrada',
    category: 'ride',
    unlockLevel: 3,
    cost: 1550,
    width: 2,
    height: 2,
    defaultPrice: 24,
    minPrice: 0,
    maxPrice: 84,
    fairPrice: 28,
    upkeepPerDay: 56,
    capacity: 8,
    maxQueue: 16,
    cycleDuration: 8.5,
    excitement: 82,
    baseQuality: 86,
    wearPerCycle: 6.8,
    repairCost: 155,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 62 },
    hotkey: '7',
    description: 'Atração coberta cheia de sustos divertidos — imune à chuva!',
    accentColor: '#6D28D9',
  },
  cinema_4d: {
    kind: 'cinema_4d',
    name: 'Cinema 4D',
    shortName: 'Cinema 4D',
    category: 'ride',
    unlockLevel: 4,
    cost: 2150,
    width: 2,
    height: 2,
    defaultPrice: 30,
    minPrice: 0,
    maxPrice: 98,
    fairPrice: 34,
    upkeepPerDay: 72,
    capacity: 12,
    maxQueue: 18,
    cycleDuration: 9.0,
    excitement: 85,
    baseQuality: 89,
    wearPerCycle: 7.2,
    repairCost: 185,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 65 },
    hotkey: '9',
    description: 'Cúpula futurista coberta com alta capacidade e ótima receita em dias de chuva.',
    accentColor: '#0284C7',
  },
  water_splash: {
    kind: 'water_splash',
    name: 'Splash Aquático',
    shortName: 'Splash',
    category: 'ride',
    unlockLevel: 5,
    cost: 3150,
    width: 3,
    height: 2,
    defaultPrice: 38,
    minPrice: 0,
    maxPrice: 125,
    fairPrice: 44,
    upkeepPerDay: 92,
    capacity: 10,
    maxQueue: 20,
    cycleDuration: 9.0,
    excitement: 94,
    baseQuality: 93,
    wearPerCycle: 9.2,
    repairCost: 235,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 76 },
    hotkey: '0',
    description: 'Botes descem a cachoeira com grandes respingos! Faz sucesso no calor.',
    accentColor: '#06B6D4',
  },
  rainbow_slide: {
    kind: 'rainbow_slide',
    name: 'Tobogã Arco-Íris',
    shortName: 'Tobogã',
    category: 'ride',
    unlockLevel: 2,
    cost: 620,
    width: 2,
    height: 2,
    defaultPrice: 14,
    minPrice: 0,
    maxPrice: 55,
    fairPrice: 16,
    upkeepPerDay: 28,
    capacity: 8,
    maxQueue: 14,
    cycleDuration: 6.5,
    excitement: 68,
    baseQuality: 78,
    wearPerCycle: 5.0,
    repairCost: 105,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 48 },
    hotkey: '2',
    description: 'Escorregador gigante colorido com pistas rápidas que esvaziam filas.',
    accentColor: '#EC4899',
  },
  mirror_maze: {
    kind: 'mirror_maze',
    name: 'Casa dos Espelhos',
    shortName: 'Espelhos',
    category: 'ride',
    unlockLevel: 2,
    cost: 820,
    width: 2,
    height: 2,
    defaultPrice: 16,
    minPrice: 0,
    maxPrice: 62,
    fairPrice: 19,
    upkeepPerDay: 34,
    capacity: 8,
    maxQueue: 14,
    cycleDuration: 7.5,
    excitement: 72,
    baseQuality: 80,
    wearPerCycle: 5.4,
    repairCost: 120,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 52 },
    hotkey: '3',
    description: 'Tenda listrada coberta cheia de espelhos divertidos — imune à chuva!',
    accentColor: '#F43F5E',
  },
  samba_disc: {
    kind: 'samba_disc',
    name: 'Disco Samba',
    shortName: 'Disco Samba',
    category: 'ride',
    unlockLevel: 3,
    cost: 1350,
    width: 2,
    height: 2,
    defaultPrice: 22,
    minPrice: 0,
    maxPrice: 78,
    fairPrice: 25,
    upkeepPerDay: 50,
    capacity: 8,
    maxQueue: 16,
    cycleDuration: 8.0,
    excitement: 81,
    baseQuality: 85,
    wearPerCycle: 6.7,
    repairCost: 150,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 60 },
    hotkey: '4',
    description: 'Plataforma giratória neon que inclina e balança no ritmo da música.',
    accentColor: '#A855F7',
  },
  panoramic_tower: {
    kind: 'panoramic_tower',
    name: 'Torre Panorâmica',
    shortName: 'Mirante',
    category: 'ride',
    unlockLevel: 4,
    cost: 1980,
    width: 2,
    height: 2,
    defaultPrice: 28,
    minPrice: 0,
    maxPrice: 95,
    fairPrice: 32,
    upkeepPerDay: 68,
    capacity: 10,
    maxQueue: 16,
    cycleDuration: 8.5,
    excitement: 84,
    baseQuality: 88,
    wearPerCycle: 6.8,
    repairCost: 175,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 64 },
    hotkey: '5',
    description: 'Cabine envidraçada que sobe girando devagar com vista de todo o parque.',
    accentColor: '#14B8A6',
  },
  kamikaze: {
    kind: 'kamikaze',
    name: 'Kamikaze 360°',
    shortName: 'Kamikaze',
    category: 'ride',
    unlockLevel: 5,
    cost: 2850,
    width: 2,
    height: 2,
    defaultPrice: 36,
    minPrice: 0,
    maxPrice: 118,
    fairPrice: 41,
    upkeepPerDay: 88,
    capacity: 8,
    maxQueue: 18,
    cycleDuration: 8.5,
    excitement: 93,
    baseQuality: 92,
    wearPerCycle: 9.0,
    repairCost: 230,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 74 },
    hotkey: '6',
    description: 'Braços duplos que giram 360° no ar em direções opostas — pura adrenalina!',
    accentColor: '#E11D48',
  },
  space_simulator: {
    kind: 'space_simulator',
    name: 'Simulador Espacial',
    shortName: 'Simulador',
    category: 'ride',
    unlockLevel: 6,
    cost: 3600,
    width: 2,
    height: 2,
    defaultPrice: 42,
    minPrice: 0,
    maxPrice: 135,
    fairPrice: 48,
    upkeepPerDay: 105,
    capacity: 12,
    maxQueue: 18,
    cycleDuration: 9.0,
    excitement: 95,
    baseQuality: 94,
    wearPerCycle: 8.8,
    repairCost: 250,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 78 },
    hotkey: '7',
    description: 'Nave futurista coberta com efeitos espaciais — alta lotação mesmo na chuva.',
    accentColor: '#6366F1',
  },
  mega_looping: {
    kind: 'mega_looping',
    name: 'Mega Looping',
    shortName: 'Mega Loop',
    category: 'ride',
    unlockLevel: 6,
    cost: 4800,
    width: 3,
    height: 3,
    defaultPrice: 52,
    minPrice: 0,
    maxPrice: 160,
    fairPrice: 58,
    upkeepPerDay: 135,
    capacity: 12,
    maxQueue: 22,
    cycleDuration: 9.5,
    excitement: 99,
    baseQuality: 97,
    wearPerCycle: 10.2,
    repairCost: 300,
    maxStock: 0,
    restockCost: 0,
    restores: { fun: 86 },
    hotkey: '8',
    description: 'Montanha-russa radical com looping vertical iluminado à noite!',
    accentColor: '#F43F5E',
  },

  // === SERVIÇOS E LOJAS (SERVICES & SHOPS) ===
  food_stall: {
    kind: 'food_stall',
    name: 'Lanchonete',
    shortName: 'Lanche',
    category: 'shop',
    unlockLevel: 1,
    cost: 220,
    width: 1,
    height: 1,
    defaultPrice: 10,
    minPrice: 0,
    maxPrice: 36,
    fairPrice: 12,
    upkeepPerDay: 14,
    capacity: 4,
    maxQueue: 0,
    cycleDuration: 2.0,
    excitement: 0,
    baseQuality: 80,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 26,
    restockCost: 60,
    restores: { hunger: 70, thirst: -8, happiness: 7 },
    hotkey: '2',
    description: 'Mata a fome dos visitantes. Requer reabastecimento de estoque.',
    accentColor: '#D9483B',
  },
  drink_stall: {
    kind: 'drink_stall',
    name: 'Quiosque de Bebidas',
    shortName: 'Bebidas',
    category: 'shop',
    unlockLevel: 1,
    cost: 190,
    width: 1,
    height: 1,
    defaultPrice: 8,
    minPrice: 0,
    maxPrice: 32,
    fairPrice: 10,
    upkeepPerDay: 12,
    capacity: 4,
    maxQueue: 0,
    cycleDuration: 1.7,
    excitement: 0,
    baseQuality: 80,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 26,
    restockCost: 48,
    restores: { thirst: 78, bladder: -16, happiness: 6 },
    hotkey: '3',
    description: 'Sucos e refrigerantes gelados. Reabasteça quando o estoque acabar.',
    accentColor: '#1BA6B8',
  },
  restroom: {
    kind: 'restroom',
    name: 'Banheiros',
    shortName: 'Banheiro',
    category: 'utility',
    unlockLevel: 1,
    cost: 180,
    width: 1,
    height: 1,
    defaultPrice: 2,
    minPrice: 0,
    maxPrice: 15,
    fairPrice: 3,
    upkeepPerDay: 10,
    capacity: 5,
    maxQueue: 0,
    cycleDuration: 2.3,
    excitement: 0,
    baseQuality: 80,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    restores: { bladder: 94, happiness: 9 },
    hotkey: '4',
    description: 'Essencial para manter os visitantes confortáveis no parque.',
    accentColor: '#2A9D8F',
  },
  trash_bin: {
    kind: 'trash_bin',
    name: 'Lixeira',
    shortName: 'Lixeira',
    category: 'utility',
    unlockLevel: 1,
    cost: 45,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 2,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 3.5,
    restores: {},
    hotkey: '5',
    description: 'Evita que visitantes joguem lixo nos caminhos próximos (alcance de 3 blocos).',
    accentColor: '#3B82F6',
  },
  ice_cream_stall: {
    kind: 'ice_cream_stall',
    name: 'Sorveteria',
    shortName: 'Sorvete',
    category: 'shop',
    unlockLevel: 2,
    cost: 280,
    width: 1,
    height: 1,
    defaultPrice: 11,
    minPrice: 0,
    maxPrice: 38,
    fairPrice: 13,
    upkeepPerDay: 16,
    capacity: 4,
    maxQueue: 0,
    cycleDuration: 1.8,
    excitement: 0,
    baseQuality: 86,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 28,
    restockCost: 62,
    restores: { hunger: 36, thirst: 48, happiness: 12 },
    hotkey: '6',
    description: 'Alivia fome e sede ao mesmo tempo e deixa os visitantes mais felizes.',
    accentColor: '#F472B6',
  },
  souvenir_shop: {
    kind: 'souvenir_shop',
    name: 'Loja de Lembranças',
    shortName: 'Lembranças',
    category: 'shop',
    unlockLevel: 3,
    cost: 360,
    width: 1,
    height: 1,
    defaultPrice: 18,
    minPrice: 0,
    maxPrice: 55,
    fairPrice: 22,
    upkeepPerDay: 18,
    capacity: 4,
    maxQueue: 0,
    cycleDuration: 2.1,
    excitement: 0,
    baseQuality: 90,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 24,
    restockCost: 85,
    restores: { fun: 16, happiness: 14 },
    hotkey: '7',
    description: 'Vende balões e lembranças do parque com excelente margem de lucro.',
    accentColor: '#F59E0B',
  },
  pizzeria: {
    kind: 'pizzeria',
    name: 'Pizzaria Artesanal',
    shortName: 'Pizzaria',
    category: 'shop',
    unlockLevel: 4,
    cost: 420,
    width: 1,
    height: 1,
    defaultPrice: 16,
    minPrice: 0,
    maxPrice: 48,
    fairPrice: 19,
    upkeepPerDay: 22,
    capacity: 5,
    maxQueue: 0,
    cycleDuration: 2.2,
    excitement: 0,
    baseQuality: 92,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 34,
    restockCost: 82,
    restores: { hunger: 92, thirst: -6, happiness: 13 },
    hotkey: '8',
    description: 'Refeição completa com grande estoque e alto faturamento.',
    accentColor: '#EA580C',
  },

  // === PAISAGENS E DECORAÇÃO (SCENERY) ===
  flower_bed: {
    kind: 'flower_bed',
    name: 'Canteiro de Flores',
    shortName: 'Flores',
    category: 'scenery',
    unlockLevel: 1,
    cost: 35,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 1,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 2.5,
    beautyValue: 8,
    restores: {},
    hotkey: '2',
    description: 'Embeleza os caminhos próximos e melhora o humor dos visitantes.',
    accentColor: '#EC4899',
  },
  park_tree: {
    kind: 'park_tree',
    name: 'Árvore Ornamental',
    shortName: 'Árvore',
    category: 'scenery',
    unlockLevel: 1,
    cost: 50,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 1,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 2.8,
    beautyValue: 10,
    restores: {},
    hotkey: '3',
    description: 'Ipê florido que traz sombra, cor e aumenta a nota de paisagismo.',
    accentColor: '#22C55E',
  },
  bench: {
    kind: 'bench',
    name: 'Banco de Descanso',
    shortName: 'Banco',
    category: 'scenery',
    unlockLevel: 1,
    cost: 40,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 1,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 2.5,
    beautyValue: 7,
    restores: {},
    hotkey: '4',
    description: 'Permite que visitantes cansem menos e recuperem humor ao passar perto.',
    accentColor: '#A16207',
  },
  picnic_table: {
    kind: 'picnic_table',
    name: 'Mesa com Cadeiras',
    shortName: 'Mesas',
    category: 'scenery',
    unlockLevel: 1,
    cost: 55,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 1,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 2.6,
    beautyValue: 8,
    restores: {},
    hotkey: '4',
    description: 'Conjunto de mesa e cadeiras para montar sua praça de alimentação (tecla R gira).',
    accentColor: '#D97706',
  },
  food_court_umbrella: {
    kind: 'food_court_umbrella',
    name: 'Mesa com Guarda-Sol',
    shortName: 'Mesa c/ Sol',
    category: 'scenery',
    unlockLevel: 2,
    cost: 85,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 2,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 3.0,
    beautyValue: 11,
    restores: {},
    hotkey: '5',
    description: 'Mesa estilosa com cadeiras e guarda-sol listrado para praças de alimentação.',
    accentColor: '#E54D3C',
  },
  hedge_fence: {
    kind: 'hedge_fence',
    name: 'Cerca Viva',
    shortName: 'Cerca',
    category: 'scenery',
    unlockLevel: 1,
    cost: 25,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 0,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 2.0,
    beautyValue: 5,
    restores: {},
    hotkey: '5',
    description: 'Cerca verde aparada para emoldurar caminhos, jardins e praças (tecla R gira).',
    accentColor: '#16A34A',
  },
  lamp_post: {
    kind: 'lamp_post',
    name: 'Poste Clássico',
    shortName: 'Poste',
    category: 'scenery',
    unlockLevel: 2,
    cost: 70,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 2,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 3.2,
    beautyValue: 13,
    restores: {},
    hotkey: '6',
    description: 'Acende ao entardecer e ilumina os caminhos à noite, deixando o parque encantador.',
    accentColor: '#F59E0B',
  },
  park_arch: {
    kind: 'park_arch',
    name: 'Arco Decorativo',
    shortName: 'Arco',
    category: 'scenery',
    unlockLevel: 2,
    cost: 95,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 2,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 3.4,
    beautyValue: 16,
    restores: {},
    hotkey: '7',
    description: 'Arco festivo com bandeirinhas iluminadas para destacar áreas do parque.',
    accentColor: '#E54D3C',
  },
  fountain: {
    kind: 'fountain',
    name: 'Fonte D’Água',
    shortName: 'Fonte',
    category: 'scenery',
    unlockLevel: 3,
    cost: 180,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 4,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 3.8,
    beautyValue: 24,
    restores: {},
    hotkey: '8',
    description: 'Fonte ornamental animada que encanta visitantes em um amplo raio.',
    accentColor: '#0EA5E9',
  },
  statue: {
    kind: 'statue',
    name: 'Estátua Solar',
    shortName: 'Estátua',
    category: 'scenery',
    unlockLevel: 5,
    cost: 340,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 5,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 4.5,
    beautyValue: 38,
    restores: {},
    hotkey: '9',
    description: 'Monumento dourado de prestígio que eleva o visual de todo o parque.',
    accentColor: '#D97706',
  },
  park_map: {
    kind: 'park_map',
    name: 'Mapa do Parque',
    shortName: 'Mapa',
    category: 'scenery',
    unlockLevel: 1,
    cost: 75,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 1,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 2.5,
    beautyValue: 7,
    restores: {},
    hotkey: '5',
    description: 'Totem iluminado com o mapa do parque para orientar os visitantes.',
    accentColor: '#0EA5E9',
  },
  cherry_tree: {
    kind: 'cherry_tree',
    name: 'Cerejeira Florida',
    shortName: 'Cerejeira',
    category: 'scenery',
    unlockLevel: 2,
    cost: 95,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 1,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 2.8,
    beautyValue: 9,
    restores: {},
    hotkey: '6',
    description: 'Árvore ornamental com copa rosa florida que embeleza qualquer setor.',
    accentColor: '#EC4899',
  },
  koi_pond: {
    kind: 'koi_pond',
    name: 'Lago de Pedras',
    shortName: 'Lago',
    category: 'scenery',
    unlockLevel: 2,
    cost: 260,
    width: 2,
    height: 2,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 4,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 3.6,
    beautyValue: 22,
    restores: {},
    hotkey: '7',
    description: 'Lago ornamental com pedras, plantas aquáticas e ondulações na água.',
    accentColor: '#0284C7',
  },
  festival_banners: {
    kind: 'festival_banners',
    name: 'Arco Festivo',
    shortName: 'Bandeiras',
    category: 'scenery',
    unlockLevel: 3,
    cost: 135,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 2,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 3.0,
    beautyValue: 13,
    restores: {},
    hotkey: '8',
    description: 'Bandeirinhas coloridas e luzes festivas que brilham ao anoitecer.',
    accentColor: '#F59E0B',
  },
  garden_gazebo: {
    kind: 'garden_gazebo',
    name: 'Coreto de Jardim',
    shortName: 'Coreto',
    category: 'scenery',
    unlockLevel: 3,
    cost: 310,
    width: 2,
    height: 2,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 5,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 3.8,
    beautyValue: 26,
    restores: {},
    hotkey: '9',
    description: 'Pavilhão clássico para criar praças centrais charmosas entre as atrações.',
    accentColor: '#B45309',
  },
  sun_obelisk: {
    kind: 'sun_obelisk',
    name: 'Obelisco Solar',
    shortName: 'Obelisco',
    category: 'scenery',
    unlockLevel: 4,
    cost: 190,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 3,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 3.3,
    beautyValue: 17,
    restores: {},
    hotkey: '0',
    description: 'Monumento elegante com ponta dourada que valoriza áreas temáticas.',
    accentColor: '#CA8A04',
  },
  light_fountain: {
    kind: 'light_fountain',
    name: 'Show de Luzes',
    shortName: 'Show Luzes',
    category: 'scenery',
    unlockLevel: 5,
    cost: 280,
    width: 1,
    height: 1,
    defaultPrice: 0,
    minPrice: 0,
    maxPrice: 0,
    fairPrice: 0,
    upkeepPerDay: 5,
    capacity: 0,
    maxQueue: 0,
    cycleDuration: 0,
    excitement: 0,
    baseQuality: 100,
    wearPerCycle: 0,
    repairCost: 0,
    maxStock: 0,
    restockCost: 0,
    coverageRadius: 3.8,
    beautyValue: 24,
    restores: {},
    hotkey: '0',
    description: 'Totem luminoso que projeta feixes coloridos à noite e encanta visitantes.',
    accentColor: '#8B5CF6',
  },
};

export interface StaffRoleDef {
  role: StaffRole;
  title: string;
  unlockLevel: number;
  hireCost: number;
  dailyWage: number;
  baseSpeed: number;
  uniformColor: string;
  hatColor: string;
  description: string;
}

export const STAFF_CATALOG: Record<StaffRole, StaffRoleDef> = {
  janitor: {
    role: 'janitor',
    title: 'Zelador',
    unlockLevel: 2,
    hireCost: 130,
    dailyWage: 35,
    baseSpeed: 2.0,
    uniformColor: '#0D9488',
    hatColor: '#14B8A6',
    description: 'Patrulha os caminhos e limpa todo o lixo do chão automaticamente.',
  },
  mechanic: {
    role: 'mechanic',
    title: 'Mecânico',
    unlockLevel: 2,
    hireCost: 190,
    dailyWage: 55,
    baseSpeed: 2.15,
    uniformColor: '#2563EB',
    hatColor: '#FACC15',
    description: 'Faz manutenção preventiva e conserta atrações quebradas automaticamente.',
  },
  stocker: {
    role: 'stocker',
    title: 'Repositor',
    unlockLevel: 3,
    hireCost: 150,
    dailyWage: 42,
    baseSpeed: 2.1,
    uniformColor: '#EA580C',
    hatColor: '#FDBA74',
    description: 'Reabastece lojas automaticamente quando o estoque fica baixo.',
  },
};

export interface ServiceUpgradeDef {
  key: ServiceUpgradeKey;
  name: string;
  unlockLevel: number;
  description: string;
  costs: [number, number, number];
  levelSummaries: [string, string, string];
}

export const SERVICE_UPGRADES_CATALOG: Record<ServiceUpgradeKey, ServiceUpgradeDef> = {
  logistics: {
    key: 'logistics',
    name: 'Logística e Estoque',
    unlockLevel: 3,
    description: 'Aumenta a capacidade de estoque de todas as lojas e reduz o custo de reposição.',
    costs: [320, 680, 1200],
    levelSummaries: [
      '+15 estoque · -20% custo de reposição',
      '+35 estoque · -35% custo de reposição',
      '+60 estoque · -50% custo de reposição',
    ],
  },
  maintenance: {
    key: 'maintenance',
    name: 'Manutenção Preventiva',
    unlockLevel: 4,
    description: 'Reduz o desgaste de todas as atrações e deixa os consertos mais baratos e rápidos.',
    costs: [400, 820, 1400],
    levelSummaries: [
      '-25% desgaste · -15% custo de reparo',
      '-45% desgaste · -30% custo de reparo',
      '-65% desgaste · -45% custo de reparo',
    ],
  },
  training: {
    key: 'training',
    name: 'Treinamento da Equipe',
    unlockLevel: 5,
    description: 'Aumenta a velocidade de deslocamento e o ritmo de trabalho dos funcionários.',
    costs: [380, 760, 1300],
    levelSummaries: [
      '+25% velocidade · trabalho mais ágil',
      '+50% velocidade · trabalho rápido',
      '+80% velocidade · equipe de elite',
    ],
  },
};

export interface ResearchDef {
  key: ResearchKey;
  name: string;
  description: string;
  maxLevel: number;
  costs: number[];
  effectPerLevel: string;
}

export const RESEARCH_CATALOG: Record<ResearchKey, ResearchDef> = {
  solar_grid: {
    key: 'solar_grid',
    name: 'Energia Solar do Parque',
    description: 'Placas solares reduzem o custo diário de manutenção das atrações e lojas.',
    maxLevel: 5,
    costs: [2500, 6000, 12000, 22000, 40000],
    effectPerLevel: '-12% manutenção diária por nível (até -60%)',
  },
  national_marketing: {
    key: 'national_marketing',
    name: 'Marketing Nacional',
    description: 'Campanhas de TV e redes sociais aumentam o fluxo e a lotação máxima do parque.',
    maxLevel: 5,
    costs: [3000, 7500, 15000, 28000, 50000],
    effectPerLevel: '+12% visitantes e lotação máxima por nível',
  },
  express_lanes: {
    key: 'express_lanes',
    name: 'Fila Expressa & Automação',
    description: 'Embarque otimizado aumenta a receita dos brinquedos e acelera os ciclos.',
    maxLevel: 4,
    costs: [4000, 10000, 20000, 38000],
    effectPerLevel: '+10% receita nos brinquedos e +8% giro por nível',
  },
  vip_academy: {
    key: 'vip_academy',
    name: 'Academia VIP de Equipe',
    description: 'Treinamento avançado acelera os funcionários e reduz o desgaste das atrações.',
    maxLevel: 4,
    costs: [3500, 8500, 18000, 32000],
    effectPerLevel: '+15% velocidade da equipe e -10% desgaste por nível',
  },
};

export const ALL_RESEARCH_KEYS: ResearchKey[] = [
  'solar_grid',
  'national_marketing',
  'express_lanes',
  'vip_academy',
];

export interface ThematicZoneDef {
  id: ThematicZoneId;
  name: string;
  description: string;
  bonusLabel: string;
}

export const THEMATIC_ZONES_CATALOG: Record<ThematicZoneId, ThematicZoneDef> = {
  food_plaza: {
    id: 'food_plaza',
    name: 'Praça de Alimentação',
    description: '2 lojas de comida/bebida diferentes + 1 mesa/banco + 1 lixeira próximos (até 5 blocos).',
    bonusLabel: '+20% receita nas lojas da praça',
  },
  thrill_zone: {
    id: 'thrill_zone',
    name: 'Zona Radical',
    description: '3 atrações radicais conectadas próximas (Torre, Montanha-Russa, Kamikaze, Viking, etc.).',
    bonusLabel: '+20% receita nas atrações da zona',
  },
  garden_avenue: {
    id: 'garden_avenue',
    name: 'Alameda Jardim',
    description: '1 Fonte ou Estátua + 4 decorações naturais/iluminação próximas (flores, árvores, postes).',
    bonusLabel: '+15 paisagismo bônus e visitantes mais felizes',
  },
  family_village: {
    id: 'family_village',
    name: 'Vila Família',
    description: '3 atrações familiares conectadas próximas (Carrossel, Xícaras, Roda-Gigante, Trem, etc.).',
    bonusLabel: '+15% receita nas atrações da vila',
  },
};

export const ENTRANCE_PRICE_MIN = 0;
export const ENTRANCE_PRICE_MAX = 65;
export const ENTRANCE_DEFAULT_PRICE = 10;

export const ALL_RIDE_KINDS: BuildableKind[] = [
  'carousel',
  'teacups',
  'rainbow_slide',
  'mirror_maze',
  'mini_train',
  'ferris_wheel',
  'bumper_cars',
  'wave_swinger',
  'samba_disc',
  'haunted_house',
  'viking_ship',
  'panoramic_tower',
  'cinema_4d',
  'drop_tower',
  'kamikaze',
  'water_splash',
  'space_simulator',
  'roller_coaster',
  'mega_looping',
];

export const ALL_SERVICE_KINDS: BuildableKind[] = [
  'food_stall',
  'drink_stall',
  'restroom',
  'trash_bin',
  'ice_cream_stall',
  'souvenir_shop',
  'pizzeria',
];

export const ALL_SCENERY_KINDS: BuildableKind[] = [
  'flower_bed',
  'park_tree',
  'bench',
  'picnic_table',
  'food_court_umbrella',
  'hedge_fence',
  'park_map',
  'lamp_post',
  'park_arch',
  'cherry_tree',
  'koi_pond',
  'fountain',
  'festival_banners',
  'garden_gazebo',
  'sun_obelisk',
  'statue',
  'light_fountain',
];

export const ALL_FOOD_KINDS: BuildableKind[] = ['pizzeria', 'food_stall', 'ice_cream_stall'];
export const ALL_DRINK_KINDS: BuildableKind[] = ['drink_stall', 'ice_cream_stall'];

export function isRideKind(kind: BuildingKind): boolean {
  return kind !== 'entrance' && BUILDING_CATALOG[kind].category === 'ride';
}

export function isShopKind(kind: BuildingKind): boolean {
  return kind !== 'entrance' && BUILDING_CATALOG[kind].category === 'shop';
}

export function isSceneryKind(kind: BuildingKind): boolean {
  return kind !== 'entrance' && BUILDING_CATALOG[kind].category === 'scenery';
}

export function canPlaceOnPath(kind: BuildingKind): boolean {
  return kind === 'trash_bin' || isSceneryKind(kind);
}

export function getBuildingName(kind: BuildingKind): string {
  if (kind === 'entrance') return 'Entrada do Parque';
  return BUILDING_CATALOG[kind].name;
}

const BUILDING_VISUAL_HEIGHTS: Record<BuildingKind, number> = {
  entrance: 42,
  carousel: 44,
  teacups: 30,
  rainbow_slide: 50,
  mirror_maze: 40,
  mini_train: 28,
  ferris_wheel: 76,
  bumper_cars: 44,
  wave_swinger: 60,
  samba_disc: 40,
  haunted_house: 48,
  viking_ship: 64,
  panoramic_tower: 86,
  cinema_4d: 46,
  drop_tower: 98,
  kamikaze: 74,
  water_splash: 54,
  space_simulator: 50,
  roller_coaster: 60,
  mega_looping: 72,
  food_stall: 34,
  drink_stall: 34,
  ice_cream_stall: 34,
  souvenir_shop: 34,
  pizzeria: 34,
  restroom: 32,
  trash_bin: 22,
  flower_bed: 18,
  park_tree: 40,
  bench: 20,
  picnic_table: 20,
  food_court_umbrella: 30,
  hedge_fence: 20,
  park_map: 32,
  lamp_post: 36,
  park_arch: 40,
  cherry_tree: 40,
  koi_pond: 18,
  fountain: 32,
  festival_banners: 38,
  garden_gazebo: 46,
  sun_obelisk: 48,
  statue: 44,
  light_fountain: 44,
};

export function getBuildingVisualHeight(kind: BuildingKind): number {
  return BUILDING_VISUAL_HEIGHTS[kind] ?? 32;
}

export function getBuildingUpgradeCost(
  kind: BuildableKind,
  currentLevel: 1 | 2 | 3
): number | null {
  if (currentLevel >= 3) return null;
  if (!isRideKind(kind) && !isShopKind(kind)) return null;
  const def = BUILDING_CATALOG[kind];
  const mult = currentLevel === 1 ? 0.65 : 1.1;
  return Math.round((def.cost * mult) / 10) * 10;
}

export function getEffectiveCapacity(kind: BuildableKind, level: 1 | 2 | 3): number {
  const def = BUILDING_CATALOG[kind];
  if (isRideKind(kind)) {
    return def.capacity + (level - 1) * 2;
  }
  if (isShopKind(kind)) {
    return def.capacity + (level - 1);
  }
  return def.capacity;
}

export function getEffectiveMaxStock(
  kind: BuildableKind,
  level: 1 | 2 | 3,
  upgrades: ServiceUpgrades
): number {
  const def = BUILDING_CATALOG[kind];
  if (!isShopKind(kind)) return 0;
  const levelBonus = level === 1 ? 0 : level === 2 ? 20 : 50;
  const logisticsBonus =
    upgrades.logistics === 0 ? 0 : upgrades.logistics === 1 ? 15 : upgrades.logistics === 2 ? 35 : 60;
  return def.maxStock + levelBonus + logisticsBonus;
}

export function getEffectiveFairPrice(kind: BuildableKind, level: 1 | 2 | 3): number {
  const def = BUILDING_CATALOG[kind];
  if (isRideKind(kind)) {
    return def.fairPrice + (level - 1) * 3;
  }
  if (isShopKind(kind)) {
    return def.fairPrice + (level - 1) * 2;
  }
  return def.fairPrice;
}

export function getEffectiveBaseQuality(kind: BuildableKind, level: 1 | 2 | 3): number {
  const def = BUILDING_CATALOG[kind];
  return Math.min(100, def.baseQuality + (level - 1) * 6);
}

export function getEffectiveWearPerCycle(
  kind: BuildableKind,
  level: 1 | 2 | 3,
  upgrades: ServiceUpgrades
): number {
  const def = BUILDING_CATALOG[kind];
  if (!isRideKind(kind)) return 0;
  const levelMult = level === 1 ? 1 : level === 2 ? 0.72 : 0.48;
  const maintMult =
    upgrades.maintenance === 0
      ? 1
      : upgrades.maintenance === 1
        ? 0.75
        : upgrades.maintenance === 2
          ? 0.55
          : 0.35;
  return def.wearPerCycle * levelMult * maintMult;
}

export function getRepairCostForCondition(
  kind: BuildableKind,
  condition: number,
  upgrades?: ServiceUpgrades,
  isMechanic = false
): number {
  const def = BUILDING_CATALOG[kind];
  if (def.repairCost <= 0) return 0;
  const missingFraction = Math.max(0.18, (100 - condition) / 100);
  const maintDiscount =
    !upgrades || upgrades.maintenance === 0
      ? 1
      : upgrades.maintenance === 1
        ? 0.85
        : upgrades.maintenance === 2
          ? 0.7
          : 0.55;
  const staffDiscount = isMechanic ? 0.65 : 1;
  return Math.max(12, Math.round(def.repairCost * missingFraction * maintDiscount * staffDiscount));
}

export function getRestockCostForStock(
  kind: BuildableKind,
  stock: number,
  maxStock: number,
  upgrades?: ServiceUpgrades
): number {
  const def = BUILDING_CATALOG[kind];
  if (def.restockCost <= 0 || maxStock <= 0) return 0;
  const missingFraction = Math.max(0.15, (maxStock - stock) / maxStock);
  const logDiscount =
    !upgrades || upgrades.logistics === 0
      ? 1
      : upgrades.logistics === 1
        ? 0.8
        : upgrades.logistics === 2
          ? 0.65
          : 0.5;
  return Math.max(10, Math.round(def.restockCost * missingFraction * logDiscount));
}

export function getPriceFairnessLabel(
  price: number,
  fairPrice: number
): { label: string; tone: 'good' | 'fair' | 'high' } {
  if (price <= Math.max(0, fairPrice * 0.7)) {
    return { label: 'Barato', tone: 'good' };
  }
  if (price <= fairPrice * 1.15) {
    return { label: 'Justo', tone: 'fair' };
  }
  return { label: 'Caro', tone: 'high' };
}

export const STAFF_NAMES = [
  'Carlos',
  'Fernanda',
  'Roberto',
  'Patrícia',
  'Marcos',
  'Juliana',
  'André',
  'Renata',
  'Paulo',
  'Tatiana',
  'Eduardo',
  'Aline',
];

export const VISITOR_FIRST_NAMES = [
  'Ana',
  'Lucas',
  'Beatriz',
  'Pedro',
  'Sofia',
  'Mateus',
  'Laura',
  'Gabriel',
  'Júlia',
  'Rafael',
  'Mariana',
  'Thiago',
  'Camila',
  'Bruno',
  'Clara',
  'Diego',
  'Helena',
  'Felipe',
  'Isabela',
  'Caio',
  'Lívia',
  'Arthur',
  'Manuela',
  'Enzo',
  'Valentina',
  'Gustavo',
  'Larissa',
  'Vinícius',
];

export const SHIRT_PALETTE = [
  '#E54D3C',
  '#2E86DE',
  '#F2A922',
  '#22A06B',
  '#8B5CF6',
  '#EC4899',
  '#0EA5E9',
  '#F97316',
];

export const PANTS_PALETTE = ['#334155', '#3B5998', '#4B5563', '#5C4D3C', '#2D3A4B'];

export const SKIN_PALETTE = ['#F4C7A1', '#E2A87E', '#C68658', '#8D5524', '#F7D7BE'];

export const HAIR_PALETTE = ['#2B2118', '#5C3A21', '#B88435', '#1F2937', '#8C3B2B'];
