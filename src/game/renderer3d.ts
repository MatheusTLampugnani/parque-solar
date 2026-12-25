import * as THREE from 'three';
import {
  BUILDING_CATALOG,
  getVisiblePlots,
  GRID_SIZE,
  isRideKind,
  isSceneryKind,
  isShopKind,
} from './catalog';
import { ParkSimulation } from './simulation';
import {
  BuildableKind,
  BuildingInstance,
  BuildingKind,
  BuildingRotation,
  GridPoint,
  PathStyle,
  ToolId,
  Visitor,
} from './types';

export interface Camera3DState {
  targetX: number;
  targetZ: number;
  yaw: number; // 0..2PI smooth 360° orbit
  pitch: number; // 0.24 (street-level) .. 1.38 (top-down)
  distance: number; // 6.5 .. 42
}

export interface Render3DOptions {
  camera: Camera3DState;
  tool: ToolId;
  hoverTile: GridPoint | null;
  movingBuildingId: string | null;
  placementRotation: BuildingRotation;
  pathStyle: PathStyle;
  timeSec: number;
  rideCameraBuildingId?: string | null;
  /**
   * Delta real do frame (segundos), opcional. Se o App não passar, o
   * renderer mede com performance.now() entre renders.
   */
  dtSec?: number;
}

export type QualityLevel = 'high' | 'medium' | 'low';

/** Erro tratável quando o WebGL não está disponível (UI amigável é do App). */
export class WebGLUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('WebGL indisponível neste navegador/dispositivo.');
    this.name = 'WebGLUnavailableError';
    if (cause !== undefined) {
      (this as { cause?: unknown }).cause = cause;
    }
  }
}

export type Pick3DResult =
  | { type: 'staff'; id: string }
  | { type: 'visitor'; id: string }
  | { type: 'building'; id: string; tile: GridPoint }
  | { type: 'litter'; x: number; y: number }
  | { type: 'ground'; tile: GridPoint }
  | null;

export function createDefaultCamera3D(): Camera3DState {
  return {
    targetX: 9,
    targetZ: 10.5,
    yaw: Math.PI * 0.25,
    pitch: 0.78,
    distance: 20,
  };
}

export function panCamera3D(
  cam: Camera3DState,
  screenDx: number,
  screenDy: number,
  sensitivity = 0.0014
): void {
  const scale = cam.distance * sensitivity;
  const rightX = Math.cos(cam.yaw);
  const rightZ = -Math.sin(cam.yaw);
  const fwdX = -Math.sin(cam.yaw);
  const fwdZ = -Math.cos(cam.yaw);

  cam.targetX -= (rightX * screenDx - fwdX * screenDy) * scale;
  cam.targetZ -= (rightZ * screenDx - fwdZ * screenDy) * scale;

  cam.targetX = Math.max(-8, Math.min(GRID_SIZE + 8, cam.targetX));
  cam.targetZ = Math.max(-8, Math.min(GRID_SIZE + 8, cam.targetZ));
}

export function orbitCamera3D(
  cam: Camera3DState,
  deltaYaw: number,
  deltaPitch: number
): void {
  cam.yaw = (cam.yaw + deltaYaw) % (Math.PI * 2);
  cam.pitch = Math.max(0.24, Math.min(1.38, cam.pitch + deltaPitch));
}

export function zoomCamera3D(cam: Camera3DState, delta: number): void {
  cam.distance = Math.max(6.5, Math.min(42, cam.distance + delta));
}

const SHARED_BOX = new THREE.BoxGeometry(1, 1, 1);
const SHARED_CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
const SHARED_CONE = new THREE.ConeGeometry(0.5, 1, 14);
const SHARED_SPHERE = new THREE.SphereGeometry(0.5, 12, 10);
const SHARED_TORUS = new THREE.TorusGeometry(0.5, 0.075, 10, 26);
const SHARED_ROCK = new THREE.IcosahedronGeometry(0.5, 0);
const SHARED_CIRCLE = new THREE.CircleGeometry(0.5, 20);

const SHARED_GEOMETRIES = new Set<THREE.BufferGeometry>([
  SHARED_BOX,
  SHARED_CYL,
  SHARED_CONE,
  SHARED_SPHERE,
  SHARED_TORUS,
  SHARED_ROCK,
  SHARED_CIRCLE,
]);

/** Materiais de caches globais, reutilizados entre meshes: nunca descartar. */
const SHARED_MATERIALS = new Set<THREE.Material>();

/** Hash determinístico 0..1 por posição: variação estável entre rebuilds. */
function hash01(a: number, b: number, salt = 0): number {
  let h =
    Math.imul(a | 0, 374761393) ^
    Math.imul(b | 0, 668265263) ^
    Math.imul(salt | 0, 974634211);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Hash determinístico 0..1 por id (estável mesmo se o prédio for movido). */
function idHash01(id: string, salt = 0): number {
  let h = (2166136261 ^ Math.imul(salt | 0, 16777619)) | 0;
  for (let i = 0; i < id.length; i++) {
    h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  }
  return (h >>> 0) / 4294967295;
}

/**
 * Clareia/escurece uma cor em passos quantizados (-2..2). Quantizar mantém
 * o cache de materiais limitado (poucas variantes por cor base).
 */
function shadeColor(base: number, step: number): number {
  if (step === 0) return base;
  const f = 1 + step * 0.055;
  const r = Math.min(255, Math.round(((base >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((base >> 8) & 255) * f));
  const b = Math.min(255, Math.round((base & 255) * f));
  return (r << 16) | (g << 8) | b;
}

const glassMatCache = new Map<number, THREE.MeshStandardMaterial>();
function getGlassMaterial(color: number): THREE.MeshStandardMaterial {
  let m = glassMatCache.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      transparent: true,
      opacity: 0.55,
      roughness: 0.12,
      metalness: 0.1,
      depthWrite: false,
      envMapIntensity: 1.4,
    });
    glassMatCache.set(color, m);
    SHARED_MATERIALS.add(m);
  }
  return m;
}

let waterSurfaceMat: THREE.MeshStandardMaterial | null = null;
function getWaterSurfaceMaterial(): THREE.MeshStandardMaterial {
  if (!waterSurfaceMat) {
    waterSurfaceMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.82,
      roughness: 0.08,
      metalness: 0,
      emissive: 0x075985,
      emissiveIntensity: 0.25,
      envMapIntensity: 1.3,
    });
    SHARED_MATERIALS.add(waterSurfaceMat);
  }
  return waterSurfaceMat;
}

