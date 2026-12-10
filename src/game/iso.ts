import { GRID_SIZE } from './catalog';
import { CameraRotation, CameraState } from './types';

export const TILE_W = 64;
export const TILE_H = 32;

let activeViewRotation: CameraRotation = 0;

export function setViewRotation(rot: CameraRotation): void {
  activeViewRotation = rot;
}

export function getViewRotation(): CameraRotation {
  return activeViewRotation;
}

/**
 * Rotates a continuous grid coordinate (gx, gy) into view-space coordinates
 * for the given 90-degree isometric camera rotation.
 */
export function gridToView(
  gx: number,
  gy: number,
  rot: CameraRotation = activeViewRotation
): { vx: number; vy: number } {
  const n = GRID_SIZE;
  switch (rot) {
    case 0:
      return { vx: gx, vy: gy };
    case 1:
      return { vx: n - gy, vy: gx };
    case 2:
      return { vx: n - gx, vy: n - gy };
    case 3:
      return { vx: gy, vy: n - gx };
  }
}

/**
 * Inverse of gridToView: converts continuous view-space coordinates back to grid coordinates.
 */
export function viewToGrid(
  vx: number,
  vy: number,
  rot: CameraRotation = activeViewRotation
): { gx: number; gy: number } {
  const n = GRID_SIZE;
  switch (rot) {
    case 0:
      return { gx: vx, gy: vy };
    case 1:
      return { gx: vy, gy: n - vx };
    case 2:
      return { gx: n - vx, gy: n - vy };
    case 3:
      return { gx: n - vy, gy: vx };
  }
}

/**
 * Converts integer view-space tile indices (0..GRID_SIZE-1) into integer grid tile indices.
 */
export function viewTileToGrid(
  vx: number,
  vy: number,
  rot: CameraRotation = activeViewRotation
): { gx: number; gy: number } {
  const n = GRID_SIZE - 1;
  switch (rot) {
    case 0:
      return { gx: vx, gy: vy };
    case 1:
      return { gx: vy, gy: n - vx };
    case 2:
      return { gx: n - vx, gy: n - vy };
    case 3:
      return { gx: n - vy, gy: vx };
  }
}

/**
 * Converts view-space coordinates directly to world-space pixels.
 */
export function viewToWorld(vx: number, vy: number, z = 0): { x: number; y: number } {
  return {
    x: (vx - vy) * (TILE_W / 2),
    y: (vx + vy) * (TILE_H / 2) - z,
  };
}

/**
 * Computes painter's algorithm depth for a continuous grid coordinate in the current camera rotation.
 */
export function gridDepth(
  gx: number,
  gy: number,
  rot: CameraRotation = activeViewRotation
): number {
  const { vx, vy } = gridToView(gx, gy, rot);
  return vx + vy;
}

/**
 * Computes the frontmost painter's algorithm depth of a rectangular footprint in the current camera rotation.
 */
export function rectDepth(
  gx: number,
  gy: number,
  w: number,
  h: number,
  rot: CameraRotation = activeViewRotation
): number {
  const p0 = gridToView(gx, gy, rot);
  const p1 = gridToView(gx + w, gy, rot);
  const p2 = gridToView(gx + w, gy + h, rot);
  const p3 = gridToView(gx, gy + h, rot);
  const maxVx = Math.max(p0.vx, p1.vx, p2.vx, p3.vx);
  const maxVy = Math.max(p0.vy, p1.vy, p2.vy, p3.vy);
  return maxVx + maxVy - 0.2;
}

/**
 * Checks whether a world-space point (wx, wy) hits the 3D extruded isometric
 * bounding prism of a footprint (gx, gy, w, h) with vertical height `visualHeight`.
 */
export function isPointInIsoBox(
  wx: number,
  wy: number,
  gx: number,
  gy: number,
  w: number,
  h: number,
  visualHeight: number,
  rot: CameraRotation = activeViewRotation,
  paddingPx = 0
): boolean {
  const p0 = gridToView(gx, gy, rot);
  const p1 = gridToView(gx + w, gy, rot);
  const p2 = gridToView(gx + w, gy + h, rot);
  const p3 = gridToView(gx, gy + h, rot);

  const minVx = Math.min(p0.vx, p1.vx, p2.vx, p3.vx);
  const maxVx = Math.max(p0.vx, p1.vx, p2.vx, p3.vx);
  const minVy = Math.min(p0.vy, p1.vy, p2.vy, p3.vy);
  const maxVy = Math.max(p0.vy, p1.vy, p2.vy, p3.vy);

  const halfW = TILE_W / 2;
  const halfH = TILE_H / 2;
  const u = wx / halfW;
  const uMinBound = minVx - maxVy;
  const uMaxBound = maxVx - minVy;
  const padU = paddingPx / halfW;

  if (u < uMinBound - padU || u > uMaxBound + padU) {
    return false;
  }

  const uClamped = Math.max(uMinBound, Math.min(uMaxBound, u));
  const vMin = Math.max(2 * minVx - uClamped, 2 * minVy + uClamped);
  const vMax = Math.min(2 * maxVx - uClamped, 2 * maxVy + uClamped);

  return wy <= vMax * halfH + paddingPx && wy >= vMin * halfH - visualHeight - paddingPx;
}

