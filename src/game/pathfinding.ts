import { GRID_SIZE } from './catalog';
import { BuildingInstance, GridPoint } from './types';

export function tileKey(x: number, y: number): string {
  return `${x},${y}`;
}

const DIRS: GridPoint[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

export function isInBounds(x: number, y: number): boolean {
  return x >= -12 && y >= -12 && x < GRID_SIZE + 12 && y < GRID_SIZE;
}

/**
 * Returns all path tiles immediately adjacent (4-directional) to a building's footprint.
 */
export function getBuildingAccessTiles(
  building: Pick<BuildingInstance, 'x' | 'y' | 'width' | 'height'>,
  paths: Set<string>
): GridPoint[] {
  const result: GridPoint[] = [];
  const seen = new Set<string>();

  for (let dx = 0; dx < building.width; dx++) {
    for (let dy = 0; dy < building.height; dy++) {
      const cx = building.x + dx;
      const cy = building.y + dy;
      for (const d of DIRS) {
        const nx = cx + d.x;
        const ny = cy + d.y;
        const k = tileKey(nx, ny);
        if (paths.has(k) && !seen.has(k)) {
          seen.add(k);
          result.push({ x: nx, y: ny });
        }
      }
    }
  }
  return result;
}

/**
 * Computes the set of all walkable path keys reachable from the entrance gate.
 */
export function computeReachablePaths(
  entrance: GridPoint,
  paths: Set<string>
): Set<string> {
  const reachable = new Set<string>();
  const queue: GridPoint[] = [];

  const startKey = tileKey(entrance.x, entrance.y);
  reachable.add(startKey);
  queue.push(entrance);

  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    for (const d of DIRS) {
      const nx = curr.x + d.x;
      const ny = curr.y + d.y;
      const k = tileKey(nx, ny);
      if (paths.has(k) && !reachable.has(k)) {
        reachable.add(k);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return reachable;
}

/**
 * Lightweight path cache so 100+ simultaneous visitors share shortest paths
 * without redundant BFS traversals. Cleared whenever the path grid changes.
 */
export class PathCache {
  private cache = new Map<string, GridPoint[] | null>();

  public clear(): void {
    this.cache.clear();
  }

  public findPath(
    start: GridPoint,
    targetId: string,
    targetKeys: Set<string>,
    paths: Set<string>,
    entrance: GridPoint
  ): GridPoint[] | null {
    const cacheKey = `${start.x},${start.y}->${targetId}`;
    if (this.cache.has(cacheKey)) {
      const cached = this.cache.get(cacheKey) ?? null;
      // Cópia defensiva: quem recebe a rota nunca muta a entrada do cache
      // compartilhada com outros visitantes/funcionários.
      return cached ? [...cached] : null;
    }

    const result = findPathToAny(start, targetKeys, paths, entrance);
    if (this.cache.size > 1800) {
      this.cache.clear();
    }
    this.cache.set(cacheKey, result);
    return result ? [...result] : null;
  }
}

/**
 * True se todos os waypoints restantes da rota (de `fromIndex` em diante)
 * ainda são tiles válidos — caminho alcançável a partir da entrada ou o
 * próprio tile da entrada. Usado para invalidar rotas após demolir/mover
 * caminho, em vez de deixar o ator andar sobre grama/prédio.
 */
export function isRemainingPathValid(
  path: GridPoint[],
  fromIndex: number,
  validKeys: Set<string>,
  entrance: GridPoint
): boolean {
  const entranceK = tileKey(entrance.x, entrance.y);
  for (let i = Math.max(0, fromIndex); i < path.length; i++) {
    const k = tileKey(path[i].x, path[i].y);
    if (k !== entranceK && !validKeys.has(k)) return false;
  }
  return true;
}

/**
 * Finds shortest path along walkable tiles from start to any tile in targetKeys.
 */
export function findPathToAny(
  start: GridPoint,
  targetKeys: Set<string>,
  paths: Set<string>,
  entrance: GridPoint
): GridPoint[] | null {
  const startK = tileKey(start.x, start.y);
  if (targetKeys.has(startK)) {
    return [{ x: start.x, y: start.y }];
  }

  const entranceK = tileKey(entrance.x, entrance.y);
  const visited = new Set<string>([startK]);
  const parent = new Map<string, GridPoint | null>([[startK, null]]);
  const queue: GridPoint[] = [start];

  let head = 0;
  let found: GridPoint | null = null;

  while (head < queue.length) {
    const curr = queue[head++];
    for (const d of DIRS) {
      const nx = curr.x + d.x;
      const ny = curr.y + d.y;
      if (!isInBounds(nx, ny)) continue;
      const nk = tileKey(nx, ny);
      if (visited.has(nk)) continue;
      if (!paths.has(nk) && nk !== entranceK) continue;

      visited.add(nk);
      parent.set(nk, curr);
      if (targetKeys.has(nk)) {
        found = { x: nx, y: ny };
        break;
      }
      queue.push({ x: nx, y: ny });
    }
    if (found) break;
  }

  if (!found) return null;

  const out: GridPoint[] = [];
  let cursor: GridPoint | null = found;
  while (cursor) {
    out.push(cursor);
    const ck = tileKey(cursor.x, cursor.y);
    cursor = parent.get(ck) ?? null;
  }
  out.reverse();
  return out;
}
