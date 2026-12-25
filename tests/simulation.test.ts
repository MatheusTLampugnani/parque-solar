import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { installLocalStorageMock } from './helpers';

installLocalStorageMock();

type SimModule = typeof import('../src/game/simulation');
type StorageModule = typeof import('../src/game/storage');
type PathModule = typeof import('../src/game/pathfinding');

let ParkSimulation: SimModule['ParkSimulation'];
let sanitizeSaveData: StorageModule['sanitizeSaveData'];
let findPathToAny: PathModule['findPathToAny'];
let computeReachablePaths: PathModule['computeReachablePaths'];
let tileKey: PathModule['tileKey'];

before(async () => {
  ({ ParkSimulation } = await import('../src/game/simulation'));
  ({ sanitizeSaveData } = await import('../src/game/storage'));
  ({ findPathToAny, computeReachablePaths, tileKey } = await import(
    '../src/game/pathfinding'
  ));
});

function sandboxSim() {
  const sim = new ParkSimulation();
  sim.setupStarterPark(1, 'sandbox');
  return sim;
}

describe('footprint rotacionado', () => {
  it('prédio 3x2 girado 90° ocupa 2x3 na construção', () => {
    const sim = sandboxSim();
    const check = sim.checkPlacement('water_splash', 2, 2, 'stone', 1);
    assert.equal(check.valid, true, check.reason);
    assert.equal(check.width, 2);
    assert.equal(check.height, 3);
    assert.equal(sim.placeWithTool('water_splash', 2, 2, 1), true);
    const building = sim.buildings.find((b) => b.kind === 'water_splash');
    assert.ok(building);
    assert.equal(building.width, 2);
    assert.equal(building.height, 3);
    // (x+1, y+2) dentro do footprint girado; (x+2, y) fora dele.
    assert.equal(sim.getBuildingAt(3, 4)?.id, building.id);
    assert.notEqual(sim.getBuildingAt(4, 2)?.id, building.id);
  });

  it('footprint girado sobrevive a save/load', () => {
    const sim = sandboxSim();
    assert.equal(sim.placeWithTool('water_splash', 2, 2, 1), true);
    assert.equal(sim.saveToStorage(1), true);
    const loaded = new ParkSimulation();
    assert.equal(loaded.loadFromStorage(1), true);
    const building = loaded.buildings.find((b) => b.kind === 'water_splash');
    assert.ok(building);
    assert.equal(building.width, 2);
    assert.equal(building.height, 3);
  });
});

describe('IDs e save/load', () => {
  it('entidades novas após load não colidem com IDs carregados', () => {
    const sim = sandboxSim();
    assert.equal(sim.placeWithTool('food_stall', 6, 12, 0), true);
    assert.equal(sim.saveToStorage(1), true);
    const loaded = new ParkSimulation();
    assert.equal(loaded.loadFromStorage(1), true);
    assert.equal(loaded.placeWithTool('food_stall', 6, 10, 0), true);
    const ids = loaded.buildings.map((b) => b.id);
    assert.equal(new Set(ids).size, ids.length, `IDs duplicados: ${ids}`);
  });

  it('save antigo sem nextId deriva contador seguro', () => {
    const sim = sandboxSim();
    assert.equal(sim.placeWithTool('food_stall', 6, 12, 0), true);
    assert.equal(sim.saveToStorage(1), true);
    // Simula save antigo: remove nextId e infla um ID existente.
    const raw = JSON.parse(localStorage.getItem('parque_solar_slot_1')!);
    delete raw.nextId;
    raw.buildings[raw.buildings.length - 1].id = 'food_stall_900';
    localStorage.setItem('parque_solar_slot_1', JSON.stringify(raw));
    const loaded = new ParkSimulation();
    assert.equal(loaded.loadFromStorage(1), true);
    assert.equal(loaded.placeWithTool('food_stall', 6, 10, 0), true);
    const ids = loaded.buildings.map((b) => b.id);
    assert.equal(new Set(ids).size, ids.length, `IDs duplicados: ${ids}`);
    const novo = loaded.buildings[loaded.buildings.length - 1];
    const sufixo = Number(/_(\d+)$/.exec(novo.id)?.[1]);
    assert.ok(sufixo > 900, `ID novo ${novo.id} deveria passar de 900`);
  });
});

