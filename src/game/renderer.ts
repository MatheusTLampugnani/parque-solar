import {
  BUILDING_CATALOG,
  canPlaceOnPath,
  getBuildingVisualHeight,
  getEffectiveCapacity,
  getIslandBounds,
  getVisiblePlots,
  isRideKind,
  isSceneryKind,
  isShopKind,
  LAND_PLOTS,
  PATH_STYLES_CATALOG,
  STAFF_CATALOG,
} from './catalog';
import {
  drawIsoBox,
  drawIsoDiamond,
  gridDepth,
  gridToView,
  gridToWorld,
  rectDepth,
  setViewRotation,
  viewToWorld,
} from './iso';
import { tileKey } from './pathfinding';
import { ParkSimulation } from './simulation';
import {
  BuildingInstance,
  BuildingRotation,
  CameraRotation,
  CameraState,
  GridPoint,
  PathStyle,
  StaffMember,
  ToolId,
  TreeProp,
  Visitor,
} from './types';

export interface RenderOptions {
  camera: CameraState;
  tool: ToolId;
  hoverTile: GridPoint | null;
  movingBuildingId: string | null;
  placementRotation: BuildingRotation;
  pathStyle: PathStyle;
  timeSec: number;
  showGamepadTileHighlight?: boolean;
}

