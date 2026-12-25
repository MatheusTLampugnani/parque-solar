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
    rewardMoney: 180,
    rewardXp: 55,
    evaluate: (sim) => sim.getConnectedRideCount(),
  },
  {
    id: 'place_benches',
    title: 'Descanso no Caminho',
    description: 'Coloque 3 Bancos de Descanso para o conforto dos visitantes.',
    target: 3,
    rewardMoney: 160,
    rewardXp: 50,
    evaluate: (sim) => sim.buildings.filter((b) => b.kind === 'bench').length,
  },
  {
    id: 'scenery_35',
    title: 'Jardim Acolhedor',
    description: 'Atinja 35 pontos de paisagismo com flores, árvores e decorações.',
    target: 35,
    rewardMoney: 220,
    rewardXp: 75,
    evaluate: (sim) => sim.totalSceneryScore,
  },
  {
    id: 'welcome_25_guests',
    title: 'Portões Movimentados',
    description: 'Receba 25 visitantes no parque desde a abertura.',
    target: 25,
    rewardMoney: 240,
    rewardXp: 85,
    evaluate: (sim) => sim.totalEntered,
  },
  {
    id: 'upgrade_any_building',
    title: 'Qualidade Superior',
    description: 'Evolua 1 atração ou loja para o Nível 2 no inspetor.',
    target: 1,
    rewardMoney: 300,
    rewardXp: 95,
    // Contador vitalício: demolir o prédio evoluído não apaga o feito.
    evaluate: (sim) =>
      Math.max(
        sim.lifetimeUpgradedBuildings,
        sim.buildings.filter((b) => b.kind !== 'entrance' && b.level >= 2).length
      ),
  },
  {
    id: 'expand_land_1',
    title: 'Novos Horizontes',
    description: 'Compre 1 novo lote de terreno (clique em um lote bloqueado).',
    // O parque já nasce com 2 lotes liberados: o progresso conta só lotes
    // COMPRADOS (0/1 no início), não 2/3 sem o jogador fazer nada. O ponto
    // de conclusão é o mesmo de antes (3 lotes no total).
    target: 1,
    rewardMoney: 360,
    rewardXp: 115,
    evaluate: (sim) => Math.max(0, sim.unlockedPlots.size - 2),
  },
  {
    id: 'three_ride_types',
    title: 'Variedade de Emoções',
    description: 'Tenha 3 tipos diferentes de atrações conectadas ao mesmo tempo.',
    target: 3,
    rewardMoney: 420,
    rewardXp: 135,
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
    rewardMoney: 280,
    rewardXp: 105,
    minLevel: 2,
    evaluate: (sim) => sim.buildings.filter((b) => b.kind === 'lamp_post').length,
  },
  {
    id: 'rating_80',
    title: 'Parque Nota 80',
    description: 'Alcance satisfação geral de 80/100 no parque.',
    target: 80,
    rewardMoney: 480,
    rewardXp: 150,
    evaluate: (sim) => sim.getParkRating(),
  },
  {
    id: 'hire_team_2',
    title: 'Equipe em Ação',
    description: 'Tenha pelo menos 2 funcionários contratados na equipe.',
    target: 2,
    rewardMoney: 320,
    rewardXp: 120,
    minLevel: 2,
    evaluate: (sim) => sim.staff.length,
  },
  {
    id: 'shops_4',
    title: 'Praça de Alimentação',
    description: 'Tenha 4 lojas conectadas e abastecidas no parque.',
    target: 4,
    rewardMoney: 380,
    rewardXp: 130,
    minLevel: 2,
    evaluate: (sim) =>
      sim.buildings.filter((b) => b.connected && isShopKind(b.kind) && b.stock > 0).length,
  },
  {
    id: 'scenery_75',
    title: 'Obra de Arte Paisagística',
    description: 'Atinja 75 pontos de paisagismo no parque.',
    target: 75,
    rewardMoney: 520,
    rewardXp: 185,
    minLevel: 3,
    evaluate: (sim) => sim.totalSceneryScore,
  },
  {
    id: 'expand_land_5',
    title: 'Grande Complexo',
    description: 'Desbloqueie 5 lotes de terreno no total.',
    target: 5,
    rewardMoney: 680,
    rewardXp: 220,
    minLevel: 3,
    evaluate: (sim) => sim.unlockedPlots.size,
  },
  {
    id: 'guests_55',
    title: 'Casa Cheia',
    description: 'Atinja 55 visitantes dentro do parque ao mesmo tempo.',
    target: 55,
    rewardMoney: 850,
    rewardXp: 260,
    minLevel: 4,
    evaluate: (sim) => sim.visitors.length,
  },
  {
    id: 'covered_rides_2',
    title: 'À Prova de Chuva',
    description: 'Construa 2 atrações cobertas (Xícaras, Espelhos, Bate-Bate, Assombrada, 4D ou Simulador).',
    target: 2,
    rewardMoney: 450,
    rewardXp: 140,
    minLevel: 2,
    evaluate: (sim) =>
      sim.buildings.filter(
        (b) =>
          b.connected &&
          (b.kind === 'teacups' ||
            b.kind === 'mirror_maze' ||
            b.kind === 'bumper_cars' ||
            b.kind === 'haunted_house' ||
            b.kind === 'cinema_4d' ||
            b.kind === 'space_simulator')
      ).length,
  },
  {
    id: 'total_rides_6',
    title: 'Parque Movimentado',
    description: 'Tenha 6 atrações conectadas funcionando ao mesmo tempo.',
    target: 6,
    rewardMoney: 720,
    rewardXp: 210,
    minLevel: 3,
    evaluate: (sim) => sim.getConnectedRideCount(),
  },
  {
    id: 'scenery_140',
    title: 'Paisagismo de Cinema',
    description: 'Atinja 140 pontos de paisagismo com lagos, cerejeiras e monumentos.',
    target: 140,
    rewardMoney: 780,
    rewardXp: 240,
    minLevel: 3,
    evaluate: (sim) => sim.totalSceneryScore,
  },
  {
    id: 'koi_and_gazebo',
    title: 'Praça Zen',
    description: 'Construa 1 Lago de Pedras e 1 Coreto de Jardim no parque.',
    target: 2,
    rewardMoney: 560,
    rewardXp: 175,
    minLevel: 3,
    evaluate: (sim) =>
      (sim.buildings.some((b) => b.kind === 'koi_pond') ? 1 : 0) +
      (sim.buildings.some((b) => b.kind === 'garden_gazebo') ? 1 : 0),
  },
  {
    id: 'total_uses_250',
    title: 'Sucesso de Público',
    description: 'Atinja 250 embarques somando todas as suas atrações.',
    target: 250,
    rewardMoney: 950,
    rewardXp: 280,
    minLevel: 4,
    // Contador vitalício de embarques: demolir uma atração não apaga os
    // embarques que ela já fez (o max cobre saves antigos sem o contador).
    evaluate: (sim) =>
      Math.max(
        sim.lifetimeRideUses,
        sim.buildings
          .filter((b) => b.kind !== 'entrance' && isRideKind(b.kind))
          .reduce((acc, b) => acc + b.totalUses, 0)
      ),
  },
  {
    id: 'guests_80',
    title: 'Multidão Feliz',
    description: 'Atinja 80 visitantes dentro do parque ao mesmo tempo.',
    target: 80,
    rewardMoney: 1200,
    rewardXp: 340,
    minLevel: 4,
    evaluate: (sim) => sim.visitors.length,
  },
  {
    id: 'upgrade_3_buildings',
    title: 'Excelência em Serviço',
    description: 'Evolua 3 atrações ou lojas para o Nível 2 ou superior.',
    target: 3,
    rewardMoney: 880,
    rewardXp: 260,
    minLevel: 5,
    evaluate: (sim) =>
      Math.max(
        sim.lifetimeUpgradedBuildings,
        sim.buildings.filter((b) => b.kind !== 'entrance' && b.level >= 2).length
      ),
  },
  {
    id: 'expand_land_9',
    title: 'Domínio Completo',
    description: 'Desbloqueie todos os 9 terrenos iniciais para liberar os setores externos.',
    target: 9,
    rewardMoney: 1500,
    rewardXp: 400,
    minLevel: 5,
    evaluate: (sim) => sim.unlockedPlots.size,
  },
  {
    id: 'build_roller_or_loop',
    title: 'Atração Lendária',
    description: 'Construa e conecte uma Montanha-Russa ou Mega Looping.',
    target: 1,
    rewardMoney: 1800,
    rewardXp: 480,
    minLevel: 6,
    evaluate: (sim) =>
      sim.buildings.some(
        (b) => b.connected && (b.kind === 'roller_coaster' || b.kind === 'mega_looping')
      )
        ? 1
        : 0,
  },
  {
    id: 'outer_plot_1',
    title: 'Além das Fronteiras',
    description: 'Compre 1 terreno do Setor Externo ao redor do parque.',
    target: 10,
    rewardMoney: 2200,
    rewardXp: 550,
    minLevel: 6,
    evaluate: (sim) => sim.unlockedPlots.size,
  },
  {
    id: 'food_court_tables',
    title: 'Área de Convivência',
    description: 'Coloque 4 Mesas com Cadeiras ou Mesas com Guarda-Sol na praça de alimentação.',
    target: 4,
    rewardMoney: 260,
    rewardXp: 85,
    minLevel: 1,
    evaluate: (sim) =>
      sim.buildings.filter(
        (b) => b.kind === 'picnic_table' || b.kind === 'food_court_umbrella'
      ).length,
  },
  {
    id: 'path_network_45',
    title: 'Avenidas do Parque',
    description: 'Construa 45 blocos de caminho conectando suas áreas.',
    target: 45,
    rewardMoney: 240,
    rewardXp: 80,
    minLevel: 1,
    evaluate: (sim) => sim.paths.size,
  },
  {
    id: 'welcome_120_guests',
    title: 'Destino Popular',
    description: 'Receba 120 visitantes no parque desde a abertura.',
    target: 120,
    rewardMoney: 480,
    rewardXp: 150,
    minLevel: 2,
    evaluate: (sim) => sim.totalEntered,
  },
  {
    id: 'service_upgrade_2',
    title: 'Gestão Profissional',
    description: 'Compre 2 níveis de melhorias de serviço na aba Equipe.',
    target: 2,
    rewardMoney: 520,
    rewardXp: 165,
    minLevel: 3,
    evaluate: (sim) =>
      sim.serviceUpgrades.logistics +
      sim.serviceUpgrades.maintenance +
      sim.serviceUpgrades.training,
  },
  {
    id: 'hire_team_4',
    title: 'Equipe Completa',
    description: 'Tenha pelo menos 4 funcionários contratados trabalhando no parque.',
    target: 4,
    rewardMoney: 620,
    rewardXp: 190,
    minLevel: 3,
    evaluate: (sim) => sim.staff.length,
  },
  {
    id: 'shops_6',
    title: 'Gastronomia Variada',
    description: 'Tenha 6 lojas conectadas e com estoque no parque.',
    target: 6,
    rewardMoney: 680,
    rewardXp: 210,
    minLevel: 4,
    evaluate: (sim) =>
      sim.buildings.filter((b) => b.connected && isShopKind(b.kind) && b.stock > 0).length,
  },
  {
    id: 'seven_ride_types',
    title: 'Catálogo Completo',
    description: 'Tenha 7 tipos diferentes de atrações conectadas ao mesmo tempo.',
    target: 7,
    rewardMoney: 980,
    rewardXp: 290,
    minLevel: 4,
    evaluate: (sim) =>
      new Set(
        sim.buildings
          .filter((b) => b.connected && isRideKind(b.kind))
          .map((b) => b.kind)
      ).size,
  },
  {
    id: 'max_level_building',
    title: 'Atração Nível Máximo',
    description: 'Evolua 1 atração ou loja até o Nível 3 no inspetor.',
    target: 1,
    rewardMoney: 1050,
    rewardXp: 310,
    minLevel: 4,
    evaluate: (sim) =>
      Math.max(
        sim.lifetimeMaxLevelBuildings,
        sim.buildings.filter((b) => b.kind !== 'entrance' && b.level >= 3).length
      ),
  },
  {
    id: 'rating_90',
    title: 'Parque Cinco Estrelas',
    description: 'Alcance satisfação geral de 90/100 no parque.',
    target: 90,
    rewardMoney: 1250,
    rewardXp: 360,
    minLevel: 5,
    evaluate: (sim) => sim.getParkRating(),
  },
  {
    id: 'total_uses_600',
    title: 'Fenômeno de Bilheteria',
    description: 'Atinja 600 embarques somando todas as atrações do parque.',
    target: 600,
    rewardMoney: 1450,
    rewardXp: 420,
    minLevel: 5,
    // Contador vitalício de embarques: demolir uma atração não apaga os
    // embarques que ela já fez (o max cobre saves antigos sem o contador).
    evaluate: (sim) =>
      Math.max(
        sim.lifetimeRideUses,
        sim.buildings
          .filter((b) => b.kind !== 'entrance' && isRideKind(b.kind))
          .reduce((acc, b) => acc + b.totalUses, 0)
      ),
  },
  {
    id: 'total_rides_10',
    title: 'Mega Parque Solar',
    description: 'Tenha 10 atrações conectadas funcionando ao mesmo tempo.',
    target: 10,
    rewardMoney: 1950,
    rewardXp: 520,
    minLevel: 6,
    evaluate: (sim) => sim.getConnectedRideCount(),
  },
  {
    id: 'outer_plot_3',
    title: 'Império da Diversão',
    description: 'Desbloqueie 12 terrenos no total (3 no Setor Externo).',
    target: 12,
    rewardMoney: 2800,
    rewardXp: 700,
    minLevel: 6,
    evaluate: (sim) => sim.unlockedPlots.size,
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
    // Missão abaixo do minLevel (ex.: save antigo) mostra progresso, mas
    // não conta como concluída/reivindicável até o parque atingir o nível.
    const levelOk = !def.minLevel || sim.parkLevel >= def.minLevel;
    out.push({
      id: def.id,
      title: def.title,
      description: def.description,
      current,
      target: def.target,
      completed: levelOk && current >= def.target,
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

  // Sem fallback acima do nível: se as missões elegíveis acabaram, o parque
  // fica temporariamente com menos missões ativas em vez de receber uma
  // missão de nível futuro reivindicável antes da hora. Ao subir de nível,
  // pickReplacementMissions é chamado de novo e completa as vagas.
  return result;
}

export function getMissionById(id: string): MissionDef | undefined {
  return MISSION_CATALOG.find((m) => m.id === id);
}

void BUILDING_CATALOG;
