import { BUILDING_CATALOG, isRideKind, isShopKind } from './catalog';
import { MissionProgress } from './types';
import type { ParkSimulation } from './simulation';

export interface MissionDef {
  id: string;
  title: string;
  description: string;
  target: number;
  rewardMoney: number;
  rewardXp: number;
  minLevel?: number;
  evaluate: (sim: ParkSimulation) => number;
}

export const MISSION_CATALOG: MissionDef[] = [
  {
    id: 'build_first_ride',
    title: 'Primeira Atração',
    description: 'Construa e conecte 1 atração ao caminho principal.',
    target: 1,
    rewardMoney: 160,
    rewardXp: 35,
    evaluate: (sim) => sim.getConnectedRideCount(),
  },
  {
    id: 'place_benches',
    title: 'Descanso no Caminho',
    description: 'Coloque 3 Bancos de Descanso para o conforto dos visitantes.',
    target: 3,
    rewardMoney: 140,
    rewardXp: 30,
    evaluate: (sim) => sim.buildings.filter((b) => b.kind === 'bench').length,
  },
  {
    id: 'scenery_35',
    title: 'Jardim Acolhedor',
    description: 'Atinja 35 pontos de paisagismo com flores, árvores e decorações.',
    target: 35,
    rewardMoney: 200,
    rewardXp: 45,
    evaluate: (sim) => sim.totalSceneryScore,
  },
  {
    id: 'welcome_25_guests',
    title: 'Portões Movimentados',
    description: 'Receba 25 visitantes no parque desde a abertura.',
    target: 25,
    rewardMoney: 220,
    rewardXp: 50,
    evaluate: (sim) => sim.totalEntered,
  },
  {
    id: 'upgrade_any_building',
    title: 'Qualidade Superior',
    description: 'Evolua 1 atração ou loja para o Nível 2 no inspetor.',
    target: 1,
    rewardMoney: 280,
    rewardXp: 55,
    evaluate: (sim) =>
      sim.buildings.filter((b) => b.kind !== 'entrance' && b.level >= 2).length,
  },
  {
    id: 'expand_land_1',
    title: 'Novos Horizontes',
    description: 'Compre 1 novo lote de terreno (clique em um lote bloqueado).',
    target: 3, // Starts with 2 unlocked plots
    rewardMoney: 320,
    rewardXp: 70,
    evaluate: (sim) => sim.unlockedPlots.size,
  },
  {
    id: 'three_ride_types',
    title: 'Variedade de Emoções',
    description: 'Tenha 3 tipos diferentes de atrações conectadas ao mesmo tempo.',
    target: 3,
    rewardMoney: 380,
    rewardXp: 85,
    minLevel: 2,
    evaluate: (sim) =>
      new Set(
        sim.buildings
          .filter((b) => b.connected && isRideKind(b.kind))
          .map((b) => b.kind)
      ).size,
  },
  {
    id: 'night_lights',
    title: 'Noite Iluminada',
    description: 'Instale 4 Postes Clássicos para iluminar os caminhos à noite.',
    target: 4,
    rewardMoney: 260,
    rewardXp: 65,
    minLevel: 2,
    evaluate: (sim) => sim.buildings.filter((b) => b.kind === 'lamp_post').length,
  },
  {
    id: 'rating_80',
    title: 'Parque Nota 80',
    description: 'Alcance satisfação geral de 80/100 no parque.',
    target: 80,
    rewardMoney: 420,
    rewardXp: 90,
    evaluate: (sim) => sim.getParkRating(),
  },
  {
    id: 'hire_team_2',
    title: 'Equipe em Ação',
    description: 'Tenha pelo menos 2 funcionários contratados na equipe.',
    target: 2,
    rewardMoney: 300,
    rewardXp: 75,
    minLevel: 2,
    evaluate: (sim) => sim.staff.length,
  },
  {
    id: 'shops_4',
    title: 'Praça de Alimentação',
    description: 'Tenha 4 lojas conectadas e abastecidas no parque.',
    target: 4,
    rewardMoney: 360,
    rewardXp: 80,
    minLevel: 2,
    evaluate: (sim) =>
      sim.buildings.filter((b) => b.connected && isShopKind(b.kind) && b.stock > 0).length,
  },
  {
    id: 'scenery_75',
    title: 'Obra de Arte Paisagística',
    description: 'Atinja 75 pontos de paisagismo no parque.',
    target: 75,
    rewardMoney: 500,
    rewardXp: 110,
    minLevel: 3,
    evaluate: (sim) => sim.totalSceneryScore,
  },
  {
    id: 'expand_land_5',
    title: 'Grande Complexo',
    description: 'Desbloqueie 5 lotes de terreno no total.',
    target: 5,
    rewardMoney: 620,
    rewardXp: 130,
    minLevel: 3,
    evaluate: (sim) => sim.unlockedPlots.size,
  },
  {
    id: 'guests_55',
    title: 'Casa Cheia',
    description: 'Atinja 55 visitantes dentro do parque ao mesmo tempo.',
    target: 55,
    rewardMoney: 750,
    rewardXp: 160,
    minLevel: 4,
    evaluate: (sim) => sim.visitors.length,
  },
];

export function evaluateMissions(
  sim: ParkSimulation,
  activeIds: string[]
): MissionProgress[] {
  const out: MissionProgress[] = [];
  for (const id of activeIds) {
    const def = MISSION_CATALOG.find((m) => m.id === id);
    if (!def) continue;
    const raw = Math.max(0, Math.floor(def.evaluate(sim)));
    const current = Math.min(def.target, raw);
    out.push({
      id: def.id,
      title: def.title,
      description: def.description,
      current,
      target: def.target,
      completed: current >= def.target,
      rewardMoney: def.rewardMoney,
      rewardXp: def.rewardXp,
    });
  }
  return out;
}

export function pickReplacementMissions(
  completedIds: Set<string>,
  activeIds: string[],
  parkLevel: number,
  desiredCount = 3
): string[] {
  const result = [...activeIds];
  const existing = new Set(result);

  for (const def of MISSION_CATALOG) {
    if (result.length >= desiredCount) break;
    if (completedIds.has(def.id) || existing.has(def.id)) continue;
    if (def.minLevel && parkLevel < def.minLevel) continue;
    result.push(def.id);
    existing.add(def.id);
  }

  // Fallback if all level-matched missions are done: show next upcoming ones
  for (const def of MISSION_CATALOG) {
    if (result.length >= desiredCount) break;
    if (completedIds.has(def.id) || existing.has(def.id)) continue;
    result.push(def.id);
    existing.add(def.id);
  }

  return result;
}

export function getMissionById(id: string): MissionDef | undefined {
  return MISSION_CATALOG.find((m) => m.id === id);
}

void BUILDING_CATALOG;