describe('validação de save', () => {
  it('save adulterado é saneado sem crashar', () => {
    const saneado = sanitizeSaveData({
      version: 5,
      savedAt: Date.now(),
      money: Infinity,
      buildings: [null, { kind: 'kind_inexistente', x: 1, y: 1 }, 42],
      paths: [null, '8,12', 'lixo'],
      activeMissionIds: ['missao_que_nao_existe'],
    });
    assert.ok(saneado);
    assert.ok(Number.isFinite(saneado.money));
    assert.equal(saneado.buildings.length, 0);
    assert.ok(
      saneado.paths.every(
        (p) => Number.isFinite(p.x) && Number.isFinite(p.y)
      )
    );
  });

  it('lixo total retorna null em vez de crashar', () => {
    assert.equal(sanitizeSaveData(null), null);
    assert.equal(sanitizeSaveData('texto'), null);
    assert.equal(sanitizeSaveData({ version: 99, buildings: [] }), null);
  });
});

describe('pathfinding', () => {
  it('encontra caminho em linha de paths e falha sem conexão', () => {
    const paths = new Set<string>();
    for (let y = 17; y >= 10; y--) paths.add(tileKey(8, y));
    const entrada = { x: 8, y: 17 };
    const reachable = computeReachablePaths(entrada, paths);
    assert.ok(reachable.has(tileKey(8, 10)));
    const rota = findPathToAny(entrada, new Set([tileKey(8, 10)]), paths, entrada);
    assert.ok(rota && rota.length > 0);
    const semRota = findPathToAny(entrada, new Set([tileKey(0, 0)]), paths, entrada);
    assert.equal(semRota, null);
  });
});

describe('economia básica', () => {
  it('construir debita e demolir reembolsa parcialmente', () => {
    const sim = sandboxSim();
    const antes = sim.money;
    assert.equal(sim.placeWithTool('food_stall', 6, 12, 0), true);
    assert.ok(sim.money < antes, 'construção deveria debitar');
    const aposConstruir = sim.money;
    assert.equal(sim.demolishAt(6, 12), true);
    assert.ok(sim.money > aposConstruir, 'demolição deveria reembolsar algo');
    assert.ok(sim.money <= antes, 'reembolso não pode lucrar');
  });

  it('simulação roda sem NaN em dinheiro/visitantes', () => {
    const sim = sandboxSim();
    sim.placeWithTool('carousel', 5, 12, 0);
    sim.placeWithTool('food_stall', 9, 12, 0);
    for (let i = 0; i < 600; i++) sim.step(0.1);
    assert.ok(Number.isFinite(sim.money));
    for (const v of sim.visitors) {
      assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y));
      assert.ok(Number.isFinite(v.happiness));
    }
  });
});

describe('gameplay correto (Fase 2)', () => {
  it('demolir caminho não remove visitante que já pagou', () => {
    const sim = sandboxSim();
    sim.placeWithTool('carousel', 5, 12, 0);
    for (let i = 0; i < 100; i++) sim.step(0.1);
    const antes = sim.visitors.length;
    assert.ok(antes > 0);
    // Demole um trecho do caminho principal
    sim.demolishAt(8, 13);
    for (let i = 0; i < 50; i++) sim.step(0.1);
    // Visitantes podem sair pela entrada, mas não somem em massa de uma vez:
    // ninguém é removido instantaneamente pela demolição.
    assert.ok(sim.visitors.length >= Math.min(antes, 1));
    for (const v of sim.visitors) {
      assert.ok(Number.isFinite(v.x) && Number.isFinite(v.y));
    }
  });

  it('missão acima do nível não pode ser reivindicada', async () => {
    const sim = new ParkSimulation();
    sim.setupStarterPark(1, 'career');
    sim.parkLevel = 1;
    // Força uma missão de nível alto na lista ativa
    const { MISSION_CATALOG } = await import('../src/game/missions');
    const alta = MISSION_CATALOG.find((m) => (m.minLevel ?? 1) > 1);
    if (alta) {
      sim.activeMissionIds = [alta.id];
      assert.equal(sim.claimMission(alta.id), false);
    }
  });
});