/**
 * Converts continuous grid coordinates (gx, gy) and elevation z (in world pixels)
 * to world-space pixel coordinates using the active or specified camera rotation.
 */
export function gridToWorld(
  gx: number,
  gy: number,
  z = 0,
  rot: CameraRotation = activeViewRotation
): { x: number; y: number } {
  const { vx, vy } = gridToView(gx, gy, rot);
  return viewToWorld(vx, vy, z);
}

/**
 * Converts world-space pixel coordinates to screen-space canvas coordinates.
 */
export function worldToScreen(
  wx: number,
  wy: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number
): { x: number; y: number } {
  return {
    x: (wx - camera.x) * camera.zoom + canvasWidth / 2,
    y: (wy - camera.y) * camera.zoom + canvasHeight / 2,
  };
}

/**
 * Converts grid coordinates directly to screen coordinates.
 */
export function gridToScreen(
  gx: number,
  gy: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number,
  z = 0
): { x: number; y: number } {
  const w = gridToWorld(gx, gy, z, camera.rotation);
  return worldToScreen(w.x, w.y, camera, canvasWidth, canvasHeight);
}

/**
 * Converts screen pixel coordinates (relative to canvas top-left) to continuous grid coordinates.
 */
export function screenToGrid(
  sx: number,
  sy: number,
  camera: CameraState,
  canvasWidth: number,
  canvasHeight: number
): { gx: number; gy: number } {
  const wx = (sx - canvasWidth / 2) / camera.zoom + camera.x;
  const wy = (sy - canvasHeight / 2) / camera.zoom + camera.y;
  const halfW = TILE_W / 2;
  const halfH = TILE_H / 2;
  const vx = (wx / halfW + wy / halfH) / 2;
  const vy = (wy / halfH - wx / halfW) / 2;
  return viewToGrid(vx, vy, camera.rotation);
}

/**
 * Draws an isometric diamond tile in world space (ctx already transformed by camera).
 */
export function drawIsoDiamond(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  w = 1,
  h = 1,
  z = 0
): void {
  const p0 = gridToWorld(gx, gy, z);
  const p1 = gridToWorld(gx + w, gy, z);
  const p2 = gridToWorld(gx + w, gy + h, z);
  const p3 = gridToWorld(gx, gy + h, z);
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.lineTo(p3.x, p3.y);
  ctx.closePath();
}

/**
 * Draws an extruded isometric prism (box) in world space with distinct top, left, and right faces.
 * Automatically resolves view-space bounds so faces remain correctly oriented at all 4 terrain rotations.
 */
export function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  gx: number,
  gy: number,
  w: number,
  h: number,
  zBase: number,
  heightPx: number,
  topColor: string,
  leftColor: string,
  rightColor: string,
  strokeColor?: string
): void {
  const c0 = gridToView(gx, gy);
  const c1 = gridToView(gx + w, gy);
  const c2 = gridToView(gx + w, gy + h);
  const c3 = gridToView(gx, gy + h);

  const minVx = Math.min(c0.vx, c1.vx, c2.vx, c3.vx);
  const maxVx = Math.max(c0.vx, c1.vx, c2.vx, c3.vx);
  const minVy = Math.min(c0.vy, c1.vy, c2.vy, c3.vy);
  const maxVy = Math.max(c0.vy, c1.vy, c2.vy, c3.vy);

  const b0 = viewToWorld(minVx, minVy, zBase);
  const b1 = viewToWorld(maxVx, minVy, zBase);
  const b2 = viewToWorld(maxVx, maxVy, zBase);
  const b3 = viewToWorld(minVx, maxVy, zBase);

  const t0 = { x: b0.x, y: b0.y - heightPx };
  const t1 = { x: b1.x, y: b1.y - heightPx };
  const t2 = { x: b2.x, y: b2.y - heightPx };
  const t3 = { x: b3.x, y: b3.y - heightPx };

  // Left visible face (south-west in view space: b3 -> b2 -> t2 -> t3)
  ctx.beginPath();
  ctx.moveTo(b3.x, b3.y);
  ctx.lineTo(b2.x, b2.y);
  ctx.lineTo(t2.x, t2.y);
  ctx.lineTo(t3.x, t3.y);
  ctx.closePath();
  ctx.fillStyle = leftColor;
  ctx.fill();
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // Right visible face (south-east in view space: b2 -> b1 -> t1 -> t2)
  ctx.beginPath();
  ctx.moveTo(b2.x, b2.y);
  ctx.lineTo(b1.x, b1.y);
  ctx.lineTo(t1.x, t1.y);
  ctx.lineTo(t2.x, t2.y);
  ctx.closePath();
  ctx.fillStyle = rightColor;
  ctx.fill();
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // Top face
  ctx.beginPath();
  ctx.moveTo(t0.x, t0.y);
  ctx.lineTo(t1.x, t1.y);
  ctx.lineTo(t2.x, t2.y);
  ctx.lineTo(t3.x, t3.y);
  ctx.closePath();
  ctx.fillStyle = topColor;
  ctx.fill();
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
}