interface DepthItem {
  depth: number;
  minVx: number;
  maxVx: number;
  minVy: number;
  maxVy: number;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

function getRectViewBounds(
  gx: number,
  gy: number,
  w: number,
  h: number
): { minVx: number; maxVx: number; minVy: number; maxVy: number } {
  const p0 = gridToView(gx, gy);
  const p1 = gridToView(gx + w, gy);
  const p2 = gridToView(gx + w, gy + h);
  const p3 = gridToView(gx, gy + h);
  return {
    minVx: Math.min(p0.vx, p1.vx, p2.vx, p3.vx),
    maxVx: Math.max(p0.vx, p1.vx, p2.vx, p3.vx),
    minVy: Math.min(p0.vy, p1.vy, p2.vy, p3.vy),
    maxVy: Math.max(p0.vy, p1.vy, p2.vy, p3.vy),
  };
}

function getPointViewBounds(
  gx: number,
  gy: number
): { minVx: number; maxVx: number; minVy: number; maxVy: number } {
  const { vx, vy } = gridToView(gx, gy);
  return {
    minVx: vx - 0.05,
    maxVx: vx + 0.05,
    minVy: vy - 0.05,
    maxVy: vy + 0.05,
  };
}

function sortDepthItems(items: DepthItem[]): DepthItem[] {
  items.sort((a, b) => a.depth - b.depth);
  const n = items.length;
  if (n <= 1) return items;

  const adj: number[][] = Array.from({ length: n }, () => []);
  const inDegree = new Int32Array(n);
  const EPS = 0.01;

  for (let i = 0; i < n; i++) {
    const a = items[i];
    for (let j = i + 1; j < n; j++) {
      const b = items[j];
      const aBehindB = a.maxVx <= b.minVx + EPS || a.maxVy <= b.minVy + EPS;
      const bBehindA = b.maxVx <= a.minVx + EPS || b.maxVy <= a.minVy + EPS;
      if (aBehindB && !bBehindA) {
        adj[i].push(j);
        inDegree[j]++;
      } else if (bBehindA && !aBehindB) {
        adj[j].push(i);
        inDegree[i]++;
      }
    }
  }

  const result: DepthItem[] = [];
  const ready: number[] = [];
  for (let i = 0; i < n; i++) {
    if (inDegree[i] === 0) ready.push(i);
  }

  const visited = new Uint8Array(n);
  while (ready.length > 0) {
    // Pick smallest depth among ready nodes to preserve natural tie-break order
    let bestPos = 0;
    for (let k = 1; k < ready.length; k++) {
      if (ready[k] < ready[bestPos]) bestPos = k;
    }
    const u = ready.splice(bestPos, 1)[0];
    visited[u] = 1;
    result.push(items[u]);

    for (const v of adj[u]) {
      inDegree[v]--;
      if (inDegree[v] === 0) {
        ready.push(v);
      }
    }
  }

  if (result.length < n) {
    for (let i = 0; i < n; i++) {
      if (!visited[i]) result.push(items[i]);
    }
  }

  return result;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function sampleCoasterTrack(t: number): { lx: number; ly: number; z: number } {
  const angle = t * Math.PI * 2;
  const rx = 1.16 + 0.14 * Math.cos(angle * 2);
  const ry = 1.12 - 0.1 * Math.sin(angle * 2);
  const lx = 1.5 + Math.cos(angle) * rx;
  const ly = 1.5 + Math.sin(angle) * ry;

  const mainHill = Math.max(0, Math.sin(angle - 0.3)) * 34;
  const secondHill = Math.max(0, Math.sin(angle * 2 + 1.1)) * 16;
  const z = 10 + mainHill + secondHill;
  return { lx, ly, z };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(hexA: string, hexB: string, t: number): string {
  const c = Math.max(0, Math.min(1, t));
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  const rr = Math.round(lerp(ar, br, c));
  const rg = Math.round(lerp(ag, bg, c));
  const rb = Math.round(lerp(ab, bb, c));
  return `rgb(${rr}, ${rg}, ${rb})`;
}

function rotateLocalPoint(
  lx: number,
  ly: number,
  size: number,
  rot: BuildingRotation
): { x: number; y: number } {
  switch (rot) {
    case 0:
      return { x: lx, y: ly };
    case 1:
      return { x: size - ly, y: lx };
    case 2:
      return { x: size - lx, y: size - ly };
    case 3:
      return { x: ly, y: size - lx };
  }
}

function rotateLocalRect(
  lx: number,
  ly: number,
  w: number,
  h: number,
  size: number,
  rot: BuildingRotation
): { x: number; y: number; w: number; h: number } {
  const p0 = rotateLocalPoint(lx, ly, size, rot);
  const p1 = rotateLocalPoint(lx + w, ly, size, rot);
  const p2 = rotateLocalPoint(lx + w, ly + h, size, rot);
  const p3 = rotateLocalPoint(lx, ly + h, size, rot);
  const minX = Math.min(p0.x, p1.x, p2.x, p3.x);
  const maxX = Math.max(p0.x, p1.x, p2.x, p3.x);
  const minY = Math.min(p0.y, p1.y, p2.y, p3.y);
  const maxY = Math.max(p0.y, p1.y, p2.y, p3.y);
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function renderPark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  sim: ParkSimulation,
  opts: RenderOptions
): void {
  const { camera, tool, hoverTile, movingBuildingId, placementRotation, pathStyle, timeSec } = opts;

  // Sync isometric projection rotation for this frame
  setViewRotation(camera.rotation);

  const dayFrac = sim.isDemoMode ? 0.25 : sim.getDayFraction();
  const isRainy = !sim.isDemoMode && sim.weather === 'rainy';

  // Golden sunset peaks around 18:15 (dayFrac ~ 0.73), night ramps up after 17:45 (0.69..0.88)
  const sunsetRaw =
    dayFrac > 0.58 && dayFrac < 0.88
      ? Math.sin(((dayFrac - 0.58) / 0.3) * Math.PI)
      : 0;
  const sunsetAlpha = isRainy ? sunsetRaw * 0.35 : sunsetRaw;
  const nightAlpha =
    dayFrac <= 0.68 ? 0 : Math.min(1, (dayFrac - 0.68) / 0.2);

  // 1. Dynamic Sky Backdrop (Sunlit / Rainy / Golden Sunset / Twilight Night)
  const baseTop = isRainy ? '#6B8299' : '#B5DFF5';
  const baseMid = isRainy ? '#8EA3B5' : '#D7EEF9';
  const baseBot = isRainy ? '#AEBECB' : '#EBF6FC';

  const sunsetTop = lerpColor(baseTop, '#4A5568', sunsetAlpha * 0.65);
  const sunsetMid = lerpColor(baseMid, '#E89161', sunsetAlpha * 0.72);
  const sunsetBot = lerpColor(baseBot, '#F6C270', sunsetAlpha * 0.75);

  const finalTop = lerpColor(sunsetTop, '#0F172A', nightAlpha);
  const finalMid = lerpColor(sunsetMid, '#1E293B', nightAlpha);
  const finalBot = lerpColor(sunsetBot, '#312E59', nightAlpha);

  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0, finalTop);
  skyGrad.addColorStop(0.55, finalMid);
  skyGrad.addColorStop(1, finalBot);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle twinkling stars at twilight/night
  if (nightAlpha > 0.32 && !isRainy) {
    ctx.save();
    const starVis = (nightAlpha - 0.32) / 0.68;
    for (let i = 0; i < 36; i++) {
      const sx = ((i * 197.3) % 1000) / 1000 * width;
      const sy = ((i * 89.7) % 520) / 1000 * height;
      const twinkle = 0.45 + 0.55 * Math.sin(timeSec * 2.1 + i * 1.7);
      ctx.fillStyle = `rgba(255, 250, 224, ${starVis * twinkle * 0.78})`;
      ctx.beginPath();
      ctx.arc(sx, sy, i % 4 === 0 ? 1.7 : 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Subtle decorative drifting cloud bands
  ctx.save();
  const cloudAlpha = isRainy ? 0.32 : Math.max(0.08, 0.45 * (1 - nightAlpha * 0.8));
  ctx.fillStyle = isRainy
    ? `rgba(214, 224, 234, ${cloudAlpha})`
    : `rgba(255, 255, 255, ${cloudAlpha})`;
  for (let i = 0; i < 4; i++) {
    const cx = ((timeSec * (5 + i * 2) + i * 380) % (width + 320)) - 160;
    const cy = 60 + i * 75;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 74 + i * 14, 18 + i * 3, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 38, cy - 8, 46, 15, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Apply world camera transform
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);

  // 2. Sculpted diorama cliff base skirt
  drawDioramaIslandBase(ctx, sim);

  // 3. Meadow grass tiles (unlocked vs locked plots) + paths + litter on ground
  const showBuildGrid = tool !== 'select';
  drawGroundAndPaths(ctx, sim, showBuildGrid);

  // 3b. Locked land plot boundaries & selection highlight
  drawLockedPlotOverlays(ctx, sim, tool, hoverTile);

  // 4. Selection footprint ring (and trash bin / scenery aura when selected)
  if (sim.selection?.type === 'building') {
    const selB = sim.buildings.find((b) => b.id === sim.selection?.id);
    if (selB) {
      if (selB.kind === 'trash_bin') {
        drawCoverageRing(
          ctx,
          selB.x + 0.5,
          selB.y + 0.5,
          BUILDING_CATALOG.trash_bin.coverageRadius ?? 3.5,
          'blue'
        );
      } else if (selB.kind !== 'entrance' && isSceneryKind(selB.kind)) {
        drawCoverageRing(
          ctx,
          selB.x + 0.5,
          selB.y + 0.5,
          BUILDING_CATALOG[selB.kind].coverageRadius ?? 2.8,
          'green'
        );
      }
      const selOnPath = canPlaceOnPath(selB.kind) && sim.paths.has(tileKey(selB.x, selB.y));
      drawIsoDiamond(
        ctx,
        selB.x - 0.04,
        selB.y - 0.04,
        selB.width + 0.08,
        selB.height + 0.08,
        selOnPath ? 3 : 1
      );
      ctx.strokeStyle = '#F2A922';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = 'rgba(242, 169, 34, 0.16)';
      ctx.fill();
    }
  }

  // 5. Hover placement preview on ground (or subtle gamepad reticle tile highlight in select mode)
  if (hoverTile && !sim.isDemoMode) {
    if (tool !== 'select') {
      drawHoverPreview(ctx, sim, tool, hoverTile, movingBuildingId, placementRotation, pathStyle);
    } else if (opts.showGamepadTileHighlight) {
      drawIsoDiamond(ctx, hoverTile.x, hoverTile.y, 1, 1, 1.5);
      ctx.fillStyle = 'rgba(255, 253, 247, 0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(43, 42, 39, 0.45)';
      ctx.lineWidth = 3.2;
      ctx.stroke();
      ctx.strokeStyle = '#FFFDF7';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  // 6. Depth-sorted world objects (trees, buildings, walking/queuing visitors, staff)
  const items: DepthItem[] = [];

  for (const tree of sim.trees) {
    const tb = getPointViewBounds(tree.x + 0.5, tree.y + 0.5);
    items.push({
      depth: gridDepth(tree.x + 0.5, tree.y + 0.5),
      ...tb,
      draw: (c) => drawTree(c, tree, timeSec),
    });
  }

  const movingBuilding = movingBuildingId
    ? sim.buildings.find((b) => b.id === movingBuildingId) ?? null
    : null;

  for (const b of sim.buildings) {
    const depth = rectDepth(b.x, b.y, b.width, b.height);
    const bb = getRectViewBounds(b.x, b.y, b.width, b.height);
    const isBeingMoved = b.id === movingBuildingId;
    items.push({
      depth,
      ...bb,
      draw: (c) => {
        if (isBeingMoved) {
          c.save();
          c.globalAlpha = 0.34;
          drawBuilding(c, b, sim, timeSec, camera.rotation, nightAlpha);
          c.restore();
        } else {
          drawBuilding(c, b, sim, timeSec, camera.rotation, nightAlpha);
        }
      },
    });
  }

  // Live translucent ghost of the moving building OR newly placed building at the cursor
  if (movingBuilding && hoverTile && !sim.isDemoMode) {
    const moveCheck = sim.checkMovePlacement(
      movingBuilding.id,
      hoverTile.x,
      hoverTile.y,
      placementRotation
    );
    const ghost: BuildingInstance = {
      ...movingBuilding,
      x: hoverTile.x,
      y: hoverTile.y,
      width: moveCheck.width,
      height: moveCheck.height,
      rotation: placementRotation,
      builtAt: -999,
      currentRiders: [],
      queue: [],
    };
    const ghostDepth = rectDepth(ghost.x, ghost.y, ghost.width, ghost.height) + 0.02;
    const gb = getRectViewBounds(ghost.x, ghost.y, ghost.width, ghost.height);
    items.push({
      depth: ghostDepth,
      ...gb,
      draw: (c) => {
        c.save();
        c.globalAlpha = moveCheck.valid ? 0.8 : 0.45;
        drawBuilding(c, ghost, sim, timeSec, camera.rotation, nightAlpha);
        c.restore();
      },
    });
  } else if (
    hoverTile &&
    !sim.isDemoMode &&
    tool !== 'select' &&
    tool !== 'path' &&
    tool !== 'move' &&
    tool !== 'demolish'
  ) {
    const def = BUILDING_CATALOG[tool];
    const check = sim.checkPlacement(tool, hoverTile.x, hoverTile.y, pathStyle, placementRotation);
    const previewGhost: BuildingInstance = {
      id: '__preview__',
      kind: tool,
      x: hoverTile.x,
      y: hoverTile.y,
      width: check.width,
      height: check.height,
      rotation: placementRotation,
      level: 1,
      price: def.defaultPrice,
      totalRevenue: 0,
      dailyRevenue: 0,
      totalUses: 0,
      currentRiders: [],
      queue: [],
      cycleTimer: 0,
      animPhase: timeSec,
      builtAt: -999,
      connected: true,
      quality: def.baseQuality,
      condition: 100,
      broken: false,
      stock: def.maxStock,
      maxStock: def.maxStock,
    };
    const ghostDepth = rectDepth(previewGhost.x, previewGhost.y, previewGhost.width, previewGhost.height) + 0.02;
    const pgb = getRectViewBounds(previewGhost.x, previewGhost.y, previewGhost.width, previewGhost.height);
    items.push({
      depth: ghostDepth,
      ...pgb,
      draw: (c) => {
        c.save();
        c.globalAlpha = check.valid ? 0.72 : 0.36;
        drawBuilding(c, previewGhost, sim, timeSec, camera.rotation, nightAlpha);
        c.restore();
      },
    });
  }

  for (const v of sim.visitors) {
    if (v.state === 'USING_BUILDING') continue;
    const isSelected = sim.selection?.type === 'visitor' && sim.selection.id === v.id;
    const vb = getPointViewBounds(v.x, v.y);
    items.push({
      depth: gridDepth(v.x, v.y),
      ...vb,
      draw: (c) => drawVisitor(c, v, isSelected, timeSec, isRainy),
    });
  }

  for (const s of sim.staff) {
    const isSelected = sim.selection?.type === 'staff' && sim.selection.id === s.id;
    const sb = getPointViewBounds(s.x, s.y);
    items.push({
      depth: gridDepth(s.x, s.y) + 0.02,
      ...sb,
      draw: (c) => drawStaffMember(c, s, isSelected, timeSec),
    });
  }

  const orderedItems = sortDepthItems(items);
  for (const item of orderedItems) {
    item.draw(ctx);
  }

  // 7. Particles
  for (const p of sim.particles) {
    const pos = gridToWorld(p.gridX, p.gridY, p.z);
    const alpha = Math.max(0, 1 - p.age / p.duration);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 7b. Sunset / Night Atmospheric Wash & Warm Lamp/Building Light Pools
  if (sunsetAlpha > 0.02 || nightAlpha > 0.02) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const dpr = ctx.canvas.width / Math.max(1, width);
    ctx.scale(dpr, dpr);
    if (sunsetAlpha > 0.02) {
      ctx.fillStyle = `rgba(255, 134, 58, ${sunsetAlpha * 0.14})`;
      ctx.fillRect(0, 0, width, height);
    }
    if (nightAlpha > 0.02) {
      ctx.fillStyle = `rgba(14, 22, 52, ${nightAlpha * 0.42})`;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();

    if (nightAlpha > 0.08) {
      drawNightLightPools(ctx, sim, nightAlpha);
    }
  }

  // 8. Building status badges (Broken / Out of stock / Disconnected / Queue badge)
  for (const b of sim.buildings) {
    if (b.kind === 'entrance' || b.id === movingBuildingId || isSceneryKind(b.kind)) continue;
    const baseZ = getBuildingVisualHeight(b.kind) + 6;
    const bob = Math.sin(timeSec * 4) * 2.5;
    const pos = gridToWorld(b.x + b.width * 0.5, b.y + b.height * 0.5, baseZ + bob);

    const isSelected = sim.selection?.type === 'building' && sim.selection.id === b.id;
    if (b.broken) {
      drawPillLabel(ctx, pos.x, pos.y, 'Quebrada!', '#DC2626', '#FFFDF7');
    } else if (isShopKind(b.kind) && b.stock <= 0) {
      drawPillLabel(ctx, pos.x, pos.y, 'Sem estoque', '#D97706', '#FFFDF7');
    } else if (!b.connected && b.kind !== 'trash_bin') {
      drawPillLabel(ctx, pos.x, pos.y, 'Conecte caminho', '#D97706', '#FFFDF7');
    } else if (b.queue.length >= 5 || (isSelected && b.queue.length > 0)) {
      const qPos = gridToWorld(b.x + b.width * 0.5, b.y + b.height * 0.5, baseZ - 6);
      drawPillLabel(
        ctx,
        qPos.x,
        qPos.y,
        `Fila: ${b.queue.length}`,
        b.queue.length >= 6 ? '#D97706' : '#2B2A27',
        '#FFFDF7'
      );
    }
  }

  // 8b. Locked land plot floating plaques (visible on adjacent plots or hovered/selected plot)
  if (!sim.isDemoMode) {
    drawLockedPlotPlaques(ctx, sim, tool, hoverTile);
  }

  // 9. Floating revenue / feedback texts
  for (const f of sim.floatingTexts) {
    const progress = f.age / f.duration;
    const pos = gridToWorld(f.gridX, f.gridY, f.zOffset + progress * 26);
    const alpha = progress < 0.7 ? 1 : 1 - (progress - 0.7) / 0.3;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(255, 253, 247, 0.96)';
    ctx.strokeText(f.text, pos.x, pos.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, pos.x, pos.y);
    ctx.restore();
  }

  // 10. Placement / move reason tooltip
  if (hoverTile && !sim.isDemoMode) {
    if (movingBuilding) {
      const check = sim.checkMovePlacement(
        movingBuilding.id,
        hoverTile.x,
        hoverTile.y,
        placementRotation
      );
      if (!check.valid && check.reason) {
        const pos = gridToWorld(
          hoverTile.x + check.width * 0.5,
          hoverTile.y + check.height * 0.5,
          24
        );
        drawPillLabel(ctx, pos.x, pos.y, check.reason, '#DC2626', '#FFFDF7');
      }
    } else if (tool === 'move') {
      const hovered = sim.getBuildingAt(hoverTile.x, hoverTile.y);
      if (hovered) {
        const pos = gridToWorld(
          hovered.x + hovered.width * 0.5,
          hovered.y + hovered.height * 0.5,
          28
        );
        if (hovered.kind === 'entrance') {
          drawPillLabel(ctx, pos.x, pos.y, 'Entrada fixa', '#6E695E', '#FFFDF7');
        } else {
          drawPillLabel(ctx, pos.x, pos.y, 'Clique para mover', '#2563EB', '#FFFDF7');
        }
      }
    } else if (tool !== 'select' && tool !== 'demolish') {
      const check = sim.checkPlacement(tool, hoverTile.x, hoverTile.y, pathStyle, placementRotation);
      if (!check.valid && check.reason) {
        const pos = gridToWorld(
          hoverTile.x + check.width * 0.5,
          hoverTile.y + check.height * 0.5,
          24
        );
        drawPillLabel(ctx, pos.x, pos.y, check.reason, '#DC2626', '#FFFDF7');
      }
    }
  }

  ctx.restore();

  // 11. Screen-space Rain Streaks Overlay
  if (isRainy) {
    drawRainOverlay(ctx, width, height, timeSec);
  }
}

function drawNightLightPools(
  ctx: CanvasRenderingContext2D,
  sim: ParkSimulation,
  nightAlpha: number
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const b of sim.buildings) {
    let radius = 0;
    let z = 6;
    let intensity = 0.24;
    if (b.kind === 'lamp_post') {
      radius = 86;
      z = 16;
      intensity = 0.42;
    } else if (b.kind === 'park_arch') {
      radius = 68;
      z = 18;
      intensity = 0.34;
    } else if (b.kind === 'entrance') {
      radius = 84;
      z = 18;
      intensity = 0.35;
    } else if (b.kind === 'statue') {
      radius = 60;
      z = 16;
      intensity = 0.28;
    } else if (isShopKind(b.kind)) {
      radius = 52;
      z = 12;
      intensity = 0.26;
    } else if (isRideKind(b.kind) && !b.broken) {
      radius = 95;
      z = 24;
      intensity = 0.26;
    }
    if (radius <= 0) continue;

    const c = gridToWorld(b.x + b.width * 0.5, b.y + b.height * 0.5, z);
    const g = ctx.createRadialGradient(c.x, c.y, 4, c.x, c.y, radius);
    const a = intensity * nightAlpha;
    g.addColorStop(0, `rgba(255, 222, 130, ${a})`);
    g.addColorStop(0.45, `rgba(255, 190, 92, ${a * 0.45})`);
    g.addColorStop(1, 'rgba(255, 180, 80, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, radius, radius * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawRainOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number
): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(220, 238, 255, 0.38)';
  ctx.lineWidth = 1.15;
  ctx.lineCap = 'round';
  const count = 88;
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const speed = 460 + (i % 5) * 65;
    const xBase = ((i * 173.17) % 1000) / 1000;
    const yBase = ((i * 311.41) % 1000) / 1000;
    const y = ((yBase * height + timeSec * speed) % (height + 40)) - 20;
    const x = ((xBase * (width + 120) - timeSec * (speed * 0.22)) % (width + 120) + (width + 120)) % (width + 120) - 60;
    const len = 14 + (i % 4) * 4;
    ctx.moveTo(x, y);
    ctx.lineTo(x - len * 0.24, y + len);
  }
  ctx.stroke();
  ctx.restore();
}

function drawCoverageRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  tone: 'blue' | 'green' = 'blue'
): void {
  const center = gridToWorld(cx, cy, 2);
  ctx.save();
  ctx.fillStyle = tone === 'green' ? 'rgba(34, 197, 94, 0.14)' : 'rgba(59, 130, 246, 0.14)';
  ctx.strokeStyle = tone === 'green' ? 'rgba(21, 128, 61, 0.55)' : 'rgba(37, 99, 235, 0.55)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, radius * 32, radius * 16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawDioramaIslandBase(ctx: CanvasRenderingContext2D, sim: ParkSimulation): void {
  const visiblePlots = sim.isDemoMode ? LAND_PLOTS : getVisiblePlots(sim.unlockedPlots);
  const { minX, maxX, minY, maxY } = getIslandBounds(visiblePlots);
  const c0 = gridToView(minX, minY);
  const c1 = gridToView(maxX, minY);
  const c2 = gridToView(maxX, maxY);
  const c3 = gridToView(minX, maxY);
  const minVx = Math.min(c0.vx, c1.vx, c2.vx, c3.vx);
  const maxVx = Math.max(c0.vx, c1.vx, c2.vx, c3.vx);
  const minVy = Math.min(c0.vy, c1.vy, c2.vy, c3.vy);
  const maxVy = Math.max(c0.vy, c1.vy, c2.vy, c3.vy);

  const depthPx = 28;
  const pLeft = viewToWorld(minVx, maxVy, 0);
  const pBottom = viewToWorld(maxVx, maxVy, 0);
  const pRight = viewToWorld(maxVx, minVy, 0);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pLeft.x - 10, pLeft.y + depthPx + 14);
  ctx.lineTo(pBottom.x, pBottom.y + depthPx + 22);
  ctx.lineTo(pRight.x + 10, pRight.y + depthPx + 14);
  ctx.lineTo(pBottom.x, pBottom.y + depthPx - 4);
  ctx.closePath();
  ctx.fillStyle = 'rgba(35, 65, 88, 0.14)';
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(pLeft.x, pLeft.y);
  ctx.lineTo(pBottom.x, pBottom.y);
  ctx.lineTo(pBottom.x, pBottom.y + depthPx);
  ctx.lineTo(pLeft.x, pLeft.y + depthPx);
  ctx.closePath();
  ctx.fillStyle = '#9C734B';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(pBottom.x, pBottom.y);
  ctx.lineTo(pRight.x, pRight.y);
  ctx.lineTo(pRight.x, pRight.y + depthPx);
  ctx.lineTo(pBottom.x, pBottom.y + depthPx);
  ctx.closePath();
  ctx.fillStyle = '#7C5936';
  ctx.fill();

  const lip = 5;
  ctx.beginPath();
  ctx.moveTo(pLeft.x, pLeft.y);
  ctx.lineTo(pBottom.x, pBottom.y);
  ctx.lineTo(pBottom.x, pBottom.y + lip);
  ctx.lineTo(pLeft.x, pLeft.y + lip);
  ctx.closePath();
  ctx.fillStyle = '#5CA83A';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(pBottom.x, pBottom.y);
  ctx.lineTo(pRight.x, pRight.y);
  ctx.lineTo(pRight.x, pRight.y + lip);
  ctx.lineTo(pBottom.x, pBottom.y + lip);
  ctx.closePath();
  ctx.fillStyle = '#4B8E2D';
  ctx.fill();
}

function drawGroundAndPaths(
  ctx: CanvasRenderingContext2D,
  sim: ParkSimulation,
  showGrid: boolean
): void {
  const visiblePlots = sim.isDemoMode ? LAND_PLOTS : getVisiblePlots(sim.unlockedPlots);
  for (const plot of visiblePlots) {
    const unlocked = sim.isDemoMode || sim.unlockedPlots.has(plot.id);
    for (let gx = plot.x; gx < plot.x + plot.width; gx++) {
      for (let gy = plot.y; gy < plot.y + plot.height; gy++) {
        const k = tileKey(gx, gy);
        const isPath = sim.paths.has(k);
        const checker = (((gx + gy) % 2) + 2) % 2 === 0;

        drawIsoDiamond(ctx, gx, gy, 1, 1, 0);
        if (unlocked) {
          ctx.fillStyle = checker ? '#7EC953' : '#74BF4B';
        } else {
          ctx.fillStyle = checker ? '#5D9B43' : '#55913C';
        }
        ctx.fill();

        if (showGrid && unlocked) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }

        if (isPath) {
          drawPathTile(ctx, gx, gy, sim);
          const litterCount = sim.litter.get(k);
          if (litterCount && litterCount > 0) {
            drawLitterOnTile(ctx, gx, gy, litterCount);
          }
        }
      }
    }
  }
}

function drawLockedPlotOverlays(
  ctx: CanvasRenderingContext2D,
  sim: ParkSimulation,
  tool: ToolId,
  hoverTile: GridPoint | null
): void {
  if (sim.isDemoMode) return;
  for (const plot of getVisiblePlots(sim.unlockedPlots)) {
    if (sim.unlockedPlots.has(plot.id)) continue;
    const isSelected = sim.selection?.type === 'plot' && sim.selection.id === plot.id;
    const isHovered =
      tool === 'select' &&
      hoverTile !== null &&
      hoverTile.x >= plot.x &&
      hoverTile.x < plot.x + plot.width &&
      hoverTile.y >= plot.y &&
      hoverTile.y < plot.y + plot.height;

    drawIsoDiamond(ctx, plot.x + 0.06, plot.y + 0.06, plot.width - 0.12, plot.height - 0.12, 0.8);
    ctx.save();
    if (isSelected) {
      ctx.fillStyle = 'rgba(242, 169, 34, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#F2A922';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    } else if (isHovered) {
      ctx.fillStyle = 'rgba(255, 253, 247, 0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 253, 247, 0.72)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(255, 253, 247, 0.26)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawLockedPlotPlaques(
  ctx: CanvasRenderingContext2D,
  sim: ParkSimulation,
  tool: ToolId,
  hoverTile: GridPoint | null
): void {
  for (const plot of getVisiblePlots(sim.unlockedPlots)) {
    if (sim.unlockedPlots.has(plot.id)) continue;
    const isSelected = sim.selection?.type === 'plot' && sim.selection.id === plot.id;
    const isHovered =
      tool === 'select' &&
      hoverTile !== null &&
      hoverTile.x >= plot.x &&
      hoverTile.x < plot.x + plot.width &&
      hoverTile.y >= plot.y &&
      hoverTile.y < plot.y + plot.height;
    const adjacent = sim.isPlotAdjacentToUnlocked(plot.id);

    if (!adjacent && !isSelected && !isHovered) continue;

    const c = gridToWorld(plot.x + plot.width * 0.5, plot.y + plot.height * 0.5, 10);
    const levelLocked = Boolean(plot.minLevel && sim.parkLevel < plot.minLevel);
    const label =
      isSelected || isHovered
        ? `${plot.name} · R$ ${plot.cost}`
        : levelLocked
          ? `Nv.${plot.minLevel} · R$ ${plot.cost}`
          : `R$ ${plot.cost}`;
    drawPillLabel(
      ctx,
      c.x,
      c.y,
      label,
      isSelected ? '#D97706' : isHovered ? '#2B2A27' : 'rgba(43, 42, 39, 0.58)',
      '#FFFDF7'
    );
  }
}

function drawPathTile(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  sim: ParkSimulation
): void {
  const pad = 0.08;
  const hasN = sim.paths.has(tileKey(gx, gy - 1));
  const hasS = sim.paths.has(tileKey(gx, gy + 1)) || (gx === 8 && gy + 1 === 17);
  const hasW = sim.paths.has(tileKey(gx - 1, gy));
  const hasE = sim.paths.has(tileKey(gx + 1, gy));

  const x0 = hasW ? gx : gx + pad;
  const y0 = hasN ? gy : gy + pad;
  const x1 = hasE ? gx + 1 : gx + 1 - pad;
  const y1 = hasS ? gy + 1 : gy + 1 - pad;

  const styleId = sim.pathStyles.get(tileKey(gx, gy)) ?? 'stone';
  const palette = PATH_STYLES_CATALOG[styleId] ?? PATH_STYLES_CATALOG.stone;

  drawIsoBox(ctx, x0, y0, x1 - x0, y1 - y0, 0, 2.5, palette.top, palette.left, palette.right);

  const c = gridToWorld(gx + 0.5, gy + 0.5, 2.6);
  if (styleId === 'brick') {
    ctx.strokeStyle = palette.detail;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(c.x - 10, c.y);
    ctx.lineTo(c.x + 10, c.y);
    ctx.moveTo(c.x - 4, c.y - 3.5);
    ctx.lineTo(c.x + 4, c.y + 3.5);
    ctx.stroke();
  } else if (styleId === 'wood') {
    ctx.strokeStyle = palette.detail;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(c.x - 10, c.y - 2);
    ctx.lineTo(c.x + 6, c.y + 4);
    ctx.moveTo(c.x - 6, c.y - 4.5);
    ctx.lineTo(c.x + 10, c.y + 1.5);
    ctx.stroke();
  } else {
    ctx.fillStyle = palette.detail;
    ctx.beginPath();
    ctx.ellipse(c.x - 5, c.y - 1, 3.5, 1.8, 0, 0, Math.PI * 2);
    ctx.ellipse(c.x + 6, c.y + 2, 3, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawLitterOnTile(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  count: number
): void {
  const c = gridToWorld(gx + 0.5, gy + 0.5, 3);
  // Subtle crumpled paper / cup sprites on the path
  const spots = [
    { dx: -7, dy: 2, color: '#F8FAFC', accent: '#E54D3C' },
    { dx: 6, dy: -2, color: '#FEF08A', accent: '#CA8A04' },
    { dx: 1, dy: 5, color: '#E0F2FE', accent: '#0284C7' },
  ];
  for (let i = 0; i < Math.min(count, 3); i++) {
    const s = spots[i];
    ctx.fillStyle = 'rgba(43,42,39,0.22)';
    ctx.beginPath();
    ctx.ellipse(c.x + s.dx + 1, c.y + s.dy + 1.5, 3.4, 1.8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = s.color;
    ctx.strokeStyle = s.accent;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.roundRect(c.x + s.dx - 2.6, c.y + s.dy - 2.2, 5.2, 4.2, 1.2);
    ctx.fill();
    ctx.stroke();
  }
}

function drawFacingArrow(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  w: number,
  h: number,
  rotation: BuildingRotation
): void {
  // Direction vectors in grid space: 0=South(+y), 1=West(-x), 2=North(-y), 3=East(+x)
  const dirs: Array<[number, number]> = [
    [0, 1],
    [-1, 0],
    [0, -1],
    [1, 0],
  ];
  const [dx, dy] = dirs[rotation];
  const cx = gx + w * 0.5;
  const cy = gy + h * 0.5;
  const tipX = cx + dx * (w * 0.5 + 0.42);
  const tipY = cy + dy * (h * 0.5 + 0.42);
  const baseX = cx + dx * (w * 0.5 + 0.08);
  const baseY = cy + dy * (h * 0.5 + 0.08);
  const perpX = -dy * 0.22;
  const perpY = dx * 0.22;

  const pTip = gridToWorld(tipX, tipY, 3);
  const pLeft = gridToWorld(baseX + perpX, baseY + perpY, 3);
  const pRight = gridToWorld(baseX - perpX, baseY - perpY, 3);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pTip.x, pTip.y);
  ctx.lineTo(pLeft.x, pLeft.y);
  ctx.lineTo(pRight.x, pRight.y);
  ctx.closePath();
  ctx.fillStyle = '#FACC15';
  ctx.fill();
  ctx.strokeStyle = '#2B2A27';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
}

function drawHoverPreview(
  ctx: CanvasRenderingContext2D,
  sim: ParkSimulation,
  tool: ToolId,
  hoverTile: GridPoint,
  movingBuildingId: string | null,
  placementRotation: BuildingRotation,
  pathStyle: PathStyle
): void {
  if (movingBuildingId) {
    const moving = sim.buildings.find((b) => b.id === movingBuildingId);
    if (moving) {
      // Mark original slot softly so player remembers where it came from
      drawIsoDiamond(ctx, moving.x, moving.y, moving.width, moving.height, 1.5);
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      if (moving.kind === 'trash_bin') {
        drawCoverageRing(
          ctx,
          hoverTile.x + 0.5,
          hoverTile.y + 0.5,
          BUILDING_CATALOG.trash_bin.coverageRadius ?? 3.5,
          'blue'
        );
      } else if (moving.kind !== 'entrance' && isSceneryKind(moving.kind)) {
        drawCoverageRing(
          ctx,
          hoverTile.x + 0.5,
          hoverTile.y + 0.5,
          BUILDING_CATALOG[moving.kind].coverageRadius ?? 2.8,
          'green'
        );
      }

      const check = sim.checkMovePlacement(moving.id, hoverTile.x, hoverTile.y, placementRotation);
      const moveHoverZ = sim.paths.has(tileKey(hoverTile.x, hoverTile.y)) ? 3 : 2;
      drawIsoDiamond(ctx, hoverTile.x, hoverTile.y, check.width, check.height, moveHoverZ);
      ctx.fillStyle = check.valid ? 'rgba(34, 160, 107, 0.34)' : 'rgba(220, 38, 38, 0.34)';
      ctx.fill();
      ctx.strokeStyle = check.valid ? '#15803D' : '#DC2626';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      drawFacingArrow(ctx, hoverTile.x, hoverTile.y, check.width, check.height, placementRotation);
      return;
    }
  }

  if (tool === 'move') {
    const b = sim.getBuildingAt(hoverTile.x, hoverTile.y);
    if (b && b.kind !== 'entrance') {
      drawIsoDiamond(ctx, b.x - 0.03, b.y - 0.03, b.width + 0.06, b.height + 0.06, 2);
      ctx.fillStyle = 'rgba(37, 99, 235, 0.28)';
      ctx.fill();
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 2.6;
      ctx.stroke();
    } else {
      drawIsoDiamond(ctx, hoverTile.x, hoverTile.y, 1, 1, 1);
      ctx.strokeStyle = 'rgba(37, 99, 235, 0.5)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    return;
  }

  if (tool === 'demolish') {
    const b = sim.getBuildingAt(hoverTile.x, hoverTile.y);
    const hasPath = sim.paths.has(tileKey(hoverTile.x, hoverTile.y));
    if (b && b.kind !== 'entrance') {
      drawIsoDiamond(ctx, b.x, b.y, b.width, b.height, 2);
      ctx.fillStyle = 'rgba(229, 77, 60, 0.34)';
      ctx.fill();
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if (hasPath) {
      drawIsoDiamond(ctx, hoverTile.x, hoverTile.y, 1, 1, 3);
      ctx.fillStyle = 'rgba(229, 77, 60, 0.38)';
      ctx.fill();
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    } else {
      drawIsoDiamond(ctx, hoverTile.x, hoverTile.y, 1, 1, 1);
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    return;
  }

  if (tool === 'trash_bin') {
    drawCoverageRing(
      ctx,
      hoverTile.x + 0.5,
      hoverTile.y + 0.5,
      BUILDING_CATALOG.trash_bin.coverageRadius ?? 3.5,
      'blue'
    );
  } else if (tool !== 'select' && tool !== 'path' && isSceneryKind(tool)) {
    drawCoverageRing(
      ctx,
      hoverTile.x + 0.5,
      hoverTile.y + 0.5,
      BUILDING_CATALOG[tool].coverageRadius ?? 2.8,
      'green'
    );
  }

  const check = sim.checkPlacement(tool, hoverTile.x, hoverTile.y, pathStyle, placementRotation);
  const hoverZ = sim.paths.has(tileKey(hoverTile.x, hoverTile.y)) ? 3 : 2;
  drawIsoDiamond(ctx, hoverTile.x, hoverTile.y, check.width, check.height, hoverZ);
  ctx.fillStyle = check.valid ? 'rgba(34, 160, 107, 0.32)' : 'rgba(220, 38, 38, 0.32)';
  ctx.fill();
  ctx.strokeStyle = check.valid ? '#15803D' : '#DC2626';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  if (tool !== 'path' && tool !== 'select') {
    drawFacingArrow(ctx, hoverTile.x, hoverTile.y, check.width, check.height, placementRotation);
  }
}

function drawTree(ctx: CanvasRenderingContext2D, tree: TreeProp, timeSec: number): void {
  const base = gridToWorld(tree.x + 0.5, tree.y + 0.5, 0);
  const s = tree.scale;
  const sway = Math.sin(timeSec * 1.4 + tree.x * 1.7 + tree.y) * 1.1;

  ctx.fillStyle = 'rgba(38, 72, 28, 0.22)';
  ctx.beginPath();
  ctx.ellipse(base.x + 3, base.y + 1, 11 * s, 5.5 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#7A5230';
  ctx.fillRect(base.x - 2.4 * s, base.y - 11 * s, 4.8 * s, 11 * s);

  if (tree.variant === 1) {
    const layers = [
      { y: -9, w: 12, h: 12, c: '#3B8A3E' },
      { y: -16, w: 9.5, h: 11, c: '#489E47' },
      { y: -23, w: 6.5, h: 9, c: '#5CB556' },
    ];
    for (const l of layers) {
      ctx.beginPath();
      ctx.moveTo(base.x + sway * 0.4, base.y + (l.y - l.h) * s);
      ctx.lineTo(base.x + l.w * s, base.y + l.y * s);
      ctx.lineTo(base.x - l.w * s, base.y + l.y * s);
      ctx.closePath();
      ctx.fillStyle = l.c;
      ctx.fill();
    }
  } else {
    const cDark = tree.variant === 2 ? '#3F8E47' : '#489B3F';
    const cMid = tree.variant === 2 ? '#54AC5B' : '#5EB54E';
    const cLight = tree.variant === 2 ? '#72C775' : '#7ED064';

    ctx.fillStyle = cDark;
    ctx.beginPath();
    ctx.arc(base.x - 5 * s + sway * 0.4, base.y - 14 * s, 8.5 * s, 0, Math.PI * 2);
    ctx.arc(base.x + 5.5 * s + sway * 0.4, base.y - 13 * s, 8 * s, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = cMid;
    ctx.beginPath();
    ctx.arc(base.x + sway * 0.6, base.y - 18 * s, 10 * s, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = cLight;
    ctx.beginPath();
    ctx.arc(base.x - 2.5 * s + sway * 0.6, base.y - 21 * s, 5.5 * s, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBuilding(
  ctx: CanvasRenderingContext2D,
  b: BuildingInstance,
  sim: ParkSimulation,
  timeSec: number,
  cameraRot: BuildingRotation,
  nightAlpha: number
): void {
  const age = sim.simTime - b.builtAt;
  const popScale =
    sim.speed === 0 ? 1 : age >= 0 && age < 0.35 ? easeOutBack(age / 0.35) : 1;
  const anchor = gridToWorld(b.x + b.width * 0.5, b.y + b.height * 0.5, 0);
  const effRot = (((b.rotation ?? 0) + cameraRot) % 4) as BuildingRotation;

  let onPath = false;
  if (canPlaceOnPath(b.kind)) {
    for (let dx = 0; dx < b.width && !onPath; dx++) {
      for (let dy = 0; dy < b.height && !onPath; dy++) {
        if (sim.paths.has(tileKey(b.x + dx, b.y + dy))) {
          onPath = true;
        }
      }
    }
  }

  ctx.save();
  if (onPath) {
    ctx.translate(0, -2.5);
  }
  if (popScale !== 1) {
    ctx.translate(anchor.x, anchor.y);
    ctx.scale(popScale, popScale);
    ctx.translate(-anchor.x, -anchor.y);
  }

  if (b.broken) {
    ctx.globalAlpha *= 0.85;
  }

  switch (b.kind) {
    case 'entrance':
      drawEntranceGate(ctx, b);
      break;
    case 'carousel':
      drawCarousel(ctx, b);
      break;
    case 'teacups':
      drawTeacups(ctx, b);
      break;
    case 'ferris_wheel':
      drawFerrisWheel(ctx, b, effRot);
      break;
    case 'bumper_cars':
      drawBumperCars(ctx, b);
      break;
    case 'viking_ship':
      drawVikingShip(ctx, b, effRot);
      break;
    case 'drop_tower':
      drawDropTower(ctx, b);
      break;
    case 'roller_coaster':
      drawRollerCoaster(ctx, b);
      break;
    case 'mini_train':
      drawMiniTrain(ctx, b);
      break;
    case 'wave_swinger':
      drawWaveSwinger(ctx, b);
      break;
    case 'haunted_house':
      drawHauntedHouse(ctx, b);
      break;
    case 'cinema_4d':
      drawCinema4D(ctx, b);
      break;
    case 'water_splash':
      drawWaterSplash(ctx, b, effRot);
      break;
    case 'rainbow_slide':
      drawRainbowSlide(ctx, b);
      break;
    case 'mirror_maze':
      drawMirrorMaze(ctx, b);
      break;
    case 'samba_disc':
      drawSambaDisc(ctx, b);
      break;
    case 'panoramic_tower':
      drawPanoramicTower(ctx, b);
      break;
    case 'kamikaze':
      drawKamikaze(ctx, b, effRot);
      break;
    case 'space_simulator':
      drawSpaceSimulator(ctx, b);
      break;
    case 'mega_looping':
      drawMegaLooping(ctx, b);
      break;
    case 'food_stall':
      drawFoodStall(ctx, b);
      break;
    case 'drink_stall':
      drawDrinkStall(ctx, b);
      break;
    case 'ice_cream_stall':
      drawIceCreamStall(ctx, b);
      break;
    case 'souvenir_shop':
      drawSouvenirShop(ctx, b);
      break;
    case 'pizzeria':
      drawPizzeria(ctx, b);
      break;
    case 'restroom':
      drawRestroom(ctx, b);
      break;
    case 'trash_bin':
      drawTrashBin(ctx, b);
      break;
    case 'flower_bed':
      drawFlowerBed(ctx, b);
      break;
    case 'park_tree':
      drawParkTree(ctx, b, timeSec);
      break;
    case 'bench':
      drawBench(ctx, b);
      break;
    case 'picnic_table':
      drawPicnicTable(ctx, b);
      break;
    case 'food_court_umbrella':
      drawFoodCourtUmbrella(ctx, b);
      break;
    case 'hedge_fence':
      drawHedgeFence(ctx, b);
      break;
    case 'lamp_post':
      drawLampPost(ctx, b, nightAlpha);
      break;
    case 'park_arch':
      drawParkArch(ctx, b, nightAlpha);
      break;
    case 'fountain':
      drawFountain(ctx, b, timeSec);
      break;
    case 'statue':
      drawStatue(ctx, b);
      break;
    case 'park_map':
      drawParkMap(ctx, b, nightAlpha);
      break;
    case 'cherry_tree':
      drawCherryTree(ctx, b, timeSec);
      break;
    case 'koi_pond':
      drawKoiPond(ctx, b, timeSec);
      break;
    case 'festival_banners':
      drawFestivalBanners(ctx, b, timeSec, nightAlpha);
      break;
    case 'garden_gazebo':
      drawGardenGazebo(ctx, b);
      break;
    case 'sun_obelisk':
      drawSunObelisk(ctx, b);
      break;
    case 'light_fountain':
      drawLightFountain(ctx, b, timeSec, nightAlpha);
      break;
  }

  // Subtle rider capacity bar when operating
  if (
    b.kind !== 'entrance' &&
    b.kind !== 'trash_bin' &&
    !isSceneryKind(b.kind) &&
    b.currentRiders.length > 0 &&
    !b.broken
  ) {
    const cap = getEffectiveCapacity(b.kind, b.level);
    const center = gridToWorld(b.x + b.width * 0.5, b.y + b.height * 0.5, 2);
    const ratio = Math.min(1, b.currentRiders.length / Math.max(1, cap));
    const barW = 26;
    ctx.fillStyle = 'rgba(43, 42, 39, 0.72)';
    ctx.fillRect(center.x - barW / 2 - 1, center.y + 6, barW + 2, 5);
    ctx.fillStyle = '#22C55E';
    ctx.fillRect(center.x - barW / 2, center.y + 7, barW * ratio, 3);
  }

  // Subtle golden upgrade stars for Level 2 & Level 3 rides/shops
  if (b.kind !== 'entrance' && b.level >= 2) {
    const badge = gridToWorld(b.x + b.width * 0.5, b.y + b.height * 0.5, 10);
    const stars = b.level === 3 ? '★★★' : '★★';
    ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(43, 42, 39, 0.78)';
    ctx.strokeText(stars, badge.x, badge.y + 18);
    ctx.fillStyle = '#FACC15';
    ctx.fillText(stars, badge.x, badge.y + 18);
  }

  void effRot;
  ctx.restore();
}

function drawEntranceGate(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x, b.y, 1, 1, 0, 3, '#EAE1CC', '#D5C8AD', '#C4B596');
  drawIsoBox(ctx, b.x + 0.06, b.y + 0.25, 0.22, 0.22, 3, 24, '#FFF8EB', '#E8DAC2', '#D4C3A3');
  drawIsoBox(ctx, b.x + 0.72, b.y + 0.25, 0.22, 0.22, 3, 24, '#FFF8EB', '#E8DAC2', '#D4C3A3');
  drawIsoBox(ctx, b.x + 0.02, b.y + 0.2, 0.96, 0.32, 27, 9, '#E54D3C', '#C4392A', '#A82E21');
  drawIsoBox(ctx, b.x + 0.14, b.y + 0.24, 0.72, 0.24, 36, 4, '#F7C948', '#E0A824', '#C68D18');

  const top = gridToWorld(b.x + 0.5, b.y + 0.36, 33);
  ctx.font = '700 8px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFDF7';
  ctx.fillText('ENTRADA', top.x, top.y + 3);
}

function drawCarousel(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 5, '#E4C590', '#C69F66', '#AA844E');
  const center = gridToWorld(b.x + 1, b.y + 1, 5);

  ctx.fillStyle = '#D9483B';
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, 42, 21, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#F7C948';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#E8B12E';
  ctx.fillRect(center.x - 5, center.y - 38, 10, 38);

  const horseColors = ['#FFFFFF', '#F7C948', '#E54D3C', '#3B82F6', '#F472B6', '#34D399'];
  const horses: Array<{ y: number; draw: () => void }> = [];

  for (let i = 0; i < 6; i++) {
    const ang = b.animPhase + (i * Math.PI * 2) / 6;
    const hx = center.x + Math.cos(ang) * 28;
    const hy = center.y + Math.sin(ang) * 14;
    const bob = b.broken ? 0 : Math.sin(ang * 2 + i) * 3.5;
    const color = horseColors[i];

    horses.push({
      y: hy,
      draw: () => {
        ctx.strokeStyle = '#E0A824';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.lineTo(hx, hy - 30);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.ellipse(hx, hy - 11 + bob, 5.5, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(hx + (Math.cos(ang + 1.5) > 0 ? 4 : -4), hy - 14 + bob, 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(43,42,39,0.3)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      },
    });
  }
  horses.sort((a, bItem) => a.y - bItem.y);
  for (const h of horses) h.draw();

  const roofY = center.y - 31;
  const peakY = center.y - 58;
  const rx = 45;
  const ry = 22;
  const segments = 12;

  for (let i = 0; i < segments; i++) {
    const a1 = (i / segments) * Math.PI * 2;
    const a2 = ((i + 1) / segments) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(center.x, peakY);
    ctx.lineTo(center.x + Math.cos(a1) * rx, roofY + Math.sin(a1) * ry);
    ctx.lineTo(center.x + Math.cos(a2) * rx, roofY + Math.sin(a2) * ry);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? '#E54D3C' : '#FFF8EB';
    ctx.fill();
  }

  ctx.strokeStyle = '#F7C948';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(center.x, roofY, rx, ry, 0, 0, Math.PI);
  ctx.stroke();

  ctx.fillStyle = '#F2A922';
  ctx.beginPath();
  ctx.arc(center.x, peakY - 3, 3.6, 0, Math.PI * 2);
  ctx.fill();
}

function drawFerrisWheel(
  ctx: CanvasRenderingContext2D,
  b: BuildingInstance,
  effRot: BuildingRotation
): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 5, '#D8DEE6', '#B9C4D0', '#9EAAB8');

  const center = gridToWorld(b.x + 1, b.y + 1, 5);
  const flip = effRot % 2 === 1 ? -1 : 1;
  const hubX = center.x;
  const hubY = center.y - 54;
  const wheelRx = 34;
  const wheelRy = 42;
  const tilt = -0.22 * flip;

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(center.x - 16 * flip, center.y - 12);
  ctx.lineTo(hubX - 4 * flip, hubY);
  ctx.lineTo(center.x + 4 * flip, center.y - 18);
  ctx.stroke();

  ctx.strokeStyle = '#2E86DE';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.ellipse(hubX, hubY, wheelRx, wheelRy, tilt, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#7FB6EE';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(hubX, hubY, wheelRx * 0.65, wheelRy * 0.65, tilt, 0, Math.PI * 2);
  ctx.stroke();

  const gondolaColors = ['#E54D3C', '#F2A922', '#22A06B', '#EC4899', '#3B82F6', '#F97316', '#14B8A6', '#8B5CF6'];
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  for (let i = 0; i < 8; i++) {
    const a = b.animPhase + (i * Math.PI * 2) / 8;
    const ux = Math.cos(a) * wheelRx;
    const uy = Math.sin(a) * wheelRy;
    const gx = hubX + ux * cosT - uy * sinT;
    const gy = hubY + ux * sinT + uy * cosT;

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(hubX, hubY);
    ctx.lineTo(gx, gy);
    ctx.stroke();

    ctx.fillStyle = gondolaColors[i];
    ctx.beginPath();
    ctx.roundRect(gx - 5.5, gy + 1, 11, 8.5, 2.5);
    ctx.fill();
    ctx.strokeStyle = '#FFFDF7';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#334155';
    ctx.fillRect(gx - 4.5, gy - 1, 9, 2);
  }

  ctx.strokeStyle = '#F8FAFC';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(center.x - 10 * flip, center.y + 10);
  ctx.lineTo(hubX + 4 * flip, hubY);
  ctx.lineTo(center.x + 22 * flip, center.y + 2);
  ctx.stroke();

  ctx.fillStyle = '#F2A922';
  ctx.beginPath();
  ctx.arc(hubX + 1 * flip, hubY, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#FFFDF7';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawVikingShip(
  ctx: CanvasRenderingContext2D,
  b: BuildingInstance,
  effRot: BuildingRotation
): void {
  // Timber & coastal stone deck (2x2)
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 5, '#D2B48C', '#B5946B', '#987953');

  const center = gridToWorld(b.x + 1, b.y + 1, 5);
  const flip = effRot % 2 === 1 ? -1 : 1;
  const pivotX = center.x;
  const pivotY = center.y - 46;

  // Back wooden A-frame support tower
  ctx.strokeStyle = '#7A4F2B';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(center.x - 22 * flip, center.y - 10);
  ctx.lineTo(pivotX - 4 * flip, pivotY - 2);
  ctx.lineTo(center.x + 8 * flip, center.y - 16);
  ctx.stroke();

  // Pendulum swing angle (dramatic swing when occupied, gentle sway when idle, still when broken)
  const maxSwing = b.broken ? 0 : b.currentRiders.length > 0 ? 0.85 : 0.24;
  const swingAngle = Math.sin(b.animPhase) * maxSwing;

  // Draw swinging Viking ship around overhead pivot
  ctx.save();
  ctx.translate(pivotX, pivotY);
  ctx.rotate(swingAngle);

  // Twin steel pendulum arms
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-4, 0);
  ctx.lineTo(-14, 34);
  ctx.moveTo(4, 0);
  ctx.lineTo(14, 34);
  ctx.stroke();

  // Curved wooden Viking ship hull
  ctx.fillStyle = '#8B4513';
  ctx.strokeStyle = '#5C2C0C';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-27, 25);
  ctx.quadraticCurveTo(-18, 43, 0, 43);
  ctx.quadraticCurveTo(18, 43, 27, 25);
  ctx.lineTo(22, 32);
  ctx.quadraticCurveTo(0, 35, -22, 32);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Golden deck trim rail
  ctx.strokeStyle = '#F2A922';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-23, 30);
  ctx.quadraticCurveTo(0, 34, 23, 30);
  ctx.stroke();

  // Dragon prow finials on both ends
  ctx.fillStyle = '#F2A922';
  ctx.beginPath();
  ctx.arc(-27, 23, 3.2, 0, Math.PI * 2);
  ctx.arc(27, 23, 3.2, 0, Math.PI * 2);
  ctx.fill();

  // Colorful Viking round shields along hull side
  const shields = ['#E54D3C', '#2E86DE', '#F7C948', '#22A06B', '#E54D3C'];
  for (let i = 0; i < shields.length; i++) {
    const sx = -14 + i * 7;
    const sy = 36.5 + (i === 2 ? 1.5 : Math.abs(i - 2) * -0.5);
    ctx.fillStyle = shields[i];
    ctx.beginPath();
    ctx.arc(sx, sy, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFDF7';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  ctx.restore();

  // Front wooden A-frame support tower
  ctx.strokeStyle = '#A06A3C';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(center.x - 10 * flip, center.y + 12);
  ctx.lineTo(pivotX + 4 * flip, pivotY + 1);
  ctx.lineTo(center.x + 24 * flip, center.y + 3);
  ctx.stroke();

  // Overhead brass axle cap
  ctx.fillStyle = '#F2A922';
  ctx.beginPath();
  ctx.arc(pivotX + 2 * flip, pivotY, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#5C2C0C';
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function drawRollerCoaster(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.05, b.y + 0.05, 2.9, 2.9, 0, 4, '#B9D68A', '#8EAA64', '#799352');

  const rot = (b.rotation ?? 0) as BuildingRotation;
  const stBase = rotateLocalRect(1.85, 2.05, 0.9, 0.72, 3, rot);
  const stRoof = rotateLocalRect(1.8, 2.0, 1.0, 0.82, 3, rot);
  drawIsoBox(ctx, b.x + stBase.x, b.y + stBase.y, stBase.w, stBase.h, 4, 14, '#FFF8EB', '#E6D9C3', '#D2C2A7');
  drawIsoBox(ctx, b.x + stRoof.x, b.y + stRoof.y, stRoof.w, stRoof.h, 18, 5, '#2E86DE', '#2068B0', '#18508A');

  const steps = 48;
  const pts: Array<{ sx: number; sy: number; groundX: number; groundY: number; z: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const s = sampleCoasterTrack(t);
    const rp = rotateLocalPoint(s.lx, s.ly, 3, rot);
    const p = gridToWorld(b.x + rp.x, b.y + rp.y, s.z);
    const g = gridToWorld(b.x + rp.x, b.y + rp.y, 4);
    pts.push({ sx: p.x, sy: p.y, groundX: g.x, groundY: g.y, z: s.z });
  }

  ctx.strokeStyle = '#8C6239';
  ctx.lineWidth = 2.2;
  for (let i = 0; i < steps; i += 3) {
    const pt = pts[i];
    ctx.beginPath();
    ctx.moveTo(pt.groundX, pt.groundY);
    ctx.lineTo(pt.sx, pt.sy);
    ctx.stroke();
  }

  ctx.beginPath();
  pts.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(p.sx, p.sy + 3);
    else ctx.lineTo(p.sx, p.sy + 3);
  });
  ctx.closePath();
  ctx.strokeStyle = '#B85A0A';
  ctx.lineWidth = 6.5;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.beginPath();
  pts.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(p.sx, p.sy);
    else ctx.lineTo(p.sx, p.sy);
  });
  ctx.closePath();
  ctx.strokeStyle = '#F7A81B';
  ctx.lineWidth = 4.2;
  ctx.stroke();

  ctx.strokeStyle = '#FFF3D1';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([2, 6]);
  ctx.stroke();
  ctx.setLineDash([]);

  const carColors = ['#E54D3C', '#2E86DE', '#F2A922'];
  for (let c = 2; c >= 0; c--) {
    const t = (((b.animPhase * 0.45 - c * 0.032) % 1) + 1) % 1;
    const s = sampleCoasterTrack(t);
    const rp = rotateLocalPoint(s.lx, s.ly, 3, rot);
    const pos = gridToWorld(b.x + rp.x, b.y + rp.y, s.z + 3);

    ctx.fillStyle = carColors[c];
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFDF7';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
}

function drawShopAwningCounter(
  ctx: CanvasRenderingContext2D,
  b: BuildingInstance,
  awningTop: string,
  awningLeft: string,
  awningRight: string
): void {
  const rot = (b.rotation ?? 0) as BuildingRotation;
  // Counter ledge projecting slightly on the front-facing side (default South: y = 0.84..0.96)
  const ledge = rotateLocalRect(0.22, 0.84, 0.56, 0.14, 1, rot);
  drawIsoBox(ctx, b.x + ledge.x, b.y + ledge.y, ledge.w, ledge.h, 9, 3, '#FFF8EB', '#E0D2B8', '#C9B89A');
  const canopy = rotateLocalRect(0.14, 0.84, 0.72, 0.16, 1, rot);
  drawIsoBox(ctx, b.x + canopy.x, b.y + canopy.y, canopy.w, canopy.h, 19, 3.5, awningTop, awningLeft, awningRight);
}

function drawFoodStall(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 0, 3, '#E8DFCA', '#CFC2A6', '#BCA98A');
  drawIsoBox(ctx, b.x + 0.14, b.y + 0.14, 0.72, 0.72, 3, 18, '#FFF8EB', '#EFE3CE', '#DDD0B8');
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 21, 5, '#E54D3C', '#C4392A', '#A82E21');
  drawShopAwningCounter(ctx, b, '#F59E0B', '#D97706', '#B45309');

  const top = gridToWorld(b.x + 0.5, b.y + 0.5, 26);
  ctx.fillStyle = '#FFFDF7';
  ctx.beginPath();
  ctx.ellipse(top.x - 7, top.y, 4, 2, 0, 0, Math.PI * 2);
  ctx.ellipse(top.x + 7, top.y, 4, 2, 0, 0, Math.PI * 2);
  ctx.fill();

  const signY = top.y - 6;
  ctx.fillStyle = '#D97706';
  ctx.beginPath();
  ctx.ellipse(top.x, signY + 3, 8.5, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5C3317';
  ctx.fillRect(top.x - 8, signY - 1, 16, 3.2);
  ctx.fillStyle = '#22C55E';
  ctx.fillRect(top.x - 8.5, signY - 2.5, 17, 1.8);
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.arc(top.x, signY - 2, 8.2, Math.PI, 0);
  ctx.fill();
}

function drawDrinkStall(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 0, 3, '#E8DFCA', '#CFC2A6', '#BCA98A');
  drawIsoBox(ctx, b.x + 0.14, b.y + 0.14, 0.72, 0.72, 3, 18, '#F0FAFC', '#D6EEF3', '#BDDCE3');
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 21, 5, '#1BA6B8', '#158A9A', '#0E6F7D');
  drawShopAwningCounter(ctx, b, '#38BDF8', '#0284C7', '#0369A1');

  const top = gridToWorld(b.x + 0.5, b.y + 0.5, 26);
  ctx.fillStyle = '#E54D3C';
  ctx.beginPath();
  ctx.moveTo(top.x - 6, top.y - 12);
  ctx.lineTo(top.x + 6, top.y - 12);
  ctx.lineTo(top.x + 4.5, top.y + 1);
  ctx.lineTo(top.x - 4.5, top.y + 1);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#FFFDF7';
  ctx.fillRect(top.x - 7, top.y - 14, 14, 2.6);

  ctx.strokeStyle = '#F2A922';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(top.x + 1, top.y - 14);
  ctx.lineTo(top.x + 4, top.y - 21);
  ctx.lineTo(top.x + 8, top.y - 22);
  ctx.stroke();
}

function drawRestroom(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 0, 3, '#DFE6EA', '#C4CFD6', '#AEBBC4');
  drawIsoBox(ctx, b.x + 0.14, b.y + 0.14, 0.72, 0.72, 3, 17, '#F8FAFC', '#E2E8F0', '#CBD5E1');
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 20, 6, '#2A9D8F', '#218276', '#19695F');
  drawShopAwningCounter(ctx, b, '#5EEAD4', '#2A9D8F', '#19695F');

  const top = gridToWorld(b.x + 0.5, b.y + 0.5, 26);
  ctx.fillStyle = '#FFFDF7';
  ctx.beginPath();
  ctx.roundRect(top.x - 9.5, top.y - 9, 19, 11, 3);
  ctx.fill();
  ctx.font = '700 8px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#19695F';
  ctx.fillText('WC', top.x, top.y - 0.5);
}

function drawTrashBin(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  const base = gridToWorld(b.x + 0.5, b.y + 0.5, 0);
  // Subtle stone pad
  drawIsoBox(ctx, b.x + 0.22, b.y + 0.22, 0.56, 0.56, 0, 2, '#DDE3E9', '#C1CBD4', '#A7B4C0');
  // Blue park bin body
  drawIsoBox(ctx, b.x + 0.3, b.y + 0.3, 0.4, 0.4, 2, 13, '#3B82F6', '#2563EB', '#1D4ED8');
  // Domed silver hood lid
  ctx.fillStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.ellipse(base.x, base.y - 16, 8, 5, 0, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(base.x - 3.5, base.y - 16, 7, 2.5);
}

function drawTeacups(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 5, '#F3E3D3', '#D9C2AC', '#BFA58D');
  const center = gridToWorld(b.x + 1, b.y + 1, 5);

  // Pastel turntable saucer
  ctx.fillStyle = '#FFF7ED';
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, 44, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#EC4899';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  ctx.fillStyle = '#FCE7F3';
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, 33, 16.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // 4 orbiting teacups sorted back-to-front
  const cupColors = [
    { body: '#EC4899', rim: '#FBCFE8' },
    { body: '#38BDF8', rim: '#BAE6FD' },
    { body: '#F59E0B', rim: '#FDE68A' },
    { body: '#34D399', rim: '#A7F3D0' },
  ];
  const cups: Array<{ y: number; draw: () => void }> = [];

  for (let i = 0; i < 4; i++) {
    const ang = b.animPhase + (i * Math.PI) / 2;
    const cx = center.x + Math.cos(ang) * 24;
    const cy = center.y + Math.sin(ang) * 12;
    const spin = b.animPhase * 2.4 + i;
    const col = cupColors[i];

    cups.push({
      y: cy,
      draw: () => {
        // Mini saucer
        ctx.fillStyle = '#FFFDF7';
        ctx.beginPath();
        ctx.ellipse(cx, cy + 2, 10, 5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Cup handle
        const hx = cx + Math.cos(spin) * 8;
        ctx.strokeStyle = col.body;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hx, cy - 3, 3.2, 0, Math.PI * 2);
        ctx.stroke();

        // Cup bowl
        ctx.fillStyle = col.body;
        ctx.beginPath();
        ctx.ellipse(cx, cy - 1, 8, 5, 0, 0, Math.PI);
        ctx.lineTo(cx - 8, cy - 7);
        ctx.lineTo(cx + 8, cy - 7);
        ctx.closePath();
        ctx.fill();

        // Rim
        ctx.fillStyle = col.rim;
        ctx.beginPath();
        ctx.ellipse(cx, cy - 7, 8, 3.6, 0, 0, Math.PI * 2);
        ctx.fill();
      },
    });
  }

  // Central giant decorative teapot
  cups.push({
    y: center.y,
    draw: () => {
      ctx.fillStyle = '#0D9488';
      ctx.beginPath();
      ctx.ellipse(center.x, center.y - 10, 12, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Spout & handle
      ctx.strokeStyle = '#14B8A6';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(center.x + 10, center.y - 10);
      ctx.quadraticCurveTo(center.x + 18, center.y - 13, center.x + 17, center.y - 18);
      ctx.stroke();

      // Lid & gold knob
      ctx.fillStyle = '#FACC15';
      ctx.beginPath();
      ctx.ellipse(center.x, center.y - 19, 7, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(center.x, center.y - 23, 2.8, 0, Math.PI * 2);
      ctx.fill();
    },
  });

  cups.sort((a, bItem) => a.y - bItem.y);
  for (const item of cups) item.draw();
}

function drawBumperCars(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  // Metallic dark electric arena floor (2x2)
  drawIsoBox(ctx, b.x + 0.06, b.y + 0.06, 1.88, 1.88, 0, 5, '#334155', '#1E293B', '#0F172A');

  // Subtle metallic floor sheen diamond
  drawIsoDiamond(ctx, b.x + 0.18, b.y + 0.18, 1.64, 1.64, 5.4);
  ctx.fillStyle = '#475569';
  ctx.fill();
  ctx.strokeStyle = '#FACC15';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 4 animated bumper cars darting inside the arena
  const carColors = ['#EF4444', '#3B82F6', '#22C55E', '#F59E0B'];
  const cars: Array<{ depth: number; draw: () => void }> = [];
  for (let i = 0; i < 4; i++) {
    const t = b.animPhase * (0.95 + i * 0.14) + i * 1.6;
    const lx = 1 + Math.sin(t * 1.1) * 0.56;
    const ly = 1 + Math.cos(t * 0.85 + i) * 0.56;
    const pos = gridToWorld(b.x + lx, b.y + ly, 6);
    const col = carColors[i];

    cars.push({
      depth: lx + ly,
      draw: () => {
        // Rubber bumper ring
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y + 1, 8.5, 4.8, 0, 0, Math.PI * 2);
        ctx.fill();

        // Car body
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y - 1.5, 7, 3.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FFFDF7';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Spark pole to ceiling grid
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(pos.x, pos.y - 3);
        ctx.lineTo(pos.x, pos.y - 22);
        ctx.stroke();
      },
    });
  }
  cars.sort((a, bItem) => a.depth - bItem.depth);
  for (const c of cars) c.draw();

  // 4 corner canopy pillars
  const corners: Array<[number, number]> = [
    [0.14, 0.14],
    [1.82, 0.14],
    [0.14, 1.82],
    [1.82, 1.82],
  ];
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2.6;
  for (const [cx, cy] of corners) {
    const pBot = gridToWorld(b.x + cx, b.y + cy, 5);
    const pTop = gridToWorld(b.x + cx, b.y + cy, 29);
    ctx.beginPath();
    ctx.moveTo(pBot.x, pBot.y);
    ctx.lineTo(pTop.x, pTop.y);
    ctx.stroke();
  }

  // Raised carnival pavilion canopy
  drawIsoBox(ctx, b.x + 0.06, b.y + 0.06, 1.88, 1.88, 28, 6, '#9333EA', '#7E22CE', '#6B21A8');
  drawIsoBox(ctx, b.x + 0.24, b.y + 0.24, 1.52, 1.52, 34, 4, '#FACC15', '#EAB308', '#CA8A04');

  const roof = gridToWorld(b.x + 1, b.y + 1, 39);
  ctx.font = '700 8px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#4C1D95';
  ctx.fillText('BATE-BATE', roof.x, roof.y + 2);
}

function drawDropTower(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  // Reinforced base plaza (2x2)
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 5, '#CBD5E1', '#94A3B8', '#64748B');
  drawIsoBox(ctx, b.x + 0.56, b.y + 0.56, 0.88, 0.88, 5, 6, '#334155', '#1E293B', '#0F172A');

  const base = gridToWorld(b.x + 1, b.y + 1, 10);
  const top = gridToWorld(b.x + 1, b.y + 1, 90);

  // Steel lattice tower column
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(base.x - 8, top.y, 16, base.y - top.y);
  ctx.strokeStyle = '#0284C7';
  ctx.lineWidth = 2.2;
  ctx.strokeRect(base.x - 8, top.y, 16, base.y - top.y);

  // Cross-bracing struts
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 1.4;
  const rungs = 6;
  const segH = (base.y - top.y) / rungs;
  for (let i = 0; i < rungs; i++) {
    const y0 = top.y + i * segH;
    const y1 = y0 + segH;
    ctx.beginPath();
    ctx.moveTo(base.x - 8, y0);
    ctx.lineTo(base.x + 8, y1);
    ctx.moveTo(base.x + 8, y0);
    ctx.lineTo(base.x - 8, y1);
    ctx.stroke();
  }

  // Crown cap & glowing spire
  ctx.fillStyle = '#0EA5E9';
  ctx.beginPath();
  ctx.ellipse(top.x, top.y, 14, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(top.x, top.y - 7, 4.2, 0, Math.PI * 2);
  ctx.fill();

  // Animated gondola ring: steady climb (0..0.68), suspense pause (0.68..0.82), rapid drop (0.82..0.94), cushion bounce
  let frac = 0;
  if (!b.broken) {
    const cycle = ((b.animPhase % 1) + 1) % 1;
    if (cycle < 0.68) {
      frac = cycle / 0.68;
    } else if (cycle < 0.82) {
      frac = 1;
    } else if (cycle < 0.94) {
      const dropT = (cycle - 0.82) / 0.12;
      frac = Math.max(0, 1 - dropT * dropT);
    } else {
      const bounceT = (cycle - 0.94) / 0.06;
      frac = Math.sin(bounceT * Math.PI) * 0.08;
    }
  }

  const gondolaZ = 15 + frac * 68;
  const gPos = gridToWorld(b.x + 1, b.y + 1, gondolaZ);

  ctx.fillStyle = '#EF4444';
  ctx.strokeStyle = '#FFFDF7';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(gPos.x, gPos.y, 17, 8.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Yellow seat accents around gondola ring
  ctx.fillStyle = '#FACC15';
  for (let i = -2; i <= 2; i++) {
    ctx.fillRect(gPos.x + i * 5.2 - 1.5, gPos.y + 1, 3, 4.5);
  }
}

function drawMiniTrain(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 4, '#A7D179', '#8AB55B', '#709846');
  const center = gridToWorld(b.x + 1, b.y + 1, 4);

  // Oval track bed + rails
  ctx.strokeStyle = '#78716C';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, 38, 19, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#D6D3D1';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, 39.5, 20, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, 36.5, 18, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Small central station hut
  drawIsoBox(ctx, b.x + 0.72, b.y + 0.72, 0.56, 0.56, 4, 10, '#F5E6C8', '#DEC7A1', '#C4AC84');
  drawIsoBox(ctx, b.x + 0.66, b.y + 0.66, 0.68, 0.68, 14, 4, '#B91C1C', '#991B1B', '#7F1D1D');

  // Animated locomotive + 2 passenger cars
  const carColors = ['#DC2626', '#F59E0B', '#2563EB'];
  for (let i = 2; i >= 0; i--) {
    const ang = b.animPhase - i * 0.42;
    const tx = center.x + Math.cos(ang) * 38;
    const ty = center.y + Math.sin(ang) * 19;

    ctx.fillStyle = carColors[i];
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(tx - 6.5, ty - 7, 13, 8, 2);
    ctx.fill();
    ctx.stroke();

    if (i === 0) {
      // Chimney + smoke puffs
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(tx - 2, ty - 12, 4, 5);
      if (!b.broken) {
        for (let s = 0; s < 2; s++) {
          const puffT = ((b.animPhase * 1.4 + s * 0.5) % 1);
          ctx.fillStyle = `rgba(255,255,255,${(1 - puffT) * 0.65})`;
          ctx.beginPath();
          ctx.arc(tx - puffT * 4, ty - 14 - puffT * 12, 2.2 + puffT * 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
}

function drawWaveSwinger(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 4, '#F4D58D', '#D9B15F', '#B89040');
  const base = gridToWorld(b.x + 1, b.y + 1, 4);
  const tilt = b.broken ? 0 : Math.sin(b.animPhase * 0.7) * 4;
  const top = { x: base.x + tilt, y: base.y - 42 };

  // Central striped column
  ctx.fillStyle = '#EA580C';
  ctx.fillRect(base.x - 5, base.y - 40, 10, 40);
  ctx.fillStyle = '#FFFDF7';
  ctx.fillRect(base.x - 5, base.y - 30, 10, 6);
  ctx.fillRect(base.x - 5, base.y - 16, 10, 6);

  // Suspended swings (back half, then canopy, then front half)
  const seatColors = ['#EF4444', '#3B82F6', '#FACC15', '#10B981', '#EC4899', '#8B5CF6'];
  const seats: Array<{ x: number; y: number; color: string }> = [];
  for (let i = 0; i < 6; i++) {
    const ang = b.animPhase + (i * Math.PI * 2) / 6;
    const radius = b.broken ? 22 : 34;
    const sx = top.x + Math.cos(ang) * radius;
    const sy = top.y + 18 + Math.sin(ang) * (radius * 0.48);
    seats.push({ x: sx, y: sy, color: seatColors[i] });
  }

  for (const s of seats) {
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(top.x + (s.x - top.x) * 0.55, top.y);
    ctx.lineTo(s.x, s.y);
    ctx.stroke();

    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 3.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Festive umbrella canopy
  ctx.fillStyle = '#F97316';
  ctx.beginPath();
  ctx.ellipse(top.x, top.y, 26, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.moveTo(top.x, top.y - 15);
  ctx.lineTo(top.x - 26, top.y);
  ctx.lineTo(top.x + 26, top.y);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#FFFDF7';
  ctx.beginPath();
  ctx.arc(top.x, top.y - 16, 3.2, 0, Math.PI * 2);
  ctx.fill();
}

function drawHauntedHouse(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  // Cobblestone base
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 4, '#64748B', '#475569', '#334155');
  // Dark manor walls
  drawIsoBox(ctx, b.x + 0.2, b.y + 0.2, 1.6, 1.6, 4, 22, '#5B21B6', '#4C1D95', '#3B0764');
  // Roof
  drawIsoBox(ctx, b.x + 0.14, b.y + 0.14, 1.72, 1.72, 26, 6, '#1E1B4B', '#312E81', '#1E1B4B');

  const roofCenter = gridToWorld(b.x + 1, b.y + 1, 32);
  // Pointed spire
  ctx.fillStyle = '#312E81';
  ctx.beginPath();
  ctx.moveTo(roofCenter.x, roofCenter.y - 20);
  ctx.lineTo(roofCenter.x - 16, roofCenter.y);
  ctx.lineTo(roofCenter.x + 16, roofCenter.y);
  ctx.closePath();
  ctx.fill();

  // Glowing eerie windows
  const glow = b.broken ? 0.25 : 0.75 + Math.sin(b.animPhase * 3) * 0.25;
  ctx.fillStyle = `rgba(163, 230, 53, ${glow})`;
  ctx.fillRect(roofCenter.x - 16, roofCenter.y + 11, 5, 6);
  ctx.fillRect(roofCenter.x + 11, roofCenter.y + 11, 5, 6);

  // Floating friendly ghost
  if (!b.broken) {
    const gx = roofCenter.x + Math.sin(b.animPhase * 1.4) * 16;
    const gy = roofCenter.y - 14 + Math.cos(b.animPhase * 2.2) * 5;
    ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
    ctx.beginPath();
    ctx.arc(gx, gy, 5, Math.PI, 0);
    ctx.lineTo(gx + 5, gy + 6);
    ctx.lineTo(gx - 5, gy + 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1E1B4B';
    ctx.fillRect(gx - 2.2, gy - 1.5, 1.4, 1.8);
    ctx.fillRect(gx + 0.8, gy - 1.5, 1.4, 1.8);
  }
}

function drawCinema4D(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 4, '#CBD5E1', '#94A3B8', '#64748B');
  drawIsoBox(ctx, b.x + 0.16, b.y + 0.16, 1.68, 1.68, 4, 14, '#0F172A', '#1E293B', '#0F172A');

  const top = gridToWorld(b.x + 1, b.y + 1, 18);

  // 3D hemisphere dome
  ctx.fillStyle = '#0369A1';
  ctx.beginPath();
  ctx.arc(top.x, top.y, 26, Math.PI, 0);
  ctx.ellipse(top.x, top.y, 26, 11, 0, 0, Math.PI);
  ctx.fill();

  // Dome upper highlight
  ctx.fillStyle = '#0EA5E9';
  ctx.beginPath();
  ctx.arc(top.x - 4, top.y - 4, 16, Math.PI, 0);
  ctx.ellipse(top.x - 4, top.y - 4, 16, 7, 0, 0, Math.PI);
  ctx.fill();

  // Neon cyan marquee ring
  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(top.x, top.y, 27, 12, 0, 0, Math.PI * 2);
  ctx.stroke();

  if (!b.broken) {
    const beamAlpha = 0.22 + Math.abs(Math.sin(b.animPhase * 1.5)) * 0.3;
    ctx.fillStyle = `rgba(56, 189, 248, ${beamAlpha})`;
    ctx.beginPath();
    ctx.moveTo(top.x - 8, top.y - 18);
    ctx.lineTo(top.x - 22, top.y - 42);
    ctx.lineTo(top.x - 6, top.y - 42);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(top.x + 8, top.y - 18);
    ctx.lineTo(top.x + 6, top.y - 42);
    ctx.lineTo(top.x + 22, top.y - 42);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#FFFDF7';
  ctx.font = '700 9px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('4D', top.x, top.y - 10);
}

function drawWaterSplash(
  ctx: CanvasRenderingContext2D,
  b: BuildingInstance,
  rot: BuildingRotation
): void {
  // Water pool base matching rotated footprint (3x2 or 2x3)
  drawIsoBox(
    ctx,
    b.x + 0.06,
    b.y + 0.06,
    b.width - 0.12,
    b.height - 0.12,
    0,
    4,
    '#38BDF8',
    '#0284C7',
    '#0369A1'
  );
  drawIsoBox(
    ctx,
    b.x + 0.16,
    b.y + 0.16,
    b.width - 0.32,
    b.height - 0.32,
    4,
    2,
    '#7DD3FC',
    '#0EA5E9',
    '#0284C7'
  );

  // Elevated waterfall ramp & chute oriented by rotation (0..3)
  let rampX = b.x + 0.22;
  let rampY = b.y + 0.35;
  let rampW = 0.9;
  let rampH = 1.3;
  let topGrid = { x: b.x + 0.65, y: b.y + 1.0 };
  let botGrid = { x: b.x + 1.5, y: b.y + 1.0 };

  if (rot === 1) {
    rampX = b.x + 0.35;
    rampY = b.y + 0.22;
    rampW = 1.3;
    rampH = 0.9;
    topGrid = { x: b.x + 1.0, y: b.y + 0.65 };
    botGrid = { x: b.x + 1.0, y: b.y + 1.5 };
  } else if (rot === 2) {
    rampX = b.x + b.width - 1.12;
    rampY = b.y + 0.35;
    rampW = 0.9;
    rampH = 1.3;
    topGrid = { x: b.x + b.width - 0.65, y: b.y + 1.0 };
    botGrid = { x: b.x + b.width - 1.5, y: b.y + 1.0 };
  } else if (rot === 3) {
    rampX = b.x + 0.35;
    rampY = b.y + b.height - 1.12;
    rampW = 1.3;
    rampH = 0.9;
    topGrid = { x: b.x + 1.0, y: b.y + b.height - 0.65 };
    botGrid = { x: b.x + 1.0, y: b.y + b.height - 1.5 };
  }

  drawIsoBox(ctx, rampX, rampY, rampW, rampH, 6, 22, '#94A3B8', '#64748B', '#475569');
  drawIsoBox(
    ctx,
    rampX + 0.08,
    rampY + 0.08,
    rampW - 0.16,
    rampH - 0.16,
    28,
    3,
    '#38BDF8',
    '#0EA5E9',
    '#0284C7'
  );

  const dropBase = gridToWorld(botGrid.x, botGrid.y, 6);
  const topRamp = gridToWorld(topGrid.x, topGrid.y, 30);

  // Waterfall chute line
  ctx.strokeStyle = '#BAE6FD';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(topRamp.x, topRamp.y);
  ctx.lineTo(dropBase.x, dropBase.y);
  ctx.stroke();

  // Animated boat sliding down the chute
  const t = b.broken ? 0.2 : ((b.animPhase % 1) + 1) % 1;
  const bx = topRamp.x + (dropBase.x - topRamp.x) * t;
  const by = topRamp.y + (dropBase.y - topRamp.y) * t;
  ctx.fillStyle = '#F59E0B';
  ctx.strokeStyle = '#B45309';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.ellipse(bx, by - 2, 8, 4.5, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Splash droplets at bottom
  if (!b.broken && t > 0.65) {
    const splashP = (t - 0.65) / 0.35;
    ctx.fillStyle = `rgba(224, 242, 254, ${1 - splashP * 0.7})`;
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.arc(
        dropBase.x + i * 7 * splashP,
        dropBase.y - Math.sin(splashP * Math.PI) * 14,
        2.5,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }
}

function drawRainbowSlide(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 4, '#FDE68A', '#F59E0B', '#D97706');
  // Wooden launch tower
  drawIsoBox(ctx, b.x + 0.22, b.y + 0.24, 0.76, 1.52, 4, 28, '#E6D5B8', '#C6AF89', '#A89069');
  drawIsoBox(ctx, b.x + 0.16, b.y + 0.18, 0.88, 1.64, 32, 4, '#EC4899', '#DB2777', '#BE185D');

  const colors = ['#EF4444', '#F59E0B', '#22C55E', '#3B82F6'];
  for (let lane = 0; lane < 4; lane++) {
    const ly = b.y + 0.36 + lane * 0.36;
    const pTop = gridToWorld(b.x + 0.96, ly, 31);
    const pBot = gridToWorld(b.x + 1.82, ly, 5);
    ctx.strokeStyle = colors[lane];
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pTop.x, pTop.y);
    ctx.lineTo(pBot.x, pBot.y);
    ctx.stroke();

    if (!b.broken) {
      const t = ((b.animPhase * 0.75 + lane * 0.27) % 1 + 1) % 1;
      const rx = pTop.x + (pBot.x - pTop.x) * t;
      const ry = pTop.y + (pBot.y - pTop.y) * t;
      ctx.fillStyle = '#FFFDF7';
      ctx.beginPath();
      ctx.arc(rx, ry - 2, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawMirrorMaze(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 4, '#FBCFE8', '#F472B6', '#DB2777');
  drawIsoBox(ctx, b.x + 0.18, b.y + 0.18, 1.64, 1.64, 4, 18, '#FFF1F2', '#FDA4AF', '#FB7185');

  const top = gridToWorld(b.x + 1, b.y + 1, 22);
  // Circus tent canopy
  ctx.fillStyle = '#E11D48';
  ctx.beginPath();
  ctx.ellipse(top.x, top.y, 40, 19, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFDF7';
  ctx.beginPath();
  ctx.moveTo(top.x, top.y - 22);
  ctx.lineTo(top.x - 16, top.y + 3);
  ctx.lineTo(top.x + 16, top.y + 3);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#F43F5E';
  ctx.beginPath();
  ctx.moveTo(top.x, top.y - 22);
  ctx.lineTo(top.x - 38, top.y);
  ctx.lineTo(top.x - 16, top.y + 3);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(top.x, top.y - 22);
  ctx.lineTo(top.x + 38, top.y);
  ctx.lineTo(top.x + 16, top.y + 3);
  ctx.closePath();
  ctx.fill();

  // Twinkling mirror star on top
  const pulse = b.broken ? 0.5 : 0.8 + Math.sin(b.animPhase * 3) * 0.2;
  ctx.fillStyle = `rgba(250, 204, 21, ${pulse})`;
  ctx.beginPath();
  ctx.arc(top.x, top.y - 24, 3.8, 0, Math.PI * 2);
  ctx.fill();
}

function drawSambaDisc(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 5, '#312E81', '#1E1B4B', '#0F172A');
  const center = gridToWorld(b.x + 1, b.y + 1, 6);
  const bounce = b.broken ? 0 : Math.abs(Math.sin(b.animPhase * 1.4)) * 7;
  const tilt = b.broken ? 0 : Math.sin(b.animPhase * 1.1) * 0.14;

  ctx.save();
  ctx.translate(center.x, center.y - 6 - bounce);
  ctx.rotate(tilt);

  // Glowing neon disc
  ctx.fillStyle = '#9333EA';
  ctx.strokeStyle = '#FACC15';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.ellipse(0, 0, 38, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const colors = ['#38BDF8', '#F472B6', '#FACC15', '#34D399', '#FB7185', '#A78BFA'];
  for (let i = 0; i < 6; i++) {
    const ang = b.animPhase + (i * Math.PI * 2) / 6;
    const sx = Math.cos(ang) * 28;
    const sy = Math.sin(ang) * 13;
    ctx.fillStyle = colors[i];
    ctx.beginPath();
    ctx.arc(sx, sy - 3, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#FFFDF7';
  ctx.beginPath();
  ctx.ellipse(0, -3, 12, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPanoramicTower(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 5, '#CCFBF1', '#5EEAD4', '#0D9488');
  const base = gridToWorld(b.x + 1, b.y + 1, 5);

  // Sleek white/teal central mast
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(base.x - 4.5, base.y - 72, 9, 72);
  ctx.fillStyle = '#0D9488';
  ctx.fillRect(base.x - 1.5, base.y - 72, 3, 72);

  // Top beacon
  const top = { x: base.x, y: base.y - 74 };
  ctx.fillStyle = '#14B8A6';
  ctx.beginPath();
  ctx.ellipse(top.x, top.y, 11, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(top.x, top.y - 5, 3.5, 0, Math.PI * 2);
  ctx.fill();

  // Slowly rising & rotating observation ring
  const frac = b.broken ? 0.1 : 0.15 + 0.75 * (0.5 - 0.5 * Math.cos(b.animPhase * Math.PI * 2));
  const gy = base.y - 12 - frac * 52;
  ctx.fillStyle = '#0F766E';
  ctx.strokeStyle = '#99F6E4';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(base.x, gy, 21, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glass windows spinning around ring
  ctx.fillStyle = '#E0F2FE';
  for (let i = 0; i < 4; i++) {
    const ang = b.animPhase * 4 + (i * Math.PI) / 2;
    const wx = base.x + Math.cos(ang) * 14;
    const wy = gy + Math.sin(ang) * 5.5;
    ctx.beginPath();
    ctx.arc(wx, wy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawKamikaze(ctx: CanvasRenderingContext2D, b: BuildingInstance, rot: CameraRotation): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 5, '#E2E8F0', '#94A3B8', '#64748B');
  const pivot = gridToWorld(b.x + 1, b.y + 1, 46);
  const footL = gridToWorld(b.x + 0.35, b.y + 1, 5);
  const footR = gridToWorld(b.x + 1.65, b.y + 1, 5);

  // A-frame support legs
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(footL.x, footL.y);
  ctx.lineTo(pivot.x, pivot.y);
  ctx.lineTo(footR.x, footR.y);
  ctx.stroke();

  // Dual counter-rotating arms
  const ang1 = b.broken ? 0.4 : b.animPhase;
  const ang2 = b.broken ? -0.4 : -b.animPhase + Math.PI * 0.6;
  const spanX = rot % 2 === 0 ? 18 : 30;
  const drawArm = (ang: number, color: string) => {
    const gx = pivot.x + Math.cos(ang) * spanX;
    const gy = pivot.y + Math.sin(ang) * 26;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(pivot.x, pivot.y);
    ctx.lineTo(gx, gy);
    ctx.stroke();

    ctx.fillStyle = '#FACC15';
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(gx - 8, gy - 4, 16, 8, 3);
    ctx.fill();
    ctx.stroke();
  };

  drawArm(ang2, '#2563EB');
  drawArm(ang1, '#E11D48');

  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(pivot.x, pivot.y, 4.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawSpaceSimulator(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 5, '#334155', '#1E293B', '#0F172A');
  const center = gridToWorld(b.x + 1, b.y + 1, 14);
  const hover = b.broken ? 0 : Math.sin(b.animPhase * 2) * 3.5;

  // Hydraulic legs
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(center.x - 18, center.y + 8);
  ctx.lineTo(center.x - 10, center.y - 4 - hover);
  ctx.moveTo(center.x + 18, center.y + 8);
  ctx.lineTo(center.x + 10, center.y - 4 - hover);
  ctx.stroke();

  // Silver futuristic capsule
  ctx.fillStyle = '#CBD5E1';
  ctx.strokeStyle = '#4F46E5';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(center.x, center.y - 10 - hover, 28, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glowing cockpit visor
  ctx.fillStyle = '#38BDF8';
  ctx.beginPath();
  ctx.ellipse(center.x + 6, center.y - 13 - hover, 12, 6, -0.15, 0, Math.PI * 2);
  ctx.fill();

  // Thruster glow
  if (!b.broken) {
    ctx.fillStyle = 'rgba(99, 102, 241, 0.75)';
    ctx.beginPath();
    ctx.arc(center.x - 24, center.y - 6 - hover, 4.2 + Math.sin(b.animPhase * 6) * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawMegaLooping(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.06, b.y + 0.06, 2.88, 2.88, 0, 4, '#CBD5E1', '#94A3B8', '#64748B');
  const center = gridToWorld(b.x + 1.5, b.y + 1.5, 4);

  // Outer coaster base ellipse
  ctx.strokeStyle = '#E11D48';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.ellipse(center.x, center.y - 8, 62, 30, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Vertical neon loop in center
  ctx.strokeStyle = '#F43F5E';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(center.x, center.y - 34, 18, 26, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#FACC15';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(center.x, center.y - 34, 18, 26, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Animated train around outer + loop
  const t = b.broken ? 0.25 : ((b.animPhase % 1) + 1) % 1;
  const ang = t * Math.PI * 2;
  const cx = center.x + Math.cos(ang) * 62;
  const cy = center.y - 8 + Math.sin(ang) * 30;
  ctx.fillStyle = '#FACC15';
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawParkMap(ctx: CanvasRenderingContext2D, b: BuildingInstance, nightAlpha: number): void {
  const base = gridToWorld(b.x + 0.5, b.y + 0.5, 0);
  ctx.fillStyle = '#475569';
  ctx.fillRect(base.x - 3, base.y - 18, 6, 18);
  ctx.fillStyle = '#0EA5E9';
  ctx.strokeStyle = '#FFFDF7';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(base.x - 11, base.y - 28, 22, 14, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#FACC15';
  ctx.fillRect(base.x - 7, base.y - 24, 6, 6);
  ctx.fillStyle = '#34D399';
  ctx.fillRect(base.x + 1, base.y - 24, 6, 6);

  if (nightAlpha > 0.1) {
    ctx.fillStyle = `rgba(56, 189, 248, ${nightAlpha * 0.25})`;
    ctx.beginPath();
    ctx.arc(base.x, base.y - 21, 16, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCherryTree(ctx: CanvasRenderingContext2D, b: BuildingInstance, timeSec: number): void {
  const base = gridToWorld(b.x + 0.5, b.y + 0.5, 0);
  const sway = Math.sin(timeSec * 1.4 + b.x) * 1.6;
  ctx.fillStyle = '#7C4D2B';
  ctx.fillRect(base.x - 2.6, base.y - 16, 5.2, 16);
  ctx.fillStyle = '#F472B6';
  ctx.beginPath();
  ctx.arc(base.x + sway, base.y - 22, 12, 0, Math.PI * 2);
  ctx.arc(base.x - 7 + sway, base.y - 18, 8, 0, Math.PI * 2);
  ctx.arc(base.x + 7 + sway, base.y - 18, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FBCFE8';
  ctx.beginPath();
  ctx.arc(base.x - 2 + sway, base.y - 25, 6, 0, Math.PI * 2);
  ctx.fill();
}

function drawKoiPond(ctx: CanvasRenderingContext2D, b: BuildingInstance, timeSec: number): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 1.84, 1.84, 0, 2, '#94A3B8', '#64748B', '#475569');
  const center = gridToWorld(b.x + 1, b.y + 1, 2.5);
  ctx.fillStyle = '#0284C7';
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, 40, 19, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#38BDF8';
  ctx.beginPath();
  ctx.ellipse(center.x - 4, center.y - 2, 26, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  // Lily pads & ripple
  ctx.fillStyle = '#22C55E';
  ctx.beginPath();
  ctx.ellipse(center.x - 14, center.y + 2, 5.5, 2.8, 0, 0, Math.PI * 2);
  ctx.ellipse(center.x + 14, center.y - 3, 5, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const ripple = (timeSec * 0.8) % 1;
  ctx.strokeStyle = `rgba(224, 242, 254, ${1 - ripple})`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(center.x + 2, center.y + 1, 6 + ripple * 12, 3 + ripple * 5, 0, 0, Math.PI * 2);
  ctx.stroke();
}

function drawFestivalBanners(
  ctx: CanvasRenderingContext2D,
  b: BuildingInstance,
  timeSec: number,
  nightAlpha: number
): void {
  const p1 = gridToWorld(b.x + 0.2, b.y + 0.5, 0);
  const p2 = gridToWorld(b.x + 0.8, b.y + 0.5, 0);
  ctx.strokeStyle = '#78716C';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p1.x, p1.y - 26);
  ctx.moveTo(p2.x, p2.y);
  ctx.lineTo(p2.x, p2.y - 26);
  ctx.stroke();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y - 25);
  ctx.quadraticCurveTo((p1.x + p2.x) / 2, (p1.y + p2.y) / 2 - 18, p2.x, p2.y - 25);
  ctx.stroke();

  const colors = ['#EF4444', '#FACC15', '#22C55E', '#38BDF8'];
  for (let i = 0; i < 4; i++) {
    const t = (i + 0.5) / 4;
    const fx = p1.x + (p2.x - p1.x) * t;
    const fy = p1.y + (p2.y - p1.y) * t - 24 + Math.sin(t * Math.PI) * 5;
    ctx.fillStyle = colors[i];
    ctx.beginPath();
    ctx.moveTo(fx - 2.5, fy);
    ctx.lineTo(fx + 2.5, fy);
    ctx.lineTo(fx + Math.sin(timeSec * 3 + i) * 1.2, fy + 5.5);
    ctx.closePath();
    ctx.fill();

    if (nightAlpha > 0.1) {
      ctx.fillStyle = `rgba(253, 224, 71, ${nightAlpha * 0.45})`;
      ctx.beginPath();
      ctx.arc(fx, fy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawGardenGazebo(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.14, b.y + 0.14, 1.72, 1.72, 0, 4, '#E7E5E4', '#D6D3D1', '#A8A29E');
  const corners = [
    gridToWorld(b.x + 0.3, b.y + 0.3, 4),
    gridToWorld(b.x + 1.7, b.y + 0.3, 4),
    gridToWorld(b.x + 1.7, b.y + 1.7, 4),
    gridToWorld(b.x + 0.3, b.y + 1.7, 4),
  ];
  ctx.strokeStyle = '#FFFDF7';
  ctx.lineWidth = 2.6;
  for (const c of corners) {
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(c.x, c.y - 22);
    ctx.stroke();
  }
  const top = gridToWorld(b.x + 1, b.y + 1, 26);
  ctx.fillStyle = '#B45309';
  ctx.beginPath();
  ctx.ellipse(top.x, top.y, 34, 16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#D97706';
  ctx.beginPath();
  ctx.moveTo(top.x, top.y - 18);
  ctx.lineTo(top.x - 34, top.y);
  ctx.lineTo(top.x + 34, top.y);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(top.x, top.y - 19, 3, 0, Math.PI * 2);
  ctx.fill();
}

function drawSunObelisk(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.18, b.y + 0.18, 0.64, 0.64, 0, 5, '#E2E8F0', '#CBD5E1', '#94A3B8');
  drawIsoBox(ctx, b.x + 0.32, b.y + 0.32, 0.36, 0.36, 5, 24, '#FEF3C7', '#FDE68A', '#F59E0B');
  const tip = gridToWorld(b.x + 0.5, b.y + 0.5, 29);
  ctx.fillStyle = '#D97706';
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y - 11);
  ctx.lineTo(tip.x - 7, tip.y);
  ctx.lineTo(tip.x + 7, tip.y);
  ctx.closePath();
  ctx.fill();
}

function drawLightFountain(
  ctx: CanvasRenderingContext2D,
  b: BuildingInstance,
  timeSec: number,
  nightAlpha: number
): void {
  drawIsoBox(ctx, b.x + 0.16, b.y + 0.16, 0.68, 0.68, 0, 5, '#334155', '#1E293B', '#0F172A');
  const top = gridToWorld(b.x + 0.5, b.y + 0.5, 5);
  const colors = ['#38BDF8', '#EC4899', '#FACC15', '#A855F7'];
  const cIdx = Math.floor(timeSec * 1.5) % colors.length;
  const glow = 0.35 + nightAlpha * 0.45;

  ctx.fillStyle = colors[cIdx];
  ctx.globalAlpha *= glow;
  ctx.beginPath();
  ctx.moveTo(top.x - 5, top.y);
  ctx.lineTo(top.x - 18, top.y - 34);
  ctx.lineTo(top.x + 18, top.y - 34);
  ctx.lineTo(top.x + 5, top.y);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha /= glow;

  ctx.fillStyle = '#FFFDF7';
  ctx.beginPath();
  ctx.arc(top.x, top.y - 2, 3.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawIceCreamStall(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 0, 3, '#F3E8E2', '#DCC7BC', '#C7B0A4');
  drawIsoBox(ctx, b.x + 0.14, b.y + 0.14, 0.72, 0.72, 3, 18, '#FFF5F8', '#FBCFE8', '#F9A8D4');
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 21, 5, '#EC4899', '#DB2777', '#BE185D');
  drawShopAwningCounter(ctx, b, '#F9A8D4', '#EC4899', '#BE185D');

  const top = gridToWorld(b.x + 0.5, b.y + 0.5, 26);
  // Giant waffle cone sign
  ctx.fillStyle = '#D97706';
  ctx.beginPath();
  ctx.moveTo(top.x - 4.5, top.y - 8);
  ctx.lineTo(top.x + 4.5, top.y - 8);
  ctx.lineTo(top.x, top.y + 2);
  ctx.closePath();
  ctx.fill();

  // Twin ice cream scoops
  ctx.fillStyle = '#F472B6';
  ctx.beginPath();
  ctx.arc(top.x - 2.2, top.y - 11, 4.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FEF08A';
  ctx.beginPath();
  ctx.arc(top.x + 2.4, top.y - 12, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#EF4444';
  ctx.beginPath();
  ctx.arc(top.x + 0.5, top.y - 16.5, 1.8, 0, Math.PI * 2);
  ctx.fill();
}

function drawSouvenirShop(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 0, 3, '#E8DFCA', '#CFC2A6', '#BCA98A');
  drawIsoBox(ctx, b.x + 0.14, b.y + 0.14, 0.72, 0.72, 3, 18, '#FEFCE8', '#FEF08A', '#FDE047');
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 21, 5, '#2563EB', '#1D4ED8', '#1E40AF');
  drawShopAwningCounter(ctx, b, '#FACC15', '#EAB308', '#CA8A04');

  const top = gridToWorld(b.x + 0.5, b.y + 0.5, 26);
  // Tethered balloon bouquet sign
  const balloons = [
    { dx: -5, dy: -14, c: '#EF4444' },
    { dx: 5, dy: -13, c: '#22C55E' },
    { dx: 0, dy: -19, c: '#F59E0B' },
  ];
  ctx.strokeStyle = 'rgba(43,42,39,0.5)';
  ctx.lineWidth = 0.9;
  for (const bl of balloons) {
    ctx.beginPath();
    ctx.moveTo(top.x, top.y - 1);
    ctx.lineTo(top.x + bl.dx, top.y + bl.dy + 3.5);
    ctx.stroke();

    ctx.fillStyle = bl.c;
    ctx.beginPath();
    ctx.ellipse(top.x + bl.dx, top.y + bl.dy, 4.2, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FFFDF7';
    ctx.lineWidth = 0.7;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(43,42,39,0.5)';
    ctx.lineWidth = 0.9;
  }
}

function drawPizzeria(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 0, 3, '#E8DFCA', '#CFC2A6', '#BCA98A');
  drawIsoBox(ctx, b.x + 0.14, b.y + 0.14, 0.72, 0.72, 3, 18, '#FFF7ED', '#FED7AA', '#FDBA74');
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 21, 5, '#16A34A', '#15803D', '#166534');
  drawShopAwningCounter(ctx, b, '#EF4444', '#DC2626', '#B91C1C');

  const top = gridToWorld(b.x + 0.5, b.y + 0.5, 26);
  // Giant golden pizza slice emblem
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.moveTo(top.x - 8, top.y - 13);
  ctx.lineTo(top.x + 8, top.y - 13);
  ctx.lineTo(top.x, top.y + 1);
  ctx.closePath();
  ctx.fill();

  // Crust & pepperonis
  ctx.fillStyle = '#B45309';
  ctx.fillRect(top.x - 8.5, top.y - 15.5, 17, 3);
  ctx.fillStyle = '#DC2626';
  ctx.beginPath();
  ctx.arc(top.x - 2.5, top.y - 9.5, 1.8, 0, Math.PI * 2);
  ctx.arc(top.x + 2.8, top.y - 9, 1.8, 0, Math.PI * 2);
  ctx.arc(top.x, top.y - 5, 1.8, 0, Math.PI * 2);
  ctx.fill();
}

function drawFlowerBed(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  drawIsoBox(ctx, b.x + 0.1, b.y + 0.1, 0.8, 0.8, 0, 4, '#E5DDD0', '#C9BFA9', '#B5A88F');
  drawIsoDiamond(ctx, b.x + 0.18, b.y + 0.18, 0.64, 0.64, 4.2);
  ctx.fillStyle = '#4B8B3B';
  ctx.fill();

  const flowers = [
    { lx: 0.34, ly: 0.35, c: '#EC4899' },
    { lx: 0.62, ly: 0.32, c: '#FACC15' },
    { lx: 0.5, ly: 0.52, c: '#F97316' },
    { lx: 0.32, ly: 0.65, c: '#A855F7' },
    { lx: 0.66, ly: 0.64, c: '#EF4444' },
    { lx: 0.5, ly: 0.38, c: '#FFFDF7' },
  ];
  for (const fl of flowers) {
    const p = gridToWorld(b.x + fl.lx, b.y + fl.ly, 6.5);
    ctx.fillStyle = fl.c;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawParkTree(ctx: CanvasRenderingContext2D, b: BuildingInstance, timeSec: number): void {
  // Neat square stone planter
  drawIsoBox(ctx, b.x + 0.14, b.y + 0.14, 0.72, 0.72, 0, 4, '#E2D8C5', '#C6B9A1', '#AE9F86');
  const base = gridToWorld(b.x + 0.5, b.y + 0.5, 4);
  const sway = Math.sin(timeSec * 1.6 + b.x + b.y) * 1.1;

  // Trunk
  ctx.fillStyle = '#6B4423';
  ctx.fillRect(base.x - 2.6, base.y - 16, 5.2, 16);

  // Blossoming pink/golden ornamental canopy
  ctx.fillStyle = '#DB2777';
  ctx.beginPath();
  ctx.arc(base.x - 6 + sway * 0.4, base.y - 18, 9, 0, Math.PI * 2);
  ctx.arc(base.x + 6 + sway * 0.4, base.y - 17, 8.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#F472B6';
  ctx.beginPath();
  ctx.arc(base.x + sway * 0.6, base.y - 23, 11, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FBCFE8';
  ctx.beginPath();
  ctx.arc(base.x - 3 + sway * 0.6, base.y - 26, 5.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawBench(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  const rot = (b.rotation ?? 0) as BuildingRotation;
  // Subtle paving pad
  drawIsoBox(ctx, b.x + 0.14, b.y + 0.14, 0.72, 0.72, 0, 2, '#E5DDD0', '#CEC3AE', '#B8AA93');

  // Wooden bench seat + backrest + iron legs rotated by b.rotation
  const seat = rotateLocalRect(0.18, 0.36, 0.64, 0.3, 1, rot);
  const back = rotateLocalRect(0.18, 0.26, 0.64, 0.12, 1, rot);
  const legL = rotateLocalRect(0.2, 0.36, 0.1, 0.28, 1, rot);
  const legR = rotateLocalRect(0.7, 0.36, 0.1, 0.28, 1, rot);

  drawIsoBox(ctx, b.x + legL.x, b.y + legL.y, legL.w, legL.h, 2, 4, '#334155', '#1E293B', '#0F172A');
  drawIsoBox(ctx, b.x + legR.x, b.y + legR.y, legR.w, legR.h, 2, 4, '#334155', '#1E293B', '#0F172A');
  drawIsoBox(ctx, b.x + seat.x, b.y + seat.y, seat.w, seat.h, 6, 2.5, '#C68B53', '#A66F3D', '#8C5B2E');
  drawIsoBox(ctx, b.x + back.x, b.y + back.y, back.w, back.h, 8.5, 6.5, '#B77942', '#976030', '#7D4D24');
}

function drawPicnicTable(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  const rot = (b.rotation ?? 0) as BuildingRotation;
  // Stone patio tile base
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 0, 2, '#EDE5D6', '#D5CBB7', '#BFB39C');

  // Two side benches/chairs + central wooden table rotated by b.rotation
  const chair1 = rotateLocalRect(0.22, 0.14, 0.56, 0.18, 1, rot);
  const chair2 = rotateLocalRect(0.22, 0.68, 0.56, 0.18, 1, rot);
  const tableTop = rotateLocalRect(0.18, 0.35, 0.64, 0.3, 1, rot);
  const leg = rotateLocalRect(0.38, 0.42, 0.24, 0.16, 1, rot);

  drawIsoBox(ctx, b.x + chair1.x, b.y + chair1.y, chair1.w, chair1.h, 2, 4, '#E0A86E', '#C48B50', '#A36E38');
  drawIsoBox(ctx, b.x + chair2.x, b.y + chair2.y, chair2.w, chair2.h, 2, 4, '#E0A86E', '#C48B50', '#A36E38');
  drawIsoBox(ctx, b.x + leg.x, b.y + leg.y, leg.w, leg.h, 2, 6, '#475569', '#334155', '#1E293B');
  drawIsoBox(ctx, b.x + tableTop.x, b.y + tableTop.y, tableTop.w, tableTop.h, 8, 2.5, '#D99B52', '#BA7C37', '#9A6124');
}

function drawFoodCourtUmbrella(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  // Warm patio paving pad
  drawIsoBox(ctx, b.x + 0.08, b.y + 0.08, 0.84, 0.84, 0, 2, '#EDE5D6', '#D5CBB7', '#BFB39C');

  // Two café chairs on opposite sides + central table
  drawIsoBox(ctx, b.x + 0.16, b.y + 0.4, 0.18, 0.2, 2, 4.5, '#38BDF8', '#0284C7', '#0369A1');
  drawIsoBox(ctx, b.x + 0.66, b.y + 0.4, 0.18, 0.2, 2, 4.5, '#38BDF8', '#0284C7', '#0369A1');
  drawIsoBox(ctx, b.x + 0.34, b.y + 0.34, 0.32, 0.32, 6, 3, '#FFFDF7', '#E5DDD0', '#CEC3AE');

  // Umbrella pole + striped canopy
  const pole = gridToWorld(b.x + 0.5, b.y + 0.5, 9);
  ctx.fillStyle = '#475569';
  ctx.fillRect(pole.x - 1.2, pole.y - 16, 2.4, 16);

  const top = { x: pole.x, y: pole.y - 16 };
  ctx.fillStyle = '#E54D3C';
  ctx.beginPath();
  ctx.ellipse(top.x, top.y, 16, 7.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFDF7';
  ctx.beginPath();
  ctx.moveTo(top.x, top.y - 7);
  ctx.lineTo(top.x - 6, top.y + 2);
  ctx.lineTo(top.x + 6, top.y + 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#FACC15';
  ctx.beginPath();
  ctx.arc(top.x, top.y - 7.5, 1.8, 0, Math.PI * 2);
  ctx.fill();
}

function drawHedgeFence(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  const rot = (b.rotation ?? 0) as BuildingRotation;
  const hedge = rotateLocalRect(0.06, 0.34, 0.88, 0.32, 1, rot);
  drawIsoBox(ctx, b.x + hedge.x, b.y + hedge.y, hedge.w, hedge.h, 0, 12, '#34A853', '#248A3F', '#1B6E31');

  // Decorative top blooms along the hedge
  const dots = [0.24, 0.5, 0.76];
  const colors = ['#F472B6', '#FACC15', '#FB7185'];
  for (let i = 0; i < dots.length; i++) {
    const pt = rotateLocalPoint(dots[i], 0.5, 1, rot);
    const p = gridToWorld(b.x + pt.x, b.y + pt.y, 12.5);
    ctx.fillStyle = colors[i];
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.1, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawParkArch(
  ctx: CanvasRenderingContext2D,
  b: BuildingInstance,
  nightAlpha: number
): void {
  const rot = (b.rotation ?? 0) as BuildingRotation;
  const postL = rotateLocalRect(0.08, 0.38, 0.16, 0.24, 1, rot);
  const postR = rotateLocalRect(0.76, 0.38, 0.16, 0.24, 1, rot);
  const beam = rotateLocalRect(0.06, 0.36, 0.88, 0.28, 1, rot);

  drawIsoBox(ctx, b.x + postL.x, b.y + postL.y, postL.w, postL.h, 0, 26, '#FFF8EB', '#E6D8C0', '#D0BE9F');
  drawIsoBox(ctx, b.x + postR.x, b.y + postR.y, postR.w, postR.h, 0, 26, '#FFF8EB', '#E6D8C0', '#D0BE9F');
  drawIsoBox(ctx, b.x + beam.x, b.y + beam.y, beam.w, beam.h, 26, 6, '#E54D3C', '#C4392A', '#A82E21');

  // Festive hanging pennants / glowing fairy lights along the beam
  const bulbColors = ['#FACC15', '#38BDF8', '#F472B6', '#4ADE80'];
  for (let i = 0; i < 4; i++) {
    const pt = rotateLocalPoint(0.24 + i * 0.17, 0.5, 1, rot);
    const p = gridToWorld(b.x + pt.x, b.y + pt.y, 25);
    if (nightAlpha > 0.1) {
      ctx.fillStyle = `rgba(254, 240, 138, ${0.45 * nightAlpha})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y + 1, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = nightAlpha > 0.25 ? '#FEF08A' : bulbColors[i];
    ctx.beginPath();
    ctx.arc(p.x, p.y + 1, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawLampPost(
  ctx: CanvasRenderingContext2D,
  b: BuildingInstance,
  nightAlpha: number
): void {
  drawIsoBox(ctx, b.x + 0.25, b.y + 0.25, 0.5, 0.5, 0, 3, '#D8DEE6', '#B9C4D0', '#9EAAB8');
  const base = gridToWorld(b.x + 0.5, b.y + 0.5, 3);

  // Cast-iron post
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(base.x - 1.8, base.y - 28, 3.6, 28);
  ctx.fillRect(base.x - 5.5, base.y - 25, 11, 2.2);

  // Warm lantern glow (intensifies dramatically at dusk & night)
  const glowRadius = 10 + nightAlpha * 11;
  const glowAlpha = 0.28 + nightAlpha * 0.45;
  ctx.fillStyle = `rgba(253, 224, 71, ${glowAlpha})`;
  ctx.beginPath();
  ctx.arc(base.x, base.y - 31, glowRadius, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = nightAlpha > 0.2 ? '#FFFBEB' : '#FEF08A';
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(base.x, base.y - 31, 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Top finial cap
  ctx.fillStyle = '#1E293B';
  ctx.beginPath();
  ctx.moveTo(base.x - 5, base.y - 34.5);
  ctx.lineTo(base.x + 5, base.y - 34.5);
  ctx.lineTo(base.x, base.y - 39);
  ctx.closePath();
  ctx.fill();
}

function drawFountain(ctx: CanvasRenderingContext2D, b: BuildingInstance, timeSec: number): void {
  // Stone plaza pad
  drawIsoBox(ctx, b.x + 0.06, b.y + 0.06, 0.88, 0.88, 0, 3, '#E2E8F0', '#CBD5E1', '#94A3B8');
  const c = gridToWorld(b.x + 0.5, b.y + 0.5, 4);

  // Outer basin rim
  ctx.fillStyle = '#F1F5F9';
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y, 20, 10.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Turquoise shimmering pool
  ctx.fillStyle = '#38BDF8';
  ctx.beginPath();
  ctx.ellipse(c.x, c.y - 1, 16.5, 8.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ripples
  const ripple = ((timeSec * 1.1) % 1);
  ctx.strokeStyle = `rgba(255, 255, 255, ${0.7 - ripple * 0.6})`;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y - 1, 5 + ripple * 10, 2.5 + ripple * 5, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Central stone tier
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(c.x - 3, c.y - 14, 6, 13);
  ctx.fillStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.ellipse(c.x, c.y - 13, 8.5, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Animated water arcs
  ctx.strokeStyle = '#E0F2FE';
  ctx.lineWidth = 1.6;
  const splash = Math.sin(timeSec * 8) * 1.5;
  ctx.beginPath();
  ctx.moveTo(c.x, c.y - 14);
  ctx.quadraticCurveTo(c.x - 7, c.y - 24 - splash, c.x - 10, c.y - 3);
  ctx.moveTo(c.x, c.y - 14);
  ctx.quadraticCurveTo(c.x + 7, c.y - 24 + splash, c.x + 10, c.y - 3);
  ctx.stroke();

  // Top water plume
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(c.x, c.y - 20 - Math.abs(splash), 2.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawStatue(ctx: CanvasRenderingContext2D, b: BuildingInstance): void {
  // Stepped marble pedestal
  drawIsoBox(ctx, b.x + 0.1, b.y + 0.1, 0.8, 0.8, 0, 4, '#F1F5F9', '#CBD5E1', '#94A3B8');
  drawIsoBox(ctx, b.x + 0.24, b.y + 0.24, 0.52, 0.52, 4, 11, '#FFFDF7', '#E2E8F0', '#CBD5E1');

  const top = gridToWorld(b.x + 0.5, b.y + 0.5, 16);
  // Golden Solar Monument sculpture
  ctx.fillStyle = '#D97706';
  ctx.fillRect(top.x - 2.4, top.y - 16, 4.8, 16);

  // Sunburst rays
  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(top.x + Math.cos(a) * 6, top.y - 22 + Math.sin(a) * 6);
    ctx.lineTo(top.x + Math.cos(a) * 11.5, top.y - 22 + Math.sin(a) * 11.5);
    ctx.stroke();
  }

  ctx.fillStyle = '#FACC15';
  ctx.strokeStyle = '#B45309';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(top.x, top.y - 22, 6.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawVisitor(
  ctx: CanvasRenderingContext2D,
  v: Visitor,
  isSelected: boolean,
  timeSec: number,
  isRainy: boolean
): void {
  const pos = gridToWorld(v.x, v.y, 2.5);
  const bob = v.state === 'QUEUING' ? 0 : Math.abs(Math.sin(v.walkPhase)) * 1.8;

  if (isSelected) {
    ctx.strokeStyle = '#F2A922';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 1, 8, 4, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(30, 41, 59, 0.24)';
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y + 1, 4.2, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = v.pantsColor;
  ctx.fillRect(pos.x - 2.3, pos.y - 4.5, 1.9, 4.5);
  ctx.fillRect(pos.x + 0.4, pos.y - 4.5, 1.9, 4.5);

  ctx.fillStyle = v.shirtColor;
  ctx.beginPath();
  ctx.roundRect(pos.x - 3.2, pos.y - 10.5 - bob, 6.4, 6.5, 2);
  ctx.fill();

  ctx.fillStyle = v.skinColor;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y - 13.3 - bob, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = v.hairColor;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y - 14.1 - bob, 2.9, Math.PI, 0);
  ctx.fill();

  // Colorful umbrella when raining and visitor owns one
  if (isRainy && v.hasUmbrella) {
    const ux = pos.x;
    const uy = pos.y - 17.5 - bob;
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(pos.x + 2, pos.y - 9 - bob);
    ctx.lineTo(ux, uy - 1);
    ctx.stroke();

    ctx.fillStyle = v.umbrellaColor || '#E54D3C';
    ctx.beginPath();
    ctx.arc(ux, uy + 1, 7.2, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 253, 247, 0.75)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  } else if (v.hasBalloon) {
    const bx = pos.x + 5.5 + Math.sin(timeSec * 3 + v.walkPhase) * 1.2;
    const by = pos.y - 24 - bob;
    ctx.strokeStyle = 'rgba(43,42,39,0.45)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(pos.x + 3, pos.y - 8 - bob);
    ctx.lineTo(bx, by + 3.5);
    ctx.stroke();

    ctx.fillStyle = v.balloonColor;
    ctx.beginPath();
    ctx.ellipse(bx, by, 3.6, 4.4, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Pictorial need bubble above head whenever need < 40, long queue, or angry
  if (
    v.urgentNeed === 'hunger' ||
    v.urgentNeed === 'thirst' ||
    v.urgentNeed === 'bladder' ||
    v.urgentNeed === 'fun' ||
    v.urgentNeed === 'queue' ||
    v.urgentNeed === 'angry'
  ) {
    drawUrgentNeedBubble(ctx, pos.x, pos.y - (isRainy && v.hasUmbrella ? 30 : 25) - bob, v.urgentNeed);
  }
}

function drawUrgentNeedBubble(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  need: Visitor['urgentNeed']
): void {
  const ringColor =
    need === 'angry'
      ? '#DC2626'
      : need === 'hunger'
        ? '#D97706'
        : need === 'thirst'
          ? '#0284C7'
          : need === 'bladder'
            ? '#0D9488'
            : need === 'queue'
              ? '#EA580C'
              : '#7C3AED';

  ctx.fillStyle = '#FFFDF7';
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 7.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (need === 'hunger') {
    // Mini cheeseburger icon
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(x, y - 0.5, 4, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#22C55E';
    ctx.fillRect(x - 4, y - 0.5, 8, 1.2);
    ctx.fillStyle = '#78350F';
    ctx.fillRect(x - 3.8, y + 0.7, 7.6, 1.5);
    ctx.fillStyle = '#D97706';
    ctx.fillRect(x - 3.5, y + 2.2, 7, 1.3);
  } else if (need === 'thirst') {
    // Mini blue water droplet
    ctx.fillStyle = '#0EA5E9';
    ctx.beginPath();
    ctx.moveTo(x, y - 4.4);
    ctx.quadraticCurveTo(x + 4, y + 0.8, x, y + 4.2);
    ctx.quadraticCurveTo(x - 4, y + 0.8, x, y - 4.4);
    ctx.fill();
  } else if (need === 'bladder') {
    ctx.font = '700 6.8px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#0F766E';
    ctx.fillText('WC', x, y + 2.4);
  } else if (need === 'fun') {
    // Mini fun star
    ctx.fillStyle = '#8B5CF6';
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const aOuter = (i * 2 * Math.PI) / 5 - Math.PI / 2;
      const aInner = aOuter + Math.PI / 5;
      const ox = x + Math.cos(aOuter) * 4.4;
      const oy = y + Math.sin(aOuter) * 4.4;
      const ix = x + Math.cos(aInner) * 2;
      const iy = y + Math.sin(aInner) * 2;
      if (i === 0) ctx.moveTo(ox, oy);
      else ctx.lineTo(ox, oy);
      ctx.lineTo(ix, iy);
    }
    ctx.closePath();
    ctx.fill();
  } else if (need === 'queue') {
    // Mini clock face indicating queue wait
    ctx.strokeStyle = '#EA580C';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, 4.1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 2.6);
    ctx.moveTo(x, y);
    ctx.lineTo(x + 2.2, y + 1);
    ctx.stroke();
  } else if (need === 'angry') {
    ctx.font = '700 7.5px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#DC2626';
    ctx.fillText('$!', x, y + 2.7);
  }
}

function drawStaffMember(
  ctx: CanvasRenderingContext2D,
  s: StaffMember,
  isSelected: boolean,
  timeSec: number
): void {
  const def = STAFF_CATALOG[s.role];
  const pos = gridToWorld(s.x, s.y, 2.5);
  const bob = s.state === 'WORKING' ? Math.abs(Math.sin(timeSec * 9)) * 1.4 : Math.abs(Math.sin(s.walkPhase)) * 1.9;

  // Selection ring or subtle uniform ground halo so staff are easy to spot among 100+ guests
  ctx.strokeStyle = isSelected ? '#F2A922' : 'rgba(255, 253, 247, 0.75)';
  ctx.lineWidth = isSelected ? 2.4 : 1.3;
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y + 1, isSelected ? 9 : 6.2, isSelected ? 4.5 : 3.1, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Shadow
  ctx.fillStyle = 'rgba(30, 41, 59, 0.28)';
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y + 1, 4.5, 2.3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Legs
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(pos.x - 2.4, pos.y - 4.8, 2, 4.8);
  ctx.fillRect(pos.x + 0.4, pos.y - 4.8, 2, 4.8);

  // Uniform torso
  ctx.fillStyle = def.uniformColor;
  ctx.beginPath();
  ctx.roundRect(pos.x - 3.6, pos.y - 11.4 - bob, 7.2, 7, 2);
  ctx.fill();
  ctx.strokeStyle = '#FFFDF7';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Head
  ctx.fillStyle = '#F2C6A0';
  ctx.beginPath();
  ctx.arc(pos.x, pos.y - 14.2 - bob, 3.1, 0, Math.PI * 2);
  ctx.fill();

  // Distinctive role hat / helmet
  ctx.fillStyle = def.hatColor;
  ctx.beginPath();
  ctx.arc(pos.x, pos.y - 15 - bob, 3.4, Math.PI, 0);
  ctx.fill();
  ctx.fillRect(pos.x - 3.8, pos.y - 15.2 - bob, 7.6, 1.4);

  // Role tool prop
  if (s.role === 'janitor') {
    const sweep = s.state === 'WORKING' ? Math.sin(timeSec * 14) * 3 : 0;
    ctx.strokeStyle = '#92400E';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(pos.x + 4, pos.y - 11 - bob);
    ctx.lineTo(pos.x + 5.5 + sweep, pos.y - 1);
    ctx.stroke();
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(pos.x + 3.5 + sweep, pos.y - 2.5, 4.2, 2.5);
  } else if (s.role === 'stocker') {
    // Carrying supply box
    ctx.fillStyle = '#D97706';
    ctx.strokeStyle = '#92400E';
    ctx.lineWidth = 0.8;
    ctx.fillRect(pos.x - 2.8, pos.y - 9.5 - bob, 5.6, 4.4);
    ctx.strokeRect(pos.x - 2.8, pos.y - 9.5 - bob, 5.6, 4.4);
  } else if (s.role === 'mechanic') {
    // Small wrench in hand
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(pos.x + 4, pos.y - 9 - bob);
    ctx.lineTo(pos.x + 6.5, pos.y - 12 - bob);
    ctx.stroke();
  }

  // Active working indicator bubble above head
  if (s.state === 'WORKING') {
    const by = pos.y - 25 - bob;
    ctx.fillStyle = '#FFFDF7';
    ctx.strokeStyle = def.uniformColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(pos.x, by, 6.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.font = '700 7px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = def.uniformColor;
    const tag = s.role === 'janitor' ? 'OK' : s.role === 'mechanic' ? 'FIX' : '+';
    ctx.fillText(tag, pos.x, by + 2.5);
  }
}

function drawPillLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bgColor: string,
  textColor: string
): void {
  ctx.save();
  ctx.font = '700 10.5px "Plus Jakarta Sans", sans-serif';
  const tw = ctx.measureText(text).width;
  const padX = 7;
  const boxW = tw + padX * 2;
  const boxH = 19;

  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(x - boxW / 2, y - boxH / 2, boxW, boxH, 5);
  ctx.fill();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y + 3.5);
  ctx.restore();
}