let maxAnisotropy = 4;
/** Textura procedural: sRGB, repetição e anisotropia conforme o tier. */
function setupCanvasTexture(tex: THREE.CanvasTexture, repeat = 1): THREE.CanvasTexture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function isVisibleChain(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function makeMat(color: number, roughness = 0.62, metalness = 0.06): THREE.MeshStandardMaterial {
  const key = `${color}:${roughness}:${metalness}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 0.38 });
    matCache.set(key, m);
    SHARED_MATERIALS.add(m);
  }
  return m;
}

const emissiveMatCache = new Map<string, THREE.MeshStandardMaterial>();
function makeEmissiveMat(
  color: number,
  emissive: number,
  emissiveIntensity = 0.75
): THREE.MeshStandardMaterial {
  const key = `${color}:${emissive}:${emissiveIntensity}`;
  let m = emissiveMatCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      emissive,
      emissiveIntensity,
      roughness: 0.35,
    });
    emissiveMatCache.set(key, m);
    SHARED_MATERIALS.add(m);
  }
  return m;
}

let grassPlotMat: THREE.MeshStandardMaterial | null = null;
function getGrassPlotMaterial(): THREE.MeshStandardMaterial {
  if (grassPlotMat) return grassPlotMat;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  const colors = ['#7CC65C', '#6FB84F'];
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
    g.fillStyle = colors[(x + y) % 2];
    g.fillRect(x * 128, y * 128, 128, 128);
  }
  for (let i = 0; i < 46; i++) {
    const rx = (i * 67) % 256, ry = (i * 97) % 256, r = 14 + ((i * 29) % 30);
    const grad = g.createRadialGradient(rx, ry, 2, rx, ry, r);
    grad.addColorStop(0, i % 2 ? 'rgba(46,120,40,0.16)' : 'rgba(190,240,150,0.13)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(rx, ry, r, 0, Math.PI * 2); g.fill();
  }
  const bladeTones = ['rgba(34,100,32,0.35)', 'rgba(150,220,110,0.32)', 'rgba(80,160,60,0.3)'];
  for (let i = 0; i < 900; i++) {
    const rx = (i * 41 + ((i * i) % 17)) % 254;
    const ry = (i * 59 + ((i * 7) % 13)) % 250;
    g.strokeStyle = bladeTones[i % 3];
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(rx, ry + 5);
    g.quadraticCurveTo(rx + 1.5, ry + 2, rx + ((i % 5) - 2), ry);
    g.stroke();
  }
  const tex = setupCanvasTexture(new THREE.CanvasTexture(c), 3);
  grassPlotMat = new THREE.MeshStandardMaterial({
    map: tex, bumpMap: tex, bumpScale: 0.6, roughness: 0.95, metalness: 0, envMapIntensity: 0.18,
  });
  SHARED_MATERIALS.add(grassPlotMat);
  return grassPlotMat;
}

const pathMatCache = new Map<string, THREE.MeshStandardMaterial>();
function getPathMaterial(style: 'stone' | 'brick' | 'wood'): THREE.MeshStandardMaterial {
  const cached = pathMatCache.get(style);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  if (style === 'stone') {
    g.fillStyle = '#DED5C0';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(130, 118, 95, 0.35)';
    g.lineWidth = 2;
    g.strokeRect(2, 2, 28, 28);
    g.strokeRect(34, 2, 28, 28);
    g.strokeRect(2, 34, 28, 28);
    g.strokeRect(34, 34, 28, 28);
  } else if (style === 'brick') {
    g.fillStyle = '#C97B63';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(92, 41, 24, 0.32)';
    g.lineWidth = 2;
    for (let row = 0; row < 4; row++) {
      const y = row * 16;
      const off = (row % 2) * 16;
      g.strokeRect(off, y, 32, 16);
      g.strokeRect((off + 32) % 64, y, 32, 16);
    }
  } else {
    g.fillStyle = '#B88753';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(72, 44, 18, 0.35)';
    g.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      g.strokeRect(1, i * 16 + 1, 62, 14);
    }
  }
  for (let i = 0; i < 130; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.10)' : 'rgba(60,45,30,0.10)';
    g.fillRect((i * 29) % 62, (i * 43) % 62, 2, 2);
  }
  const tex = setupCanvasTexture(new THREE.CanvasTexture(c));
  const mat = new THREE.MeshStandardMaterial({
    map: tex, bumpMap: tex, bumpScale: 1.4, roughness: 0.88, metalness: 0.02, envMapIntensity: 0.25,
  });
  pathMatCache.set(style, mat);
  SHARED_MATERIALS.add(mat);
  return mat;
}

const wallMatCache = new Map<number, THREE.MeshStandardMaterial>();
/** Parede com painéis sutis: cinza procedural multiplicado pela cor. */
function getWallMaterial(color: number): THREE.MeshStandardMaterial {
  const cached = wallMatCache.get(color);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 21) {
    g.fillStyle = 'rgba(90,70,50,0.20)'; g.fillRect(x, 0, 2, 128);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x + 2, 0, 2, 128);
  }
  g.fillStyle = 'rgba(90,70,50,0.16)'; g.fillRect(0, 62, 128, 3);
  for (let i = 0; i < 160; i++) {
    g.fillStyle = i % 2 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.07)';
    g.fillRect((i * 37) % 126, (i * 53) % 126, 2, 2);
  }
  const tex = setupCanvasTexture(new THREE.CanvasTexture(c));
  const mat = new THREE.MeshStandardMaterial({
    color, map: tex, bumpMap: tex, bumpScale: 0.8, roughness: 0.72, metalness: 0.03, envMapIntensity: 0.32,
  });
  wallMatCache.set(color, mat);
  SHARED_MATERIALS.add(mat);
  return mat;
}

const roofMatCache = new Map<number, THREE.MeshStandardMaterial>();
/** Telhado com fileiras de telhas em cinza multiplicado pela cor. */
function getRoofMaterial(color: number): THREE.MeshStandardMaterial {
  const cached = roofMatCache.get(color);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e9e4da'; g.fillRect(0, 0, 128, 128);
  for (let row = 0; row < 8; row++) {
    const y = row * 16, off = (row % 2) * 16;
    for (let x = -16; x < 128; x += 32) {
      g.fillStyle = (row + x / 32) % 2 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.10)';
      g.fillRect(x + off, y, 30, 14);
    }
    g.fillStyle = 'rgba(60,40,30,0.35)'; g.fillRect(0, y + 14, 128, 2);
  }
  const tex = setupCanvasTexture(new THREE.CanvasTexture(c));
  const mat = new THREE.MeshStandardMaterial({
    color, map: tex, bumpMap: tex, bumpScale: 1.6, roughness: 0.62, metalness: 0.05, envMapIntensity: 0.4,
  });
  roofMatCache.set(color, mat);
  SHARED_MATERIALS.add(mat);
  return mat;
}

let waterLakeMat: THREE.MeshStandardMaterial | null = null;
function getWaterLakeMaterial(): THREE.MeshStandardMaterial {
  if (waterLakeMat) return waterLakeMat;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#38BDF8';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(255, 255, 255, 0.16)';
  for (let i = 0; i < 18; i++) {
    const rx = (i * 41) % 108;
    const ry = (i * 29) % 116;
    g.fillRect(rx, ry, 18, 3);
  }
  const tex = setupCanvasTexture(new THREE.CanvasTexture(c), 4);
  waterLakeMat = new THREE.MeshStandardMaterial({
    map: tex, bumpMap: tex, bumpScale: 2.2, envMapIntensity: 1.35,
    transparent: true,
    opacity: 0.92,
    roughness: 0.1,
    metalness: 0,
    emissive: 0x075985,
    emissiveIntensity: 0.18,
  });
  SHARED_MATERIALS.add(waterLakeMat);
  return waterLakeMat;
}

const glowSpriteCache = new Map<string, THREE.SpriteMaterial>();
function getGlowSpriteMaterial(hexColor: string): THREE.SpriteMaterial {
  const cached = glowSpriteCache.get(hexColor);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, hexColor);
  grad.addColorStop(0.45, hexColor + '88');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  glowSpriteCache.set(hexColor, mat);
  SHARED_MATERIALS.add(mat);
  return mat;
}

function addPart(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1,
  castShadow = true
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  // Partes pequenas (membros, flores, postes finos) não projetam sombra:
  // o custo no shadow map não compensa o borrão de poucos texels.
  const footprint = sx * sz;
  const tiny = sx * sy * sz < 0.01 || (footprint < 0.012 && sy < 1.2);
  m.castShadow = castShadow && !tiny;
  // Só superfícies com área relevante recebem sombra (e nada gigante do
  // cenário de fundo, fora da câmera de sombra).
  m.receiveShadow = footprint >= 0.04 && footprint <= 120;
  parent.add(m);
  return m;
}

function addAwningStripes(
  parent: THREE.Object3D,
  y: number,
  z: number,
  width: number,
  c1: number,
  c2: number,
  count = 5
): void {
  const segW = width / count;
  const m1 = makeMat(c1, 0.55);
  const m2 = makeMat(c2, 0.55);
  for (let i = 0; i < count; i++) {
    const x = -width / 2 + segW * (i + 0.5);
    addPart(parent, SHARED_BOX, i % 2 === 0 ? m1 : m2, x, y, z, segW * 0.98, 0.12, 0.24);
  }
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

const signMatCache = new Map<string, THREE.MeshBasicMaterial>();
function addSignPlane(
  parent: THREE.Object3D,
  text: string,
  bgColor: string,
  textColor: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  rotX = 0,
  rotY = 0
): void {
  const key = `${text}:${bgColor}:${textColor}`;
  let mat = signMatCache.get(key);
  if (!mat) {
    const c = document.createElement('canvas');
    c.width = 192;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = bgColor;
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = textColor;
    g.font = '800 34px "Plus Jakarta Sans", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, c.width / 2, c.height / 2 + 2);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    mat = new THREE.MeshBasicMaterial({ map: tex });
    signMatCache.set(key, mat);
    SHARED_MATERIALS.add(mat);
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rotX, rotY, 0);
  parent.add(mesh);
}

const STRING_LIGHT_COLORS = [0xfacc15, 0xec4899, 0x38bdf8, 0x22c55e, 0xf97316];
/** Cordão de luzinhas festivas na fachada (emissivas; halo só à noite). */
function addStringLights(
  parent: THREE.Object3D, width: number, y: number, z: number, isNight: boolean, seed = 0
): void {
  const n = Math.max(5, Math.min(11, Math.round(width * 5)));
  for (let i = 0; i < n; i++) {
    const x = -width / 2 + (width * (i + 0.5)) / n;
    const sag = Math.sin((i / (n - 1)) * Math.PI) * -0.07;
    const color = STRING_LIGHT_COLORS[(i + seed) % STRING_LIGHT_COLORS.length];
    addPart(parent, SHARED_SPHERE,
      isNight ? makeEmissiveMat(color, color, 1.6) : makeMat(color, 0.4),
      x, y + sag, z, 0.07, 0.07, 0.07, false);
  }
  if (isNight) {
    const halo = new THREE.Sprite(getGlowSpriteMaterial('#FDE68A'));
    halo.position.set(0, y - 0.04, z + 0.05);
    halo.scale.set(width * 1.15, 0.55, 1);
    parent.add(halo);
  }
}

/** Janelas com moldura; acesas (emissivas) à noite. */
function addWindows(
  parent: THREE.Object3D, width: number, y: number, z: number, isNight: boolean, count = 2
): void {
  const frameMat = makeMat(0xfffdf7, 0.5);
  const paneMat = isNight
    ? makeEmissiveMat(0xfde68a, 0xfbbf24, 1.15)
    : getGlassMaterial(0x7dd3fc);
  for (let i = 0; i < count; i++) {
    const x = count === 1 ? 0 : -width / 2 + (width * (i + 0.5)) / count;
    addPart(parent, SHARED_BOX, frameMat, x, y, z, 0.24, 0.3, 0.04, false);
    addPart(parent, SHARED_BOX, paneMat, x, y, z + 0.015, 0.18, 0.24, 0.03, false);
    addPart(parent, SHARED_BOX, frameMat, x, y, z + 0.03, 0.03, 0.24, 0.02, false);
  }
}

/** Cerca baixa de madeira ao redor da atração (frente aberta p/ a fila). */
function addPerimeterFence(parent: THREE.Object3D, w: number, h: number): void {
  const postMat = makeMat(0x9a6332, 0.8);
  const railMat = makeMat(0xb77942, 0.8);
  const hw = w / 2 - 0.04, hh = h / 2 - 0.04;
  const sides: Array<[number, number, number, number]> = [
    [-hw, -hh, hw, -hh], [-hw, -hh, -hw, hh], [hw, -hh, hw, hh],
  ];
  for (const [x1, z1, x2, z2] of sides) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const posts = Math.max(2, Math.round(len * 2.4));
    for (let i = 0; i <= posts; i++) {
      const t = i / posts;
      addPart(parent, SHARED_BOX, postMat, x1 + (x2 - x1) * t, 0.17, z1 + (z2 - z1) * t,
        0.06, 0.34, 0.06, false);
    }
    const rail = addPart(parent, SHARED_BOX, railMat, (x1 + x2) / 2, 0.3, (z1 + z2) / 2,
      Math.abs(x2 - x1) || 0.05, 0.05, Math.abs(z2 - z1) || 0.05, false);
    rail.castShadow = false;
  }
}

/* ------------------------------------------------------------------ */
/* Modelagem detalhada (rodada de modelagem)                           */
/*                                                                     */
/* Camada de detalhe sobre os modelos base: estrutura, assentos,       */
/* sinalização e acabamento por kind. Partes marcadas como "fine"      */
/* somem no tier baixo (LOD simples, sem rebuild) e partes "anim_*"    */
/* são animadas no syncBuildings a partir de userData.                 */
/* ------------------------------------------------------------------ */

/** Parte fina de detalhe: escondida no tier baixo. */
function finePart(
  parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material,
  x: number, y: number, z: number, sx = 1, sy = 1, sz = 1
): THREE.Mesh {
  const m = addPart(parent, geo, mat, x, y, z, sx, sy, sz, false);
  m.userData.fineDetail = true;
  return m;
}

/** Viga cilíndrica entre dois pontos (treliças, cabos, trilhos, galhos). */
function beam(
  parent: THREE.Object3D, mat: THREE.Material,
  x1: number, y1: number, z1: number, x2: number, y2: number, z2: number,
  thickness = 0.045, fine = false
): THREE.Mesh {
  const a = new THREE.Vector3(x1, y1, z1);
  const b = new THREE.Vector3(x2, y2, z2);
  const dir = b.clone().sub(a);
  const len = Math.max(0.001, dir.length());
  const m = new THREE.Mesh(SHARED_CYL, mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.scale.set(thickness, len, thickness);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  m.castShadow = thickness >= 0.05;
  if (fine) m.userData.fineDetail = true;
  parent.add(m);
  return m;
}

/** Passageiro simples sentado: tronco + cabeça (lê como gente de longe). */
function addRider(
  parent: THREE.Object3D, x: number, y: number, z: number, seed: number, fine = true
): void {
  const shirts = [0xef4444, 0x38bdf8, 0xf59e0b, 0x22c55e, 0xa855f7, 0xf472b6];
  const skins = [0xf2c49b, 0xd99e6a, 0xa96b3f, 0x7c4a26];
  const add = fine ? finePart : addPart;
  add(parent, SHARED_BOX, makeMat(shirts[seed % shirts.length], 0.8), x, y, z, 0.11, 0.16, 0.09);
  add(parent, SHARED_SPHERE, makeMat(skins[seed % skins.length], 0.7), x, y + 0.14, z, 0.1, 0.1, 0.1);
}

/** Fileira de lâmpadas seguindo uma linha (com halo único à noite). */
function bulbLine(
  parent: THREE.Object3D, x1: number, y1: number, z1: number,
  x2: number, y2: number, z2: number, n: number, isNight: boolean, seed = 0
): void {
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const color = STRING_LIGHT_COLORS[(i + seed) % STRING_LIGHT_COLORS.length];
    finePart(parent, SHARED_SPHERE,
      isNight ? makeEmissiveMat(color, color, 1.7) : makeMat(color, 0.4),
      x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, z1 + (z2 - z1) * t, 0.065, 0.065, 0.065);
  }
}

/** Anel de lâmpadas ao redor de um eixo vertical. */
function bulbRing(
  parent: THREE.Object3D, radius: number, y: number, n: number, isNight: boolean, seed = 0
): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const color = STRING_LIGHT_COLORS[(i + seed) % STRING_LIGHT_COLORS.length];
    finePart(parent, SHARED_SPHERE,
      isNight ? makeEmissiveMat(color, color, 1.7) : makeMat(color, 0.4),
      Math.cos(a) * radius, y, Math.sin(a) * radius, 0.065, 0.065, 0.065);
  }
}

/** Entrada da atração: portalzinho + placa + cordões de fila na frente (+z). */
function addRideEntrance(
  content: THREE.Group, w: number, h: number, label: string, accent: number, isNight: boolean
): void {
  const z = h / 2 - 0.06;
  const postMat = makeMat(0x475569, 0.45, 0.4);
  const accentMat = makeMat(accent, 0.5);
  for (const sx of [-0.34, 0.34]) {
    addPart(content, SHARED_CYL, postMat, sx, 0.34, z, 0.06, 0.68, 0.06, false);
    finePart(content, SHARED_SPHERE,
      isNight ? makeEmissiveMat(0xfde68a, 0xfbbf24, 1.4) : makeMat(0xfde68a, 0.4),
      sx, 0.72, z, 0.09, 0.09, 0.09);
  }
  addPart(content, SHARED_BOX, accentMat, 0, 0.66, z, 0.84, 0.16, 0.07, false);
  addSignPlane(content, label, '#FFF7E6', '#7C2D12', 0, 0.66, z + 0.045, 0.78, 0.14);
  // Cordões de fila (postes + corda vermelha) dos dois lados da entrada
  const ropeMat = makeMat(0xdc2626, 0.7);
  for (const sx of [-0.62, 0.62]) {
    if (Math.abs(sx) > w / 2 - 0.12) continue;
    for (let i = 0; i < 3; i++) {
      const pz = z - i * 0.34;
      finePart(content, SHARED_CYL, postMat, sx, 0.16, pz, 0.04, 0.32, 0.04);
      if (i < 2) {
        beam(content, ropeMat, sx, 0.3, pz, sx, 0.24, pz - 0.17, 0.022, true);
        beam(content, ropeMat, sx, 0.24, pz - 0.17, sx, 0.3, pz - 0.34, 0.022, true);
      }
    }
  }
}

/** Plataforma de embarque com borda listrada de segurança. */
function addPlatformEdge(content: THREE.Group, w: number, h: number, accent: number): void {
  const edgeMat = makeMat(accent, 0.6);
  const stripeMat = makeMat(0xfffdf7, 0.6);
  const hw = w * 0.47, hh = h * 0.47;
  addPart(content, SHARED_BOX, edgeMat, 0, 0.1, hh, w * 0.94, 0.05, 0.07, false);
  addPart(content, SHARED_BOX, edgeMat, 0, 0.1, -hh, w * 0.94, 0.05, 0.07, false);
  addPart(content, SHARED_BOX, edgeMat, -hw, 0.1, 0, 0.07, 0.05, h * 0.94, false);
  addPart(content, SHARED_BOX, edgeMat, hw, 0.1, 0, 0.07, 0.05, h * 0.94, false);
  const n = Math.max(3, Math.round(w * 3));
  for (let i = 0; i < n; i++) {
    finePart(content, SHARED_BOX, stripeMat,
      -hw + ((i + 0.5) / n) * w * 0.94, 0.128, hh, 0.09, 0.012, 0.075);
  }
}

/** Encontra grupo nomeado (spin/wheel/swing/gondola) dentro do conteúdo. */
function findNamed(content: THREE.Group, name: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  content.traverse((o) => { if (!found && o.name === name) found = o; });
  return found;
}

/** Marca objeto animável simples (bob/gira/pulsa) p/ o syncBuildings. */
function markAnim(
  obj: THREE.Object3D, mode: 'bob' | 'spinY' | 'spinZ' | 'pulse' | 'fall' | 'orbit' | 'sway',
  amp: number, speed: number, phase = 0
): void {
  obj.name = `anim_${mode}`;
  obj.userData.animMode = mode;
  obj.userData.animAmp = amp;
  obj.userData.animSpeed = speed;
  obj.userData.animPhase = phase;
  obj.userData.baseX = obj.position.x;
  obj.userData.baseY = obj.position.y;
  obj.userData.baseZ = obj.position.z;
  obj.userData.baseScaleX = obj.scale.x;
  obj.userData.baseScaleY = obj.scale.y;
  obj.userData.baseScaleZ = obj.scale.z;
  obj.userData.baseRotZ = obj.rotation.z;
}

/** Detalhe de modelagem das atrações (sobre o modelo base de cada kind). */
function addRideDetails(content: THREE.Group, b: BuildingInstance, isNight: boolean): void {
  const w = b.width, h = b.height;
  const steel = makeMat(0x64748b, 0.42, 0.5);
  const darkSteel = makeMat(0x334155, 0.45, 0.45);
  const gold = makeMat(0xfacc15, 0.3, 0.45);
  const white = makeMat(0xfffdf7, 0.55);
  const spin = findNamed(content, 'spin');
  const wheel = findNamed(content, 'wheel');
  const swing = findNamed(content, 'swing');
  const gondola = findNamed(content, 'gondola');

  switch (b.kind) {
    case 'carousel': {
      addPlatformEdge(content, w, h, 0xe54d3c);
      addRideEntrance(content, w, h, 'CARROSSEL', 0xe54d3c, isNight);
      if (spin) {
        // Espelhos/luzes no miolo, saia do telhado e topo com bandeira
        bulbRing(spin, 0.9, 1.08, 14, isNight, 1);
        bulbRing(spin, 0.24, 0.95, 8, isNight, 3);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          finePart(spin, SHARED_BOX, i % 2 ? makeMat(0xe54d3c, 0.55) : white,
            Math.cos(a) * 0.88, 1.02, Math.sin(a) * 0.88, 0.3, 0.16, 0.04)
            .rotation.y = -a + Math.PI / 2;
        }
        const flag = finePart(spin, SHARED_CONE, makeMat(0xf2a922, 0.55), 0.13, 1.98, 0, 0.26, 0.34, 0.03);
        flag.rotation.z = -Math.PI / 2;
        // Cavalinhos: sela, crina, pernas, rabo e sobe/desce alternado
        let horseIdx = 0;
        spin.children.forEach((child) => {
          if (!(child instanceof THREE.Group) || child.position.y < 0.4 || child.position.y > 0.65) return;
          const saddle = [0xe54d3c, 0x2563eb, 0x9333ea][horseIdx % 3];
          finePart(child, SHARED_BOX, makeMat(saddle, 0.6), 0, 0.09, -0.01, 0.15, 0.06, 0.14);
          finePart(child, SHARED_BOX, makeMat(0x7c4d2b, 0.8), 0, 0.17, 0.05, 0.05, 0.14, 0.1);
          const tail = finePart(child, SHARED_CONE, makeMat(0x7c4d2b, 0.8), 0, 0.02, -0.17, 0.07, 0.2, 0.07);
          tail.rotation.x = 0.7;
          for (const lx of [-0.04, 0.04]) for (const lz of [-0.08, 0.08]) {
            finePart(child, SHARED_BOX, makeMat(0xe7e5e4, 0.7), lx, -0.14, lz, 0.045, 0.16, 0.045);
          }
          addRider(child, 0, 0.22, -0.01, horseIdx + 2);
          markAnim(child, 'bob', 0.07, 2.6, horseIdx * Math.PI);
          horseIdx++;
        });
      }
      break;
    }
    case 'teacups': {
      addPlatformEdge(content, w, h, 0xa855f7);
      addRideEntrance(content, w, h, 'XÍCARAS', 0xa855f7, isNight);
      // Guarda-chuva central sobre o bule + luzes no prato
      addPart(content, SHARED_CYL, steel, 0, 1.05, 0, 0.05, 0.75, 0.05, false);
      const umb = addPart(content, SHARED_CONE, makeMat(0xa855f7, 0.55), 0, 1.5, 0, 1.5, 0.42, 1.5);
      umb.castShadow = true;
      finePart(content, SHARED_SPHERE, gold, 0, 1.76, 0, 0.1, 0.1, 0.1);
      if (spin) {
        bulbRing(spin, 0.86, 0.24, 12, isNight, 2);
        // Bico e alça do bule; xícaras com alça, chá e passageiros, girando
        const spout = finePart(spin, SHARED_CONE, makeMat(0x14b8a6, 0.5), 0.3, 0.52, 0, 0.12, 0.34, 0.12);
        spout.rotation.z = -1.0;
        const handle = finePart(spin, SHARED_TORUS, makeMat(0x0f766e, 0.5), -0.3, 0.5, 0, 0.3, 0.3, 0.3);
        handle.rotation.y = Math.PI / 2;
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2;
          const cx = Math.cos(a) * 0.56, cz = Math.sin(a) * 0.56;
          const cup = new THREE.Group();
          cup.position.set(cx, 0.47, cz);
          finePart(cup, SHARED_CYL, makeMat(0x92400e, 0.35), 0, 0, 0, 0.3, 0.03, 0.3);
          const ear = finePart(cup, SHARED_TORUS, white, 0.22, -0.08, 0, 0.18, 0.18, 0.18);
          ear.rotation.y = Math.PI / 2;
          addRider(cup, -0.07, 0.1, 0, i + 1);
          addRider(cup, 0.08, 0.1, 0.05, i + 4);
          markAnim(cup, 'spinY', 1, i % 2 ? -1.6 : 1.6, i);
          spin.add(cup);
        }
      }
      break;
    }
    case 'ferris_wheel': {
      addPlatformEdge(content, w, h, 0x2e86de);
      addRideEntrance(content, w, h, 'RODA-GIGANTE', 0x2e86de, isNight);
      // Travessas entre as pernas + base de concreto + cabine de comando
      for (const sx of [-0.54, 0.54]) {
        beam(content, steel, sx, 0.25, -0.52, sx, 1.15, 0.05, 0.04, true);
        beam(content, steel, sx, 0.25, 0.52, sx, 1.15, -0.05, 0.04, true);
        addPart(content, SHARED_BOX, makeMat(0xcbd5e1, 0.85), sx, 0.12, -0.55, 0.3, 0.14, 0.3, false);
        addPart(content, SHARED_BOX, makeMat(0xcbd5e1, 0.85), sx, 0.12, 0.55, 0.3, 0.14, 0.3, false);
      }
      beam(content, steel, -0.54, 1.78, 0, 0.54, 1.78, 0, 0.07);
      addPart(content, SHARED_BOX, getWallMaterial(0xfff7e6), 0.72, 0.3, 0.72, 0.42, 0.5, 0.42, false);
      addPart(content, SHARED_BOX, getRoofMaterial(0x2e86de), 0.72, 0.6, 0.72, 0.5, 0.09, 0.5, false);
      addWindows(content, 0.3, 0.36, 0.94, isNight, 1);
      if (wheel) {
        // Anel interno + luzes nos dois aros
        addPart(wheel, SHARED_TORUS, makeMat(0x93c5fd, 0.4, 0.3), 0, 0, 0, 0.86, 0.86, 0.86, false);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const color = STRING_LIGHT_COLORS[i % STRING_LIGHT_COLORS.length];
          for (const zz of [-0.22, 0.22]) {
            finePart(wheel, SHARED_SPHERE,
              isNight ? makeEmissiveMat(color, color, 1.8) : makeMat(color, 0.4),
              Math.cos(a) * 1.32, Math.sin(a) * 1.32, zz, 0.07, 0.07, 0.07);
          }
        }
        // Cabines: pendurador, vidro, telhado, banco e passageiros
        let cabIdx = 0;
        wheel.children.forEach((child) => {
          if (!child.name.startsWith('cab_')) return;
          finePart(child, SHARED_BOX, darkSteel, 0, 0.1, -0.22, 0.04, 0.22, 0.04);
          finePart(child, SHARED_BOX, darkSteel, 0, 0.1, 0.22, 0.04, 0.22, 0.04);
          finePart(child, SHARED_BOX, getGlassMaterial(0xbae6fd), 0, -0.1, 0.22, 0.26, 0.18, 0.03);
          finePart(child, SHARED_BOX, getGlassMaterial(0xbae6fd), 0, -0.1, -0.22, 0.26, 0.18, 0.03);
          const roof = finePart(child, SHARED_CONE, white, 0, 0.12, 0, 0.44, 0.16, 0.56);
          roof.rotation.y = Math.PI / 4;
          addRider(child, -0.07, -0.06, 0, cabIdx + 1);
          addRider(child, 0.08, -0.06, 0.04, cabIdx + 5);
          cabIdx++;
        });
      }
      break;
    }
    case 'bumper_cars': {
      addRideEntrance(content, w, h, 'BATE-BATE', 0x9333ea, isNight);
      // Grades laterais, teto com treliça e letreiro neon
      for (const sx of [-0.86, 0.86]) {
        for (let i = 0; i < 5; i++) {
          finePart(content, SHARED_CYL, steel, sx, 0.45, -0.8 + i * 0.4, 0.035, 0.55, 0.035);
        }
        beam(content, steel, sx, 0.72, -0.86, sx, 0.72, 0.86, 0.035, true);
      }
      bulbLine(content, -0.85, 1.3, 0.9, 0.85, 1.3, 0.9, 9, isNight, 0);
      addSignPlane(content, 'BATE-BATE', '#3B0764', '#FACC15', 0, 1.02, 0.94, 1.15, 0.24);
      if (spin) {
        // Carrinhos com para-choque, encosto, volante, mastro e motorista
        let carIdx = 0;
        spin.children.forEach((child) => {
          if (!(child instanceof THREE.Mesh)) return;
          const car = new THREE.Group();
          car.position.copy(child.position);
          car.rotation.y = -carIdx * (Math.PI / 2) + Math.PI / 2;
          finePart(car, SHARED_TORUS, makeMat(0x1f2937, 0.8), 0, 0.02, 0, 0.36, 0.36, 0.36)
            .rotation.x = Math.PI / 2;
          finePart(car, SHARED_BOX, makeMat(0x1f2937, 0.7), 0, 0.14, -0.13, 0.26, 0.2, 0.07);
          const wheelM = finePart(car, SHARED_TORUS, darkSteel, 0, 0.16, 0.1, 0.16, 0.16, 0.16);
          wheelM.rotation.x = 1.1;
          beam(car, steel, 0, 0.1, -0.16, 0, 0.62, -0.3, 0.025, true);
          addRider(car, 0, 0.16, -0.05, carIdx + 3);
          spin.add(car);
          carIdx++;
        });
      }
      break;
    }
    case 'viking_ship': {
      addPlatformEdge(content, w, h, 0x8b4513);
      addRideEntrance(content, w, h, 'BARCO VIKING', 0x8b4513, isNight);
      // Escadas/plataformas laterais e contraventamento das torres
      for (const sx of [-0.66, 0.66]) {
        beam(content, makeMat(0x7a4f2b, 0.8), sx, 0.2, -0.62, sx, 1.3, 0.1, 0.045, true);
        beam(content, makeMat(0x7a4f2b, 0.8), sx, 0.2, 0.62, sx, 1.3, -0.1, 0.045, true);
        addPart(content, SHARED_BOX, makeMat(0xcbd5e1, 0.85), sx, 0.12, -0.68, 0.34, 0.14, 0.34, false);
        addPart(content, SHARED_BOX, makeMat(0xcbd5e1, 0.85), sx, 0.12, 0.68, 0.34, 0.14, 0.34, false);
      }
      if (swing) {
        // Casco afunilado, bordas, bancos em fileiras com passageiros,
        // cabeça de dragão na proa e escudos vikings nas laterais
        const hull = finePart(swing, SHARED_BOX, makeMat(0x6b3410, 0.75), 0, -1.52, 0, 0.42, 0.18, 1.15);
        hull.rotation.x = 0;
        for (const sx of [-0.3, 0.3]) {
          finePart(swing, SHARED_BOX, makeMat(0xf2a922, 0.5), sx, -1.18, 0, 0.05, 0.08, 1.44);
          for (let i = 0; i < 4; i++) {
            const shield = finePart(swing, SHARED_CYL,
              makeMat([0xdc2626, 0xfacc15, 0x2563eb, 0xfffdf7][i], 0.55),
              sx * 1.08, -1.34, -0.52 + i * 0.35, 0.2, 0.04, 0.2);
            shield.rotation.z = Math.PI / 2;
          }
        }
        for (let row = 0; row < 4; row++) {
          const rz = -0.48 + row * 0.32;
          finePart(swing, SHARED_BOX, makeMat(0xd99b52, 0.75), 0, -1.14, rz, 0.44, 0.07, 0.2);
          addRider(swing, -0.12, -1.0, rz, row + 1);
          addRider(swing, 0.12, -1.0, rz, row + 6);
        }
        const neck = finePart(swing, SHARED_CYL, makeMat(0x8b4513, 0.7), 0, -0.98, 0.82, 0.11, 0.42, 0.11);
        neck.rotation.x = -0.45;
        finePart(swing, SHARED_BOX, makeMat(0xa0522d, 0.7), 0, -0.8, 0.94, 0.14, 0.13, 0.26);
        for (const sx of [-0.07, 0.07]) {
          const horn = finePart(swing, SHARED_CONE, white, sx, -0.68, 0.86, 0.05, 0.18, 0.05);
          horn.rotation.z = sx < 0 ? 0.5 : -0.5;
          finePart(swing, SHARED_SPHERE,
            isNight ? makeEmissiveMat(0xfacc15, 0xfacc15, 1.6) : makeMat(0x1f2937, 0.4),
            sx, -0.79, 1.02, 0.045, 0.045, 0.045);
        }
        bulbLine(swing, -0.3, -1.05, -0.7, -0.3, -1.05, 0.7, 7, isNight, 2);
        bulbLine(swing, 0.3, -1.05, -0.7, 0.3, -1.05, 0.7, 7, isNight, 4);
      }
      break;
    }
    case 'drop_tower': {
      addPlatformEdge(content, w, h, 0x0ea5e9);
      addRideEntrance(content, w, h, 'TORRE', 0x0ea5e9, isNight);
      // Treliça diagonal entre pilares, trilhos do carro e coroa de luzes
      for (let i = 0; i < 5; i++) {
        const y0 = 0.35 + i * 0.7;
        beam(content, steel, -0.18, y0, 0.18, 0.18, y0 + 0.7, 0.18, 0.03, true);
        beam(content, steel, 0.18, y0, 0.18, -0.18, y0 + 0.7, 0.18, 0.03, true);
        beam(content, steel, -0.18, y0, -0.18, 0.18, y0 + 0.7, -0.18, 0.03, true);
      }
      bulbRing(content, 0.34, 3.68, 10, isNight, 1);
      bulbLine(content, -0.18, 0.3, 0.24, -0.18, 3.6, 0.24, 9, isNight, 0);
      bulbLine(content, 0.18, 0.3, 0.24, 0.18, 3.6, 0.24, 9, isNight, 3);
      if (gondola) {
        // Assentos com encosto, trava de ombro e passageiros ao redor
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const sx = Math.cos(a) * 0.5, sz = Math.sin(a) * 0.5;
          const seat = new THREE.Group();
          seat.position.set(sx, 0.16, sz);
          seat.rotation.y = -a + Math.PI / 2;
          finePart(seat, SHARED_BOX, makeMat(0x0369a1, 0.6), 0, 0.12, -0.1, 0.2, 0.3, 0.06);
          finePart(seat, SHARED_BOX, darkSteel, 0, 0.2, 0.06, 0.2, 0.05, 0.05);
          addRider(seat, 0, 0.14, -0.02, i + 2);
          gondola.add(seat);
        }
        finePart(gondola, SHARED_TORUS, gold, 0, -0.14, 0, 1.18, 1.18, 1.18).rotation.x = Math.PI / 2;
      }
      break;
    }
    case 'panoramic_tower': {
      addPlatformEdge(content, w, h, 0x0d9488);
      addRideEntrance(content, w, h, 'MIRANTE', 0x0d9488, isNight);
      // Base larga, anéis da torre, escada externa e farol no topo
      addPart(content, SHARED_CYL, makeMat(0xcbd5e1, 0.85), 0, 0.16, 0, 0.85, 0.22, 0.85, false);
      for (const y of [0.9, 1.7, 2.5]) {
        finePart(content, SHARED_TORUS, makeMat(0x14b8a6, 0.45, 0.3), 0, y, 0, 0.4, 0.4, 0.4)
          .rotation.x = Math.PI / 2;
      }
      bulbLine(content, 0.2, 0.3, 0.2, 0.2, 3.3, 0.2, 8, isNight, 2);
      const beacon = finePart(content, SHARED_SPHERE,
        isNight ? makeEmissiveMat(0xfacc15, 0xfacc15, 1.8) : gold, 0, 3.98, 0, 0.14, 0.14, 0.14);
      markAnim(beacon, 'pulse', 0.35, 2.2);
      if (gondola) {
        // Cabine panorâmica: montantes, teto, banco circular e passageiros
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          finePart(gondola, SHARED_BOX, darkSteel,
            Math.cos(a) * 0.58, 0.1, Math.sin(a) * 0.58, 0.045, 0.3, 0.045);
        }
        finePart(gondola, SHARED_CONE, makeMat(0x0d9488, 0.5), 0, 0.38, 0, 1.34, 0.3, 1.34);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + 0.4;
          addRider(gondola, Math.cos(a) * 0.42, 0.08, Math.sin(a) * 0.42, i + 3);
        }
        bulbRing(gondola, 0.64, -0.16, 10, isNight, 4);
      }
      break;
    }
    case 'roller_coaster':
    case 'mega_looping': {
      const isLoop = kindIsLoop(b.kind);
      addRideEntrance(content, w, h, isLoop ? 'LOOPING' : 'MONTANHA-RUSSA', isLoop ? 0xe11d48 : 0xf29f05, isNight);
      // Estação com telhado, plataforma e placa
      const stationZ = h * 0.32;
      for (const sx of [-w * 0.34, w * 0.34]) {
        addPart(content, SHARED_CYL, steel, sx, 0.75, stationZ + 0.24, 0.06, 0.85, 0.06, false);
        addPart(content, SHARED_CYL, steel, sx, 0.75, stationZ - 0.24, 0.06, 0.85, 0.06, false);
      }
      const stationRoof = addPart(content, SHARED_BOX, getRoofMaterial(isLoop ? 0xe11d48 : 0xf29f05),
        0, 1.22, stationZ, w * 0.82, 0.1, 0.78);
      stationRoof.rotation.x = 0.08;
      bulbLine(content, -w * 0.38, 1.14, stationZ + 0.4, w * 0.38, 1.14, stationZ + 0.4, 11, isNight, 1);
      // Dormentes + suportes seguindo a curva real do trilho
      const curve = content.userData.coasterCurve as THREE.CatmullRomCurve3 | undefined;
      if (curve) {
        const sleeperMat = makeMat(0x6b4a2f, 0.85);
        for (let i = 0; i < 28; i++) {
          const t = i / 28;
          const p = curve.getPointAt(t);
          const ahead = curve.getPointAt((t + 0.01) % 1);
          const s = finePart(content, SHARED_BOX, sleeperMat, p.x, p.y - 0.07, p.z, 0.3, 0.045, 0.09);
          s.rotation.y = Math.atan2(ahead.x - p.x, ahead.z - p.z) + Math.PI / 2;
          if (i % 4 === 0 && p.y > 0.55) {
            beam(content, steel, p.x, 0.1, p.z, p.x, p.y - 0.08, p.z, 0.05);
            beam(content, steel, p.x - 0.22, 0.1, p.z, p.x, p.y - 0.3, p.z, 0.032, true);
            beam(content, steel, p.x + 0.22, 0.1, p.z, p.x, p.y - 0.3, p.z, 0.032, true);
          }
        }
        // Segundo trilho (par de trilhos) levemente abaixo
        const railPts = curve.getPoints(40).map((p) => new THREE.Vector3(p.x, p.y - 0.13, p.z));
        const railCurve = new THREE.CatmullRomCurve3(railPts, true);
        const rail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 48, 0.035, 6, true), steel);
        rail.castShadow = false;
        rail.userData.fineDetail = true;
        content.add(rail);
      }
      // Vagões: frente, rodas, bancos e passageiros (grupos, sem distorção)
      content.traverse((o) => {
        if (!o.name.startsWith('coasterCar_')) return;
        const idx = Number(o.name.split('_')[1] ?? 0);
        finePart(o, SHARED_BOX, darkSteel, 0, -0.13, 0.1, 0.2, 0.07, 0.08);
        finePart(o, SHARED_BOX, darkSteel, 0, -0.13, -0.1, 0.2, 0.07, 0.08);
        finePart(o, SHARED_BOX, white, 0, 0.02, 0.17, 0.2, 0.12, 0.04);
        addRider(o, -0.055, 0.16, -0.02, idx + 1);
        addRider(o, 0.055, 0.16, -0.02, idx + 4);
        if (idx === 0) {
          finePart(o, SHARED_SPHERE,
            isNight ? makeEmissiveMat(0xfef08a, 0xfde047, 1.8) : gold,
            0, 0.02, 0.2, 0.09, 0.09, 0.09);
        }
      });
      break;
    }
    case 'wave_swinger': {
      addPlatformEdge(content, w, h, 0xf97316);
      addRideEntrance(content, w, h, 'CHAPÉU MEXICANO', 0xf97316, isNight);
      if (spin) {
        // Cadeirinhas penduradas por correntes, com passageiro, voando abertas
        bulbRing(spin, 0.84, 1.34, 12, isNight, 0);
        finePart(spin, SHARED_SPHERE, gold, 0, 1.92, 0, 0.16, 0.16, 0.16);
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const topX = Math.cos(a) * 0.8, topZ = Math.sin(a) * 0.8;
          const seatX = Math.cos(a) * 0.92, seatZ = Math.sin(a) * 0.92;
          beam(spin, darkSteel, topX, 1.38, topZ, seatX, 0.98, seatZ, 0.02, true);
          const seat = new THREE.Group();
          seat.position.set(seatX, 0.94, seatZ);
          seat.rotation.y = -a + Math.PI / 2;
          finePart(seat, SHARED_BOX, makeMat(0x3b82f6, 0.6), 0, 0, 0, 0.2, 0.05, 0.18);
          finePart(seat, SHARED_BOX, makeMat(0x2563eb, 0.6), 0, 0.12, -0.09, 0.2, 0.22, 0.04);
          addRider(seat, 0, 0.14, 0, i + 2);
          spin.add(seat);
        }
      }
      break;
    }
    case 'samba_disc': {
      addPlatformEdge(content, w, h, 0x9333ea);
      addRideEntrance(content, w, h, 'SAMBA', 0x9333ea, isNight);
      // Coluna central com bola espelhada e braços de luz
      addPart(content, SHARED_CYL, steel, 0, 0.85, 0, 0.12, 1.0, 0.12, false);
      const disco = finePart(content, SHARED_SPHERE,
        makeMat(0xe2e8f0, 0.15, 0.85), 0, 1.5, 0, 0.34, 0.34, 0.34);
      markAnim(disco, 'spinY', 1, 1.2);
      bulbRing(content, 0.55, 1.28, 8, isNight, 3);
      if (spin) {
        // Assentos ao redor do disco com encosto, trava e passageiros
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const seat = new THREE.Group();
          seat.position.set(Math.cos(a) * 0.68, 0.52, Math.sin(a) * 0.68);
          seat.rotation.y = -a + Math.PI / 2;
          finePart(seat, SHARED_BOX, makeMat(i % 2 ? 0xfacc15 : 0xec4899, 0.55), 0, 0, 0, 0.22, 0.16, 0.2);
          finePart(seat, SHARED_BOX, darkSteel, 0, 0.14, 0.08, 0.22, 0.04, 0.04);
          addRider(seat, 0, 0.16, -0.02, i + 1);
          spin.add(seat);
        }
        bulbRing(spin, 0.88, 0.5, 14, isNight, 1);
      }
      break;
    }
    case 'kamikaze': {
      addPlatformEdge(content, w, h, 0xe11d48);
      addRideEntrance(content, w, h, 'KAMIKAZE', 0xe11d48, isNight);
      // Torres em A com travessas e eixo no topo
      for (const sz of [-0.45, 0.45]) {
        beam(content, steel, -0.55, 0.1, sz, 0, 2.3, sz, 0.07);
        beam(content, steel, 0.55, 0.1, sz, 0, 2.3, sz, 0.07);
        beam(content, steel, -0.34, 1.15, sz, 0.34, 1.15, sz, 0.04, true);
      }
      beam(content, darkSteel, 0, 2.3, -0.55, 0, 2.3, 0.55, 0.09);
      bulbLine(content, -0.55, 0.2, 0.5, 0, 2.25, 0.5, 7, isNight, 0);
      bulbLine(content, 0.55, 0.2, 0.5, 0, 2.25, 0.5, 7, isNight, 3);
      if (spin) {
        // Braço com contrapeso, cabines nas pontas e passageiros
        spin.position.y = 0;
        finePart(spin, SHARED_BOX, darkSteel, 0, 2.32, 0, 0.34, 0.3, 0.5);
        for (const ey of [2.28, 0.52]) {
          const cab = new THREE.Group();
          cab.position.set(0, ey, 0);
          finePart(cab, SHARED_BOX, makeMat(0x2563eb, 0.5), 0, 0, 0, 0.72, 0.3, 0.44);
          finePart(cab, SHARED_BOX, getGlassMaterial(0xbae6fd), 0, 0.05, 0.23, 0.62, 0.18, 0.03);
          finePart(cab, SHARED_BOX, getGlassMaterial(0xbae6fd), 0, 0.05, -0.23, 0.62, 0.18, 0.03);
          for (let i = 0; i < 3; i++) addRider(cab, -0.2 + i * 0.2, 0.2, 0, i + (ey > 1 ? 1 : 4));
          spin.add(cab);
        }
        bulbLine(spin, 0.15, 0.6, 0.24, 0.15, 2.2, 0.24, 8, isNight, 2);
      }
      break;
    }
    case 'space_simulator': {
      addPlatformEdge(content, w, h, 0x4f46e5);
      addRideEntrance(content, w, h, 'SIMULADOR', 0x4f46e5, isNight);
      // Foguete ao lado, anel orbital, estrelas na cúpula e escotilha
      const rocket = new THREE.Group();
      rocket.position.set(0.72, 0, -0.62);
      rocket.rotation.z = -0.12;
      addPart(rocket, SHARED_CYL, white, 0, 0.55, 0, 0.24, 0.85, 0.24, false);
      addPart(rocket, SHARED_CONE, makeMat(0xe11d48, 0.5), 0, 1.12, 0, 0.24, 0.34, 0.24, false);
      finePart(rocket, SHARED_CYL, getGlassMaterial(0x38bdf8), 0, 0.72, 0.1, 0.12, 0.12, 0.06);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const fin = finePart(rocket, SHARED_BOX, makeMat(0xe11d48, 0.55),
          Math.cos(a) * 0.16, 0.18, Math.sin(a) * 0.16, 0.04, 0.3, 0.16);
        fin.rotation.y = -a;
      }
      content.add(rocket);
      const orbit = finePart(content, SHARED_TORUS,
        isNight ? makeEmissiveMat(0x38bdf8, 0x38bdf8, 1.1) : makeMat(0x38bdf8, 0.4, 0.3),
        0, 0.78, 0, 1.5, 1.5, 1.5);
      orbit.rotation.x = Math.PI / 2.4;
      for (let i = 0; i < 9; i++) {
        const a = idHash01(b.id, 90 + i) * Math.PI * 2;
        const r = 0.32 + idHash01(b.id, 100 + i) * 0.24;
        finePart(content, SHARED_SPHERE,
          isNight ? makeEmissiveMat(0xfef08a, 0xfde047, 1.5) : white,
          Math.cos(a) * r, 0.92 + idHash01(b.id, 110 + i) * 0.22, Math.sin(a) * r,
          0.05, 0.05, 0.05);
      }
      addSignPlane(content, 'ESPAÇO', '#1E1B4B', '#A5B4FC', 0, 0.42, h * 0.46, 0.8, 0.2);
      break;
    }
    case 'rainbow_slide': {
      addRideEntrance(content, w, h, 'TOBOGÃ', 0xec4899, isNight);
      // Torre de subida com escada, plataforma, corrimões e piscina de chegada
      addPart(content, SHARED_BOX, makeMat(0xfff7e6, 0.7), -0.48, 1.5, 0, 0.72, 0.1, 1.3, false);
      const slideRoof = addPart(content, SHARED_CONE, makeMat(0xec4899, 0.55), -0.48, 1.82, 0, 0.95, 0.42, 1.45);
      slideRoof.rotation.y = Math.PI / 4;
      for (let i = 0; i < 6; i++) {
        finePart(content, SHARED_BOX, makeMat(0xd99b52, 0.8),
          -0.82, 0.22 + i * 0.22, -0.45, 0.3, 0.06, 0.24);
      }
      beam(content, steel, -0.95, 0.55, -0.32, -0.95, 1.75, -0.32, 0.03, true);
      beam(content, steel, -0.68, 0.55, -0.58, -0.68, 1.75, -0.58, 0.03, true);
      // Bordas elevadas de cada pista + boia e criança descendo
      const lanes = [0xef4444, 0xf59e0b, 0x22c55e, 0x3b82f6];
      for (let i = 0; i < 4; i++) {
        for (const side of [-0.11, 0.11]) {
          const rail = finePart(content, SHARED_BOX, makeMat(lanes[i], 0.5),
            0.28, 0.74, -0.36 + i * 0.24 + side, 1.28, 0.16, 0.035);
          rail.rotation.z = -0.62;
        }
      }
      addPart(content, SHARED_BOX, getWaterSurfaceMaterial(), 0.72, 0.14, 0, 0.5, 0.1, 1.25, false);
      const floaty = new THREE.Group();
      floaty.position.set(0.1, 0.92, -0.12);
      finePart(floaty, SHARED_TORUS, makeMat(0xfacc15, 0.55), 0, 0, 0, 0.24, 0.24, 0.24)
        .rotation.x = Math.PI / 2;
      addRider(floaty, 0, 0.1, 0, 5);
      markAnim(floaty, 'bob', 0.05, 2.0);
      content.add(floaty);
      bulbLine(content, -0.82, 1.62, -0.62, -0.82, 1.62, 0.62, 7, isNight, 1);
      break;
    }
    case 'mirror_maze': {
      addRideEntrance(content, w, h, 'ESPELHOS', 0xe11d48, isNight);
      // Painéis de espelho na fachada, marquise de cinema e lâmpadas
      for (let i = 0; i < 4; i++) {
        const x = -0.63 + i * 0.42;
        finePart(content, SHARED_BOX, gold, x, 0.58, h * 0.43, 0.34, 0.78, 0.04);
        finePart(content, SHARED_BOX,
          makeMat(0xdbeafe, 0.08, 0.9), x, 0.58, h * 0.43 + 0.03, 0.28, 0.7, 0.03);
      }
      addPart(content, SHARED_BOX, makeMat(0x7f1d1d, 0.6), 0, 1.08, h * 0.42, 1.7, 0.2, 0.3, false);
      addSignPlane(content, 'LABIRINTO', '#7F1D1D', '#FDE68A', 0, 1.08, h * 0.42 + 0.16, 1.3, 0.18);
      bulbLine(content, -0.8, 0.95, h * 0.44, 0.8, 0.95, h * 0.44, 9, isNight, 0);
      bulbLine(content, -0.8, 1.22, h * 0.44, 0.8, 1.22, h * 0.44, 9, isNight, 3);
      // Torres laterais com cúpula
      for (const sx of [-0.78, 0.78]) {
        addPart(content, SHARED_CYL, getWallMaterial(0xfff1f2), sx, 0.62, h * 0.34, 0.34, 1.15, 0.34, false);
        addPart(content, SHARED_CONE, makeMat(0xe11d48, 0.55), sx, 1.42, h * 0.34, 0.44, 0.5, 0.44, false);
        finePart(content, SHARED_SPHERE, gold, sx, 1.72, h * 0.34, 0.09, 0.09, 0.09);
      }
      break;
    }
    case 'mini_train': {
      addRideEntrance(content, w, h, 'TRENZINHO', 0xdc2626, isNight);
      // Dormentes do trilho circular, estaçãozinha e árvore central
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const s = finePart(content, SHARED_BOX, makeMat(0x6b4a2f, 0.85),
          Math.cos(a) * 0.88, 0.1, Math.sin(a) * 0.88, 0.22, 0.04, 0.09);
        s.rotation.y = -a;
      }
      addPart(content, SHARED_CYL, makeMat(0x7c4d2b, 0.85), 0, 0.3, 0, 0.14, 0.55, 0.14, false);
      addPart(content, SHARED_SPHERE, makeMat(0x22c55e, 0.85), 0, 0.78, 0, 0.62, 0.55, 0.62, false);
      addPart(content, SHARED_SPHERE, makeMat(0x16a34a, 0.85), 0.18, 0.95, -0.1, 0.42, 0.38, 0.42, false);
      if (spin) {
        // Locomotiva detalhada + 2 vagões com passageiros seguindo o trilho
        const loco = new THREE.Group();
        loco.position.set(0.88, 0.3, 0);
        loco.rotation.y = Math.PI / 2;
        finePart(loco, SHARED_BOX, makeMat(0x1f2937, 0.6), 0, -0.12, 0, 0.3, 0.08, 0.52);
        finePart(loco, SHARED_CYL, makeMat(0xdc2626, 0.45, 0.2), 0, 0.04, 0.12, 0.24, 0.34, 0.24)
          .rotation.x = Math.PI / 2;
        finePart(loco, SHARED_BOX, makeMat(0x991b1b, 0.55), 0, 0.1, -0.16, 0.3, 0.32, 0.2);
        finePart(loco, SHARED_BOX, makeMat(0xf59e0b, 0.5), 0, 0.3, -0.16, 0.36, 0.06, 0.26);
        finePart(loco, SHARED_CYL, darkSteel, 0, 0.22, 0.24, 0.09, 0.2, 0.09);
        finePart(loco, SHARED_SPHERE,
          isNight ? makeEmissiveMat(0xfef08a, 0xfde047, 1.8) : gold, 0, 0.02, 0.3, 0.09, 0.09, 0.09);
        for (const wx of [-0.14, 0.14]) for (const wz of [-0.18, 0.18]) {
          const wheelM = finePart(loco, SHARED_CYL, darkSteel, wx, -0.18, wz, 0.13, 0.05, 0.13);
          wheelM.rotation.z = Math.PI / 2;
        }
        spin.add(loco);
        const wagonColors = [0x2563eb, 0x22c55e];
        for (let v = 0; v < 2; v++) {
          const a = -0.62 - v * 0.58;
          const wagon = new THREE.Group();
          wagon.position.set(Math.cos(a) * 0.88, 0.3, Math.sin(a) * 0.88);
          wagon.rotation.y = -a;
          finePart(wagon, SHARED_BOX, makeMat(wagonColors[v], 0.55), 0, -0.02, 0, 0.3, 0.2, 0.44);
          finePart(wagon, SHARED_BOX, white, 0, 0.1, 0, 0.32, 0.05, 0.46);
          addRider(wagon, -0.07, 0.14, 0.08, v + 2);
          addRider(wagon, 0.07, 0.14, -0.08, v + 5);
          for (const wx of [-0.14, 0.14]) for (const wz of [-0.15, 0.15]) {
            const wheelM = finePart(wagon, SHARED_CYL, darkSteel, wx, -0.18, wz, 0.12, 0.05, 0.12);
            wheelM.rotation.z = Math.PI / 2;
          }
          spin.add(wagon);
        }
      }
      break;
    }
    case 'haunted_house': {
      addRideEntrance(content, w, h, 'CASA ASSOMBRADA', 0x35306e, isNight);
      // Porta arqueada, varanda, cerca de ferro, árvores secas e morcegos
      addPart(content, SHARED_BOX, makeMat(0x1e1b4b, 0.7), 0, 0.42, h * 0.42, 0.34, 0.72, 0.06, false);
      finePart(content, SHARED_CYL, makeMat(0x1e1b4b, 0.7), 0, 0.78, h * 0.42, 0.34, 0.06, 0.34)
        .rotation.x = Math.PI / 2;
      addPart(content, SHARED_BOX, makeMat(0x4c1d95, 0.65), 0, 0.95, h * 0.46, 1.1, 0.08, 0.34, false);
      for (const sx of [-0.5, 0.5]) {
        addPart(content, SHARED_CYL, darkSteel, sx, 0.48, h * 0.58, 0.05, 0.85, 0.05, false);
      }
      for (let i = 0; i < 9; i++) {
        const x = -0.8 + i * 0.2;
        if (Math.abs(x) < 0.3) continue;
        finePart(content, SHARED_CYL, darkSteel, x, 0.24, h * 0.48, 0.03, 0.48, 0.03);
        finePart(content, SHARED_CONE, darkSteel, x, 0.52, h * 0.48, 0.06, 0.1, 0.06);
      }
      for (const sx of [-0.82, 0.82]) {
        beam(content, makeMat(0x3f2d20, 0.9), sx, 0.05, -0.55, sx * 0.92, 0.85, -0.55, 0.07);
        beam(content, makeMat(0x3f2d20, 0.9), sx * 0.94, 0.6, -0.55, sx * 0.78, 1.05, -0.45, 0.035, true);
        beam(content, makeMat(0x3f2d20, 0.9), sx * 0.95, 0.72, -0.55, sx * 1.02, 1.12, -0.66, 0.03, true);
      }
      for (let i = 0; i < 3; i++) {
        const bat = new THREE.Group();
        bat.position.set(-0.5 + i * 0.5, 1.95 + (i % 2) * 0.18, 0.35);
        for (const side of [-1, 1]) {
          const wing = finePart(bat, SHARED_CONE, makeMat(0x1e1b4b, 0.8),
            side * 0.11, 0, 0, 0.22, 0.16, 0.03);
          wing.rotation.z = side * 1.25;
        }
        finePart(bat, SHARED_SPHERE, makeMat(0x312e81, 0.8), 0, 0, 0, 0.09, 0.11, 0.09);
        markAnim(bat, 'bob', 0.09, 2.4 + i * 0.4, i * 1.7);
        content.add(bat);
      }
      // Fantasminha com olhos e boca
      if (gondola) {
        finePart(gondola, SHARED_SPHERE, makeMat(0x1e293b, 0.5), 0.48, 0.06, 0.56, 0.045, 0.06, 0.045);
        finePart(gondola, SHARED_SPHERE, makeMat(0x1e293b, 0.5), 0.62, 0.06, 0.56, 0.045, 0.06, 0.045);
        finePart(gondola, SHARED_SPHERE, makeMat(0x1e293b, 0.5), 0.55, -0.05, 0.57, 0.05, 0.07, 0.04);
      }
      break;
    }
    case 'cinema_4d': {
      addRideEntrance(content, w, h, 'CINEMA 4D', 0x0284c7, isNight);
      // Marquise de cinema, cartazes, óculos 3D gigante e estrelas
      addPart(content, SHARED_BOX, makeMat(0x7f1d1d, 0.6), 0, 0.78, h * 0.44, 1.6, 0.18, 0.34, false);
      bulbLine(content, -0.75, 0.66, h * 0.46, 0.75, 0.66, h * 0.46, 9, isNight, 1);
      bulbLine(content, -0.75, 0.9, h * 0.46, 0.75, 0.9, h * 0.46, 9, isNight, 4);
      const posterColors: Array<[string, string]> = [['#DC2626', '#FFF7E6'], ['#2563EB', '#DBEAFE']];
      posterColors.forEach(([bg, fg], i) => {
        const x = i === 0 ? -0.62 : 0.62;
        finePart(content, SHARED_BOX, gold, x, 0.42, h * 0.44, 0.36, 0.52, 0.04);
        addSignPlane(content, i === 0 ? '★' : '▶', bg, fg, x, 0.42, h * 0.44 + 0.03, 0.3, 0.46);
      });
      const glasses = new THREE.Group();
      glasses.position.set(0, 1.28, h * 0.3);
      for (const sx of [-0.22, 0.22]) {
        finePart(glasses, SHARED_BOX, darkSteel, sx, 0, 0, 0.36, 0.26, 0.05);
        finePart(glasses, SHARED_BOX,
          getGlassMaterial(sx < 0 ? 0xef4444 : 0x38bdf8), sx, 0, 0.035, 0.3, 0.2, 0.03);
      }
      finePart(glasses, SHARED_BOX, darkSteel, 0, 0.06, 0, 0.12, 0.05, 0.05);
      markAnim(glasses, 'bob', 0.04, 1.6);
      content.add(glasses);
      break;
    }
    case 'water_splash': {
      addRideEntrance(content, w, h, 'SPLASH', 0x0284c7, isNight);
      // Torre com escada e plataforma, calha com bordas, arco de água,
      // pedras, palmeiras e barco com passageiros + respingo
      for (let i = 0; i < 6; i++) {
        finePart(content, SHARED_BOX, makeMat(0xd99b52, 0.8),
          -0.95, 0.2 + i * 0.22, -0.48, 0.34, 0.06, 0.26);
      }
      addPart(content, SHARED_BOX, makeMat(0x0369a1, 0.6), -0.58, 1.5, -0.48, 0.78, 0.1, 0.78, false);
      bulbLine(content, -0.95, 1.62, -0.85, -0.2, 1.62, -0.85, 6, isNight, 2);
      for (const side of [-0.27, 0.27]) {
        const rail = finePart(content, SHARED_BOX, makeMat(0x0284c7, 0.5),
          0.15 + side * 0.7, 0.78, 0.15 + side * 0.7, 0.05, 0.22, 1.72);
        rail.rotation.x = 0.56;
        rail.rotation.y = 0.65;
      }
      for (let i = 0; i < 6; i++) {
        const a = idHash01(b.id, 120 + i) * Math.PI * 2;
        finePart(content, SHARED_ROCK, makeMat(0x94a3b8, 0.95),
          Math.cos(a) * (w * 0.4), 0.16, Math.sin(a) * (h * 0.4), 0.24, 0.18, 0.24);
      }
      for (const [px, pz] of [[-1.25, 0.65], [1.25, -0.6]] as const) {
        if (Math.abs(px) > w / 2 - 0.15) continue;
        const trunk = beam(content, makeMat(0x9a6332, 0.85), px, 0.05, pz, px * 0.94, 0.95, pz, 0.06);
        trunk.castShadow = true;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const leaf = finePart(content, SHARED_CONE, makeMat(0x16a34a, 0.85),
            px * 0.94 + Math.cos(a) * 0.24, 1.02, pz + Math.sin(a) * 0.24, 0.16, 0.55, 0.16);
          leaf.rotation.set(Math.sin(a) * 1.15, 0, -Math.cos(a) * 1.15);
        }
      }
      if (gondola) {
        finePart(gondola, SHARED_BOX, makeMat(0xb45309, 0.65), 0.3, 0.46, 0.35, 0.4, 0.08, 0.56);
        addRider(gondola, 0.22, 0.58, 0.28, 2);
        addRider(gondola, 0.38, 0.58, 0.44, 6);
        for (let i = 0; i < 5; i++) {
          const drop = finePart(gondola, SHARED_SPHERE, getGlassMaterial(0xbae6fd),
            0.12 + idHash01(b.id, 130 + i) * 0.36, 0.55, 0.62, 0.07, 0.1, 0.07);
          markAnim(drop, 'bob', 0.12, 3.2, i * 1.3);
        }
      }
      break;
    }
    default:
      break;
  }

  // Nível 2/3: acabamento dourado e mais luz — upgrade legível de longe
  if (b.level >= 2) {
    bulbRing(content, Math.min(w, h) * 0.46, 0.16, 12, isNight, 2);
    for (const sx of [-w / 2 + 0.12, w / 2 - 0.12]) {
      finePart(content, SHARED_SPHERE, gold, sx, 0.32, h / 2 - 0.12, 0.11, 0.11, 0.11);
    }
  }
  if (b.level >= 3) {
    const star = finePart(content, SHARED_SPHERE,
      isNight ? makeEmissiveMat(0xfacc15, 0xfacc15, 1.9) : gold,
      0, 1.32, h / 2 - 0.06, 0.16, 0.16, 0.16);
    markAnim(star, 'pulse', 0.3, 2.6);
    bulbLine(content, -w * 0.42, 0.24, h / 2 - 0.04, w * 0.42, 0.24, h / 2 - 0.04, 11, isNight, 4);
  }
}

function kindIsLoop(kind: BuildingKind): boolean {
  return kind === 'mega_looping';
}

/** Detalhe de modelagem dos serviços (lojas, banheiro, lixeira). */
function addShopDetails(content: THREE.Group, b: BuildingInstance, isNight: boolean): void {
  const steel = makeMat(0x64748b, 0.45, 0.4);
  const wood = makeMat(0xb77942, 0.8);
  const white = makeMat(0xfffdf7, 0.55);
  const gold = makeMat(0xfacc15, 0.3, 0.45);

  if (b.kind === 'trash_bin') {
    // Tampa articulada, faixa, saco preto e papelzinho ao lado
    const lid = finePart(content, SHARED_CYL, makeMat(0x2563eb, 0.55), 0, 0.56, -0.04, 0.36, 0.06, 0.36);
    lid.rotation.x = -0.18;
    finePart(content, SHARED_TORUS, white, 0, 0.4, 0, 0.34, 0.34, 0.34).rotation.x = Math.PI / 2;
    finePart(content, SHARED_SPHERE, makeMat(0x1f2937, 0.9), 0.05, 0.5, 0.08, 0.2, 0.14, 0.2);
    finePart(content, SHARED_SPHERE, white, 0.3, 0.06, 0.22, 0.09, 0.09, 0.09);
    addSignPlane(content, '♻', '#2563EB', '#FFFDF7', 0, 0.26, 0.175, 0.18, 0.18);
    return;
  }
  if (b.kind === 'restroom') {
    // Duas portas com placas, janelinhas altas, telhado de duas águas e rampa
    for (const sx of [-0.2, 0.2]) {
      addPart(content, SHARED_BOX, makeMat(sx < 0 ? 0x2563eb : 0xec4899, 0.6),
        sx, 0.3, 0.41, 0.3, 0.52, 0.05, false);
      finePart(content, SHARED_SPHERE, gold, sx + (sx < 0 ? 0.1 : -0.1), 0.3, 0.45, 0.05, 0.05, 0.05);
      finePart(content, SHARED_BOX, getGlassMaterial(0xbae6fd), sx, 0.62, 0.41, 0.2, 0.12, 0.04);
    }
    addSignPlane(content, '♂', '#2563EB', '#FFFDF7', -0.2, 0.52, 0.445, 0.16, 0.16);
    addSignPlane(content, '♀', '#EC4899', '#FFFDF7', 0.2, 0.52, 0.445, 0.16, 0.16);
    const roofL = addPart(content, SHARED_BOX, getRoofMaterial(0x2a9d8f), -0.22, 0.86, 0, 0.52, 0.07, 0.92, false);
    roofL.rotation.z = 0.42;
    const roofR = addPart(content, SHARED_BOX, getRoofMaterial(0x2a9d8f), 0.22, 0.86, 0, 0.52, 0.07, 0.92, false);
    roofR.rotation.z = -0.42;
    const ramp = finePart(content, SHARED_BOX, makeMat(0xcbd5e1, 0.85), 0, 0.05, 0.52, 0.7, 0.05, 0.24);
    ramp.rotation.x = 0.18;
    bulbLine(content, -0.4, 0.78, 0.46, 0.4, 0.78, 0.46, 7, isNight, 1);
    return;
  }

  // Lojas: balcão com vitrine, prateleiras, cardápio, caixa e atendente
  const accents: Partial<Record<BuildingKind, number>> = {
    food_stall: 0xf59e0b, drink_stall: 0x1ba6b8, ice_cream_stall: 0xf472b6,
    souvenir_shop: 0xd97706, pizzeria: 0xdc2626,
  };
  const accent = accents[b.kind] ?? 0xf59e0b;
  addPart(content, SHARED_BOX, wood, 0, 0.34, 0.44, 0.84, 0.06, 0.2, false);
  finePart(content, SHARED_BOX, getGlassMaterial(0xbae6fd), 0, 0.46, 0.46, 0.72, 0.2, 0.04);
  for (const sx of [-0.4, 0.4]) {
    addPart(content, SHARED_CYL, steel, sx, 0.42, 0.44, 0.04, 0.62, 0.04, false);
  }
  // Prateleiras com produtos coloridos atrás do vidro
  const prodColors = [0xef4444, 0xf59e0b, 0x22c55e, 0x38bdf8, 0xa855f7, 0xf472b6];
  for (let shelf = 0; shelf < 2; shelf++) {
    finePart(content, SHARED_BOX, wood, 0, 0.4 + shelf * 0.16, 0.36, 0.68, 0.03, 0.12);
    for (let i = 0; i < 5; i++) {
      finePart(content, SHARED_BOX,
        makeMat(prodColors[(i + shelf * 2) % prodColors.length], 0.6),
        -0.26 + i * 0.13, 0.47 + shelf * 0.16, 0.36, 0.08, 0.11, 0.08);
    }
  }
  // Cardápio lateral + caixa registradora + atendente
  const menu = finePart(content, SHARED_BOX, makeMat(0x1f2937, 0.7), 0.52, 0.34, 0.34, 0.05, 0.52, 0.34);
  menu.rotation.y = -0.35;
  addSignPlane(content, 'MENU', '#1F2937', '#FDE68A', 0.545, 0.4, 0.34, 0.26, 0.4, 0, Math.PI / 2 - 0.35);
  finePart(content, SHARED_BOX, makeMat(0x334155, 0.5, 0.3), -0.3, 0.42, 0.42, 0.16, 0.12, 0.14);
  finePart(content, SHARED_BOX,
    isNight ? makeEmissiveMat(0xa7f3d0, 0x34d399, 1.1) : makeMat(0xa7f3d0, 0.4),
    -0.3, 0.5, 0.47, 0.12, 0.07, 0.03);
  addRider(content, 0.18, 0.48, 0.28, Math.floor(idHash01(b.id, 15) * 6), false);
  finePart(content, SHARED_CYL, makeMat(accent, 0.6), 0.18, 0.72, 0.28, 0.13, 0.07, 0.13);

  // Prop gigante reconhecível por tipo (reforço do que já existe no teto)
  if (b.kind === 'food_stall') {
    // Hamburguer na lateral: pães, alface, queijo e carne
    const burger = new THREE.Group();
    burger.position.set(-0.52, 0.3, 0.3);
    finePart(burger, SHARED_CYL, makeMat(0xf59e0b, 0.65), 0, 0.14, 0, 0.3, 0.09, 0.3);
    finePart(burger, SHARED_CYL, makeMat(0x22c55e, 0.7), 0, 0.08, 0, 0.33, 0.04, 0.33);
    finePart(burger, SHARED_CYL, makeMat(0xfacc15, 0.6), 0, 0.04, 0, 0.32, 0.03, 0.32);
    finePart(burger, SHARED_CYL, makeMat(0x7c2d12, 0.75), 0, 0, 0, 0.3, 0.07, 0.3);
    finePart(burger, SHARED_CYL, makeMat(0xd97706, 0.65), 0, -0.07, 0, 0.3, 0.07, 0.3);
    markAnim(burger, 'bob', 0.03, 1.8);
    content.add(burger);
  } else if (b.kind === 'drink_stall') {
    // Copo gigante com tampa, canudo dobrado e bolhas
    const cup = new THREE.Group();
    cup.position.set(-0.52, 0.32, 0.3);
    finePart(cup, SHARED_CYL, makeMat(0x38bdf8, 0.35), 0, 0, 0, 0.26, 0.42, 0.26);
    finePart(cup, SHARED_CYL, white, 0, 0.24, 0, 0.28, 0.06, 0.28);
    const straw = finePart(cup, SHARED_CYL, makeMat(0xef4444, 0.55), 0.07, 0.42, 0, 0.045, 0.34, 0.045);
    straw.rotation.z = -0.25;
    for (let i = 0; i < 4; i++) {
      finePart(cup, SHARED_SPHERE, white, -0.07 + (i % 2) * 0.13, -0.1 + i * 0.08, 0.12, 0.045, 0.045, 0.045);
    }
    markAnim(cup, 'bob', 0.03, 1.8);
    content.add(cup);
  } else if (b.kind === 'ice_cream_stall') {
    // Vitrine de sabores + cone com duas bolas e cereja na lateral
    const flavors = [0xf472b6, 0xfff7e6, 0x92400e, 0xa7f3d0];
    flavors.forEach((c, i) => {
      finePart(content, SHARED_SPHERE, makeMat(c, 0.55), -0.24 + i * 0.16, 0.42, 0.5, 0.13, 0.1, 0.13);
    });
    const cone = new THREE.Group();
    cone.position.set(0.54, 0.42, 0.3);
    cone.rotation.z = 0.15;
    finePart(cone, SHARED_CONE, makeMat(0xd99b52, 0.75), 0, -0.16, 0, 0.22, 0.34, 0.22)
      .rotation.x = Math.PI;
    finePart(cone, SHARED_SPHERE, makeMat(0xf472b6, 0.55), 0, 0.08, 0, 0.24, 0.22, 0.24);
    finePart(cone, SHARED_SPHERE, makeMat(0xdc2626, 0.4), 0, 0.24, 0, 0.08, 0.08, 0.08);
    markAnim(cone, 'sway', 0.08, 1.6);
    content.add(cone);
  } else if (b.kind === 'pizzeria') {
    // Forno a lenha com boca acesa + fatia gigante girando devagar
    addPart(content, SHARED_BOX, makeMat(0xb45309, 0.85), -0.52, 0.26, 0.18, 0.34, 0.44, 0.4, false);
    finePart(content, SHARED_CYL,
      isNight ? makeEmissiveMat(0xf97316, 0xea580c, 1.6) : makeMat(0x431407, 0.8),
      -0.52, 0.28, 0.39, 0.2, 0.05, 0.2).rotation.x = Math.PI / 2;
    finePart(content, SHARED_CYL, steel, -0.52, 0.62, 0.1, 0.09, 0.3, 0.09);
    const slice = new THREE.Group();
    slice.position.set(0.54, 0.52, 0.3);
    const tri = finePart(slice, SHARED_CONE, makeMat(0xfacc15, 0.6), 0, 0, 0, 0.34, 0.44, 0.06);
    tri.rotation.x = Math.PI;
    finePart(slice, SHARED_CYL, makeMat(0xd97706, 0.65), 0, 0.24, 0, 0.36, 0.08, 0.08)
      .rotation.z = Math.PI / 2;
    for (const [px, py] of [[-0.07, 0.08], [0.07, 0.02], [0, -0.12]] as const) {
      finePart(slice, SHARED_CYL, makeMat(0xdc2626, 0.55), px, py, 0.045, 0.09, 0.03, 0.09)
        .rotation.x = Math.PI / 2;
    }
    markAnim(slice, 'spinY', 1, 0.9);
    content.add(slice);
  } else if (b.kind === 'souvenir_shop') {
    // Vitrine com pelúcias, chaveiros e camisetas penduradas
    for (let i = 0; i < 3; i++) {
      const x = -0.24 + i * 0.24;
      finePart(content, SHARED_SPHERE, makeMat(prodColors[i + 1], 0.8), x, 0.44, 0.5, 0.15, 0.16, 0.13);
      finePart(content, SHARED_SPHERE, makeMat(prodColors[i + 1], 0.8), x - 0.07, 0.56, 0.5, 0.07, 0.07, 0.07);
      finePart(content, SHARED_SPHERE, makeMat(prodColors[i + 1], 0.8), x + 0.07, 0.56, 0.5, 0.07, 0.07, 0.07);
    }
    beam(content, steel, -0.44, 0.68, 0.52, 0.44, 0.68, 0.52, 0.025, true);
    for (let i = 0; i < 4; i++) {
      const shirt = finePart(content, SHARED_BOX, makeMat(prodColors[i], 0.8),
        -0.33 + i * 0.22, 0.56, 0.52, 0.16, 0.2, 0.03);
      markAnim(shirt, 'sway', 0.06, 1.7, i * 0.8);
    }
  }

  if (b.level >= 2) {
    bulbLine(content, -0.42, 0.82, 0.46, 0.42, 0.82, 0.46, 9, isNight, 2);
    for (const sx of [-0.46, 0.46]) {
      finePart(content, SHARED_SPHERE, gold, sx, 0.86, 0.44, 0.09, 0.09, 0.09);
    }
  }
  if (b.level >= 3) {
    const star = finePart(content, SHARED_SPHERE,
      isNight ? makeEmissiveMat(0xfacc15, 0xfacc15, 1.9) : gold, 0, 1.02, 0.44, 0.13, 0.13, 0.13);
    markAnim(star, 'pulse', 0.3, 2.6);
  }
}

/** Detalhe de modelagem do paisagismo. */
function addSceneryDetails(content: THREE.Group, b: BuildingInstance, isNight: boolean): void {
  const steel = makeMat(0x64748b, 0.45, 0.4);
  const darkSteel = makeMat(0x334155, 0.45, 0.45);
  const wood = makeMat(0xb77942, 0.8);
  const gold = makeMat(0xfacc15, 0.3, 0.45);
  const white = makeMat(0xfffdf7, 0.55);
  const stone = makeMat(0xcbd5e1, 0.85);

  switch (b.kind) {
    case 'flower_bed': {
      // Borda de tijolinhos, terra, flores em fileiras com miolo e hastes
      for (let i = 0; i < 8; i++) {
        const t = -0.35 + i * 0.1;
        finePart(content, SHARED_BOX, makeMat(0xb45309, 0.85), t, 0.2, 0.4, 0.09, 0.12, 0.07);
        finePart(content, SHARED_BOX, makeMat(0xb45309, 0.85), t, 0.2, -0.4, 0.09, 0.12, 0.07);
        finePart(content, SHARED_BOX, makeMat(0xb45309, 0.85), 0.4, 0.2, t, 0.07, 0.12, 0.09);
        finePart(content, SHARED_BOX, makeMat(0xb45309, 0.85), -0.4, 0.2, t, 0.07, 0.12, 0.09);
      }
      addPart(content, SHARED_BOX, makeMat(0x5b3a1e, 0.95), 0, 0.2, 0, 0.7, 0.06, 0.7, false);
      const fc = [0xec4899, 0xf59e0b, 0xa855f7, 0x38bdf8, 0xef4444];
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 4; col++) {
          const fx = -0.27 + col * 0.18, fz = -0.24 + row * 0.24;
          finePart(content, SHARED_CYL, makeMat(0x16a34a, 0.85), fx, 0.3, fz, 0.025, 0.16, 0.025);
          const head = finePart(content, SHARED_SPHERE,
            makeMat(fc[(row + col) % fc.length], 0.6), fx, 0.41, fz, 0.11, 0.09, 0.11);
          markAnim(head, 'sway', 0.03, 1.9, row + col * 0.7);
          finePart(content, SHARED_SPHERE, makeMat(0xfef08a, 0.6), fx, 0.45, fz, 0.05, 0.04, 0.05);
        }
      }
      break;
    }
    case 'park_tree':
    case 'cherry_tree': {
      const cherry = b.kind === 'cherry_tree';
      // Tronco afunilado com raízes, galhos e copa em camadas extras
      const trunk = addPart(content, SHARED_CYL, makeMat(0x6b4423, 0.9), 0, 0.34, 0, 0.2, 0.68, 0.2, false);
      trunk.scale.x = 0.2; trunk.scale.z = 0.2;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + idHash01(b.id, 5);
        beam(content, makeMat(0x6b4423, 0.9), 0, 0.08, 0,
          Math.cos(a) * 0.24, 0.02, Math.sin(a) * 0.24, 0.045, true);
        beam(content, makeMat(0x7c4d2b, 0.9), 0, 0.55, 0,
          Math.cos(a + 0.5) * 0.34, 0.92, Math.sin(a + 0.5) * 0.34, 0.04, true);
      }
      const leafA = makeMat(cherry ? 0xf9a8d4 : 0x22c55e, 0.85);
      const leafB = makeMat(cherry ? 0xf472b6 : 0x15803d, 0.85);
      addPart(content, SHARED_SPHERE, leafB, 0.24, 0.68, 0.18, 0.42, 0.36, 0.42, false);
      addPart(content, SHARED_SPHERE, leafA, -0.24, 0.72, -0.14, 0.4, 0.34, 0.4, false);
      addPart(content, SHARED_SPHERE, leafA, 0, 1.18, 0, 0.44, 0.38, 0.44, false);
      if (cherry) {
        // Pétalas caindo em loop (baratas, somem no tier baixo)
        for (let i = 0; i < 8; i++) {
          const petal = finePart(content, SHARED_BOX, makeMat(0xfbcfe8, 0.7),
            -0.35 + idHash01(b.id, 140 + i) * 0.7, 0.9, -0.35 + idHash01(b.id, 150 + i) * 0.7,
            0.06, 0.015, 0.045);
          markAnim(petal, 'fall', 0.85, 0.55 + idHash01(b.id, 160 + i) * 0.3, i * 0.83);
        }
        // Lanternas de papel nos galhos
        for (const [lx, lz] of [[-0.34, 0.2], [0.36, -0.12]] as const) {
          finePart(content, SHARED_SPHERE,
            isNight ? makeEmissiveMat(0xfda4af, 0xf472b6, 1.3) : makeMat(0xfff1f2, 0.6),
            lx, 0.62, lz, 0.13, 0.16, 0.13);
        }
      } else {
        // Balanço de corda num galho
        beam(content, makeMat(0xd6cbb5, 0.9), 0.3, 0.88, 0.16, 0.34, 0.42, 0.16, 0.018, true);
        beam(content, makeMat(0xd6cbb5, 0.9), 0.42, 0.88, 0.16, 0.42, 0.42, 0.16, 0.018, true);
        const seat = finePart(content, SHARED_BOX, wood, 0.38, 0.4, 0.16, 0.24, 0.04, 0.14);
        markAnim(seat, 'sway', 0.05, 1.4);
      }
      break;
    }
    case 'bench': {
      // Ripas completas, braços de ferro fundido e parafusos
      for (let i = 0; i < 3; i++) {
        finePart(content, SHARED_BOX, makeMat(0xc68b53, 0.8), 0, 0.3 + i * 0.11, -0.14 - i * 0.015, 0.68, 0.07, 0.04);
      }
      for (const sx of [-0.3, 0.3]) {
        const arm = finePart(content, SHARED_BOX, darkSteel, sx, 0.38, 0.02, 0.05, 0.05, 0.4);
        arm.rotation.x = -0.08;
        finePart(content, SHARED_CYL, darkSteel, sx, 0.28, 0.18, 0.04, 0.22, 0.04);
        finePart(content, SHARED_SPHERE, gold, sx, 0.42, 0.2, 0.05, 0.05, 0.05);
      }
      break;
    }
    case 'picnic_table':
    case 'food_court_umbrella': {
      // Pés em X, toalha xadrez, cesta e copos sobre a mesa
      for (const sx of [-0.24, 0.24]) {
        const legA = finePart(content, SHARED_BOX, wood, sx, 0.13, 0, 0.06, 0.34, 0.06);
        legA.rotation.x = 0.55;
        const legB = finePart(content, SHARED_BOX, wood, sx, 0.13, 0, 0.06, 0.34, 0.06);
        legB.rotation.x = -0.55;
      }
      finePart(content, SHARED_BOX, makeMat(0xfff7e6, 0.85), 0, 0.31, 0, 0.5, 0.025, 0.34);
      for (let i = 0; i < 4; i++) {
        finePart(content, SHARED_BOX, makeMat(0xef4444, 0.85), -0.18 + i * 0.12, 0.325, 0, 0.055, 0.012, 0.34);
      }
      finePart(content, SHARED_BOX, makeMat(0xd99b52, 0.85), -0.14, 0.38, 0.05, 0.18, 0.12, 0.14);
      finePart(content, SHARED_TORUS, makeMat(0xb77942, 0.85), -0.14, 0.46, 0.05, 0.16, 0.16, 0.16);
      finePart(content, SHARED_CYL, makeMat(0x38bdf8, 0.5), 0.16, 0.37, -0.08, 0.07, 0.1, 0.07);
      finePart(content, SHARED_CYL, makeMat(0xf472b6, 0.5), 0.22, 0.37, 0.08, 0.07, 0.1, 0.07);
      if (b.kind === 'food_court_umbrella') {
        // Guarda-sol listrado com babado e ponteira
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const seg = finePart(content, SHARED_CONE,
            makeMat(i % 2 ? 0xfffdf7 : 0xe54d3c, 0.65),
            Math.cos(a) * 0.3, 0.96, Math.sin(a) * 0.3, 0.42, 0.3, 0.42);
          seg.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
        }
        finePart(content, SHARED_SPHERE, gold, 0, 1.18, 0, 0.07, 0.07, 0.07);
        bulbRing(content, 0.46, 0.86, 8, isNight, 1);
      }
      break;
    }
    case 'hedge_fence': {
      // Volume irregular de folhagem, flores pontuais e base de terra
      addPart(content, SHARED_BOX, makeMat(0x5b3a1e, 0.95), 0, 0.06, 0, 0.82, 0.1, 0.82, false);
      const greens = [0x16a34a, 0x22a06b, 0x15803d, 0x22c55e];
      for (let i = 0; i < 9; i++) {
        const hx = -0.3 + (i % 3) * 0.3 + (idHash01(b.id, 170 + i) - 0.5) * 0.08;
        const hz = -0.3 + Math.floor(i / 3) * 0.3 + (idHash01(b.id, 180 + i) - 0.5) * 0.08;
        const s = 0.34 + idHash01(b.id, 190 + i) * 0.14;
        addPart(content, SHARED_SPHERE, makeMat(greens[i % greens.length], 0.9),
          hx, 0.34 + (i % 2) * 0.08, hz, s, s * 0.85, s, false);
      }
      for (let i = 0; i < 6; i++) {
        finePart(content, SHARED_SPHERE,
          makeMat([0xf472b6, 0xfef08a, 0xfffdf7][i % 3], 0.6),
          -0.34 + idHash01(b.id, 200 + i) * 0.68, 0.52, -0.34 + idHash01(b.id, 210 + i) * 0.68,
          0.06, 0.06, 0.06);
      }
      break;
    }
    case 'lamp_post': {
      // Poste clássico: base moldada, escada de manutenção, luminária
      // em gaiola com vidro e chapéu, bandeirinha do parque
      addPart(content, SHARED_CYL, darkSteel, 0, 0.16, 0, 0.3, 0.22, 0.3, false);
      finePart(content, SHARED_TORUS, gold, 0, 0.62, 0, 0.13, 0.13, 0.13).rotation.x = Math.PI / 2;
      finePart(content, SHARED_CONE, darkSteel, 0, 1.24, 0, 0.34, 0.2, 0.34);
      finePart(content, SHARED_SPHERE, gold, 0, 1.38, 0, 0.06, 0.06, 0.06);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        beam(content, darkSteel, Math.cos(a) * 0.13, 0.9, Math.sin(a) * 0.13,
          Math.cos(a) * 0.1, 1.18, Math.sin(a) * 0.1, 0.02, true);
      }
      const flag = finePart(content, SHARED_CONE, makeMat(0xf2a922, 0.6), 0.16, 0.86, 0, 0.24, 0.32, 0.03);
      flag.rotation.z = -Math.PI / 2;
      markAnim(flag, 'sway', 0.07, 2.0);
      break;
    }
    case 'park_arch': {
      // Arco imponente: pilares com capitel, letreiro, sol dourado e flores
      for (const sx of [-0.34, 0.34]) {
        addPart(content, SHARED_BOX, stone, sx, 0.12, 0, 0.3, 0.16, 0.3, false);
        addPart(content, SHARED_BOX, makeMat(0xe54d3c, 0.6), sx, 0.98, 0, 0.24, 0.12, 0.24, false);
        finePart(content, SHARED_SPHERE, gold, sx, 1.12, 0, 0.11, 0.11, 0.11);
        for (let i = 0; i < 3; i++) {
          finePart(content, SHARED_SPHERE,
            makeMat([0xec4899, 0xf59e0b, 0xa855f7][i], 0.6),
            sx + (i - 1) * 0.09, 0.24, 0.17, 0.08, 0.08, 0.08);
        }
      }
      addPart(content, SHARED_BOX, makeMat(0xb91c1c, 0.6), 0, 1.2, 0, 1.0, 0.1, 0.26, false);
      addSignPlane(content, 'PARQUE SOLAR', '#B91C1C', '#FDE68A', 0, 1.04, 0.115, 0.92, 0.2);
      addSignPlane(content, 'PARQUE SOLAR', '#B91C1C', '#FDE68A', 0, 1.04, -0.115, 0.92, 0.2, 0, Math.PI);
      const sun = new THREE.Group();
      sun.position.set(0, 1.48, 0);
      finePart(sun, SHARED_CYL,
        isNight ? makeEmissiveMat(0xfacc15, 0xf59e0b, 1.5) : makeMat(0xfacc15, 0.35, 0.4),
        0, 0, 0, 0.3, 0.07, 0.3).rotation.x = Math.PI / 2;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const ray = finePart(sun, SHARED_CONE, makeMat(0xf59e0b, 0.45),
          Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0, 0.09, 0.2, 0.05);
        ray.rotation.z = a - Math.PI / 2;
      }
      markAnim(sun, 'spinZ', 1, 0.35);
      content.add(sun);
      bulbLine(content, -0.46, 1.28, 0.14, 0.46, 1.28, 0.14, 9, isNight, 0);
      break;
    }
    case 'fountain':
    case 'light_fountain': {
      const light = b.kind === 'light_fountain';
      // Bacia com borda, coluna em andares, jatos em arco e espuma
      finePart(content, SHARED_TORUS, stone, 0, 0.27, 0, 0.88, 0.88, 0.88).rotation.x = Math.PI / 2;
      addPart(content, SHARED_CYL, stone, 0, 0.42, 0, 0.34, 0.1, 0.34, false);
      addPart(content, SHARED_CYL, stone, 0, 0.66, 0, 0.16, 0.42, 0.16, false);
      finePart(content, SHARED_CYL, stone, 0, 0.9, 0, 0.4, 0.08, 0.4);
      const jetMat = light && isNight
        ? makeEmissiveMat(0x67e8f9, 0x22d3ee, 1.2)
        : getGlassMaterial(0xbae6fd);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const jet = beam(content, jetMat, 0, 0.94, 0,
          Math.cos(a) * 0.34, 0.3, Math.sin(a) * 0.34, 0.028, true);
        jet.castShadow = false;
        const foam = finePart(content, SHARED_SPHERE, white,
          Math.cos(a) * 0.34, 0.28, Math.sin(a) * 0.34, 0.11, 0.06, 0.11);
        markAnim(foam, 'pulse', 0.25, 2.8, i * 0.9);
      }
      const crown = finePart(content, SHARED_SPHERE, jetMat, 0, 1.08, 0, 0.16, 0.22, 0.16);
      markAnim(crown, 'pulse', 0.2, 3.0);
      if (light) {
        bulbRing(content, 0.44, 0.3, 10, isNight, 2);
        if (isNight) {
          const halo = new THREE.Sprite(getGlowSpriteMaterial('#67E8F9'));
          halo.position.set(0, 0.75, 0);
          halo.scale.set(1.5, 1.5, 1);
          halo.userData.fineDetail = true;
          content.add(halo);
        }
      }
      break;
    }
    case 'statue': {
      // Pedestal em degraus, figura dourada com braço erguido e placa
      addPart(content, SHARED_BOX, stone, 0, 0.08, 0, 0.78, 0.12, 0.78, false);
      addPart(content, SHARED_BOX, makeMat(0xe2e8f0, 0.8), 0, 0.42, 0, 0.44, 0.5, 0.44, false);
      finePart(content, SHARED_BOX, gold, 0, 0.42, 0.24, 0.3, 0.18, 0.03);
      const figure = new THREE.Group();
      figure.position.set(0, 0.68, 0);
      finePart(figure, SHARED_CONE, makeMat(0xd97706, 0.35, 0.55), 0, 0.22, 0, 0.34, 0.5, 0.34);
      finePart(figure, SHARED_BOX, makeMat(0xf59e0b, 0.35, 0.55), 0, 0.52, 0, 0.2, 0.26, 0.14);
      finePart(figure, SHARED_SPHERE, makeMat(0xfacc15, 0.35, 0.55), 0, 0.76, 0, 0.17, 0.19, 0.17);
      beam(figure, makeMat(0xf59e0b, 0.35, 0.55), 0.1, 0.6, 0, 0.34, 0.92, 0, 0.05, true);
      beam(figure, makeMat(0xf59e0b, 0.35, 0.55), -0.1, 0.6, 0, -0.3, 0.38, 0.08, 0.05, true);
      const orb = finePart(figure, SHARED_SPHERE,
        isNight ? makeEmissiveMat(0xfde047, 0xfacc15, 1.7) : gold, 0.38, 1.0, 0, 0.13, 0.13, 0.13);
      markAnim(orb, 'pulse', 0.25, 2.0);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        finePart(figure, SHARED_CONE, gold,
          Math.cos(a) * 0.13, 0.9 + Math.sin(a) * 0.05, Math.sin(a) * 0.13, 0.05, 0.14, 0.05);
      }
      content.add(figure);
      break;
    }
    case 'sun_obelisk': {
      // Obelisco afunilado com hieróglifos dourados e sol no topo
      addPart(content, SHARED_BOX, stone, 0, 0.1, 0, 0.72, 0.14, 0.72, false);
      const shaft = addPart(content, SHARED_CYL, makeMat(0xe7d8b7, 0.7), 0, 0.85, 0, 0.34, 1.35, 0.34, false);
      shaft.rotation.y = Math.PI / 4;
      shaft.scale.x = 0.34; shaft.scale.z = 0.34;
      for (let i = 0; i < 4; i++) {
        finePart(content, SHARED_BOX, gold, 0, 0.45 + i * 0.28, 0.19, 0.16, 0.05, 0.03);
        finePart(content, SHARED_SPHERE, gold, 0.19, 0.58 + i * 0.28, 0, 0.06, 0.06, 0.06);
      }
      const sunTop = finePart(content, SHARED_SPHERE,
        isNight ? makeEmissiveMat(0xfde047, 0xf59e0b, 1.9) : makeMat(0xfacc15, 0.3, 0.5),
        0, 1.72, 0, 0.3, 0.3, 0.3);
      markAnim(sunTop, 'pulse', 0.18, 1.8);
      bulbRing(content, 0.42, 0.2, 8, isNight, 3);
      break;
    }
    case 'park_map': {
      // Painel inclinado com mapa desenhado, moldura, postes e telhadinho
      for (const sx of [-0.3, 0.3]) {
        addPart(content, SHARED_CYL, darkSteel, sx, 0.34, -0.08, 0.06, 0.68, 0.06, false);
      }
      const panel = new THREE.Group();
      panel.position.set(0, 0.72, 0);
      panel.rotation.x = -0.28;
      finePart(panel, SHARED_BOX, wood, 0, 0, -0.03, 0.84, 0.62, 0.05);
      addSignPlane(panel, 'MAPA', '#FEF3C7', '#92400E', 0, 0.2, 0.005, 0.7, 0.16);
      const spots: Array<[number, number, string]> = [
        [-0.24, -0.08, '#E54D3C'], [0.02, -0.16, '#2E86DE'], [0.26, -0.06, '#22A06B'],
        [-0.12, -0.24, '#F2A922'], [0.18, -0.24, '#A855F7'],
      ];
      spots.forEach(([px, py, bg]) => {
        addSignPlane(panel, '●', '#FEF3C7', bg, px, py, 0.005, 0.12, 0.12);
      });
      content.add(panel);
      const roof = addPart(content, SHARED_BOX, getRoofMaterial(0xe54d3c), 0, 1.12, -0.04, 0.95, 0.07, 0.5, false);
      roof.rotation.x = 0.18;
      bulbLine(content, -0.42, 1.04, 0.2, 0.42, 1.04, 0.2, 7, isNight, 1);
      break;
    }
    case 'koi_pond': {
      // Margem de pedras, vitórias-régias com flor, pontezinha e carpas
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const r = 0.82 + idHash01(b.id, 220 + i) * 0.1;
        finePart(content, SHARED_ROCK, makeMat(0x9ca3af, 0.95),
          Math.cos(a) * r, 0.2, Math.sin(a) * r, 0.3, 0.22, 0.3);
      }
      for (let i = 0; i < 5; i++) {
        const lx = -0.55 + idHash01(b.id, 240 + i) * 1.1;
        const lz = -0.55 + idHash01(b.id, 250 + i) * 1.1;
        finePart(content, SHARED_CYL, makeMat(0x16a34a, 0.8), lx, 0.29, lz, 0.3, 0.03, 0.3);
        if (i < 2) {
          finePart(content, SHARED_SPHERE, makeMat(0xf9a8d4, 0.6), lx, 0.35, lz, 0.11, 0.09, 0.11);
        }
      }
      const bridge = new THREE.Group();
      bridge.position.set(0, 0.3, 0.55);
      for (let i = 0; i < 5; i++) {
        const t = i / 4;
        const plank = finePart(bridge, SHARED_BOX, wood,
          -0.5 + t * 1.0, Math.sin(t * Math.PI) * 0.22, 0, 0.2, 0.05, 0.42);
        plank.rotation.z = Math.cos(t * Math.PI) * 0.45;
      }
      for (const sz of [-0.2, 0.2]) {
        beam(bridge, makeMat(0xdc2626, 0.6), -0.55, 0.18, sz, 0, 0.48, sz, 0.035, true);
        beam(bridge, makeMat(0xdc2626, 0.6), 0, 0.48, sz, 0.55, 0.18, sz, 0.035, true);
      }
      content.add(bridge);
      const koiColors = [0xf97316, 0xfffdf7, 0xef4444, 0xfacc15];
      for (let i = 0; i < 4; i++) {
        const fish = new THREE.Group();
        const radius = 0.34 + i * 0.11;
        fish.position.set(radius, 0.3, 0);
        finePart(fish, SHARED_SPHERE, makeMat(koiColors[i], 0.55), 0, 0, 0, 0.2, 0.07, 0.09);
        const tail = finePart(fish, SHARED_CONE, makeMat(koiColors[i], 0.55), -0.14, 0, 0, 0.1, 0.16, 0.04);
        tail.rotation.z = Math.PI / 2;
        fish.userData.orbitRadius = radius;
        markAnim(fish, 'orbit', radius, (i % 2 ? -0.5 : 0.65), i * 1.6);
        content.add(fish);
      }
      break;
    }
    case 'festival_banners': {
      // Dois postes com cordas de bandeirinhas coloridas e lanternas
      for (const sx of [-0.42, 0.42]) {
        addPart(content, SHARED_CYL, darkSteel, sx, 0.62, 0, 0.06, 1.24, 0.06, false);
        finePart(content, SHARED_SPHERE, gold, sx, 1.3, 0, 0.08, 0.08, 0.08);
        addPart(content, SHARED_CYL, stone, sx, 0.07, 0, 0.24, 0.12, 0.24, false);
      }
      const flagColors = [0xef4444, 0xf59e0b, 0x22c55e, 0x38bdf8, 0xa855f7, 0xec4899];
      for (let row = 0; row < 2; row++) {
        const yTop = 1.22 - row * 0.34;
        beam(content, darkSteel, -0.42, yTop, 0, 0, yTop - 0.14, 0, 0.018, true);
        beam(content, darkSteel, 0, yTop - 0.14, 0, 0.42, yTop, 0, 0.018, true);
        for (let i = 0; i < 7; i++) {
          const t = (i + 0.5) / 7;
          const fx = -0.42 + t * 0.84;
          const fy = yTop - Math.sin(t * Math.PI) * 0.14 - 0.1;
          const flag = finePart(content, SHARED_CONE,
            makeMat(flagColors[(i + row * 3) % flagColors.length], 0.65),
            fx, fy, 0, 0.13, 0.2, 0.025);
          flag.rotation.x = Math.PI;
          markAnim(flag, 'sway', 0.06, 2.2, i * 0.6 + row);
        }
      }
      for (const sx of [-0.21, 0.21]) {
        finePart(content, SHARED_SPHERE,
          isNight ? makeEmissiveMat(0xfda4af, 0xec4899, 1.3) : makeMat(0xfff1f2, 0.6),
          sx, 0.62, 0, 0.14, 0.17, 0.14);
      }
      break;
    }
    case 'garden_gazebo': {
      // Piso de madeira, pilares com capitel, balaustrada, telhado
      // cônico em camadas, mesa com flores e trepadeiras
      addPart(content, SHARED_CYL, makeMat(0xd99b52, 0.85), 0, 0.1, 0, 1.55, 0.12, 1.55, false);
      addPart(content, SHARED_CYL, makeMat(0xb77942, 0.85), 0, 0.17, 0, 1.35, 0.04, 1.35, false);
      for (const gx of [-0.62, 0.62]) {
        for (const gz of [-0.62, 0.62]) {
          finePart(content, SHARED_BOX, white, gx, 0.95, gz, 0.14, 0.1, 0.14);
          finePart(content, SHARED_SPHERE, makeMat(0xec4899, 0.65), gx, 0.78, gz, 0.12, 0.12, 0.12);
          finePart(content, SHARED_SPHERE, makeMat(0x22c55e, 0.85), gx * 1.05, 0.55, gz, 0.14, 0.2, 0.14);
        }
      }
      for (const side of [-0.62, 0.62]) {
        beam(content, white, -0.62, 0.52, side, 0.62, 0.52, side, 0.04, true);
        beam(content, white, side, 0.52, -0.62, side, 0.52, 0.62, 0.04, true);
        for (let i = 0; i < 5; i++) {
          const t = -0.48 + i * 0.24;
          if (side > 0 && Math.abs(t) < 0.3) continue; // abertura da frente
          finePart(content, SHARED_CYL, white, t, 0.36, side, 0.035, 0.32, 0.035);
          finePart(content, SHARED_CYL, white, side, 0.36, t, 0.035, 0.32, 0.035);
        }
      }
      addPart(content, SHARED_CONE, getRoofMaterial(0x10b981), 0, 1.42, 0, 1.85, 0.62, 1.85, false);
      finePart(content, SHARED_CONE, getRoofMaterial(0x059669), 0, 1.78, 0, 0.8, 0.42, 0.8);
      finePart(content, SHARED_SPHERE, gold, 0, 2.05, 0, 0.11, 0.11, 0.11);
      finePart(content, SHARED_CYL, white, 0, 0.42, 0, 0.5, 0.06, 0.5);
      finePart(content, SHARED_CYL, steel, 0, 0.28, 0, 0.08, 0.28, 0.08);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        finePart(content, SHARED_SPHERE,
          makeMat([0xec4899, 0xf59e0b, 0xa855f7][i], 0.6),
          Math.cos(a) * 0.14, 0.52, Math.sin(a) * 0.14, 0.1, 0.09, 0.1);
      }
      bulbRing(content, 0.72, 1.12, 12, isNight, 2);
      break;
    }
    default:
      break;
  }
}

function buildBuildingMesh3D(b: BuildingInstance, isNight: boolean): THREE.Group {
  const root = new THREE.Group();
  const w = b.width;
  const h = b.height;
  const cx = w * 0.5;
  const cz = h * 0.5;

  const content = new THREE.Group();
  content.position.set(cx, 0, cz);
  const rotY = -((b.rotation ?? 0) * Math.PI) / 2;
  content.rotation.y = rotY;
  root.add(content);

  const kind: BuildingKind = b.kind;
  const noBasePad = new Set<BuildingKind>([
    'flower_bed',
    'park_tree',
    'cherry_tree',
    'hedge_fence',
    'lamp_post',
    'trash_bin',
    'bench',
    'picnic_table',
    'food_court_umbrella',
    'koi_pond',
  ]);

  if (!noBasePad.has(kind)) {
    const baseColor = isRideKind(kind)
      ? 0xe2dccb
      : isShopKind(kind)
        ? 0xefe7d6
        : 0xdad2bf;
    addPart(content, SHARED_BOX, makeMat(baseColor, 0.85), 0, 0.045, 0, w * 0.94, 0.09, h * 0.94, false);
    addPart(content, SHARED_BOX, makeMat(0xc7bea9, 0.9), 0, 0.015, 0, w * 0.97, 0.03, h * 0.97, false);
  }

  switch (kind) {
    case 'entrance': {
      const stoneMat = makeMat(0xd6cbb5);
      const pillarMat = makeMat(0xefe6d4);
      const archMat = makeMat(0xe54d3c);
      const goldMat = makeMat(0xf59e0b, 0.35, 0.35);
      const metalMat = makeMat(0x475569, 0.4, 0.5);
      // Side pillars + bases
      addPart(content, SHARED_BOX, stoneMat, -0.36, 0.14, 0, 0.26, 0.2, 0.26);
      addPart(content, SHARED_BOX, stoneMat, 0.36, 0.14, 0, 0.26, 0.2, 0.26);
      addPart(content, SHARED_BOX, pillarMat, -0.36, 0.62, 0, 0.2, 0.82, 0.2);
      addPart(content, SHARED_BOX, pillarMat, 0.36, 0.62, 0, 0.2, 0.82, 0.2);
      // Archway + gable + golden crest + ENTRADA signs
      addPart(content, SHARED_BOX, archMat, 0, 1.12, 0, 0.98, 0.24, 0.28);
      addPart(content, SHARED_CONE, archMat, 0, 1.34, 0, 0.56, 0.22, 0.3);
      addPart(content, SHARED_BOX, goldMat, 0, 1.14, 0.14, 0.64, 0.13, 0.04);
      addSignPlane(content, 'ENTRADA', '#E54D3C', '#FFFDF7', 0, 1.13, 0.165, 0.58, 0.15);
      addSignPlane(content, 'ENTRADA', '#E54D3C', '#FFFDF7', 0, 1.13, -0.15, 0.58, 0.15, 0, Math.PI);
      // Turnstile
      addPart(content, SHARED_CYL, metalMat, 0, 0.22, 0.08, 0.08, 0.34, 0.08);
      addPart(content, SHARED_BOX, goldMat, 0, 0.32, 0.08, 0.26, 0.04, 0.04);
      break;
    }

    case 'carousel': {
      const deckMat = makeMat(0xd99b52);
      const trimMat = makeMat(0xfffdf7);
      const redMat = makeMat(0xe54d3c);
      const goldMat = makeMat(0xfacc15, 0.3, 0.45);
      const horseMatA = makeMat(0xfffdf7);
      const horseMatB = makeMat(0xf59e0b);
      const spin = new THREE.Group();
      spin.name = 'spin';
      addPart(spin, SHARED_CYL, deckMat, 0, 0.16, 0, 1.68, 0.14, 1.68);
      addPart(spin, SHARED_CYL, goldMat, 0, 0.24, 0, 1.54, 0.04, 1.54);
      addPart(spin, SHARED_CYL, goldMat, 0, 0.78, 0, 0.22, 1.05, 0.22);
      // 6 poles + horses
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const px = Math.cos(a) * 0.58;
        const pz = Math.sin(a) * 0.58;
        addPart(spin, SHARED_CYL, goldMat, px, 0.72, pz, 0.045, 0.9, 0.045);
        const horse = new THREE.Group();
        horse.position.set(px, 0.48 + (i % 2) * 0.1, pz);
        horse.rotation.y = -a;
        addPart(horse, SHARED_BOX, i % 2 === 0 ? horseMatA : horseMatB, 0, 0, 0, 0.12, 0.14, 0.24);
        addPart(horse, SHARED_BOX, i % 2 === 0 ? horseMatA : horseMatB, 0, 0.11, 0.09, 0.09, 0.12, 0.1);
        spin.add(horse);
      }
      // Striped canopy
      const roof = new THREE.Group();
      roof.position.set(0, 1.42, 0);
      for (let i = 0; i < 8; i++) {
        const seg = new THREE.ConeGeometry(0.92, 0.68, 3, 1, false, (i * Math.PI) / 4, Math.PI / 4);
        const m = new THREE.Mesh(seg, i % 2 === 0 ? redMat : trimMat);
        m.castShadow = true;
        roof.add(m);
      }
      spin.add(roof);
      addPart(spin, SHARED_CYL, redMat, 0, 1.12, 0, 1.82, 0.1, 1.82);
      addPart(spin, SHARED_SPHERE, goldMat, 0, 1.82, 0, 0.2, 0.2, 0.2);
      content.add(spin);
      break;
    }

    case 'teacups': {
      const saucerMat = makeMat(0xf3e8ff);
      const rimMat = makeMat(0xa855f7);
      const goldMat = makeMat(0xf59e0b, 0.35, 0.3);
      const spin = new THREE.Group();
      spin.name = 'spin';
      addPart(spin, SHARED_CYL, saucerMat, 0, 0.14, 0, 1.76, 0.12, 1.76);
      addPart(spin, SHARED_TORUS, rimMat, 0, 0.2, 0, 0.88, 0.88, 0.88).rotation.x = Math.PI / 2;
      // Central giant teapot
      addPart(spin, SHARED_SPHERE, makeMat(0x14b8a6), 0, 0.44, 0, 0.48, 0.42, 0.48);
      addPart(spin, SHARED_SPHERE, goldMat, 0, 0.68, 0, 0.14, 0.12, 0.14);
      const cupColors = [0xec4899, 0x38bdf8, 0xf59e0b, 0x22c55e];
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        const cx2 = Math.cos(a) * 0.56;
        const cz2 = Math.sin(a) * 0.56;
        const cupMat = makeMat(cupColors[i]);
        addPart(spin, SHARED_CYL, cupMat, cx2, 0.33, cz2, 0.38, 0.28, 0.38);
        addPart(spin, SHARED_CYL, makeMat(0xfffdf7), cx2, 0.21, cz2, 0.46, 0.06, 0.46);
      }
      content.add(spin);
      break;
    }

    case 'ferris_wheel': {
      const legMat = makeMat(0x475569, 0.45, 0.35);
      const ringMat = makeMat(0x2e86de, 0.35, 0.3);
      const spokeMat = makeMat(0x94a3b8, 0.4, 0.4);
      const hubMat = makeMat(0xf2a922, 0.3, 0.4);
      // A-frame twin legs
      for (const sx of [-0.54, 0.54]) {
        const f1 = addPart(content, SHARED_BOX, legMat, sx, 0.92, -0.34, 0.1, 1.85, 0.1);
        f1.rotation.x = 0.24;
        const f2 = addPart(content, SHARED_BOX, legMat, sx, 0.92, 0.34, 0.1, 1.85, 0.1);
        f2.rotation.x = -0.24;
      }
      const wheel = new THREE.Group();
      wheel.name = 'wheel';
      wheel.position.set(0, 1.78, 0);
      addPart(wheel, SHARED_TORUS, ringMat, 0, 0, -0.22, 1.32, 1.32, 1.32);
      addPart(wheel, SHARED_TORUS, ringMat, 0, 0, 0.22, 1.32, 1.32, 1.32);
      addPart(wheel, SHARED_CYL, hubMat, 0, 0, 0, 0.28, 0.78, 0.28).rotation.x = Math.PI / 2;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const spoke = addPart(wheel, SHARED_BOX, spokeMat, 0, 0, 0, 2.55, 0.04, 0.04);
        spoke.rotation.z = a;
      }
      const cabColors = [0xe54d3c, 0x22a06b, 0xf2a922, 0x38bdf8, 0xa855f7, 0xf472b6];
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const cab = new THREE.Group();
        cab.name = `cab_${i}`;
        cab.position.set(Math.cos(a) * 1.32, Math.sin(a) * 1.32, 0);
        addPart(cab, SHARED_BOX, makeMat(cabColors[i]), 0, -0.14, 0, 0.3, 0.26, 0.42);
        addPart(cab, SHARED_BOX, makeMat(0xfffdf7), 0, 0.02, 0, 0.32, 0.06, 0.44);
        wheel.add(cab);
      }
      content.add(wheel);
      break;
    }

    case 'drop_tower': {
      const steelMat = makeMat(0x64748b, 0.4, 0.5);
      const braceMat = makeMat(0x94a3b8, 0.4, 0.45);
      const topMat = isNight
        ? makeEmissiveMat(0xf59e0b, 0xf59e0b, 1.2)
        : makeMat(0xf59e0b);
      const carMat = makeMat(0x0ea5e9);
      const seatMat = makeMat(0xfacc15);
      // 4 lattice pillars + cross braces
      for (const px of [-0.18, 0.18]) {
        for (const pz of [-0.18, 0.18]) {
          addPart(content, SHARED_CYL, steelMat, px, 1.9, pz, 0.07, 3.7, 0.07);
        }
      }
      for (let y = 0.5; y <= 3.3; y += 0.7) {
        addPart(content, SHARED_BOX, braceMat, 0, y, 0, 0.42, 0.07, 0.42);
      }
      addPart(content, SHARED_CYL, topMat, 0, 3.82, 0, 0.56, 0.22, 0.56);
      addPart(content, SHARED_SPHERE, topMat, 0, 4.02, 0, 0.26, 0.26, 0.26);

      const gondola = new THREE.Group();
      gondola.name = 'gondola';
      gondola.position.set(0, 0.9, 0);
      addPart(gondola, SHARED_CYL, carMat, 0, 0, 0, 1.15, 0.26, 1.15);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        addPart(gondola, SHARED_BOX, seatMat, Math.cos(a) * 0.48, 0.16, Math.sin(a) * 0.48, 0.18, 0.18, 0.18);
      }
      content.add(gondola);
      break;
    }

    case 'panoramic_tower': {
      const spireMat = makeMat(0x0d9488, 0.35, 0.35);
      const topMat = makeMat(0xfacc15, 0.3, 0.4);
      const glassMat = getGlassMaterial(0x38bdf8);
      const ringMat = makeMat(0x14b8a6);
      addPart(content, SHARED_CYL, spireMat, 0, 1.75, 0, 0.34, 3.4, 0.34);
      addPart(content, SHARED_CONE, topMat, 0, 3.65, 0, 0.52, 0.48, 0.52);
      const gondola = new THREE.Group();
      gondola.name = 'gondola';
      gondola.position.set(0, 1.4, 0);
      addPart(gondola, SHARED_CYL, ringMat, 0, -0.06, 0, 1.24, 0.14, 1.24);
      addPart(gondola, SHARED_CYL, glassMat, 0, 0.1, 0, 1.16, 0.2, 1.16);
      addPart(gondola, SHARED_CYL, ringMat, 0, 0.22, 0, 1.24, 0.08, 1.24);
      content.add(gondola);
      break;
    }

    case 'viking_ship': {
      const frameMat = makeMat(0x7a4f2b);
      const boatMat = makeMat(0x8b4513);
      const trimMat = makeMat(0xf2a922, 0.35, 0.35);
      const deckMat = makeMat(0xd99b52);
      for (const sx of [-0.66, 0.66]) {
        const l1 = addPart(content, SHARED_BOX, frameMat, sx, 1.08, -0.35, 0.12, 2.1, 0.12);
        l1.rotation.x = 0.3;
        const l2 = addPart(content, SHARED_BOX, frameMat, sx, 1.08, 0.35, 0.12, 2.1, 0.12);
        l2.rotation.x = -0.3;
      }
      addPart(content, SHARED_CYL, trimMat, 0, 2.1, 0, 0.18, 1.48, 0.18).rotation.z =
        Math.PI / 2;
      const swing = new THREE.Group();
      swing.name = 'swing';
      swing.position.set(0, 2.1, 0);
      addPart(swing, SHARED_BOX, frameMat, -0.18, -0.68, -0.25, 0.07, 1.36, 0.07);
      addPart(swing, SHARED_BOX, frameMat, 0.18, -0.68, -0.25, 0.07, 1.36, 0.07);
      addPart(swing, SHARED_BOX, frameMat, -0.18, -0.68, 0.25, 0.07, 1.36, 0.07);
      addPart(swing, SHARED_BOX, frameMat, 0.18, -0.68, 0.25, 0.07, 1.36, 0.07);
      addPart(swing, SHARED_BOX, boatMat, 0, -1.38, 0, 0.56, 0.34, 1.48);
      addPart(swing, SHARED_BOX, deckMat, 0, -1.2, 0, 0.46, 0.06, 1.24);
      addPart(swing, SHARED_CONE, trimMat, 0, -1.16, 0.82, 0.28, 0.38, 0.28);
      addPart(swing, SHARED_CONE, trimMat, 0, -1.16, -0.82, 0.28, 0.38, 0.28);
      content.add(swing);
      break;
    }

    case 'roller_coaster':
    case 'mega_looping': {
      const isLoop = kind === 'mega_looping';
      const trackMat = makeMat(isLoop ? 0xe11d48 : 0xf29f05, 0.35, 0.25);
      const supportMat = makeMat(0x64748b, 0.5, 0.3);
      const carMat = makeMat(isLoop ? 0xfacc15 : 0xe54d3c);
      const stationMat = makeMat(0x8c6239);
      // Station platform
      addPart(content, SHARED_BOX, stationMat, 0, 0.22, h * 0.32, w * 0.72, 0.26, 0.56);
      addPart(content, SHARED_BOX, trackMat, 0, 0.38, h * 0.32, w * 0.76, 0.1, 0.62);
      // Supports + Curved Tube Track + Loop
      for (const sx of [-0.95, 0, 0.95]) {
        addPart(content, SHARED_CYL, supportMat, sx, 0.72, 0, 0.1, 1.35, 0.1);
      }
      const curvePts = isLoop
        ? [
            new THREE.Vector3(-1.1, 0.42, 0.5),
            new THREE.Vector3(-0.4, 0.45, 0),
            new THREE.Vector3(0.45, 1.65, -0.25),
            new THREE.Vector3(0, 2.35, 0),
            new THREE.Vector3(-0.45, 1.65, 0.25),
            new THREE.Vector3(0.4, 0.45, 0),
            new THREE.Vector3(1.1, 0.42, 0.5),
          ]
        : [
            new THREE.Vector3(-1.15, 0.42, 0.55),
            new THREE.Vector3(-0.6, 1.45, -0.25),
            new THREE.Vector3(0, 0.75, -0.45),
            new THREE.Vector3(0.65, 1.65, 0),
            new THREE.Vector3(1.15, 0.42, 0.55),
          ];
      const curve = new THREE.CatmullRomCurve3(curvePts, true);
      const trackGeo = new THREE.TubeGeometry(curve, 36, 0.075, 8, true);
      const trackMesh = new THREE.Mesh(trackGeo, trackMat);
      trackMesh.castShadow = true;
      content.add(trackMesh);
      content.userData.coasterCurve = curve;
      // 3-car coaster train following the 3D spline
      for (let i = 0; i < 3; i++) {
        const car = new THREE.Group();
        car.name = `coasterCar_${i}`;
        car.position.set(0, 0.45, 0);
        addPart(car, SHARED_BOX, i === 0 ? carMat : makeMat(0x38bdf8), 0, 0, 0, 0.22, 0.18, 0.32);
        content.add(car);
      }
      break;
    }

    case 'bumper_cars': {
      addPart(content, SHARED_BOX, makeMat(0x334155), 0, 0.16, 0, w * 0.9, 0.16, h * 0.9);
      addPart(content, SHARED_BOX, makeMat(0x9333ea), 0, 1.02, 0, w * 0.92, 0.22, h * 0.92);
      addPart(
        content,
        SHARED_BOX,
        isNight ? makeEmissiveMat(0xfacc15, 0xfacc15, 0.7) : makeMat(0xfacc15),
        0,
        1.16,
        0,
        w * 0.82,
        0.08,
        h * 0.82
      );
      for (const sx of [-0.74, 0.74]) {
        for (const sz of [-0.74, 0.74]) {
          addPart(content, SHARED_CYL, makeMat(0x64748b), sx, 0.58, sz, 0.1, 0.8, 0.1);
        }
      }
      // Mini bumper cars
      const spin = new THREE.Group();
      spin.name = 'spin';
      const carC = [0xef4444, 0x38bdf8, 0x22c55e, 0xf59e0b];
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        addPart(spin, SHARED_CYL, makeMat(carC[i]), Math.cos(a) * 0.42, 0.32, Math.sin(a) * 0.42, 0.34, 0.16, 0.34);
      }
      content.add(spin);
      break;
    }

    case 'haunted_house': {
      addPart(content, SHARED_BOX, getWallMaterial(0x6d4bb0), 0, 0.62, 0, w * 0.82, 1.08, h * 0.82);
      addPart(content, SHARED_CONE, getRoofMaterial(0x35306e), 0, 1.54, 0, w * 0.92, 0.8, h * 0.92);
      // Corner turret
      addPart(content, SHARED_CYL, makeMat(0x3b0764), -0.65, 0.88, -0.65, 0.42, 1.5, 0.42);
      addPart(content, SHARED_CONE, makeMat(0x1e1b4b), -0.65, 1.82, -0.65, 0.5, 0.46, 0.5);
      const winMat = makeEmissiveMat(0xa3e635, 0xa3e635, 0.9);
      addPart(content, SHARED_BOX, winMat, -0.35, 0.68, h * 0.42, 0.24, 0.3, 0.06);
      addPart(content, SHARED_BOX, winMat, 0.35, 0.68, h * 0.42, 0.24, 0.3, 0.06);
      // Floating little ghost!
      const ghost = new THREE.Group();
      ghost.name = 'gondola';
      addPart(ghost, SHARED_SPHERE, makeEmissiveMat(0xf8fafc, 0xe2e8f0, 0.45), 0.55, 0, 0.45, 0.26, 0.34, 0.26);
      content.add(ghost);
      break;
    }

    case 'cinema_4d': {
      addPart(content, SHARED_BOX, makeMat(0x0f172a), 0, 0.42, 0, w * 0.86, 0.65, h * 0.86);
      addPart(content, SHARED_SPHERE, getGlassMaterial(0x0284c7), 0, 0.78, 0, w * 0.72, 0.68, h * 0.72);
      addPart(
        content,
        SHARED_TORUS,
        makeEmissiveMat(0x38bdf8, 0x38bdf8, 0.7),
        0,
        0.78,
        0,
        w * 0.43,
        w * 0.43,
        w * 0.43
      ).rotation.x = Math.PI / 2;
      addSignPlane(content, '4D', '#0F172A', '#38BDF8', 0, 0.48, h * 0.44, 0.55, 0.22);
      addSignPlane(content, '4D', '#0F172A', '#38BDF8', 0, 0.48, -h * 0.44, 0.55, 0.22, 0, Math.PI);
      break;
    }

    case 'water_splash': {
      addPart(content, SHARED_BOX, makeMat(0x0284c7), 0, 0.16, 0, w * 0.9, 0.16, h * 0.9);
      addPart(content, SHARED_BOX, getWaterSurfaceMaterial(), 0, 0.25, 0, w * 0.82, 0.06, h * 0.82);
      addPart(content, SHARED_BOX, makeMat(0x475569), -0.58, 0.76, -0.48, 0.68, 1.35, 0.68);
      const chute = addPart(content, SHARED_BOX, makeMat(0x7dd3fc), 0.15, 0.7, 0.15, 0.48, 0.14, 1.72);
      chute.rotation.x = 0.56;
      chute.rotation.y = 0.65;
      // Boat
      const gondola = new THREE.Group();
      gondola.name = 'spin';
      addPart(gondola, SHARED_BOX, makeMat(0xf59e0b), 0.3, 0.34, 0.35, 0.36, 0.18, 0.52);
      content.add(gondola);
      break;
    }

    case 'wave_swinger':
    case 'samba_disc':
    case 'kamikaze':
    case 'space_simulator':
    case 'rainbow_slide':
    case 'mirror_maze':
    case 'mini_train': {
      const palette: Record<string, [number, number]> = {
        wave_swinger: [0xf97316, 0x3b82f6],
        samba_disc: [0x9333ea, 0xfacc15],
        kamikaze: [0xe11d48, 0x2563eb],
        space_simulator: [0x4f46e5, 0x38bdf8],
        rainbow_slide: [0xec4899, 0xfacc15],
        mirror_maze: [0xe11d48, 0xfda4af],
        mini_train: [0xdc2626, 0xf59e0b],
      };
      const [c1, c2] = palette[kind] ?? [0x3b82f6, 0xfacc15];
      const spin = new THREE.Group();
      spin.name = 'spin';
      if (kind === 'wave_swinger') {
        addPart(content, SHARED_CYL, makeMat(0xea580c), 0, 0.76, 0, 0.3, 1.42, 0.3);
        addPart(spin, SHARED_CONE, makeMat(c1), 0, 1.56, 0, 1.72, 0.55, 1.72);
        addPart(spin, SHARED_CYL, makeMat(c2), 0, 1.3, 0, 1.66, 0.08, 1.66);
      } else if (kind === 'samba_disc') {
        addPart(spin, SHARED_CYL, makeMat(c1), 0, 0.36, 0, 1.72, 0.24, 1.72);
        addPart(spin, SHARED_TORUS, makeMat(c2), 0, 0.48, 0, 0.84, 0.84, 0.84).rotation.x = Math.PI / 2;
      } else if (kind === 'kamikaze') {
        addPart(content, SHARED_BOX, makeMat(0x475569), 0, 1.15, -0.45, 0.2, 2.2, 0.2);
        addPart(content, SHARED_BOX, makeMat(0x475569), 0, 1.15, 0.45, 0.2, 2.2, 0.2);
        addPart(spin, SHARED_BOX, makeMat(c1), 0, 1.4, 0, 0.24, 1.9, 0.24);
        addPart(spin, SHARED_BOX, makeMat(c2), 0, 0.5, 0, 0.68, 0.3, 0.42);
      } else if (kind === 'space_simulator') {
        addPart(content, SHARED_CYL, makeMat(0xcbd5e1), 0, 0.36, 0, 1.56, 0.45, 1.56);
        addPart(content, SHARED_SPHERE, makeMat(c1), 0, 0.66, 0, 1.16, 0.62, 1.16);
        addPart(content, SHARED_SPHERE, makeEmissiveMat(c2, c2, 0.6), 0.26, 0.8, 0.26, 0.52, 0.32, 0.52);
      } else if (kind === 'rainbow_slide') {
        addPart(content, SHARED_BOX, makeMat(c1), -0.48, 0.76, 0, 0.56, 1.38, 1.16);
        const lanes = [0xef4444, 0xf59e0b, 0x22c55e, 0x3b82f6];
        for (let i = 0; i < 4; i++) {
          const s = addPart(content, SHARED_BOX, makeMat(lanes[i]), 0.28, 0.66, -0.36 + i * 0.24, 1.28, 0.12, 0.2);
          s.rotation.z = -0.62;
        }
      } else if (kind === 'mirror_maze') {
        addPart(content, SHARED_BOX, makeMat(c2), 0, 0.54, 0, w * 0.84, 0.88, h * 0.84);
        addPart(content, SHARED_CONE, makeMat(c1), 0, 1.26, 0, w * 0.92, 0.64, h * 0.92);
      } else {
        addPart(content, SHARED_TORUS, makeMat(0x475569), 0, 0.14, 0, 0.88, 0.88, 0.88).rotation.x = Math.PI / 2;
        addPart(content, SHARED_TORUS, makeMat(0x94a3b8, 0.4, 0.4), 0, 0.14, 0, 0.78, 0.78, 0.78).rotation.x = Math.PI / 2;
      }
      content.add(spin);
      break;
    }

    case 'food_stall':
    case 'drink_stall':
    case 'ice_cream_stall':
    case 'souvenir_shop':
    case 'pizzeria': {
      const colors: Record<string, [number, number]> = {
        food_stall: [0xf59e0b, 0x22c55e],
        drink_stall: [0x1ba6b8, 0x38bdf8],
        ice_cream_stall: [0xf472b6, 0xfde68a],
        souvenir_shop: [0xd97706, 0xfacc15],
        pizzeria: [0xdc2626, 0xfacc15],
      };
      const [bodyC, roofC] = colors[kind];
      addPart(content, SHARED_BOX, getWallMaterial(0xfff7e6), 0, 0.38, 0, 0.74, 0.58, 0.74);
      addPart(content, SHARED_BOX, makeMat(bodyC), 0, 0.24, 0.35, 0.76, 0.24, 0.12);
      addPart(content, SHARED_BOX, getRoofMaterial(roofC), 0, 0.72, 0, 0.86, 0.16, 0.86);
      addAwningStripes(content, 0.66, 0.42, 0.84, bodyC, 0xfffdf7, 5);
      // Distinct rooftop prop
      if (kind === 'food_stall') {
        addPart(content, SHARED_CYL, makeMat(0xd97706), 0, 0.9, 0, 0.34, 0.1, 0.34);
        addPart(content, SHARED_CYL, makeMat(0x7c2d12), 0, 0.98, 0, 0.36, 0.08, 0.36);
        addPart(content, SHARED_SPHERE, makeMat(0xf59e0b), 0, 1.07, 0, 0.34, 0.18, 0.34);
      } else if (kind === 'drink_stall') {
        addPart(content, SHARED_CYL, makeMat(0x38bdf8), 0, 0.98, 0, 0.24, 0.36, 0.24);
        addPart(content, SHARED_CYL, makeMat(0xfacc15), 0.06, 1.18, 0, 0.04, 0.22, 0.04);
      } else if (kind === 'ice_cream_stall') {
        addPart(content, SHARED_CONE, makeMat(0xd99b52), 0, 0.9, 0, 0.24, 0.26, 0.24).rotation.x = Math.PI;
        addPart(content, SHARED_SPHERE, makeMat(0xf472b6), 0, 1.08, 0, 0.24, 0.22, 0.24);
        addPart(content, SHARED_SPHERE, makeMat(0xfffdf7), 0, 1.22, 0, 0.18, 0.18, 0.18);
      } else if (kind === 'pizzeria') {
        addPart(content, SHARED_CYL, makeMat(0xfacc15), 0, 0.88, 0, 0.42, 0.08, 0.42);
        addPart(content, SHARED_CYL, makeMat(0xdc2626), -0.08, 0.93, 0.06, 0.1, 0.03, 0.1);
        addPart(content, SHARED_CYL, makeMat(0xdc2626), 0.1, 0.93, -0.06, 0.1, 0.03, 0.1);
      } else {
        addPart(content, SHARED_BOX, makeMat(0xf59e0b), 0, 0.96, 0, 0.3, 0.28, 0.3);
        addPart(content, SHARED_BOX, makeMat(0xe54d3c), 0, 0.96, 0, 0.32, 0.08, 0.08);
      }
      break;
    }

    case 'restroom': {
      addPart(content, SHARED_BOX, getWallMaterial(0xf5efe2), 0, 0.38, 0, 0.78, 0.58, 0.78);
      addPart(content, SHARED_BOX, getRoofMaterial(0x2a9d8f), 0, 0.72, 0, 0.86, 0.16, 0.86);
      addPart(content, SHARED_BOX, makeMat(0x1e293b), 0, 0.28, 0.4, 0.22, 0.42, 0.04);
      addSignPlane(content, 'WC', '#2A9D8F', '#FFFDF7', 0, 0.81, 0, 0.52, 0.24, -Math.PI / 2, 0);
      break;
    }

    case 'trash_bin': {
      addPart(content, SHARED_CYL, makeMat(0x3b82f6), 0, 0.24, 0, 0.32, 0.44, 0.32);
      addPart(content, SHARED_SPHERE, makeMat(0xcbd5e1), 0, 0.48, 0, 0.33, 0.18, 0.33);
      break;
    }

    case 'flower_bed': {
      addPart(content, SHARED_BOX, makeMat(0x8c6239), 0, 0.1, 0, 0.76, 0.18, 0.76);
      addPart(content, SHARED_BOX, makeMat(0x22c55e), 0, 0.22, 0, 0.66, 0.1, 0.66);
      const fc = [0xec4899, 0xf59e0b, 0xa855f7, 0x38bdf8, 0xfef08a];
      const fPos = [[-0.18, -0.15], [0.18, 0.15], [-0.16, 0.16], [0.16, -0.16], [0, 0]];
      // Cor/escala variam por id: canteiros vizinhos não ficam idênticos,
      // mas o mesmo canteiro nunca "pisca" entre rebuilds.
      const colorOff = Math.floor(idHash01(b.id, 7) * fc.length);
      fPos.forEach(([fx, fz], i) => {
        const fs = 0.13 + idHash01(b.id, 20 + i) * 0.06;
        addPart(content, SHARED_SPHERE, makeMat(fc[(i + colorOff) % fc.length]), fx, 0.32, fz, fs, fs, fs);
      });
      break;
    }

    case 'park_tree':
    case 'cherry_tree': {
      const leafStep = Math.floor(idHash01(b.id, 3) * 5) - 2;
      const leafMat = makeMat(shadeColor(kind === 'cherry_tree' ? 0xf472b6 : 0x22c55e, leafStep));
      const leafMat2 = makeMat(shadeColor(kind === 'cherry_tree' ? 0xf9a8d4 : 0x16a34a, leafStep));
      const canopy = 0.92 + idHash01(b.id, 4) * 0.16;
      addPart(content, SHARED_CYL, makeMat(0x7c4d2b), 0, 0.32, 0, 0.16, 0.64, 0.16, false);
      addPart(content, SHARED_SPHERE, leafMat, 0, 0.8, 0, 0.64 * canopy, 0.56 * canopy, 0.64 * canopy);
      addPart(content, SHARED_SPHERE, leafMat2, 0.16, 0.94, -0.12, 0.44 * canopy, 0.4 * canopy, 0.44 * canopy);
      addPart(content, SHARED_SPHERE, leafMat2, -0.14, 0.88, 0.14, 0.38 * canopy, 0.36 * canopy, 0.38 * canopy);
      break;
    }

    case 'bench': {
      addPart(content, SHARED_BOX, makeMat(0xb77942), 0, 0.2, 0, 0.68, 0.08, 0.28);
      addPart(content, SHARED_BOX, makeMat(0xc68b53), 0, 0.34, -0.11, 0.68, 0.2, 0.06);
      addPart(content, SHARED_BOX, makeMat(0x334155), -0.24, 0.1, 0, 0.07, 0.2, 0.24);
      addPart(content, SHARED_BOX, makeMat(0x334155), 0.24, 0.1, 0, 0.07, 0.2, 0.24);
      break;
    }

    case 'picnic_table':
    case 'food_court_umbrella': {
      addPart(content, SHARED_BOX, makeMat(0xb77942), 0, 0.26, 0, 0.68, 0.08, 0.44);
      addPart(content, SHARED_BOX, makeMat(0x9a6332), 0, 0.14, -0.3, 0.66, 0.06, 0.14);
      addPart(content, SHARED_BOX, makeMat(0x9a6332), 0, 0.14, 0.3, 0.66, 0.06, 0.14);
      addPart(content, SHARED_BOX, makeMat(0x475569), -0.22, 0.12, 0, 0.06, 0.22, 0.52);
      addPart(content, SHARED_BOX, makeMat(0x475569), 0.22, 0.12, 0, 0.06, 0.22, 0.52);
      if (kind === 'food_court_umbrella') {
        addPart(content, SHARED_CYL, makeMat(0x64748b), 0, 0.58, 0, 0.06, 0.72, 0.06);
        addPart(content, SHARED_CONE, makeMat(0xe54d3c), 0, 0.98, 0, 0.92, 0.28, 0.92);
      }
      break;
    }

    case 'lamp_post': {
      addPart(content, SHARED_CYL, makeMat(0x334155), 0, 0.5, 0, 0.08, 0.98, 0.08);
      addPart(content, SHARED_CYL, makeMat(0x475569), 0, 0.06, 0, 0.22, 0.1, 0.22);
      addPart(
        content,
        SHARED_SPHERE,
        isNight ? makeEmissiveMat(0xfef08a, 0xfde047, 1.5) : makeMat(0xfef08a),
        0,
        1.04,
        0,
        0.24,
        0.24,
        0.24
      );
      if (isNight) {
        const halo = new THREE.Sprite(getGlowSpriteMaterial('#FDE047'));
        halo.position.set(0, 1.04, 0);
        halo.scale.set(1.25, 1.25, 1);
        content.add(halo);
      }
      break;
    }

    case 'fountain':
    case 'light_fountain':
    case 'koi_pond': {
      addPart(content, SHARED_CYL, makeMat(0xcbd5e1), 0, 0.15, 0, 0.86, 0.2, 0.86);
      addPart(
        content,
        SHARED_CYL,
        kind === 'light_fountain' && isNight
          ? makeEmissiveMat(0x38bdf8, 0x38bdf8, 0.9)
          : getWaterSurfaceMaterial(),
        0,
        0.23,
        0,
        0.74,
        0.08,
        0.74
      );
      if (kind === 'koi_pond') {
        addPart(content, SHARED_SPHERE, makeMat(0xf97316), -0.14, 0.27, 0.08, 0.14, 0.07, 0.08);
        addPart(content, SHARED_SPHERE, makeMat(0xfffdf7), 0.16, 0.27, -0.1, 0.12, 0.07, 0.07);
      } else {
        addPart(content, SHARED_CYL, makeMat(0x94a3b8), 0, 0.46, 0, 0.2, 0.46, 0.2);
        addPart(content, SHARED_SPHERE, makeEmissiveMat(0xbae6fd, 0x38bdf8, 0.45), 0, 0.76, 0, 0.28, 0.3, 0.28);
      }
      break;
    }

    case 'statue':
    case 'sun_obelisk': {
      addPart(content, SHARED_BOX, makeMat(0xcbd5e1), 0, 0.22, 0, 0.58, 0.32, 0.58);
      if (kind === 'sun_obelisk') {
        addPart(content, SHARED_CONE, makeMat(0xf59e0b, 0.3, 0.45), 0, 0.9, 0, 0.38, 1.1, 0.38);
      } else {
        addPart(content, SHARED_CYL, makeMat(0xf59e0b, 0.3, 0.45), 0, 0.68, 0, 0.26, 0.56, 0.26);
        addPart(content, SHARED_SPHERE, makeMat(0xfacc15, 0.3, 0.45), 0, 1.06, 0, 0.3, 0.3, 0.3);
      }
      break;
    }

    case 'garden_gazebo': {
      for (const gx of [-0.62, 0.62]) {
        for (const gz of [-0.62, 0.62]) {
          addPart(content, SHARED_CYL, makeMat(0xfef3c7), gx, 0.62, gz, 0.09, 0.95, 0.09);
        }
      }
      break;
    }

    case 'park_arch': {
      addPart(content, SHARED_BOX, makeMat(0xe6d8c0), -0.34, 0.52, 0, 0.14, 0.95, 0.14);
      addPart(content, SHARED_BOX, makeMat(0xe6d8c0), 0.34, 0.52, 0, 0.14, 0.95, 0.14);
      addPart(content, SHARED_BOX, makeMat(0xe54d3c), 0, 1.04, 0, 0.88, 0.2, 0.2);
      break;
    }

    default: {
      // hedge_fence/park_map/festival_banners têm modelo próprio na
      // camada de detalhe; caixa genérica só p/ kind desconhecido.
      if (kind !== 'hedge_fence' && kind !== 'park_map' && kind !== 'festival_banners') {
        addPart(content, SHARED_BOX, makeMat(0x22a06b), 0, 0.38, 0, w * 0.72, 0.6, h * 0.72);
      }
      break;
    }
  }

  // Camada de modelagem detalhada por categoria
  if (isRideKind(kind)) addRideDetails(content, b, isNight);
  else if (isShopKind(kind) || kind === 'restroom' || kind === 'trash_bin') addShopDetails(content, b, isNight);
  else if (isSceneryKind(kind)) addSceneryDetails(content, b, isNight);

  // Acabamento genérico por categoria: luzinhas e janelas nas lojas,
  // cerca nas atrações grandes — detalhe que lê de longe sem custo alto.
  if (isShopKind(kind)) {
    addStringLights(content, Math.min(w, 1.6), 0.86, h * 0.5 - 0.02, isNight, Math.floor(idHash01(b.id, 9) * 5));
    addWindows(content, 0.62, 0.46, 0.385, isNight, 2);
    // Placa com o nome da loja
    const signText: Partial<Record<BuildingKind, string>> = {
      food_stall: 'LANCHES', drink_stall: 'BEBIDAS', ice_cream_stall: 'SORVETE',
      souvenir_shop: 'LOJA', pizzeria: 'PIZZA',
    };
    const st = signText[kind];
    if (st) addSignPlane(content, st, '#FFF7E6', '#B45309', 0, 0.72, h * 0.5 + 0.005, 0.62, 0.15);
  } else if (isRideKind(kind) && w >= 2 && h >= 2) {
    addPerimeterFence(content, w, h);
    addStringLights(content, Math.min(w, 2.2), 1.02, h * 0.5 - 0.03, isNight, Math.floor(idHash01(b.id, 11) * 5));
  }
  if (kind === 'entrance') {
    addStringLights(content, 0.95, 1.3, 0.17, isNight, 1);
    // Bandeirinhas nos pilares
    for (const sx of [-0.36, 0.36]) {
      addPart(content, SHARED_CYL, makeMat(0x64748b, 0.4, 0.5), sx, 1.32, 0, 0.03, 0.5, 0.03, false);
      const flag = addPart(content, SHARED_CONE, makeMat(sx < 0 ? 0xe54d3c : 0xf2a922, 0.55),
        sx + (sx < 0 ? -0.11 : 0.11), 1.48, 0, 0.22, 0.3, 0.03, false);
      flag.rotation.z = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
    }
  }
  if (kind === 'park_tree' || kind === 'cherry_tree') {
    // Frutinhas/flores pontilhando a copa
    const dotMat = makeMat(kind === 'cherry_tree' ? 0xfff1f2 : 0xef4444, 0.45);
    for (let i = 0; i < 7; i++) {
      const a = idHash01(b.id, 30 + i) * Math.PI * 2;
      const r = 0.3 + idHash01(b.id, 40 + i) * 0.14;
      addPart(content, SHARED_SPHERE, dotMat, Math.cos(a) * r,
        0.72 + idHash01(b.id, 50 + i) * 0.34, Math.sin(a) * r, 0.06, 0.06, 0.06, false);
    }
    // Canteiro de pedrinhas ao pé da árvore
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + idHash01(b.id, 60);
      addPart(content, SHARED_ROCK, makeMat(0xb8b0a0, 0.95), Math.cos(a) * 0.3, 0.05,
        Math.sin(a) * 0.3, 0.14, 0.1, 0.14, false);
    }
  }
  if (kind === 'flower_bed') {
    // Folhagem entre as flores
    for (let i = 0; i < 6; i++) {
      const fx = -0.26 + idHash01(b.id, 70 + i) * 0.52;
      const fz = -0.26 + idHash01(b.id, 80 + i) * 0.52;
      addPart(content, SHARED_SPHERE, makeMat(shadeColor(0x16a34a, (i % 3) - 1), 0.9),
        fx, 0.27, fz, 0.13, 0.09, 0.13, false);
    }
  }
  if (kind === 'bench') {
    // Ripas do assento/encosto
    for (let i = 0; i < 3; i++) {
      addPart(content, SHARED_BOX, makeMat(0xa56a38, 0.8), 0, 0.245, -0.09 + i * 0.09, 0.68, 0.025, 0.055, false);
    }
  }
  if (kind === 'fountain' || kind === 'light_fountain') {
    // Jato central translúcido
    const jet = addPart(content, SHARED_CONE, getGlassMaterial(0xbae6fd), 0, 0.72, 0, 0.3, 0.55, 0.3, false);
    jet.castShadow = false;
  }
  if (kind === 'garden_gazebo') {
    addStringLights(content, 0.85, 0.94, 0.34, isNight, 2);
    addPart(content, SHARED_BOX, makeMat(0xb77942, 0.8), 0, 0.22, 0, 0.55, 0.08, 0.3, false);
  }
  if (kind === 'park_arch') {
    addStringLights(content, 0.85, 1.16, 0.12, isNight, 3);
  }

  root.traverse((obj) => {
    obj.userData.buildingId = b.id;
  });
  return root;
}

const MAX_BADGE_SPRITE_MATS = 64;
const MAX_FX_PARTICLES = 160;
const MAX_FIREWORK_PARTICLES = 144;
const MAX_NIGHT_LIGHTS = 8;

/** Referências guardadas na construção: nada de getObjectByName por frame. */
interface BuildingEntry {
  group: THREE.Group;
  kind: BuildingKind;
  level: number;
  fineParts: THREE.Object3D[];
  animParts: THREE.Object3D[];
  width: number;
  height: number;
  rotation: BuildingRotation;
  spin: THREE.Object3D | null;
  wheel: THREE.Object3D | null;
  cabs: THREE.Object3D[];
  swing: THREE.Object3D | null;
  gondola: THREE.Object3D | null;
  cars: THREE.Object3D[];
  coasterCurve: THREE.CatmullRomCurve3 | null;
  statusBadge: THREE.Sprite | null;
  statusBadgeSig: string;
  queueBadge: THREE.Sprite | null;
  queueBadgeCount: number;
}

interface ActorEntry {
  group: THREE.Group;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  balloon: THREE.Object3D | null;
  umbrella: THREE.Object3D | null;
  needBubble: THREE.Sprite | null;
  snack: THREE.Object3D | null;
  /** Posição exibida (com damping) e rumo suavizado. */
  dispX: number;
  dispY: number;
  dispZ: number;
  heading: number;
  /** Cache do tile atual para não montar chave de pathStyle por frame. */
  tileX: number;
  tileY: number;
  bridgeY: number;
}

interface FireworkParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  active: boolean;
}

let contactShadowMat: THREE.MeshBasicMaterial | null = null;
/** Sombra de contato (blob) sob atores: ancora no chão sem custo de shadow map. */
function addContactShadow(parent: THREE.Object3D, r = 0.17): void {
  if (!contactShadowMat) {
    contactShadowMat = new THREE.MeshBasicMaterial({
      color: 0x1a2e1a, transparent: true, opacity: 0.28, depthWrite: false,
    });
    SHARED_MATERIALS.add(contactShadowMat);
  }
  const m = new THREE.Mesh(SHARED_CIRCLE, contactShadowMat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.015;
  m.scale.set(r * 2, r * 2, 1);
  m.renderOrder = 1;
  parent.add(m);
}

export class ParkScene3D {
  public renderer: THREE.WebGLRenderer;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private raycaster = new THREE.Raycaster();
  private ndcVec = new THREE.Vector2();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private lastW = 0;
  private lastH = 0;
  private lastDpr = 1;

  private terrainGroup = new THREE.Group();
  private backdropGroup = new THREE.Group();
  private pathGroup = new THREE.Group();
  private treesGroup = new THREE.Group();
  private buildingsGroup = new THREE.Group();
  private actorsGroup = new THREE.Group();
  private fxGroup = new THREE.Group();
  private ghostGroup = new THREE.Group();
  private selectionRing: THREE.Mesh;
  private coverageRing: THREE.Mesh;

  private buildingMeshes = new Map<string, BuildingEntry>();
  private staffMeshes = new Map<string, ActorEntry>();
  private visitorMeshes = new Map<string, ActorEntry>();
  private litterMeshes = new Map<string, THREE.Mesh>();
  /** Pool de partículas da simulação (construção/demolição/dinheiro). */
  private particlePool: THREE.Mesh[] = [];
  private floatingSprites = new Map<number, THREE.Sprite>();
  private needSpriteMats = new Map<string, THREE.SpriteMaterial>();
  private badgeSpriteMats = new Map<string, THREE.SpriteMaterial>();
  private nightLights: THREE.PointLight[] = [];
  private rainLines: THREE.LineSegments | null = null;
  private snowPoints: THREE.Points | null = null;
  private starPoints: THREE.Points | null = null;
  private cloudsGroup = new THREE.Group();
  private skyDome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> | null = null;
  private sunDisc = new THREE.Group();
  private moonDisc = new THREE.Group();
  private readonly sunDir = new THREE.Vector3(0.55, 0.8, 0.45).normalize();
  private readonly colSkyTop = new THREE.Color();
  private readonly colSkyHorizon = new THREE.Color();
  private readonly colTmpA = new THREE.Color();
  private readonly colTmpB = new THREE.Color();
  private fireworkPool: FireworkParticle[] = [];
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpVec3 = new THREE.Vector3();
  // Sets reutilizados por frame (sem alocação nos caminhos quentes).
  private readonly activeBuildingIds = new Set<string>();
  private readonly activeActorKeys = new Set<string>();
  private readonly activeLitterKeys = new Set<string>();
  private readonly activeFloatingIds = new Set<number>();
  // Seleção das luzes noturnas mais perto da câmera, sem alocação.
  private readonly nightLightSrc: Array<BuildingInstance | null> = new Array(
    MAX_NIGHT_LIGHTS
  ).fill(null);
  private readonly nightLightDist = new Float64Array(MAX_NIGHT_LIGHTS);
  // Ghost de construção persistente (materiais criados uma vez).
  private ghostBox: THREE.Mesh;
  private ghostArrow: THREE.Mesh;
  private ghostEdges: THREE.LineSegments;
  private ghostTiles: THREE.Mesh[] = [];
  private selectionOuter: THREE.Mesh;

  private lastPlotHash = Number.NaN;
  private lastPlotSelectedId = '';
  private lastPathHash = Number.NaN;
  private lastPathSize = -1;
  private lastTreeHash = Number.NaN;
  private lastTreeSize = -1;
  private wasNight = false;
  private nightFactor = 0;

  // Qualidade adaptativa (FPS médio -> pixelRatio/sombras, com histerese).
  private qualityLevel: QualityLevel = 'high';
  private cloudTierCount = 9;
  private readonly isSmallScreen: boolean;
  private frameDt = 1 / 60;
  private lastRenderNow = 0;
  private fpsEma = 60;
  private qualityElapsed = 0;
  private qualityEvalTimer = 0;
  private qualityCooldown = 0;
  private qualityGoodTimer = 0;
  /** Callback opcional para a UI mostrar o nível detectado. */
  public onQualityChange: ((level: QualityLevel) => void) | null = null;

  // Frustum de sombra proporcional ao zoom, seguindo o alvo (quantizado).
  private shadowExtent = 0;
  private shadowTargetX = Number.NaN;
  private shadowTargetZ = Number.NaN;

  // Contexto WebGL perdido/restaurado.
  private canvasEl: HTMLCanvasElement;
  private contextLost = false;
  public onContextLost: (() => void) | null = null;
  public onContextRestored: (() => void) | null = null;
  private readonly handleContextLost = (e: Event): void => {
    // preventDefault permite ao navegador restaurar o contexto depois.
    e.preventDefault();
    this.contextLost = true;
    this.onContextLost?.();
  };
  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    this.lastRenderNow = 0;
    // Força reaplicar tamanho/pixelRatio no próximo resize.
    this.lastW = 0;
    this.lastH = 0;
    this.onContextRestored?.();
  };

  // Cores pré-alocadas da atmosfera (zero alocação por frame).
  private readonly colDaySky = new THREE.Color();
  private readonly colSunsetSky = new THREE.Color(0xe89c78);
  private readonly colNightSky = new THREE.Color(0x1b2544);
  private readonly colSky = new THREE.Color();
  private readonly colSunDay = new THREE.Color(0xfff5e0);
  private readonly colSunSunset = new THREE.Color(0xffb37a);
  private readonly colSunNight = new THREE.Color(0x93b8ff);
  private readonly colHemiDay = new THREE.Color(0xfffaf0);
  private readonly colHemiNight = new THREE.Color(0x8fb4e8);
  private readonly colGroundDay = new THREE.Color(0x5c7c48);
  private readonly colGroundNight = new THREE.Color(0x24351f);

  constructor(canvas: HTMLCanvasElement) {
    this.canvasEl = canvas;
    this.isSmallScreen = typeof window !== 'undefined' && window.innerWidth < 900;
    if (this.isSmallScreen) this.qualityLevel = 'medium';
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      // Erro tratável: o App pode mostrar uma mensagem amigável em vez de
      // tela branca. Nada de GPU foi alocado até aqui.
      throw new WebGLUnavailableError(err);
    }
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
    this.renderer.setPixelRatio(this.qualityPixelRatio());
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8fd3f4);
    this.scene.fog = new THREE.Fog(0x8fd3f4, 38, 82);
    // Ambiente de reflexo procedural (gradiente céu/grama): vidro, água e
    // metais ganham brilho convincente sem HDR externo nem custo por frame.
    this.scene.environment = this.makeEnvironmentTexture();
    this.scene.environmentIntensity = 0.5;

    this.camera = new THREE.PerspectiveCamera(44, 1, 0.3, 150);

    this.hemiLight = new THREE.HemisphereLight(0xfffaf0, 0x5c7c48, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 1.5);
    this.sunLight.position.set(31, 32, 27);
    this.sunLight.castShadow = true;
    const shadowRes = this.qualityShadowRes();
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 90;
    this.sunLight.shadow.camera.left = -26;
    this.sunLight.shadow.camera.right = 26;
    this.sunLight.shadow.camera.top = 26;
    this.sunLight.shadow.camera.bottom = -26;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.02;
    this.sunLight.shadow.radius = 2.2;
    this.sunLight.target.position.set(9, 0, 9);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.scene.add(this.backdropGroup);
    this.scene.add(this.terrainGroup);
    this.scene.add(this.pathGroup);
    this.scene.add(this.treesGroup);
    this.scene.add(this.buildingsGroup);
    this.scene.add(this.actorsGroup);
    this.scene.add(this.fxGroup);
    this.scene.add(this.ghostGroup);

    this.initEnvironmentBackdrop();
    this.initNightLights();
    this.initRain();
    this.initSnow();
    this.initSkyDecor();

    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.56, 28),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide })
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.05;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    this.coverageRing = new THREE.Mesh(
      new THREE.RingGeometry(0.96, 1.0, 48),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
      })
    );
    this.coverageRing.rotation.x = -Math.PI / 2;
    this.coverageRing.position.y = 0.06;
    this.coverageRing.visible = false;
    this.scene.add(this.coverageRing);

    // Ghost persistente: um box + uma seta reutilizados, sem criar
    // materiais/geometrias por frame (dispose acontece no dispose()).
    this.ghostBox = new THREE.Mesh(
      SHARED_BOX,
      new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    this.ghostBox.renderOrder = 5;
    this.ghostBox.visible = false;
    this.ghostGroup.add(this.ghostBox);
    this.ghostArrow = new THREE.Mesh(
      SHARED_CONE,
      new THREE.MeshBasicMaterial({ color: 0xfacc15, depthWrite: false })
    );
    this.ghostArrow.renderOrder = 5;
    this.ghostArrow.visible = false;
    this.ghostGroup.add(this.ghostArrow);
    // Contorno nítido do ghost + grade de tiles do footprint.
    this.ghostEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(SHARED_BOX),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 })
    );
    this.ghostEdges.renderOrder = 6;
    this.ghostEdges.visible = false;
    this.ghostGroup.add(this.ghostEdges);
    for (let i = 0; i < 16; i++) {
      const tile = new THREE.Mesh(
        SHARED_BOX,
        new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.35, depthWrite: false })
      );
      tile.scale.set(0.92, 0.04, 0.92);
      tile.renderOrder = 4;
      tile.visible = false;
      this.ghostGroup.add(tile);
      this.ghostTiles.push(tile);
    }
    this.selectionOuter = new THREE.Mesh(
      new THREE.RingGeometry(0.58, 0.63, 36),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false,
      })
    );
    this.selectionOuter.rotation.x = -Math.PI / 2;
    this.selectionOuter.position.y = 0.055;
    this.selectionOuter.visible = false;
    this.scene.add(this.selectionOuter);
  }

  public getQualityLevel(): QualityLevel {
    return this.qualityLevel;
  }

  public getAverageFps(): number {
    return this.fpsEma;
  }

  private qualityPixelRatio(): number {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const cap = this.qualityLevel === 'high' ? 2.25 : this.qualityLevel === 'medium' ? 1.75 : 1.15;
    return Math.min(dpr, cap);
  }

  private qualityShadowRes(): number {
    if (this.qualityLevel === 'low') return 512;
    if (this.qualityLevel === 'medium') return 1024;
    return this.isSmallScreen ? 1024 : 2048;
  }

  private applyQuality(level: QualityLevel): void {
    if (level === this.qualityLevel) return;
    this.qualityLevel = level;
    const pr = this.qualityPixelRatio();
    this.lastDpr = pr;
    this.renderer.setPixelRatio(pr);
    if (this.lastW > 0 && this.lastH > 0) {
      this.renderer.setSize(this.lastW, this.lastH, false);
    }
    const res = this.qualityShadowRes();
    if (this.sunLight.shadow.mapSize.x !== res) {
      this.sunLight.shadow.mapSize.set(res, res);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    // Tiers também cortam enfeite: nuvens, estrelas e raio da sombra.
    this.sunLight.shadow.radius = level === 'high' ? 2.6 : level === 'medium' ? 1.8 : 1;
    this.cloudTierCount = level === 'high' ? 9 : level === 'medium' ? 6 : 3;
    if (this.starPoints) {
      this.starPoints.geometry.setDrawRange(0, level === 'high' ? 420 : level === 'medium' ? 260 : 120);
    }
    this.onQualityChange?.(level);
  }

  /**
   * Monitora o FPS médio (EMA) e ajusta pixelRatio/sombras com histerese:
   * desce rápido se <45fps, só sobe após >57fps sustentado por 6s, com
   * cooldown de 5s entre mudanças para não oscilar.
   */
  private updateAdaptiveQuality(dtRaw: number): void {
    if (!(dtRaw > 0.001) || dtRaw > 0.25) return; // pausa/aba oculta
    const fps = 1 / dtRaw;
    const alpha = 1 - Math.exp(-dtRaw / 1.5);
    this.fpsEma += (fps - this.fpsEma) * alpha;
    this.qualityElapsed += dtRaw;
    this.qualityEvalTimer += dtRaw;
    if (this.qualityCooldown > 0) this.qualityCooldown -= dtRaw;
    if (this.fpsEma > 57) this.qualityGoodTimer += dtRaw;
    else this.qualityGoodTimer = 0;
    // Aquecimento: compilação de shaders nos primeiros frames não conta.
    if (this.qualityElapsed < 2.5 || this.qualityEvalTimer < 2) return;
    this.qualityEvalTimer = 0;
    if (this.qualityCooldown > 0) return;
    if (this.fpsEma < 45 && this.qualityLevel !== 'low') {
      this.applyQuality(this.qualityLevel === 'high' ? 'medium' : 'low');
      this.qualityCooldown = 5;
      this.qualityGoodTimer = 0;
    } else if (
      this.qualityGoodTimer >= 6 &&
      this.qualityLevel !== 'high'
    ) {
      this.applyQuality(this.qualityLevel === 'low' ? 'medium' : 'high');
      this.qualityCooldown = 5;
      this.qualityGoodTimer = 0;
    }
  }

  /** Sombra proporcional: frustum segue o alvo e aperta conforme o zoom. */
  private updateShadowFrustum(cam: Camera3DState, focus?: BuildingInstance): void {
    const extent = focus
      ? 18
      : Math.round(Math.max(18, Math.min(34, 15 + cam.distance * 0.45)));
    // Alvo quantizado em grade de 2: evita "nadar" da sombra ao arrastar.
    const focusX = focus ? focus.x + focus.width * 0.5 : cam.targetX;
    const focusZ = focus ? focus.y + focus.height * 0.5 : cam.targetZ;
    const tx = Math.round(focusX / 2) * 2;
    const tz = Math.round(focusZ / 2) * 2;
    if (extent === this.shadowExtent && tx === this.shadowTargetX && tz === this.shadowTargetZ) {
      return;
    }
    this.shadowExtent = extent;
    this.shadowTargetX = tx;
    this.shadowTargetZ = tz;
    this.sunLight.target.position.set(tx, 0, tz);
    this.sunLight.position.set(tx + this.sunDir.x * 42, this.sunDir.y * 42, tz + this.sunDir.z * 42);
    const sc = this.sunLight.shadow.camera;
    sc.left = -extent;
    sc.right = extent;
    sc.top = extent;
    sc.bottom = -extent;
    sc.updateProjectionMatrix();
  }

  private initEnvironmentBackdrop(): void {
    // Rolling low-poly valley floor & hills around the park
    const valleyMat = makeMat(0x5da245, 0.95);
    const hillMatA = makeMat(0x4f913a, 0.95);
    const hillMatB = makeMat(0x448031, 0.95);
    const waterMat = getWaterLakeMaterial();
    addPart(this.backdropGroup, SHARED_BOX, valleyMat, 9, -0.62, 9, 140, 0.1, 140, false);

    // Scenic lake along the eastern/southern valley edge
    addPart(this.backdropGroup, SHARED_BOX, waterMat, 33, -0.52, 12, 18, 0.08, 34, false);
    addPart(this.backdropGroup, SHARED_BOX, waterMat, 12, -0.535, 34, 30, 0.08, 16, false);

    const hills: Array<[number, number, number, number]> = [
      [-18, -14, 16, 4.2],
      [-6, -20, 20, 5.5],
      [14, -22, 22, 6.2],
      [30, -16, 18, 4.8],
      [-22, 4, 18, 4.6],
      [-20, 22, 16, 3.8],
      [34, -2, 14, 3.4],
      [-12, 34, 18, 4.0],
    ];
    // Margens de areia dos lagos
    const sandMat = makeMat(0xe8d9ae, 0.95);
    addPart(this.backdropGroup, SHARED_BOX, sandMat, 23.6, -0.55, 12, 1.2, 0.07, 34, false);
    addPart(this.backdropGroup, SHARED_BOX, sandMat, 12, -0.56, 25.6, 30, 0.07, 1.2, false);

    hills.forEach(([hx, hz, rad, ht], idx) => {
      addPart(
        this.backdropGroup,
        SHARED_CONE,
        idx % 2 === 0 ? hillMatA : hillMatB,
        hx,
        -0.55 + ht * 0.5,
        hz,
        rad,
        ht,
        rad,
        false
      );
      // Capuz de neve nas montanhas mais altas
      if (ht > 5) {
        addPart(this.backdropGroup, SHARED_CONE, makeMat(0xf4f9ff, 0.85),
          hx, -0.55 + ht * 0.86, hz, rad * 0.3, ht * 0.3, rad * 0.3, false);
      }
    });

    // Floresta distante instanciada (1 draw call por parte): anel de
    // pinheiros ao redor do vale, fora da área jogável.
    const treeCount = 130;
    const trunkInst = new THREE.InstancedMesh(SHARED_CYL, makeMat(0x6b4429, 0.95), treeCount);
    const canopyInst = new THREE.InstancedMesh(SHARED_CONE, makeMat(0x2f7d33, 0.95), treeCount);
    const canopy2Inst = new THREE.InstancedMesh(SHARED_CONE, makeMat(0x3c9950, 0.95), treeCount);
    let placed = 0;
    for (let i = 0; placed < treeCount && i < treeCount * 4; i++) {
      const a = hash01(i, 21) * Math.PI * 2;
      const dist = 24 + hash01(i, 23) * 26;
      const tx = 9 + Math.cos(a) * dist;
      const tz = 9 + Math.sin(a) * dist;
      if (tx > 22 && tz > -6 && tz < 30) continue; // não plantar no lago
      const sc = 1.1 + hash01(i, 25) * 1.5;
      this.tmpMatrix.makeScale(0.22 * sc, 0.9 * sc, 0.22 * sc);
      this.tmpMatrix.setPosition(tx, -0.55 + 0.45 * sc, tz);
      trunkInst.setMatrixAt(placed, this.tmpMatrix);
      this.tmpMatrix.makeScale(1.5 * sc, 2.2 * sc, 1.5 * sc);
      this.tmpMatrix.setPosition(tx, -0.55 + (0.9 + 1.0) * sc, tz);
      canopyInst.setMatrixAt(placed, this.tmpMatrix);
      this.tmpMatrix.makeScale(1.0 * sc, 1.6 * sc, 1.0 * sc);
      this.tmpMatrix.setPosition(tx, -0.55 + (0.9 + 2.0) * sc, tz);
      canopy2Inst.setMatrixAt(placed, this.tmpMatrix);
      placed++;
    }
    trunkInst.count = canopyInst.count = canopy2Inst.count = placed;
    this.backdropGroup.add(trunkInst, canopyInst, canopy2Inst);

    // Pedras espalhadas pelo vale
    const rockInst = new THREE.InstancedMesh(SHARED_ROCK, makeMat(0xa8a29a, 0.95), 36);
    for (let i = 0; i < 36; i++) {
      const a = hash01(i, 31) * Math.PI * 2;
      const dist = 17 + hash01(i, 33) * 22;
      const sc = 0.5 + hash01(i, 35) * 1.3;
      this.tmpMatrix.makeRotationY(hash01(i, 37) * Math.PI);
      this.tmpMatrix.scale(this.tmpVec3.set(sc, sc * 0.7, sc));
      this.tmpMatrix.setPosition(9 + Math.cos(a) * dist, -0.5, 9 + Math.sin(a) * dist);
      rockInst.setMatrixAt(i, this.tmpMatrix);
    }
    this.backdropGroup.add(rockInst);
  }

  private initNightLights(): void {
    for (let i = 0; i < MAX_NIGHT_LIGHTS; i++) {
      const light = new THREE.PointLight(0xfde047, 0, 8.5, 1.8);
      light.position.set(0, 1.35, 0);
      // De dia ficam fora da cena de luzes: custo zero por fragmento.
      light.visible = false;
      this.fxGroup.add(light);
      this.nightLights.push(light);
    }
  }

  private initRain(): void {
    const count = 240;
    const positions = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const rx = (Math.random() - 0.5) * 34;
      const ry = Math.random() * 14 + 0.5;
      const rz = (Math.random() - 0.5) * 34;
      positions[i * 6 + 0] = rx;
      positions[i * 6 + 1] = ry;
      positions[i * 6 + 2] = rz;
      positions[i * 6 + 3] = rx - 0.12;
      positions[i * 6 + 4] = ry - 0.65;
      positions[i * 6 + 5] = rz;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.55,
    });
    this.rainLines = new THREE.LineSegments(geo, mat);
    this.rainLines.visible = false;
    this.fxGroup.add(this.rainLines);
  }

  private initSnow(): void {
    const count = 220;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3 + 0] = (Math.random() - 0.5) * 34;
      positions[i * 3 + 1] = Math.random() * 14 + 0.3;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 34;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.22,
      transparent: true,
      opacity: 0.88,
    });
    this.snowPoints = new THREE.Points(geo, mat);
    this.snowPoints.visible = false;
    this.fxGroup.add(this.snowPoints);
  }

  public triggerFireworks(cx = 9, cz = 9): void {
    const palette = [0xfacc15, 0xec4899, 0x38bdf8, 0x22c55e, 0xf97316];
    for (let b = 0; b < 3; b++) {
      const bx = cx + (Math.random() - 0.5) * 8;
      const by = 6.5 + Math.random() * 3.5;
      const bz = cz + (Math.random() - 0.5) * 8;
      const color = palette[b % palette.length];
      for (let i = 0; i < 12; i++) {
        // Pool com teto: reutiliza partículas mortas; no teto, ignora o
        // excedente em vez de alocar sem limite.
        let p = this.fireworkPool.find((f) => !f.active);
        if (!p) {
          if (this.fireworkPool.length >= MAX_FIREWORK_PARTICLES) return;
          const mesh = new THREE.Mesh(
            SHARED_SPHERE,
            new THREE.MeshBasicMaterial({ transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false })
          );
          mesh.visible = false;
          this.fxGroup.add(mesh);
          p = { mesh, vx: 0, vy: 0, vz: 0, age: 0, life: 1, active: false };
          this.fireworkPool.push(p);
        }
        const theta = (i / 12) * Math.PI * 2;
        const phi = (Math.random() - 0.3) * 1.4;
        const spd = 2.8 + Math.random() * 2.2;
        (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = 1;
        p.mesh.position.set(bx, by, bz);
        p.mesh.scale.setScalar(0.18);
        p.mesh.visible = true;
        p.vx = Math.cos(theta) * Math.cos(phi) * spd;
        p.vy = Math.sin(phi) * spd + 1.2;
        p.vz = Math.sin(theta) * Math.cos(phi) * spd;
        p.age = 0;
        p.life = 1.1 + Math.random() * 0.45;
        p.active = true;
      }
    }
  }

  private getBadgeSpriteMaterial(
    key: string,
    text: string,
    bgColor: string,
    textColor = '#FFFDF7'
  ): THREE.SpriteMaterial {
    const cacheKey = `${key}:${text}:${bgColor}:${textColor}`;
    const cached = this.badgeSpriteMats.get(cacheKey);
    if (cached) {
      // LRU: marca como recém-usado.
      this.badgeSpriteMats.delete(cacheKey);
      this.badgeSpriteMats.set(cacheKey, cached);
      return cached;
    }

    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = bgColor;
    g.strokeStyle = 'rgba(255, 253, 247, 0.92)';
    g.lineWidth = 4;
    const r = 20;
    const x = 10;
    const y = 10;
    const w = c.width - 20;
    const h = c.height - 20;
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y);
    g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r);
    g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r);
    g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
    g.fill();
    g.stroke();

    g.fillStyle = textColor;
    g.font = '800 28px "Plus Jakarta Sans", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, c.width / 2, c.height / 2 + 1);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.badgeSpriteMats.set(cacheKey, mat);
    // Cache limitado: textos livres (ex.: "Fila: N") não podem virar
    // textura permanente na GPU. Descarta os menos usados com dispose.
    while (this.badgeSpriteMats.size > MAX_BADGE_SPRITE_MATS) {
      const oldestKey = this.badgeSpriteMats.keys().next().value as string;
      const oldest = this.badgeSpriteMats.get(oldestKey)!;
      this.badgeSpriteMats.delete(oldestKey);
      oldest.map?.dispose();
      oldest.dispose();
    }
    return mat;
  }

  public resize(width: number, height: number): void {
    const dpr = this.qualityPixelRatio();
    if (width === this.lastW && height === this.lastH && dpr === this.lastDpr) return;
    this.lastW = width;
    this.lastH = height;
    this.lastDpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = Math.max(0.1, width / Math.max(1, height));
    this.camera.updateProjectionMatrix();
  }

  private applyCamera(cam: Camera3DState): void {
    const horiz = Math.cos(cam.pitch) * cam.distance;
    const vert = Math.sin(cam.pitch) * cam.distance;
    this.camera.position.set(
      cam.targetX + Math.sin(cam.yaw) * horiz,
      vert,
      cam.targetZ + Math.cos(cam.yaw) * horiz
    );
    this.camera.lookAt(cam.targetX, 0.35, cam.targetZ);
  }

  private applyRideCamera(b: BuildingInstance, timeSec: number): void {
    const cx = b.x + b.width * 0.5;
    const cz = b.y + b.height * 0.5;
    const phase = b.animPhase || timeSec;

    if (b.kind === 'roller_coaster' || b.kind === 'mega_looping') {
      const coasterCurve = this.buildingMeshes.get(b.id)?.coasterCurve ?? undefined;
      if (coasterCurve) {
        const t = ((phase * 0.14) % 1 + 1) % 1;
        const tNext = (t + 0.03) % 1;
        const pt = coasterCurve.getPointAt(t);
        const nextPt = coasterCurve.getPointAt(tNext);
        const rotY = -((b.rotation ?? 0) * Math.PI) / 2;
        const cos = Math.cos(rotY);
        const sin = Math.sin(rotY);
        // Mesma transformação de content.rotation.y = rotY no Three.js:
        // x' = x*cos + z*sin; z' = -x*sin + z*cos.
        const px = cx + pt.x * cos + pt.z * sin;
        const pz = cz - pt.x * sin + pt.z * cos;
        const nx = cx + nextPt.x * cos + nextPt.z * sin;
        const nz = cz - nextPt.x * sin + nextPt.z * cos;
        this.camera.position.set(px, pt.y + 0.35, pz);
        this.camera.lookAt(nx, nextPt.y + 0.25, nz);
        return;
      }
    }

    if (b.kind === 'ferris_wheel') {
      const ang = phase * 0.7;
      const r = 1.15;
      const cabinY = 1.65 + Math.sin(ang) * r;
      const cabinZ = cz + Math.cos(ang) * r;
      this.camera.position.set(cx + 0.35, cabinY, cabinZ);
      this.camera.lookAt(cx - 2.5, Math.max(0.5, cabinY - 0.6), cz + 2.5);
      return;
    }

    if (b.kind === 'drop_tower' || b.kind === 'panoramic_tower') {
      const h =
        b.kind === 'drop_tower'
          ? 0.5 + Math.pow(Math.abs(Math.sin(phase * 0.9)), 0.5) * 3.1
          : 0.65 + (0.5 + 0.5 * Math.sin(phase * 0.45)) * 2.45;
      const ang = phase * 0.5;
      this.camera.position.set(cx + Math.cos(ang) * 0.55, h, cz + Math.sin(ang) * 0.55);
      this.camera.lookAt(cx + Math.cos(ang) * 6, Math.max(0.3, h - 0.8), cz + Math.sin(ang) * 6);
      return;
    }

    if (b.kind === 'viking_ship') {
      const swing = Math.sin(phase * 1.6) * 0.65;
      const r = 1.35;
      const px = cx + Math.sin(swing) * r;
      const py = 1.65 - Math.cos(swing) * r;
      this.camera.position.set(px, py + 0.2, cz);
      this.camera.lookAt(cx + Math.sin(swing + 0.3) * 3.5, py + 0.4, cz);
      return;
    }

    // Orbit close-up for carousel, teacups, wave_swinger, kamikaze, etc.
    const orbitAng = timeSec * 0.55;
    const rad = Math.max(b.width, b.height) * 0.85 + 1.1;
    this.camera.position.set(cx + Math.cos(orbitAng) * rad, 1.55, cz + Math.sin(orbitAng) * rad);
    this.camera.lookAt(cx, 0.75, cz);
  }

  private makeEnvironmentTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#7ec8f7');
    grad.addColorStop(0.45, '#dff3ff');
    grad.addColorStop(0.55, '#b7e3a8');
    grad.addColorStop(1, '#4f7d3a');
    g.fillStyle = grad; g.fillRect(0, 0, 256, 128);
    const sun = g.createRadialGradient(190, 34, 2, 190, 34, 34);
    sun.addColorStop(0, 'rgba(255,250,220,1)');
    sun.addColorStop(1, 'rgba(255,250,220,0)');
    g.fillStyle = sun; g.fillRect(140, 0, 110, 80);
    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private initSkyDecor(): void {
    // Domo de céu em gradiente (shader barato, 1 draw call): topo saturado,
    // horizonte claro e base de neblina do vale, tudo guiado pelo ciclo.
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x3d9be9) },
        horizonColor: { value: new THREE.Color(0xbfe6fa) },
        bottomColor: { value: new THREE.Color(0x9fd08a) },
      },
      vertexShader: `varying vec3 vWorld; void main(){ vWorld=(modelMatrix*vec4(position,1.0)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 bottomColor; varying vec3 vWorld;
        void main(){ float h=normalize(vWorld-vec3(9.0,0.0,9.0)).y;
          vec3 col = h>0.0 ? mix(horizonColor, topColor, pow(min(h*1.6,1.0),0.72))
                           : mix(horizonColor, bottomColor, min(-h*2.4,1.0));
          gl_FragColor=vec4(col,1.0); }`,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(72, 28, 14), skyMat);
    this.skyDome.position.set(9, 0, 9);
    this.skyDome.renderOrder = -10;
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);

    // Discos de sol e lua com halo aditivo, posicionados pelo ciclo.
    const makeDisc = (color: number, glow: string, r: number): THREE.Group => {
      const grp = new THREE.Group();
      const disc = new THREE.Mesh(
        new THREE.SphereGeometry(r, 20, 14),
        new THREE.MeshBasicMaterial({ color, fog: false })
      );
      grp.add(disc);
      const halo = new THREE.Sprite(getGlowSpriteMaterial(glow));
      halo.scale.set(r * 7, r * 7, 1);
      grp.add(halo);
      grp.renderOrder = -9;
      this.scene.add(grp);
      return grp;
    };
    this.sunDisc = makeDisc(0xfff3b0, '#FFE27A', 2.1);
    this.moonDisc = makeDisc(0xe8eefc, '#B9CCF5', 1.45);

    // Estrelas em cúpula (só à noite, twinkle suave no updateAtmosphere).
    const starCount = 420;
    const pos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const az = hash01(i, 3) * Math.PI * 2;
      const el = 0.12 + hash01(i, 5) * 1.25;
      const dist = 64;
      pos[i * 3 + 0] = 9 + Math.cos(az) * Math.cos(el) * dist;
      pos[i * 3 + 1] = Math.sin(el) * dist;
      pos[i * 3 + 2] = 9 + Math.sin(az) * Math.cos(el) * dist;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfffbeb, size: 1.7, sizeAttenuation: false, transparent: true, opacity: 0, fog: false,
      depthWrite: false,
    });
    this.starPoints = new THREE.Points(geo, mat);
    this.starPoints.frustumCulled = false;
    this.fxGroup.add(this.starPoints);

    // Nuvens macias em sprites (blobs com alpha radial): baratas, sem
    // geometria dura, tingidas pelo horário/clima no updateAtmosphere.
    const cloudTexC = document.createElement('canvas');
    cloudTexC.width = 128; cloudTexC.height = 64;
    const cg = cloudTexC.getContext('2d')!;
    for (const [bx, by, br] of [[38, 40, 24], [64, 32, 30], [90, 40, 24], [52, 44, 20], [78, 44, 20]] as const) {
      const grad = cg.createRadialGradient(bx, by, 2, bx, by, br);
      grad.addColorStop(0, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.65, 'rgba(255,255,255,0.55)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      cg.fillStyle = grad;
      cg.beginPath(); cg.arc(bx, by, br, 0, Math.PI * 2); cg.fill();
    }
    const cloudTex = new THREE.CanvasTexture(cloudTexC);
    cloudTex.colorSpace = THREE.SRGBColorSpace;
    for (let i = 0; i < 9; i++) {
      const c = new THREE.Group();
      const n = 2 + (i % 2);
      for (let j = 0; j < n; j++) {
        const spr = new THREE.Sprite(new THREE.SpriteMaterial({
          map: cloudTex, transparent: true, opacity: 0.85, depthWrite: false, fog: false,
        }));
        const sc = 7 + hash01(i, j) * 6;
        spr.scale.set(sc, sc * 0.42, 1);
        spr.position.set(j * 3.4 - n * 1.6, hash01(j, i) * 0.9, hash01(i, j + 4) * 2);
        c.add(spr);
      }
      c.position.set(-16 + i * 7, 15 + (i % 3) * 2.2, -14 + ((i * 9) % 30));
      this.cloudsGroup.add(c);
    }
    this.fxGroup.add(this.cloudsGroup);
  }

  private updateAtmosphere(sim: ParkSimulation, timeSec = 0): boolean {
    const frac = sim.getDayFraction();
    const isRain = sim.weather === 'rainy';
    const isSnow = sim.weather === 'snowy';
    this.colDaySky.setHex(isRain ? 0x7b96ad : isSnow ? 0xcbe3f5 : 0x8fd3f4);
    const sky = this.colSky.copy(this.colDaySky);

    let sunIntensity = isRain ? 0.92 : isSnow ? 1.25 : 1.5;
    let hemiIntensity = isRain ? 0.8 : isSnow ? 1.05 : 0.95;
    let nightFactor = 0;
    let sunsetFactor = 0;

    // Transições com smoothstep: céu/névoa/luzes deslizam sem degraus.
    if (frac >= 0.8) {
      sky.copy(this.colNightSky);
      sunIntensity = 0.55;
      hemiIntensity = 0.5;
      nightFactor = 1;
    } else if (frac >= 0.7) {
      const t = smoothstep01((frac - 0.7) / 0.1);
      sky.copy(this.colSunsetSky).lerp(this.colNightSky, t);
      sunIntensity = 1.15 - t * 0.6;
      hemiIntensity = 0.78 - t * 0.28;
      nightFactor = t;
      sunsetFactor = 1 - t;
    } else if (frac >= 0.58) {
      const t = smoothstep01((frac - 0.58) / 0.12);
      sky.lerp(this.colSunsetSky, t);
      sunIntensity = (isRain ? 0.92 : 1.5) - t * 0.35;
      hemiIntensity = 0.95 - t * 0.17;
      sunsetFactor = t;
    }
    this.nightFactor = nightFactor;

    (this.scene.background as THREE.Color).copy(sky);
    // Domo: topo mais saturado/escuro que o horizonte; base = neblina do vale.
    if (this.skyDome) {
      const u = this.skyDome.material.uniforms;
      this.colSkyTop.copy(sky).lerp(this.colTmpA.setHex(isRain ? 0x5d7d99 : 0x2f8fe0), 0.55 * (1 - nightFactor));
      this.colSkyTop.lerp(this.colTmpA.setHex(0x0d1738), nightFactor * 0.85);
      this.colSkyHorizon.copy(sky).lerp(this.colTmpA.setHex(0xffffff), 0.32 * (1 - nightFactor));
      (u.topColor.value as THREE.Color).copy(this.colSkyTop);
      (u.horizonColor.value as THREE.Color).copy(this.colSkyHorizon);
      (u.bottomColor.value as THREE.Color).copy(this.colGroundDay).lerp(this.colGroundNight, nightFactor);
    }
    this.scene.environmentIntensity = 0.5 - nightFactor * 0.34 - (isRain ? 0.12 : 0);
    // Sol descreve arco leste->oeste; lua assume à noite. A luz direcional
    // segue a mesma direção (sombras coerentes com o disco visível).
    const sunAng = Math.PI * Math.min(1, frac / 0.8);
    const sunEl = Math.sin(sunAng);
    this.sunDir.set(Math.cos(sunAng) * 0.85, Math.max(0.14, sunEl), 0.45).normalize();
    this.sunDisc.position.set(9 + this.sunDir.x * 62, this.sunDir.y * 62, 9 + this.sunDir.z * 62);
    this.sunDisc.visible = frac < 0.82 && !isRain;
    const moonAng = Math.PI * Math.max(0, Math.min(1, (frac - 0.72) / 0.28));
    this.moonDisc.position.set(
      9 - Math.cos(moonAng) * 52, 14 + Math.sin(moonAng) * 42, 9 - 26
    );
    this.moonDisc.visible = nightFactor > 0.25;
    if (nightFactor > 0.6) {
      // Luar: direção fixa suave, sombras longas e frias.
      this.sunDir.set(-0.45, 0.75, -0.4).normalize();
    }
    // Posição da luz segue o sol/lua a cada frame (frustum só muda no zoom).
    if (!Number.isNaN(this.shadowTargetX)) {
      this.sunLight.position.set(
        this.shadowTargetX + this.sunDir.x * 42,
        this.sunDir.y * 42,
        this.shadowTargetZ + this.sunDir.z * 42
      );
    }
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(sky);
      // Névoa acompanha clima e noite (mais perto = mais atmosfera).
      const nearDay = isRain ? 30 : isSnow ? 32 : 38;
      const farDay = isRain ? 62 : isSnow ? 70 : 82;
      this.scene.fog.near = nearDay + (24 - nearDay) * nightFactor;
      this.scene.fog.far = farDay + (54 - farDay) * nightFactor;
    }
    this.sunLight.intensity = sunIntensity;
    this.sunLight.color
      .copy(this.colSunDay)
      .lerp(this.colSunSunset, sunsetFactor)
      .lerp(this.colSunNight, nightFactor);
    this.hemiLight.intensity = hemiIntensity;
    this.hemiLight.color.copy(this.colHemiDay).lerp(this.colHemiNight, nightFactor);
    this.hemiLight.groundColor.copy(this.colGroundDay).lerp(this.colGroundNight, nightFactor);
    // ACES com exposição coerente: dia um pouco mais aberto, noite contida.
    this.renderer.toneMappingExposure = 1.12 - nightFactor * 0.1 - (isRain ? 0.04 : 0);

    if (this.starPoints) {
      (this.starPoints.material as THREE.PointsMaterial).opacity =
        nightFactor * (0.78 + 0.18 * Math.sin(timeSec * 1.7));
      this.starPoints.visible = nightFactor > 0.05;
    }
    for (let i = 0; i < this.cloudsGroup.children.length; i++) {
      const c = this.cloudsGroup.children[i];
      c.position.x = ((-24 + i * 7 + timeSec * (isRain ? 0.9 : 0.35)) % 58) - 20;
      c.visible = nightFactor < 0.85 && i < this.cloudTierCount;
      // Tingimento por horário/clima sem alocar: reusa colTmpB.
      this.colTmpB.setHex(isRain ? 0x8fa3b5 : 0xffffff)
        .lerp(this.colTmpA.setHex(0xffc9a3), sunsetFactor * 0.65)
        .lerp(this.colTmpA.setHex(0x35406b), nightFactor * 0.8);
      for (const spr of c.children) {
        const m = (spr as THREE.Sprite).material as THREE.SpriteMaterial;
        m.color.copy(this.colTmpB);
        m.opacity = (isRain ? 0.92 : 0.82) * (1 - nightFactor * 0.45);
      }
    }
    if (waterLakeMat?.map) {
      waterLakeMat.map.offset.x = (timeSec * 0.04) % 1;
      waterLakeMat.map.offset.y = (timeSec * 0.025) % 1;
      waterLakeMat.emissiveIntensity = 0.14 + 0.08 * Math.sin(timeSec * 1.3) + nightFactor * 0.12;
    }
    if (waterSurfaceMat) {
      waterSurfaceMat.emissiveIntensity = 0.2 + 0.1 * Math.sin(timeSec * 1.8) + nightFactor * 0.15;
    }
    return nightFactor >= 0.65;
  }

  private createPlotLabelSprite(text: string, bgColor: string): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 80;
    const g = c.getContext('2d')!;
    g.fillStyle = bgColor;
    g.strokeStyle = 'rgba(255, 253, 247, 0.9)';
    g.lineWidth = 4;
    const r = 24;
    const x = 12;
    const y = 12;
    const w = c.width - 24;
    const h = c.height - 24;
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y);
    g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r);
    g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r);
    g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
    g.fill();
    g.stroke();

    g.fillStyle = '#FFFDF7';
    g.font = '700 26px "Plus Jakarta Sans", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, c.width / 2, c.height / 2 + 1);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(3.2, 0.8, 1);
    return sprite;
  }

  private getNeedSpriteMaterial(need: Visitor['urgentNeed']): THREE.SpriteMaterial | null {
    if (need === 'none' || need === 'happy') return null;
    const cached = this.needSpriteMats.get(need);
    if (cached) return cached;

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

    const icon =
      need === 'hunger'
        ? '🍔'
        : need === 'thirst'
          ? '💧'
          : need === 'bladder'
            ? '🚻'
            : need === 'queue'
              ? '⏳'
              : need === 'angry'
                ? '😠'
                : '🎢';

    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#FFFDF7';
    g.strokeStyle = ringColor;
    g.lineWidth = 5;
    g.beginPath();
    g.arc(32, 32, 26, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.font = '30px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(icon, 32, 34);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true });
    this.needSpriteMats.set(need, mat);
    return mat;
  }

  private syncTerrain(sim: ParkSimulation): void {
    const plots = getVisiblePlots(sim.unlockedPlots);
    const selectedPlotId = sim.selection?.type === 'plot' ? sim.selection.id : '';
    // Hash numérico por conteúdo (sem montar string por frame).
    let hash = sim.parkLevel * 31 + plots.length;
    for (const p of plots) {
      for (let i = 0; i < p.id.length; i++) hash = (hash * 31 + p.id.charCodeAt(i)) | 0;
      hash = (hash * 31 + (sim.unlockedPlots.has(p.id) ? 1 : 0)) | 0;
    }
    if (hash === this.lastPlotHash && selectedPlotId === this.lastPlotSelectedId) return;
    this.lastPlotHash = hash;
    this.lastPlotSelectedId = selectedPlotId;

    this.clearGroup(this.terrainGroup);

    const unlockedMat = getGrassPlotMaterial();
    const lockedMat = makeMat(0x4f7841, 0.95);
    const skirtMat = makeMat(0x8b6a49, 0.95);
    const borderMat = makeMat(0xf59e0b, 0.55);

    for (const p of plots) {
      const unlocked = sim.unlockedPlots.has(p.id);
      const plotCenterX = p.x + p.width * 0.5;
      const plotCenterZ = p.y + p.height * 0.5;

      addPart(
        this.terrainGroup,
        SHARED_BOX,
        skirtMat,
        plotCenterX,
        -0.3,
        plotCenterZ,
        p.width,
        0.56,
        p.height,
        false
      );

      if (unlocked) {
        const plotTop = addPart(
          this.terrainGroup,
          SHARED_BOX,
          unlockedMat,
          plotCenterX,
          -0.01,
          plotCenterZ,
          p.width,
          0.04,
          p.height,
          false
        );
        plotTop.receiveShadow = true;
      } else {
        addPart(
          this.terrainGroup,
          SHARED_BOX,
          lockedMat,
          plotCenterX,
          -0.01,
          plotCenterZ,
          p.width - 0.08,
          0.04,
          p.height - 0.08,
          false
        );
        addPart(this.terrainGroup, SHARED_BOX, borderMat, plotCenterX, 0.02, p.y + 0.08, p.width - 0.2, 0.03, 0.08, false);
        addPart(this.terrainGroup, SHARED_BOX, borderMat, plotCenterX, 0.02, p.y + p.height - 0.08, p.width - 0.2, 0.03, 0.08, false);
        addPart(this.terrainGroup, SHARED_BOX, borderMat, p.x + 0.08, 0.02, plotCenterZ, 0.08, 0.03, p.height - 0.2, false);
        addPart(this.terrainGroup, SHARED_BOX, borderMat, p.x + p.width - 0.08, 0.02, plotCenterZ, 0.08, 0.03, p.height - 0.2, false);

        const isSelected = selectedPlotId === p.id;
        const adjacent = sim.isPlotAdjacentToUnlocked(p.id);
        if (adjacent || isSelected) {
          const levelLocked = Boolean(p.minLevel && sim.parkLevel < p.minLevel);
          const costStr = p.cost.toLocaleString('pt-BR');
          const label = isSelected
            ? `${p.name} · R$ ${costStr}`
            : levelLocked
              ? `Nv.${p.minLevel} · R$ ${costStr}`
              : `R$ ${costStr}`;
          const sprite = this.createPlotLabelSprite(
            label,
            isSelected ? 'rgba(217, 119, 6, 0.92)' : 'rgba(43, 42, 39, 0.72)'
          );
          sprite.position.set(plotCenterX, 0.65, plotCenterZ);
          this.terrainGroup.add(sprite);
        }
      }
    }
  }

  private syncPaths(sim: ParkSimulation): void {
    // Assinatura por conteúdo, não só contagem: carregar outro save com o
    // mesmo número de caminhos (ou repintar um estilo) precisa redesenhar.
    let hash = sim.paths.size;
    sim.paths.forEach((k) => {
      const style = sim.pathStyles.get(k) ?? 'stone';
      for (let i = 0; i < k.length; i++) hash = (hash * 31 + k.charCodeAt(i)) | 0;
      hash = (hash * 31 + style.charCodeAt(0)) | 0;
    });
    if (hash === this.lastPathHash && sim.paths.size === this.lastPathSize) return;
    this.lastPathHash = hash;
    this.lastPathSize = sim.paths.size;

    this.clearGroup(this.pathGroup);

    const bridgeDeckMat = makeMat(0xc7925b, 0.78);
    const bridgePillarMat = makeMat(0x78350f, 0.85);
    const bridgeRailMat = makeMat(0xd97706, 0.7);

    const grouped: Record<'stone' | 'brick' | 'wood', Array<[number, number]>> = {
      stone: [],
      brick: [],
      wood: [],
    };

    sim.paths.forEach((k) => {
      const [x, y] = k.split(',').map(Number);
      const st = sim.pathStyles.get(k) ?? 'stone';
      if (st === 'bridge') {
        // Elevated walkway deck + support pillars + railings
        addPart(this.pathGroup, SHARED_BOX, bridgeDeckMat, x + 0.5, 0.55, y + 0.5, 0.98, 0.08, 0.98);
        addPart(this.pathGroup, SHARED_CYL, bridgePillarMat, x + 0.14, 0.27, y + 0.14, 0.1, 0.54, 0.1);
        addPart(this.pathGroup, SHARED_CYL, bridgePillarMat, x + 0.86, 0.27, y + 0.14, 0.1, 0.54, 0.1);
        addPart(this.pathGroup, SHARED_CYL, bridgePillarMat, x + 0.14, 0.27, y + 0.86, 0.1, 0.54, 0.1);
        addPart(this.pathGroup, SHARED_CYL, bridgePillarMat, x + 0.86, 0.27, y + 0.86, 0.1, 0.54, 0.1);
        if (sim.pathStyles.get(`${x},${y - 1}`) !== 'bridge') {
          addPart(this.pathGroup, SHARED_BOX, bridgeRailMat, x + 0.5, 0.7, y + 0.06, 0.96, 0.22, 0.06, false);
        }
        if (sim.pathStyles.get(`${x},${y + 1}`) !== 'bridge') {
          addPart(this.pathGroup, SHARED_BOX, bridgeRailMat, x + 0.5, 0.7, y + 0.94, 0.96, 0.22, 0.06, false);
        }
        if (sim.pathStyles.get(`${x - 1},${y}`) !== 'bridge') {
          addPart(this.pathGroup, SHARED_BOX, bridgeRailMat, x + 0.06, 0.7, y + 0.5, 0.06, 0.22, 0.96, false);
        }
        if (sim.pathStyles.get(`${x + 1},${y}`) !== 'bridge') {
          addPart(this.pathGroup, SHARED_BOX, bridgeRailMat, x + 0.94, 0.7, y + 0.5, 0.06, 0.22, 0.96, false);
        }
      } else {
        grouped[st].push([x, y]);
      }
    });

    (['stone', 'brick', 'wood'] as const).forEach((style) => {
      const coords = grouped[style];
      if (coords.length === 0) return;
      const inst = new THREE.InstancedMesh(SHARED_BOX, getPathMaterial(style), coords.length);
      inst.receiveShadow = true;
      for (let i = 0; i < coords.length; i++) {
        const [tx, ty] = coords[i];
        this.tmpMatrix.makeScale(0.96, 0.05, 0.96);
        this.tmpMatrix.setPosition(tx + 0.5, 0.02, ty + 0.5);
        inst.setMatrixAt(i, this.tmpMatrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.pathGroup.add(inst);
    });
  }

  private syncTrees(sim: ParkSimulation): void {
    let hash = sim.trees.length;
    for (const t of sim.trees) {
      hash = (hash * 31 + Math.round(t.x * 10) * 7 + Math.round(t.y * 10) * 13 + t.variant) | 0;
    }
    if (hash === this.lastTreeHash && sim.trees.length === this.lastTreeSize) return;
    this.lastTreeHash = hash;
    this.lastTreeSize = sim.trees.length;

    this.clearGroup(this.treesGroup);

    const trunkMat = makeMat(0x7c4d2b);
    for (const t of sim.trees) {
      // Variação determinística por posição: cor/escala/rotação estáveis
      // entre rebuilds, sem duas árvores vizinhas idênticas.
      const seedA = hash01(Math.round(t.x * 10), Math.round(t.y * 10), t.variant);
      const seedB = hash01(Math.round(t.y * 10), Math.round(t.x * 10), t.variant + 11);
      const s = t.scale * (0.9 + seedA * 0.2);
      const leafStep = Math.floor(seedB * 5) - 2;
      const leafMatA = makeMat(shadeColor(0x2ea043, leafStep));
      const leafMatB = makeMat(shadeColor(0x22863a, leafStep));
      const rotY = seedA * Math.PI;
      addPart(this.treesGroup, SHARED_CYL, trunkMat, t.x + 0.5, 0.22 * s, t.y + 0.5, 0.14 * s, 0.45 * s, 0.14 * s, false);
      const coneA = addPart(this.treesGroup, SHARED_CONE, leafMatA, t.x + 0.5, 0.62 * s, t.y + 0.5, 0.56 * s, 0.62 * s, 0.56 * s);
      coneA.rotation.y = rotY;
      const coneB = addPart(this.treesGroup, SHARED_CONE, leafMatB, t.x + 0.5, 0.92 * s, t.y + 0.5, 0.38 * s, 0.45 * s, 0.38 * s);
      coneB.rotation.y = rotY + 0.4;
    }
  }

  /** Coleta referências animáveis uma única vez, na construção do mesh. */
  private collectBuildingRefs(group: THREE.Group, b: BuildingInstance): BuildingEntry {
    const entry: BuildingEntry = {
      group,
      kind: b.kind,
      level: b.level,
      fineParts: [],
      animParts: [],
      width: b.width,
      height: b.height,
      rotation: b.rotation,
      spin: null,
      wheel: null,
      cabs: [],
      swing: null,
      gondola: null,
      cars: [],
      coasterCurve: null,
      statusBadge: null,
      statusBadgeSig: '',
      queueBadge: null,
      queueBadgeCount: -1,
    };
    const content = group.children[0];
    if (content) {
      entry.coasterCurve =
        (content.userData.coasterCurve as THREE.CatmullRomCurve3 | undefined) ?? null;
      content.traverse((obj) => {
        if (obj.name === 'spin') entry.spin = obj;
        else if (obj.name === 'wheel') entry.wheel = obj;
        else if (obj.name === 'swing') entry.swing = obj;
        else if (obj.name === 'gondola') entry.gondola = obj;
        else if (obj.name.startsWith('cab_')) entry.cabs.push(obj);
        else if (obj.name.startsWith('coasterCar_')) entry.cars.push(obj);
        if (obj.userData.fineDetail) entry.fineParts.push(obj);
        if (obj.name.startsWith('anim_')) entry.animParts.push(obj);
      });
      entry.cars.sort((a, b) => a.name.localeCompare(b.name));
      entry.cabs.sort((a, b) => a.name.localeCompare(b.name));
    }
    return entry;
  }

  private syncBuildings(sim: ParkSimulation, isNight: boolean, timeSec = 0): void {
    const activeIds = this.activeBuildingIds;
    activeIds.clear();
    const rebuildAllNight = isNight !== this.wasNight;
    this.wasNight = isNight;

    for (const b of sim.buildings) {
      activeIds.add(b.id);
      // Mover (x/y) ou quebrar não reconstrói; subir de nível reconstrói
      // para mostrar o acabamento do nível (luzes/dourado).
      let entry = this.buildingMeshes.get(b.id);

      if (
        !entry ||
        entry.kind !== b.kind ||
        entry.width !== b.width ||
        entry.height !== b.height ||
        entry.rotation !== b.rotation ||
        entry.level !== b.level ||
        rebuildAllNight
      ) {
        if (entry) {
          this.buildingsGroup.remove(entry.group);
          this.disposeObject3D(entry.group);
        }
        const grp = buildBuildingMesh3D(b, isNight);
        this.buildingsGroup.add(grp);
        entry = this.collectBuildingRefs(grp, b);
        this.buildingMeshes.set(b.id, entry);
      }

      const grp = entry.group;
      grp.position.set(b.x, 0, b.y);
      const buildAge = sim.simTime - b.builtAt;
      if (buildAge >= 0 && buildAge < 0.35) {
        const pop = Math.max(0.25, easeOutBack(buildAge / 0.35));
        grp.scale.set(1, pop, 1);
      } else if (grp.scale.y !== 1) {
        grp.scale.set(1, 1, 1);
      }

      if (entry.spin) entry.spin.rotation.y = b.animPhase;
      if (entry.coasterCurve && entry.cars.length > 0) {
        const curve = entry.coasterCurve;
        const baseT = ((b.animPhase * 0.18) % 1 + 1) % 1;
        for (let i = 0; i < entry.cars.length; i++) {
          const car = entry.cars[i];
          const t = (baseT - i * 0.055 + 1) % 1;
          const pos = curve.getPointAt(t);
          const ahead = curve.getPointAt((t + 0.015) % 1);
          car.position.copy(pos);
          // lookAt em espaço mundial: o carro é filho de `content`
          // (centro do prédio, rotacionado). Compensa centro + rotação
          // para a frente do carro acompanhar a curva mesmo girado.
          const rotY = -((b.rotation ?? 0) * Math.PI) / 2;
          const cos = Math.cos(rotY);
          const sin = Math.sin(rotY);
          car.lookAt(
            b.x + b.width * 0.5 + ahead.x * cos + ahead.z * sin,
            ahead.y,
            b.y + b.height * 0.5 - ahead.x * sin + ahead.z * cos
          );
        }
      }
      if (entry.wheel) {
        entry.wheel.rotation.z = b.animPhase;
        // Keep Ferris Wheel gondolas upright
        for (const cab of entry.cabs) cab.rotation.z = -b.animPhase;
      }
      if (entry.swing) entry.swing.rotation.x = Math.sin(b.animPhase) * 0.72;
      if (entry.gondola) {
        const t = (Math.sin(b.animPhase) + 1) * 0.5;
        entry.gondola.position.y = b.kind === 'haunted_house' ? 1.7 + t * 0.28 : 0.45 + t * 2.7;
      }

      // LOD simples: detalhe fino some no tier baixo (sem rebuild)
      const showFine = this.qualityLevel !== 'low';
      for (const part of entry.fineParts) {
        if (part.visible !== showFine) part.visible = showFine;
      }
      // Animações de modelagem: bob/gira/pulsa/cai/orbita/balança
      for (const part of entry.animParts) {
        const mode = part.userData.animMode as string;
        const amp = part.userData.animAmp as number;
        const speed = part.userData.animSpeed as number;
        const phase = part.userData.animPhase as number;
        const t = timeSec * speed + phase;
        if (mode === 'bob') {
          part.position.y = (part.userData.baseY as number) + Math.sin(t) * amp;
        } else if (mode === 'spinY') {
          part.rotation.y = t * amp;
        } else if (mode === 'spinZ') {
          part.rotation.z = t * amp;
        } else if (mode === 'pulse') {
          const s = Math.max(0.2, 1 + Math.sin(t) * amp);
          part.scale.set(
            (part.userData.baseScaleX as number) * s,
            (part.userData.baseScaleY as number) * s,
            (part.userData.baseScaleZ as number) * s
          );
        } else if (mode === 'fall') {
          const cycle = ((timeSec * speed + phase) % 1 + 1) % 1;
          part.position.y = (part.userData.baseY as number) - cycle * amp;
          part.position.x = (part.userData.baseX as number) + Math.sin(t * 3) * 0.06;
          part.rotation.y = t * 2;
          part.rotation.x = t * 1.4;
        } else if (mode === 'orbit') {
          const r = part.userData.orbitRadius as number;
          const a = t + phase;
          part.position.x = Math.cos(a) * r;
          part.position.z = Math.sin(a) * r;
          part.rotation.y = -a + (speed < 0 ? Math.PI : 0);
        } else if (mode === 'sway') {
          part.rotation.z = (part.userData.baseRotZ as number) + Math.sin(t) * amp;
        }
      }

      // Status badge & level stars sprite (material só troca se mudar)
      let badgeKey = '';
      let badgeText = '';
      let badgeBg = '';
      let badgeColor = '#FFFDF7';
      if (b.broken) {
        badgeKey = 'broken';
        badgeText = 'Quebrou!';
        badgeBg = '#DC2626';
      } else if (!b.connected && b.kind !== 'entrance') {
        badgeKey = 'disc';
        badgeText = 'Conecte caminho';
        badgeBg = '#D97706';
      } else if (b.kind !== 'entrance' && isShopKind(b.kind) && b.stock <= 0) {
        badgeKey = 'stock';
        badgeText = 'Sem estoque';
        badgeBg = '#EA580C';
      } else if (b.kind !== 'entrance' && b.level >= 2) {
        badgeKey = `lvl_${b.level}`;
        badgeText = b.level === 3 ? '★★★' : '★★';
        badgeBg = 'rgba(43, 42, 39, 0.85)';
        badgeColor = '#FACC15';
      }

      if (badgeText) {
        if (!entry.statusBadge) {
          entry.statusBadge = new THREE.Sprite();
          entry.statusBadge.renderOrder = 10;
          grp.add(entry.statusBadge);
        }
        const badgeY = isShopKind(b.kind) ? 1.5 : 2.35;
        entry.statusBadge.position.set(b.width * 0.5, badgeY, b.height * 0.5);
        entry.statusBadge.scale.set(badgeColor === '#FACC15' ? 1.55 : 1.95, 0.45, 1);
        if (entry.statusBadgeSig !== badgeKey) {
          entry.statusBadgeSig = badgeKey;
          entry.statusBadge.material = this.getBadgeSpriteMaterial(
            badgeKey,
            badgeText,
            badgeBg,
            badgeColor
          );
        }
        entry.statusBadge.visible = true;
      } else if (entry.statusBadge) {
        entry.statusBadge.visible = false;
        entry.statusBadgeSig = '';
      }

      // Queue counter badge for rides with waiting guests
      if (isRideKind(b.kind) && b.queue.length > 0 && !b.broken && b.connected) {
        if (!entry.queueBadge) {
          entry.queueBadge = new THREE.Sprite();
          entry.queueBadge.renderOrder = 9;
          grp.add(entry.queueBadge);
        }
        entry.queueBadge.position.set(b.width * 0.5, 1.55, b.height * 0.5);
        entry.queueBadge.scale.set(1.45, 0.38, 1);
        if (entry.queueBadgeCount !== b.queue.length) {
          entry.queueBadgeCount = b.queue.length;
          entry.queueBadge.material = this.getBadgeSpriteMaterial(
            `queue_${b.queue.length}`,
            `Fila: ${b.queue.length}`,
            'rgba(43, 42, 39, 0.85)',
            '#FEF3C7'
          );
        }
        entry.queueBadge.visible = true;
      } else if (entry.queueBadge) {
        entry.queueBadge.visible = false;
        entry.queueBadgeCount = -1;
      }
    }

    this.buildingMeshes.forEach((entry, id) => {
      if (!activeIds.has(id)) {
        this.buildingsGroup.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.buildingMeshes.delete(id);
      }
    });

    if (sim.selection?.type === 'building') {
      const sel = sim.buildings.find((b) => b.id === sim.selection?.id);
      if (sel) {
        const rad = Math.max(sel.width, sel.height) * 0.62;
        this.selectionRing.visible = true;
        this.selectionRing.position.set(sel.x + sel.width * 0.5, 0.05, sel.y + sel.height * 0.5);
        this.selectionRing.scale.set(rad, rad, 1);
      } else {
        this.selectionRing.visible = false;
      }
    } else if (sim.selection?.type === 'visitor') {
      const vis = sim.visitors.find((v) => v.id === sim.selection?.id);
      if (vis) {
        this.selectionRing.visible = true;
        this.selectionRing.position.set(vis.x, 0.05, vis.y);
        this.selectionRing.scale.set(0.42, 0.42, 1);
      } else {
        this.selectionRing.visible = false;
      }
    } else if (sim.selection?.type === 'staff') {
      const stf = sim.staff.find((s) => s.id === sim.selection?.id);
      if (stf) {
        this.selectionRing.visible = true;
        this.selectionRing.position.set(stf.x, 0.05, stf.y);
        this.selectionRing.scale.set(0.42, 0.42, 1);
      } else {
        this.selectionRing.visible = false;
      }
    } else {
      this.selectionRing.visible = false;
    }
    // Anel externo pulsante acompanha o anel de seleção.
    this.selectionOuter.visible = this.selectionRing.visible;
    if (this.selectionOuter.visible) {
      const pulse = 1 + Math.sin(timeSec * 4.2) * 0.07;
      this.selectionOuter.position.copy(this.selectionRing.position);
      this.selectionOuter.scale.set(
        this.selectionRing.scale.x * pulse, this.selectionRing.scale.y * pulse, 1
      );
      (this.selectionOuter.material as THREE.MeshBasicMaterial).opacity =
        0.55 + 0.3 * Math.sin(timeSec * 4.2);
    }
  }

  private actorBridgeY(sim: ParkSimulation, entry: ActorEntry, x: number, y: number): number {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx !== entry.tileX || ty !== entry.tileY) {
      entry.tileX = tx;
      entry.tileY = ty;
      entry.bridgeY = sim.pathStyles.get(`${tx},${ty}`) === 'bridge' ? 0.56 : 0;
    }
    return entry.bridgeY;
  }

  /**
   * Posição exibida com damping exponencial (independente de fps) e rumo
   * suavizado na direção do movimento. Saltos grandes (spawn, sair de
   * atração, load) fazem snap em vez de deslizar pelo parque.
   */
  private placeActor(entry: ActorEntry, targetX: number, targetY: number, targetZ: number): void {
    const dx = targetX - entry.dispX;
    const dz = targetZ - entry.dispZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > 2.25) {
      entry.dispX = targetX;
      entry.dispY = targetY;
      entry.dispZ = targetZ;
    } else {
      const k = 1 - Math.exp(-this.frameDt * 20);
      entry.dispX += dx * k;
      entry.dispZ += dz * k;
      entry.dispY += (targetY - entry.dispY) * (1 - Math.exp(-this.frameDt * 10));
      if (distSq > 0.0004) {
        const desired = Math.atan2(dx, dz);
        let diff = desired - entry.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        entry.heading += diff * (1 - Math.exp(-this.frameDt * 12));
      }
    }
    entry.group.position.set(entry.dispX, entry.dispY, entry.dispZ);
    entry.group.rotation.y = entry.heading;
  }

  private syncActorsAndLitter(sim: ParkSimulation, timeSec: number): void {
    const activeIds = this.activeActorKeys;
    activeIds.clear();
    const isRain = sim.weather === 'rainy';

    for (const s of sim.staff) {
      activeIds.add(s.id);
      let entry = this.staffMeshes.get(s.id);
      if (!entry) {
        const grp = new THREE.Group();
        const roleColor =
          s.role === 'janitor' ? 0x2563eb : s.role === 'mechanic' ? 0xea580c : 0x16a34a;
        // Atores não projetam sombra (partes pequenas, muitos por cena).
        const legL = addPart(grp, SHARED_BOX, makeMat(0x1e293b), -0.05, 0.08, 0, 0.07, 0.16, 0.07, false);
        const legR = addPart(grp, SHARED_BOX, makeMat(0x1e293b), 0.05, 0.08, 0, 0.07, 0.16, 0.07, false);
        addPart(grp, SHARED_CYL, makeMat(roleColor), 0, 0.25, 0, 0.2, 0.24, 0.2, false);
        const armL = addPart(grp, SHARED_BOX, makeMat(roleColor), -0.13, 0.24, 0, 0.06, 0.18, 0.06, false);
        const armR = addPart(grp, SHARED_BOX, makeMat(roleColor), 0.13, 0.24, 0, 0.06, 0.18, 0.06, false);
        addPart(grp, SHARED_SPHERE, makeMat(0xfde68a), 0, 0.44, 0, 0.18, 0.18, 0.18, false);
        addPart(grp, SHARED_CYL, makeMat(roleColor), 0, 0.54, 0, 0.21, 0.08, 0.21, false);
        addPart(grp, SHARED_BOX, makeMat(roleColor), 0, 0.51, 0.1, 0.16, 0.03, 0.1, false); // aba do boné
        addPart(grp, SHARED_BOX, makeMat(0x111827), -0.05, 0.015, 0.03, 0.08, 0.03, 0.12, false);
        addPart(grp, SHARED_BOX, makeMat(0x111827), 0.05, 0.015, 0.03, 0.08, 0.03, 0.12, false);
        // Ferramenta por função: vassoura / chave / prancheta
        const toolColor = s.role === 'janitor' ? 0xd99b52 : s.role === 'mechanic' ? 0x94a3b8 : 0xf8fafc;
        const tool = addPart(grp, SHARED_BOX, makeMat(toolColor, 0.5), 0.16, 0.2, 0.05, 0.04, 0.3, 0.04, false);
        tool.rotation.z = 0.35;
        addContactShadow(grp, 0.16);
        grp.traverse((o) => {
          o.userData.staffId = s.id;
        });
        this.actorsGroup.add(grp);
        entry = {
          group: grp, legL, legR, armL, armR,
          balloon: null, umbrella: null, needBubble: null, snack: null,
          dispX: s.x, dispY: 0, dispZ: s.y, heading: 0, tileX: -999, tileY: -999, bridgeY: 0,
        };
        this.staffMeshes.set(s.id, entry);
      }
      const stride = s.state !== 'WORKING' ? Math.sin(timeSec * 10 + s.x + s.y) * 0.42 : 0;
      entry.legL.rotation.x = stride;
      entry.legR.rotation.x = -stride;
      entry.armL.rotation.x = -stride * 0.8;
      entry.armR.rotation.x = stride * 0.8;
      this.placeActor(entry, s.x, this.actorBridgeY(sim, entry, s.x, s.y), s.y);
    }

    // Reaproveita o mesmo Set para visitantes (staff já foi conferido).
    this.staffMeshes.forEach((entry, id) => {
      if (!activeIds.has(id)) {
        this.actorsGroup.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.staffMeshes.delete(id);
      }
    });
    activeIds.clear();

    for (const v of sim.visitors) {
      if (v.state === 'USING_BUILDING') continue;
      activeIds.add(v.id);
      let entry = this.visitorMeshes.get(v.id);
      if (!entry) {
        const grp = new THREE.Group();
        const shirt = new THREE.Color(v.shirtColor).getHex();
        const pants = new THREE.Color(v.pantsColor).getHex();
        const skin = new THREE.Color(v.skinColor).getHex();
        const hair = new THREE.Color(v.hairColor).getHex();
        const legL = addPart(grp, SHARED_BOX, makeMat(pants), -0.045, 0.08, 0, 0.065, 0.16, 0.065, false);
        const legR = addPart(grp, SHARED_BOX, makeMat(pants), 0.045, 0.08, 0, 0.065, 0.16, 0.065, false);
        addPart(grp, SHARED_CYL, makeMat(shirt), 0, 0.24, 0, 0.18, 0.22, 0.18, false);
        const armL = addPart(grp, SHARED_BOX, makeMat(shirt), -0.12, 0.24, 0, 0.055, 0.16, 0.055, false);
        const armR = addPart(grp, SHARED_BOX, makeMat(shirt), 0.12, 0.24, 0, 0.055, 0.16, 0.055, false);
        const snack = addPart(grp, SHARED_CYL, makeMat(0xf59e0b), 0.13, 0.18, 0.07, 0.07, 0.09, 0.07, false);
        snack.visible = false;
        addPart(grp, SHARED_SPHERE, makeMat(skin), 0, 0.42, 0, 0.16, 0.16, 0.16, false);
        // Olhos + estilo de cabelo determinístico por visitante
        addPart(grp, SHARED_SPHERE, makeMat(0x1f2937), -0.035, 0.435, 0.075, 0.025, 0.025, 0.025, false);
        addPart(grp, SHARED_SPHERE, makeMat(0x1f2937), 0.035, 0.435, 0.075, 0.025, 0.025, 0.025, false);
        const hairStyle = Math.floor(idHash01(v.id, 13) * 4);
        if (hairStyle === 0) {
          addPart(grp, SHARED_SPHERE, makeMat(hair), 0, 0.48, -0.02, 0.15, 0.1, 0.15, false);
        } else if (hairStyle === 1) {
          addPart(grp, SHARED_CYL, makeMat(hair), 0, 0.5, 0, 0.17, 0.07, 0.17, false);
          addPart(grp, SHARED_BOX, makeMat(hair), 0, 0.48, 0.1, 0.15, 0.03, 0.08, false); // boné
        } else if (hairStyle === 2) {
          addPart(grp, SHARED_SPHERE, makeMat(hair), 0, 0.52, -0.05, 0.11, 0.11, 0.11, false); // coque
          addPart(grp, SHARED_SPHERE, makeMat(hair), 0, 0.47, -0.02, 0.15, 0.09, 0.15, false);
        } else {
          addPart(grp, SHARED_BOX, makeMat(hair), 0, 0.4, -0.07, 0.15, 0.24, 0.06, false); // cabelo longo
          addPart(grp, SHARED_SPHERE, makeMat(hair), 0, 0.48, -0.01, 0.15, 0.1, 0.15, false);
        }
        addPart(grp, SHARED_BOX, makeMat(0xf8fafc), -0.045, 0.015, 0.03, 0.075, 0.03, 0.11, false);
        addPart(grp, SHARED_BOX, makeMat(0xf8fafc), 0.045, 0.015, 0.03, 0.075, 0.03, 0.11, false);
        addContactShadow(grp, 0.15);

        const balloon = new THREE.Group();
        addPart(balloon, SHARED_CYL, makeMat(0xe5e7eb), 0.14, 0.48, 0, 0.012, 0.42, 0.012, false);
        addPart(balloon, SHARED_SPHERE,
          makeMat(STRING_LIGHT_COLORS[Math.floor(idHash01(v.id, 17) * STRING_LIGHT_COLORS.length)], 0.35),
          0.14, 0.72, 0, 0.16, 0.19, 0.16, false);
        balloon.visible = false;
        grp.add(balloon);

        const umbrella = new THREE.Group();
        addPart(umbrella, SHARED_CYL, makeMat(0x334155), 0, 0.5, 0, 0.02, 0.35, 0.02, false);
        addPart(umbrella, SHARED_CONE, makeMat(0x38bdf8), 0, 0.66, 0, 0.42, 0.14, 0.42, false);
        umbrella.visible = false;
        grp.add(umbrella);

        const needBubble = new THREE.Sprite();
        needBubble.position.set(0, 0.8, 0);
        needBubble.scale.set(0.38, 0.38, 1);
        needBubble.visible = false;
        grp.add(needBubble);

        grp.traverse((o) => {
          o.userData.visitorId = v.id;
        });
        this.actorsGroup.add(grp);
        entry = {
          group: grp, legL, legR, armL, armR,
          balloon, umbrella, needBubble, snack,
          dispX: v.x, dispY: 0, dispZ: v.y, heading: 0, tileX: -999, tileY: -999, bridgeY: 0,
        };
        this.visitorMeshes.set(v.id, entry);
      }
      if (entry.balloon) {
        entry.balloon.visible = v.hasBalloon;
        entry.balloon.rotation.z = Math.sin(timeSec * 2.2 + v.x) * 0.12;
      }
      if (entry.umbrella) entry.umbrella.visible = isRain && v.hasUmbrella;
      if (entry.needBubble) {
        const mat = this.getNeedSpriteMaterial(v.urgentNeed);
        if (mat) {
          if (entry.needBubble.material !== mat) entry.needBubble.material = mat;
          entry.needBubble.position.y = isRain && v.hasUmbrella ? 0.96 : 0.78;
          entry.needBubble.visible = true;
        } else {
          entry.needBubble.visible = false;
        }
      }
      const visStride = v.state === 'WALKING' || v.state === 'LEAVING' ? Math.sin(timeSec * 9.5 + v.x * 2 + v.y) * 0.4 : 0;
      entry.legL.rotation.x = visStride;
      entry.legR.rotation.x = -visStride;
      entry.armL.rotation.x = -visStride * 0.8;
      entry.armR.rotation.x = visStride * 0.8;
      if (entry.snack) entry.snack.visible = v.carryingTrash;
      this.placeActor(entry, v.x, this.actorBridgeY(sim, entry, v.x, v.y), v.y);
    }

    this.visitorMeshes.forEach((entry, id) => {
      if (!activeIds.has(id)) {
        this.actorsGroup.remove(entry.group);
        this.disposeObject3D(entry.group);
        this.visitorMeshes.delete(id);
      }
    });

    const activeLitter = this.activeLitterKeys;
    activeLitter.clear();
    sim.litter.forEach((_count, key) => {
      activeLitter.add(key);
      if (!this.litterMeshes.has(key)) {
        const [lx, ly] = key.split(',').map(Number);
        const m = new THREE.Mesh(SHARED_SPHERE, makeMat(0xe5e7eb));
        m.position.set(lx + 0.5, 0.1, ly + 0.5);
        m.scale.set(0.18, 0.12, 0.18);
        m.castShadow = false;
        m.receiveShadow = false;
        m.userData.litterKey = key;
        this.actorsGroup.add(m);
        this.litterMeshes.set(key, m);
      }
    });
    this.litterMeshes.forEach((m, key) => {
      if (!activeLitter.has(key)) {
        this.actorsGroup.remove(m);
        this.disposeObject3D(m);
        this.litterMeshes.delete(key);
      }
    });
  }

  private syncGhostEdges(box: THREE.Mesh): void {
    this.ghostEdges.position.copy(box.position);
    this.ghostEdges.scale.copy(box.scale);
    (this.ghostEdges.material as THREE.LineBasicMaterial).color
      .copy((box.material as THREE.MeshBasicMaterial).color)
      .lerp(new THREE.Color(0xffffff), 0.45);
    this.ghostEdges.visible = true;
    for (const t of this.ghostTiles) t.visible = false;
  }

  private syncGhost(sim: ParkSimulation, opts: Render3DOptions): void {
    const { tool, hoverTile, movingBuildingId, placementRotation } = opts;
    const box = this.ghostBox;
    const arrow = this.ghostArrow;
    const boxMat = box.material as THREE.MeshBasicMaterial;
    arrow.visible = false;
    const hideGhostExtras = (): void => {
      this.ghostEdges.visible = false;
      for (const t of this.ghostTiles) t.visible = false;
    };
    if (!hoverTile || tool === 'select') {
      box.visible = false;
      hideGhostExtras();
      return;
    }

    if (tool === 'demolish') {
      boxMat.color.setHex(0xef4444);
      boxMat.opacity = 0.45;
      box.position.set(hoverTile.x + 0.5, 0.15, hoverTile.y + 0.5);
      box.scale.set(0.95, 0.25, 0.95);
      box.visible = true;
      this.syncGhostEdges(box);
      return;
    }

    if (tool === 'path') {
      const ok = sim.checkPlacement('path', hoverTile.x, hoverTile.y, opts.pathStyle).valid;
      boxMat.color.setHex(ok ? 0x22c55e : 0xef4444);
      boxMat.opacity = 0.48;
      box.position.set(hoverTile.x + 0.5, 0.08, hoverTile.y + 0.5);
      box.scale.set(0.94, 0.1, 0.94);
      box.visible = true;
      this.syncGhostEdges(box);
      return;
    }

    let kind: BuildingKind | null = null;
    let valid = false;
    let width = 1;
    let height = 1;

    if (tool === 'move' && movingBuildingId) {
      const moving = sim.buildings.find((b) => b.id === movingBuildingId);
      if (moving && moving.kind !== 'entrance') {
        kind = moving.kind;
        const chk = sim.checkMovePlacement(moving.id, hoverTile.x, hoverTile.y, placementRotation);
        valid = chk.valid;
        width = chk.width;
        height = chk.height;
      }
    } else if (tool !== 'move' && BUILDING_CATALOG[tool]) {
      kind = tool;
      const chk = sim.checkPlacement(tool, hoverTile.x, hoverTile.y, opts.pathStyle, placementRotation);
      valid = chk.valid;
      width = chk.width;
      height = chk.height;
    }

    if (!kind) {
      box.visible = false;
      hideGhostExtras();
      return;
    }

    boxMat.color.setHex(valid ? 0x22c55e : 0xef4444);
    boxMat.opacity = 0.42;
    box.position.set(hoverTile.x + width * 0.5, 0.45, hoverTile.y + height * 0.5);
    box.scale.set(width * 0.94, 0.85, height * 0.94);
    box.visible = true;
    this.syncGhostEdges(box);
    // Grade de tiles: cada célula do footprint acende verde/vermelha.
    let ti = 0;
    for (let gy = 0; gy < height && ti < this.ghostTiles.length; gy++) {
      for (let gx = 0; gx < width && ti < this.ghostTiles.length; gx++, ti++) {
        const tile = this.ghostTiles[ti];
        tile.position.set(hoverTile.x + gx + 0.5, 0.04, hoverTile.y + gy + 0.5);
        (tile.material as THREE.MeshBasicMaterial).color.setHex(valid ? 0x22c55e : 0xef4444);
        tile.visible = true;
      }
    }
    for (; ti < this.ghostTiles.length; ti++) this.ghostTiles[ti].visible = false;

    // Directional front arrow
    let ox = 0;
    let oz = 0;
    if (placementRotation === 0) oz = height * 0.5 + 0.25;
    else if (placementRotation === 2) oz = -(height * 0.5 + 0.25);
    else if (placementRotation === 1) ox = -(width * 0.5 + 0.25);
    else ox = width * 0.5 + 0.25;
    arrow.position.set(hoverTile.x + width * 0.5 + ox, 0.28, hoverTile.y + height * 0.5 + oz);
    arrow.scale.set(0.28, 0.36, 0.28);
    arrow.rotation.set(0, 0, 0);
    if (placementRotation === 0) arrow.rotation.x = Math.PI / 2;
    else if (placementRotation === 2) arrow.rotation.x = -Math.PI / 2;
    else if (placementRotation === 1) arrow.rotation.z = Math.PI / 2;
    else arrow.rotation.z = -Math.PI / 2;
    arrow.visible = true;
  }

  private syncNightLights(sim: ParkSimulation): void {
    const ramp = smoothstep01((this.nightFactor - 0.45) / 0.4);
    if (ramp <= 0) {
      // Dia: luzes fora da cena (visible=false), custo zero.
      for (const l of this.nightLights) {
        l.visible = false;
        l.intensity = 0;
      }
      return;
    }
    // Aloca as luzes às fontes mais perto da câmera (top-K sem alocação).
    const limit = this.qualityLevel === 'low' ? 4 : this.qualityLevel === 'medium' ? 6 : MAX_NIGHT_LIGHTS;
    for (let i = 0; i < MAX_NIGHT_LIGHTS; i++) {
      this.nightLightSrc[i] = null;
      this.nightLightDist[i] = Number.POSITIVE_INFINITY;
    }
    const camX = this.camera.position.x;
    const camZ = this.camera.position.z;
    for (const b of sim.buildings) {
      if (b.kind !== 'lamp_post' && b.kind !== 'light_fountain' && b.kind !== 'cinema_4d') {
        continue;
      }
      const dx = b.x + b.width * 0.5 - camX;
      const dz = b.y + b.height * 0.5 - camZ;
      const d2 = dx * dx + dz * dz;
      if (d2 >= this.nightLightDist[limit - 1]) continue;
      let slot = limit - 1;
      while (slot > 0 && this.nightLightDist[slot - 1] > d2) {
        this.nightLightDist[slot] = this.nightLightDist[slot - 1];
        this.nightLightSrc[slot] = this.nightLightSrc[slot - 1];
        slot--;
      }
      this.nightLightDist[slot] = d2;
      this.nightLightSrc[slot] = b;
    }
    for (let i = 0; i < this.nightLights.length; i++) {
      const l = this.nightLights[i];
      const src = i < limit ? this.nightLightSrc[i] : null;
      if (!src) {
        l.visible = false;
        l.intensity = 0;
        continue;
      }
      l.visible = true;
      l.color.setHex(src.kind === 'lamp_post' ? 0xfde047 : 0x38bdf8);
      l.intensity = (src.kind === 'lamp_post' ? 2.4 : 3.0) * ramp;
      l.position.set(src.x + src.width * 0.5, 1.45, src.y + src.height * 0.5);
    }
  }

  private syncRain(sim: ParkSimulation, cam: Camera3DState, dt: number): void {
    if (!this.rainLines) return;
    const isRain = sim.weather === 'rainy';
    this.rainLines.visible = isRain;
    if (!isRain) return;

    this.rainLines.position.set(cam.targetX, 0, cam.targetZ);
    const pos = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    // Velocidades em unidades/segundo (antes: incremento fixo por frame,
    // o dobro da velocidade em telas de 120 Hz).
    const fall = 25 * dt;
    const drift = 2.4 * dt;
    for (let i = 0; i < arr.length; i += 6) {
      arr[i + 1] -= fall;
      arr[i + 4] -= fall;
      arr[i + 0] -= drift;
      arr[i + 3] -= drift;
      if (arr[i + 4] < 0) {
        const ny = 12 + Math.random() * 4;
        const nx = (Math.random() - 0.5) * 34;
        arr[i + 0] = nx;
        arr[i + 1] = ny;
        arr[i + 3] = nx - 0.12;
        arr[i + 4] = ny - 0.65;
      }
    }
    pos.needsUpdate = true;
  }

  private syncSnow(sim: ParkSimulation, cam: Camera3DState, timeSec: number, dt: number): void {
    if (!this.snowPoints) return;
    const isSnow = sim.weather === 'snowy';
    this.snowPoints.visible = isSnow;
    if (!isSnow) return;

    this.snowPoints.position.set(cam.targetX, 0, cam.targetZ);
    const pos = this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const fall = 4.5 * dt;
    const sway = dt * 60; // preserva a amplitude original (calibrada a 60fps)
    for (let i = 0; i < arr.length; i += 3) {
      arr[i + 1] -= fall;
      arr[i + 0] += Math.sin(timeSec + i) * 0.015 * sway;
      arr[i + 2] += Math.cos(timeSec * 0.8 + i) * 0.012 * sway;
      if (arr[i + 1] < 0) {
        arr[i + 1] = 12 + Math.random() * 4;
        arr[i + 0] = (Math.random() - 0.5) * 34;
        arr[i + 2] = (Math.random() - 0.5) * 34;
      }
    }
    pos.needsUpdate = true;
  }

  private syncFireworks(dt: number): void {
    for (const b of this.fireworkPool) {
      if (!b.active) continue;
      b.age += dt;
      if (b.age >= b.life) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }
      b.mesh.position.x += b.vx * dt;
      b.mesh.position.y += b.vy * dt;
      b.mesh.position.z += b.vz * dt;
      b.vy -= 3.8 * dt;
      const ratio = 1 - b.age / b.life;
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, ratio);
      b.mesh.scale.set(0.1 + 0.12 * ratio, 0.16 + 0.3 * ratio, 0.1 + 0.12 * ratio);
    }
  }

  /**
   * Partículas da simulação (burst de construção/demolição/nível etc.)
   * com pool e teto: meshes/materiais reutilizados, sem criar/descartar
   * por partícula. O teto da simulação (~140) fica abaixo do pool.
   */
  private syncParticles(sim: ParkSimulation): void {
    const tierCap = this.qualityLevel === 'low' ? 80 : this.qualityLevel === 'medium' ? 120 : MAX_FX_PARTICLES;
    const count = Math.min(sim.particles.length, tierCap);
    while (this.particlePool.length < count) {
      const m = new THREE.Mesh(
        SHARED_BOX,
        new THREE.MeshBasicMaterial({ transparent: true })
      );
      m.visible = false;
      this.fxGroup.add(m);
      this.particlePool.push(m);
    }
    for (let i = 0; i < this.particlePool.length; i++) {
      const m = this.particlePool[i];
      if (i >= count) {
        m.visible = false;
        continue;
      }
      const p = sim.particles[i];
      const life = Math.max(0, 1 - p.age / Math.max(0.1, p.duration));
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.set(p.color);
      mat.opacity = life * 0.85;
      const sz = Math.max(0.05, p.size * 0.04 * life);
      m.scale.set(sz, sz * 0.45, sz * 0.8);
      m.rotation.set(p.age * 7 + i, p.age * 9 + i * 1.7, p.age * 5);
      m.position.set(p.gridX, Math.max(0.12, p.z * 0.03), p.gridY);
      m.visible = true;
    }
  }

  private syncFloatingTexts(sim: ParkSimulation): void {
    const active = this.activeFloatingIds;
    active.clear();
    for (const ft of sim.floatingTexts) {
      active.add(ft.id);
      let sp = this.floatingSprites.get(ft.id);
      if (!sp) {
        // Texto livre ("+R$ 137") NÃO entra em cache: cada um tem textura
        // própria, descartada quando o texto flutuante expira.
        // Re-render text in ft.color on a clean transparent label
        const c = document.createElement('canvas');
        c.width = 256;
        c.height = 64;
        const g = c.getContext('2d')!;
        g.font = '800 28px "Plus Jakarta Sans", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 9;
        g.strokeStyle = 'rgba(43, 42, 39, 0.88)';
        g.strokeText(ft.text, 128, 34);
        g.lineWidth = 5;
        g.strokeStyle = 'rgba(255, 253, 247, 0.95)';
        g.strokeText(ft.text, 128, 32);
        g.fillStyle = ft.color;
        g.fillText(ft.text, 128, 32);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        sp = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false })
        );
        sp.scale.set(2.1, 0.52, 1);
        this.fxGroup.add(sp);
        this.floatingSprites.set(ft.id, sp);
      }
      const prog = Math.min(1, ft.age / Math.max(0.1, ft.duration));
      (sp.material as THREE.SpriteMaterial).opacity = 1 - prog * prog;
      // Pop de entrada (feedback de dinheiro/construção) sem custo extra.
      const pop = 0.8 + 0.2 * easeOutBack(Math.min(1, prog * 3.5));
      sp.scale.set(2.1 * pop, 0.52 * pop, 1);
      sp.position.set(ft.gridX, 0.8 + ft.zOffset * 0.02 + prog * 1.1, ft.gridY);
    }
    this.floatingSprites.forEach((sp, id) => {
      if (!active.has(id)) {
        this.fxGroup.remove(sp);
        (sp.material as THREE.SpriteMaterial).map?.dispose();
        sp.material.dispose();
        this.floatingSprites.delete(id);
      }
    });
  }

  private syncCoverageRing(sim: ParkSimulation, opts: Render3DOptions): void {
    const getCoverageInfo = (
      kind: BuildingKind
    ): { radius: number; color: number } | null => {
      if (kind === 'trash_bin') return { radius: 3.2, color: 0x38bdf8 };
      if (kind === 'bench' || kind === 'picnic_table' || kind === 'food_court_umbrella') {
        return { radius: 4.0, color: 0xf59e0b };
      }
      if (kind === 'lamp_post' || kind === 'park_arch') {
        return { radius: 4.5, color: 0xfacc15 };
      }
      if (kind !== 'entrance' && isSceneryKind(kind)) {
        return { radius: 4.2, color: 0x22c55e };
      }
      return null;
    };

    let cx = 0;
    let cz = 0;
    let info: { radius: number; color: number } | null = null;

    if (opts.hoverTile && opts.tool !== 'select' && opts.tool !== 'demolish' && opts.tool !== 'path') {
      if (opts.tool === 'move' && opts.movingBuildingId) {
        const mb = sim.buildings.find((b) => b.id === opts.movingBuildingId);
        if (mb) {
          info = getCoverageInfo(mb.kind);
          cx = opts.hoverTile.x + mb.width * 0.5;
          cz = opts.hoverTile.y + mb.height * 0.5;
        }
      } else if (opts.tool !== 'move' && BUILDING_CATALOG[opts.tool]) {
        const def = BUILDING_CATALOG[opts.tool];
        info = getCoverageInfo(opts.tool);
        cx = opts.hoverTile.x + def.width * 0.5;
        cz = opts.hoverTile.y + def.height * 0.5;
      }
    } else if (sim.selection?.type === 'building') {
      const sel = sim.buildings.find((b) => b.id === sim.selection?.id);
      if (sel) {
        info = getCoverageInfo(sel.kind);
        cx = sel.x + sel.width * 0.5;
        cz = sel.y + sel.height * 0.5;
      }
    }

    if (info) {
      this.coverageRing.visible = true;
      this.coverageRing.position.set(cx, 0.06, cz);
      this.coverageRing.scale.set(info.radius, info.radius, 1);
      (this.coverageRing.material as THREE.MeshBasicMaterial).color.setHex(info.color);
    } else {
      this.coverageRing.visible = false;
    }
  }

  public render(sim: ParkSimulation, opts: Render3DOptions): void {
    if (this.contextLost) return;
    // dt real: do App se fornecido, senão medido entre renders.
    const now = performance.now();
    const measured = this.lastRenderNow > 0 ? (now - this.lastRenderNow) / 1000 : 1 / 60;
    this.lastRenderNow = now;
    const dtRaw = opts.dtSec !== undefined && opts.dtSec > 0 ? opts.dtSec : measured;
    this.frameDt = Math.min(Math.max(dtRaw, 0.001), 0.05);
    this.updateAdaptiveQuality(dtRaw);

    const rideBuilding = opts.rideCameraBuildingId
      ? sim.buildings.find((b) => b.id === opts.rideCameraBuildingId)
      : undefined;
    if (rideBuilding) {
      this.applyRideCamera(rideBuilding, opts.timeSec);
    } else {
      this.applyCamera(opts.camera);
    }
    this.updateShadowFrustum(opts.camera, rideBuilding);
    const isNight = this.updateAtmosphere(sim, opts.timeSec);
    this.syncTerrain(sim);
    this.syncPaths(sim);
    this.syncTrees(sim);
    this.syncBuildings(sim, isNight, opts.timeSec);
    this.syncActorsAndLitter(sim, opts.timeSec);
    this.syncNightLights(sim);
    this.syncRain(sim, opts.camera, this.frameDt);
    this.syncSnow(sim, opts.camera, opts.timeSec, this.frameDt);
    this.syncFireworks(this.frameDt);
    this.syncParticles(sim);
    this.syncFloatingTexts(sim);
    this.syncCoverageRing(sim, opts);
    this.syncGhost(sim, opts);
    this.renderer.render(this.scene, this.camera);
  }

  public pickGroundTile(
    clientX: number,
    clientY: number,
    rect: DOMRect
  ): GridPoint | null {
    this.ndcVec.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(this.ndcVec, this.camera);
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, this.tmpVec3)) {
      return null;
    }
    return { x: Math.floor(this.tmpVec3.x), y: Math.floor(this.tmpVec3.z) };
  }

  public pickAtScreen(
    clientX: number,
    clientY: number,
    rect: DOMRect,
    sim: ParkSimulation
  ): Pick3DResult {
    this.ndcVec.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(this.ndcVec, this.camera);

    // Um único passe ordenado por distância: o objeto visível mais perto
    // da câmera vence (ator atrás de prédio não é mais selecionado), e
    // objetos invisíveis (balão/guarda-chuva/badge ocultos) são ignorados.
    const hits = this.raycaster.intersectObjects(
      [this.actorsGroup, this.buildingsGroup],
      true
    );
    for (const h of hits) {
      if (!isVisibleChain(h.object)) continue;
      const ud = h.object.userData;
      if (ud.staffId) return { type: 'staff', id: ud.staffId as string };
      if (ud.visitorId) return { type: 'visitor', id: ud.visitorId as string };
      if (ud.litterKey) {
        const [lx, ly] = (ud.litterKey as string).split(',').map(Number);
        return { type: 'litter', x: lx, y: ly };
      }
      if (ud.buildingId) {
        const b = sim.buildings.find((item) => item.id === ud.buildingId);
        return {
          type: 'building',
          id: ud.buildingId as string,
          tile: b ? { x: b.x, y: b.y } : { x: Math.floor(h.point.x), y: Math.floor(h.point.z) },
        };
      }
      // Hit sem identidade (ex.: badge): continua para o próximo.
    }

    const tile = this.pickGroundTile(clientX, clientY, rect);
    return tile ? { type: 'ground', tile } : null;
  }

  private disposeObject3D(root: THREE.Object3D): void {
    disposeObject3D(root, [...this.badgeSpriteMats.values(), ...this.needSpriteMats.values()]);
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      this.disposeObject3D(child);
    }
  }

  public dispose(): void {
    this.canvasEl.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvasEl.removeEventListener('webglcontextrestored', this.handleContextRestored);
    // Pools (partículas/fogos/ghost/rings) estão na cena: dispose recursivo
    // libera materiais próprios e preserva geometrias/materiais compartilhados.
    this.disposeObject3D(this.scene);
    this.scene.environment?.dispose();
    this.scene.environment = null;
    this.particlePool.length = 0;
    this.fireworkPool.length = 0;
    for (const mat of this.badgeSpriteMats.values()) {
      mat.map?.dispose();
      mat.dispose();
    }
    this.badgeSpriteMats.clear();
    for (const mat of this.needSpriteMats.values()) {
      mat.map?.dispose();
      mat.dispose();
    }
    this.needSpriteMats.clear();
    this.renderer.dispose();
  }
}

/**
 * Libera GPU de uma subárvore removida: geometrias próprias e materiais
 * não compartilhados (com suas texturas). Geometrias SHARED_* e materiais
 * dos caches globais (e os extras protegidos) continuam vivos.
 */
function disposeObject3D(root: THREE.Object3D, extraProtected?: Iterable<THREE.Material>): void {
  const protectedMats = extraProtected
    ? new Set<THREE.Material>([...SHARED_MATERIALS, ...extraProtected])
    : SHARED_MATERIALS;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !SHARED_GEOMETRIES.has(mesh.geometry)) {
      mesh.geometry.dispose();
    }
    if ((obj as THREE.InstancedMesh).isInstancedMesh) {
      (obj as THREE.InstancedMesh).dispose();
    }
    const material = (obj as THREE.Mesh).material as
      | THREE.Material
      | THREE.Material[]
      | undefined;
    if (!material) return;
    for (const mat of Array.isArray(material) ? material : [material]) {
      if (protectedMats.has(mat)) continue;
      const map = (mat as THREE.MeshStandardMaterial).map;
      if (map) map.dispose();
      mat.dispose();
    }
  });
}

const thumbCache = new Map<string, string>();
let thumbRenderer: THREE.WebGLRenderer | null = null;
let thumbScene: THREE.Scene | null = null;
let thumbCamera: THREE.PerspectiveCamera | null = null;
let thumbIdleTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Descarta o segundo contexto WebGL dos thumbnails (renderer, cena e
 * contexto GL). O cache de imagens (data URLs) é mantido. Chamado
 * automaticamente após 20s sem gerar thumbnail; pode ser chamado pela UI
 * ao sair da tela de construção, se quiser liberar antes.
 */
export function disposeToolThumbnails(): void {
  if (thumbIdleTimer !== null) {
    clearTimeout(thumbIdleTimer);
    thumbIdleTimer = null;
  }
  if (thumbScene) disposeObject3D(thumbScene);
  if (thumbRenderer) {
    thumbRenderer.dispose();
    thumbRenderer.forceContextLoss();
  }
  thumbRenderer = null;
  thumbScene = null;
  thumbCamera = null;
}

function scheduleThumbDispose(): void {
  if (thumbIdleTimer !== null) clearTimeout(thumbIdleTimer);
  thumbIdleTimer = setTimeout(disposeToolThumbnails, 20000);
}

function ensureThumbRenderer(): {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
} | null {
  if (typeof document === 'undefined') return null;
  if (!thumbRenderer) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 96;
      canvas.height = 96;
      thumbRenderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
      });
      thumbRenderer.setSize(96, 96, false);
      thumbRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      thumbRenderer.toneMappingExposure = 1.15;
      thumbRenderer.outputColorSpace = THREE.SRGBColorSpace;

      thumbScene = new THREE.Scene();
      const hemi = new THREE.HemisphereLight(0xfffaf0, 0x6b7280, 1.1);
      thumbScene.add(hemi);
      const dir = new THREE.DirectionalLight(0xfff5e0, 1.5);
      dir.position.set(4, 7, 5);
      thumbScene.add(dir);

      thumbCamera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
    } catch {
      return null;
    }
  }
  return { renderer: thumbRenderer, scene: thumbScene!, camera: thumbCamera! };
}

export function getToolThumbnail3D(kind: BuildableKind | 'path'): string | null {
  const cached = thumbCache.get(kind);
  if (cached) return cached;

  const ctx = ensureThumbRenderer();
  if (!ctx) return null;

  let mesh: THREE.Object3D;
  if (kind === 'path') {
    const grp = new THREE.Group();
    addPart(grp, SHARED_BOX, makeMat(0xd9d1bc, 0.8), 0, 0, 0, 1.15, 0.22, 1.15, false);
    addPart(grp, SHARED_BOX, makeMat(0xb8ae96, 0.85), 0, -0.1, 0, 1.18, 0.08, 1.18, false);
    mesh = grp;
  } else {
    const def = BUILDING_CATALOG[kind];
    if (!def) return null;
    const dummy: BuildingInstance = {
      id: `thumb_${kind}`,
      kind,
      x: 0,
      y: 0,
      width: def.width,
      height: def.height,
      rotation: 0,
      level: 1,
      price: def.defaultPrice,
      totalRevenue: 0,
      dailyRevenue: 0,
      totalUses: 0,
      currentRiders: [],
      queue: [],
      cycleTimer: 0,
      animPhase: 0.4,
      builtAt: 0,
      connected: true,
      quality: def.baseQuality,
      condition: 100,
      broken: false,
      stock: def.maxStock,
      maxStock: def.maxStock,
    };
    mesh = buildBuildingMesh3D(dummy, false);
  }

  ctx.scene.add(mesh);

  const box = new THREE.Box3().setFromObject(mesh);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);

  const maxDim = Math.max(size.x, size.y, size.z, 0.8);
  const fovRad = (ctx.camera.fov * Math.PI) / 180;
  const dist = (maxDim * 0.82) / Math.tan(fovRad / 2);

  ctx.camera.position.set(
    center.x + dist * 0.72,
    center.y + dist * 0.56,
    center.z + dist * 0.72
  );
  ctx.camera.lookAt(center.x, center.y, center.z);
  ctx.renderer.render(ctx.scene, ctx.camera);

  const dataUrl = ctx.renderer.domElement.toDataURL('image/png');
  ctx.scene.remove(mesh);
  // Geometrias próprias do mesh (placas, tubo da montanha-russa etc.) são
  // liberadas; geometrias/materiais compartilhados com a cena principal
  // são preservados pelo helper.
  disposeObject3D(mesh);
  thumbCache.set(kind, dataUrl);
  scheduleThumbDispose();
  return dataUrl;
}
