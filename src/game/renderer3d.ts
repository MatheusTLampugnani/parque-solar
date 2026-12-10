import * as THREE from 'three';
import {
  BUILDING_CATALOG,
  getVisiblePlots,
  GRID_SIZE,
  isRideKind,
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

function makeMat(color: number, roughness = 0.62, metalness = 0.06): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function makeEmissiveMat(
  color: number,
  emissive: number,
  emissiveIntensity = 0.75
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    roughness: 0.35,
  });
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
  m.castShadow = castShadow;
  m.receiveShadow = true;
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
      // Archway + gable + golden crest
      addPart(content, SHARED_BOX, archMat, 0, 1.12, 0, 0.98, 0.24, 0.28);
      addPart(content, SHARED_CONE, archMat, 0, 1.34, 0, 0.56, 0.22, 0.3);
      addPart(content, SHARED_BOX, goldMat, 0, 1.14, 0.14, 0.64, 0.13, 0.04);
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
      const glassMat = makeMat(0x38bdf8, 0.2, 0.5);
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
      // Supports + Loop / Hill
      for (const sx of [-0.95, 0, 0.95]) {
        addPart(content, SHARED_CYL, supportMat, sx, 0.72, 0, 0.1, 1.35, 0.1);
      }
      addPart(content, SHARED_TORUS, trackMat, 0, 1.3, 0, isLoop ? 1.05 : 1.15, isLoop ? 1.25 : 0.88, 1.05);
      addPart(content, SHARED_BOX, trackMat, 0, 0.26, 0, w * 0.88, 0.12, 0.32);
      // 3-car coaster train
      const spin = new THREE.Group();
      spin.name = 'spin';
      for (let i = 0; i < 3; i++) {
        const a = i * 0.32;
        addPart(
          spin,
          SHARED_BOX,
          i === 0 ? carMat : makeMat(0x38bdf8),
          Math.cos(a) * 0.85,
          0.44 + i * 0.08,
          Math.sin(a) * 0.85,
          0.32,
          0.2,
          0.22
        );
      }
      content.add(spin);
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
      addPart(content, SHARED_BOX, makeMat(0x4c1d95), 0, 0.62, 0, w * 0.82, 1.08, h * 0.82);
      addPart(content, SHARED_CONE, makeMat(0x1e1b4b), 0, 1.54, 0, w * 0.92, 0.8, h * 0.92);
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
      addPart(content, SHARED_SPHERE, makeMat(0x0284c7), 0, 0.78, 0, w * 0.72, 0.68, h * 0.72);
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
      break;
    }

    case 'water_splash': {
      addPart(content, SHARED_BOX, makeMat(0x0284c7), 0, 0.16, 0, w * 0.9, 0.16, h * 0.9);
      addPart(content, SHARED_BOX, makeMat(0x38bdf8, 0.2, 0.1), 0, 0.25, 0, w * 0.82, 0.06, h * 0.82);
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
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          addPart(spin, SHARED_SPHERE, makeMat(c2), Math.cos(a) * 0.78, 0.96, Math.sin(a) * 0.78, 0.2, 0.2, 0.2);
        }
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
        addPart(spin, SHARED_BOX, makeMat(c1), 0.78, 0.32, 0, 0.34, 0.28, 0.44);
        addPart(spin, SHARED_CYL, makeMat(c2), 0.78, 0.52, 0.1, 0.12, 0.22, 0.12);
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
      addPart(content, SHARED_BOX, makeMat(0xfff7e6), 0, 0.38, 0, 0.74, 0.58, 0.74);
      addPart(content, SHARED_BOX, makeMat(bodyC), 0, 0.24, 0.35, 0.76, 0.24, 0.12);
      addPart(content, SHARED_BOX, makeMat(roofC), 0, 0.72, 0, 0.86, 0.16, 0.86);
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
      addPart(content, SHARED_BOX, makeMat(0xf5efe2), 0, 0.38, 0, 0.78, 0.58, 0.78);
      addPart(content, SHARED_BOX, makeMat(0x2a9d8f), 0, 0.72, 0, 0.86, 0.16, 0.86);
      addPart(content, SHARED_BOX, makeMat(0x1e293b), 0, 0.28, 0.4, 0.22, 0.42, 0.04);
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
      fPos.forEach(([fx, fz], i) => {
        addPart(content, SHARED_SPHERE, makeMat(fc[i]), fx, 0.32, fz, 0.16, 0.16, 0.16);
      });
      break;
    }

    case 'park_tree':
    case 'cherry_tree': {
      const leafMat = makeMat(kind === 'cherry_tree' ? 0xf472b6 : 0x22c55e);
      const leafMat2 = makeMat(kind === 'cherry_tree' ? 0xf9a8d4 : 0x16a34a);
      addPart(content, SHARED_CYL, makeMat(0x7c4d2b), 0, 0.32, 0, 0.16, 0.64, 0.16);
      addPart(content, SHARED_SPHERE, leafMat, 0, 0.8, 0, 0.64, 0.56, 0.64);
      addPart(content, SHARED_SPHERE, leafMat2, 0.16, 0.94, -0.12, 0.44, 0.4, 0.44);
      addPart(content, SHARED_SPHERE, leafMat2, -0.14, 0.88, 0.14, 0.38, 0.36, 0.38);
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
          : makeMat(0x38bdf8),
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
      for (const gx of [-0.3, 0.3]) {
        for (const gz of [-0.3, 0.3]) {
          addPart(content, SHARED_CYL, makeMat(0xfef3c7), gx, 0.48, gz, 0.07, 0.85, 0.07);
        }
      }
      addPart(content, SHARED_CONE, makeMat(0x10b981), 0, 1.08, 0, 0.96, 0.48, 0.96);
      break;
    }

    case 'park_arch': {
      addPart(content, SHARED_BOX, makeMat(0xe6d8c0), -0.34, 0.52, 0, 0.14, 0.95, 0.14);
      addPart(content, SHARED_BOX, makeMat(0xe6d8c0), 0.34, 0.52, 0, 0.14, 0.95, 0.14);
      addPart(content, SHARED_BOX, makeMat(0xe54d3c), 0, 1.04, 0, 0.88, 0.2, 0.2);
      break;
    }

    default: {
      const cMap: Record<string, number> = {
        hedge_fence: 0x22a06b,
        park_map: 0x3b82f6,
        festival_banners: 0xf59e0b,
      };
      addPart(
        content,
        SHARED_BOX,
        makeMat(cMap[kind] ?? 0x22a06b),
        0,
        0.38,
        0,
        w * 0.72,
        0.6,
        h * 0.72
      );
      break;
    }
  }

  root.traverse((obj) => {
    obj.userData.buildingId = b.id;
  });
  return root;
}

export class ParkScene3D {
  public renderer: THREE.WebGLRenderer;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private terrainGroup = new THREE.Group();
  private pathGroup = new THREE.Group();
  private treesGroup = new THREE.Group();
  private buildingsGroup = new THREE.Group();
  private actorsGroup = new THREE.Group();
  private ghostGroup = new THREE.Group();
  private selectionRing: THREE.Mesh;

  private buildingMeshes = new Map<string, { group: THREE.Group; sig: string }>();
  private actorMeshes = new Map<string, THREE.Group>();
  private litterMeshes = new Map<string, THREE.Mesh>();
  private needSpriteMats = new Map<string, THREE.SpriteMaterial>();

  private lastPlotSig = '';
  private lastPathSig = '';
  private lastTreeCount = -1;
  private wasNight = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9bd6f2);
    this.scene.fog = new THREE.Fog(0x9bd6f2, 36, 76);

    this.camera = new THREE.PerspectiveCamera(44, 1, 0.3, 150);

    this.hemiLight = new THREE.HemisphereLight(0xfffaf0, 0x5c7c48, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 1.5);
    this.sunLight.position.set(22, 32, 18);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 90;
    this.sunLight.shadow.camera.left = -26;
    this.sunLight.shadow.camera.right = 26;
    this.sunLight.shadow.camera.top = 26;
    this.sunLight.shadow.camera.bottom = -26;
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);

    this.scene.add(this.terrainGroup);
    this.scene.add(this.pathGroup);
    this.scene.add(this.treesGroup);
    this.scene.add(this.buildingsGroup);
    this.scene.add(this.actorsGroup);
    this.scene.add(this.ghostGroup);

    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.56, 28),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide })
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.05;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);
  }

  public resize(width: number, height: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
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

  private updateAtmosphere(sim: ParkSimulation): boolean {
    const frac = sim.getDayFraction();
    const isRain = sim.weather === 'rainy';
    let skyColor = 0x8fd3f4;
    let sunIntensity = 1.5;
    let hemiIntensity = 0.95;
    let isNight = false;

    if (frac >= 0.78) {
      skyColor = 0x1e2948;
      sunIntensity = 0.55;
      hemiIntensity = 0.5;
      isNight = true;
    } else if (frac >= 0.62) {
      skyColor = 0xe89c78;
      sunIntensity = 1.15;
      hemiIntensity = 0.78;
    } else if (isRain) {
      skyColor = 0x7b96ad;
      sunIntensity = 0.92;
      hemiIntensity = 0.8;
    }

    (this.scene.background as THREE.Color).setHex(skyColor);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.setHex(skyColor);
    }
    this.sunLight.intensity = sunIntensity;
    this.hemiLight.intensity = hemiIntensity;
    return isNight;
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
    const sig = `${sim.parkLevel}:${selectedPlotId}:` + plots
      .map((p) => `${p.id}:${sim.unlockedPlots.has(p.id) ? 1 : 0}`)
      .join('|');
    if (sig === this.lastPlotSig) return;
    this.lastPlotSig = sig;

    while (this.terrainGroup.children.length > 0) {
      this.terrainGroup.remove(this.terrainGroup.children[0]);
    }

    const unlockedA = makeMat(0x78c257, 0.9);
    const unlockedB = makeMat(0x6eb84e, 0.9);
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
        for (let ty = p.y; ty < p.y + p.height; ty++) {
          for (let tx = p.x; tx < p.x + p.width; tx++) {
            const tile = addPart(
              this.terrainGroup,
              SHARED_BOX,
              (tx + ty) % 2 === 0 ? unlockedA : unlockedB,
              tx + 0.5,
              -0.01,
              ty + 0.5,
              0.99,
              0.04,
              0.99,
              false
            );
            tile.receiveShadow = true;
          }
        }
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
    const sig = `${sim.paths.size}:${sim.pathStyles.size}`;
    if (sig === this.lastPathSig) return;
    this.lastPathSig = sig;

    while (this.pathGroup.children.length > 0) {
      this.pathGroup.remove(this.pathGroup.children[0]);
    }

    const stoneMat = makeMat(0xd9d1bc, 0.85);
    const brickMat = makeMat(0xc97b63, 0.85);
    const woodMat = makeMat(0xb68652, 0.85);

    sim.paths.forEach((k) => {
      const [x, y] = k.split(',').map(Number);
      const st = sim.pathStyles.get(k) ?? 'stone';
      const mat = st === 'brick' ? brickMat : st === 'wood' ? woodMat : stoneMat;
      addPart(this.pathGroup, SHARED_BOX, mat, x + 0.5, 0.02, y + 0.5, 0.96, 0.05, 0.96, false);
    });
  }

  private syncTrees(sim: ParkSimulation): void {
    if (sim.trees.length === this.lastTreeCount) return;
    this.lastTreeCount = sim.trees.length;

    while (this.treesGroup.children.length > 0) {
      this.treesGroup.remove(this.treesGroup.children[0]);
    }

    const trunkMat = makeMat(0x7c4d2b);
    const leafMatA = makeMat(0x2ea043);
    const leafMatB = makeMat(0x22863a);
    for (const t of sim.trees) {
      const s = t.scale;
      addPart(this.treesGroup, SHARED_CYL, trunkMat, t.x + 0.5, 0.22 * s, t.y + 0.5, 0.14 * s, 0.45 * s, 0.14 * s);
      addPart(this.treesGroup, SHARED_CONE, leafMatA, t.x + 0.5, 0.62 * s, t.y + 0.5, 0.56 * s, 0.62 * s, 0.56 * s);
      addPart(this.treesGroup, SHARED_CONE, leafMatB, t.x + 0.5, 0.92 * s, t.y + 0.5, 0.38 * s, 0.45 * s, 0.38 * s);
    }
  }

  private syncBuildings(sim: ParkSimulation, isNight: boolean): void {
    const activeIds = new Set<string>();
    const rebuildAllNight = isNight !== this.wasNight;
    this.wasNight = isNight;

    for (const b of sim.buildings) {
      activeIds.add(b.id);
      const sig = `${b.kind}:${b.x}:${b.y}:${b.width}:${b.height}:${b.rotation}:${b.level}:${b.broken ? 1 : 0}`;
      const existing = this.buildingMeshes.get(b.id);

      if (!existing || existing.sig !== sig || rebuildAllNight) {
        if (existing) {
          this.buildingsGroup.remove(existing.group);
        }
        const grp = buildBuildingMesh3D(b, isNight);
        grp.position.set(b.x, 0, b.y);
        this.buildingsGroup.add(grp);
        this.buildingMeshes.set(b.id, { group: grp, sig });
      }

      const grp = this.buildingMeshes.get(b.id)!.group;
      const content = grp.children[0];
      if (content) {
        const spin = content.getObjectByName('spin');
        if (spin) spin.rotation.y = b.animPhase;
        const wheel = content.getObjectByName('wheel');
        if (wheel) {
          wheel.rotation.z = b.animPhase;
          // Keep Ferris Wheel gondolas upright
          for (let i = 0; i < 6; i++) {
            const cab = wheel.getObjectByName(`cab_${i}`);
            if (cab) cab.rotation.z = -b.animPhase;
          }
        }
        const swing = content.getObjectByName('swing');
        if (swing) swing.rotation.x = Math.sin(b.animPhase) * 0.72;
        const gondola = content.getObjectByName('gondola');
        if (gondola) {
          const t = (Math.sin(b.animPhase) + 1) * 0.5;
          gondola.position.y = b.kind === 'haunted_house' ? 1.7 + t * 0.28 : 0.45 + t * 2.7;
        }
      }
    }

    this.buildingMeshes.forEach((entry, id) => {
      if (!activeIds.has(id)) {
        this.buildingsGroup.remove(entry.group);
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
    } else {
      this.selectionRing.visible = false;
    }
  }

  private syncActorsAndLitter(sim: ParkSimulation): void {
    const activeIds = new Set<string>();
    const isRain = sim.weather === 'rainy';

    for (const s of sim.staff) {
      const key = `staff:${s.id}`;
      activeIds.add(key);
      let grp = this.actorMeshes.get(key);
      if (!grp) {
        grp = new THREE.Group();
        const roleColor =
          s.role === 'janitor' ? 0x2563eb : s.role === 'mechanic' ? 0xea580c : 0x16a34a;
        addPart(grp, SHARED_BOX, makeMat(0x1e293b), -0.05, 0.08, 0, 0.07, 0.16, 0.07);
        addPart(grp, SHARED_BOX, makeMat(0x1e293b), 0.05, 0.08, 0, 0.07, 0.16, 0.07);
        addPart(grp, SHARED_CYL, makeMat(roleColor), 0, 0.25, 0, 0.2, 0.24, 0.2);
        addPart(grp, SHARED_SPHERE, makeMat(0xfde68a), 0, 0.44, 0, 0.18, 0.18, 0.18);
        addPart(grp, SHARED_CYL, makeMat(roleColor), 0, 0.54, 0, 0.21, 0.08, 0.21);
        grp.traverse((o) => {
          o.userData.staffId = s.id;
        });
        this.actorsGroup.add(grp);
        this.actorMeshes.set(key, grp);
      }
      grp.position.set(s.x, 0, s.y);
    }

    for (const v of sim.visitors) {
      if (v.state === 'USING_BUILDING') continue;
      const key = `visitor:${v.id}`;
      activeIds.add(key);
      let grp = this.actorMeshes.get(key);
      if (!grp) {
        grp = new THREE.Group();
        const shirt = new THREE.Color(v.shirtColor).getHex();
        const pants = new THREE.Color(v.pantsColor).getHex();
        const skin = new THREE.Color(v.skinColor).getHex();
        const hair = new THREE.Color(v.hairColor).getHex();
        addPart(grp, SHARED_BOX, makeMat(pants), -0.045, 0.08, 0, 0.065, 0.16, 0.065);
        addPart(grp, SHARED_BOX, makeMat(pants), 0.045, 0.08, 0, 0.065, 0.16, 0.065);
        addPart(grp, SHARED_CYL, makeMat(shirt), 0, 0.24, 0, 0.18, 0.22, 0.18);
        addPart(grp, SHARED_SPHERE, makeMat(skin), 0, 0.42, 0, 0.16, 0.16, 0.16);
        addPart(grp, SHARED_SPHERE, makeMat(hair), 0, 0.48, -0.02, 0.15, 0.1, 0.15);

        const balloon = new THREE.Group();
        balloon.name = 'balloon';
        addPart(balloon, SHARED_CYL, makeMat(0xe5e7eb), 0.14, 0.48, 0, 0.012, 0.42, 0.012, false);
        addPart(balloon, SHARED_SPHERE, makeMat(0xec4899), 0.14, 0.72, 0, 0.16, 0.19, 0.16);
        balloon.visible = false;
        grp.add(balloon);

        const umbrella = new THREE.Group();
        umbrella.name = 'umbrella';
        addPart(umbrella, SHARED_CYL, makeMat(0x334155), 0, 0.5, 0, 0.02, 0.35, 0.02, false);
        addPart(umbrella, SHARED_CONE, makeMat(0x38bdf8), 0, 0.66, 0, 0.42, 0.14, 0.42);
        umbrella.visible = false;
        grp.add(umbrella);

        const needBubble = new THREE.Sprite();
        needBubble.name = 'needBubble';
        needBubble.position.set(0, 0.8, 0);
        needBubble.scale.set(0.38, 0.38, 1);
        needBubble.visible = false;
        grp.add(needBubble);

        grp.traverse((o) => {
          o.userData.visitorId = v.id;
        });
        this.actorsGroup.add(grp);
        this.actorMeshes.set(key, grp);
      }
      const bObj = grp.getObjectByName('balloon');
      if (bObj) bObj.visible = v.hasBalloon;
      const uObj = grp.getObjectByName('umbrella');
      if (uObj) uObj.visible = isRain && v.hasUmbrella;
      const nObj = grp.getObjectByName('needBubble') as THREE.Sprite | undefined;
      if (nObj) {
        const mat = this.getNeedSpriteMaterial(v.urgentNeed);
        if (mat) {
          nObj.material = mat;
          nObj.position.y = isRain && v.hasUmbrella ? 0.96 : 0.78;
          nObj.visible = true;
        } else {
          nObj.visible = false;
        }
      }
      grp.position.set(v.x, 0, v.y);
    }

    this.actorMeshes.forEach((grp, key) => {
      if (!activeIds.has(key)) {
        this.actorsGroup.remove(grp);
        this.actorMeshes.delete(key);
      }
    });

    const activeLitter = new Set<string>();
    sim.litter.forEach((_count, key) => {
      activeLitter.add(key);
      if (!this.litterMeshes.has(key)) {
        const [lx, ly] = key.split(',').map(Number);
        const m = new THREE.Mesh(SHARED_SPHERE, makeMat(0xe5e7eb));
        m.position.set(lx + 0.5, 0.1, ly + 0.5);
        m.scale.set(0.18, 0.12, 0.18);
        m.userData.litterKey = key;
        this.actorsGroup.add(m);
        this.litterMeshes.set(key, m);
      }
    });
    this.litterMeshes.forEach((m, key) => {
      if (!activeLitter.has(key)) {
        this.actorsGroup.remove(m);
        this.litterMeshes.delete(key);
      }
    });
  }

  private syncGhost(sim: ParkSimulation, opts: Render3DOptions): void {
    while (this.ghostGroup.children.length > 0) {
      this.ghostGroup.remove(this.ghostGroup.children[0]);
    }
    const { tool, hoverTile, movingBuildingId, placementRotation } = opts;
    if (!hoverTile || tool === 'select') return;

    if (tool === 'demolish') {
      const m = new THREE.Mesh(
        SHARED_BOX,
        new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.45 })
      );
      m.position.set(hoverTile.x + 0.5, 0.15, hoverTile.y + 0.5);
      m.scale.set(0.95, 0.25, 0.95);
      this.ghostGroup.add(m);
      return;
    }

    if (tool === 'path') {
      const ok = sim.checkPlacement('path', hoverTile.x, hoverTile.y, opts.pathStyle).valid;
      const m = new THREE.Mesh(
        SHARED_BOX,
        new THREE.MeshBasicMaterial({
          color: ok ? 0x22c55e : 0xef4444,
          transparent: true,
          opacity: 0.48,
        })
      );
      m.position.set(hoverTile.x + 0.5, 0.08, hoverTile.y + 0.5);
      m.scale.set(0.94, 0.1, 0.94);
      this.ghostGroup.add(m);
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

    if (!kind) return;

    const color = valid ? 0x22c55e : 0xef4444;
    const box = new THREE.Mesh(
      SHARED_BOX,
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.42 })
    );
    box.position.set(hoverTile.x + width * 0.5, 0.45, hoverTile.y + height * 0.5);
    box.scale.set(width * 0.94, 0.85, height * 0.94);
    this.ghostGroup.add(box);

    // Directional front arrow
    const arrow = new THREE.Mesh(
      SHARED_CONE,
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    const dirOffsets: Record<BuildingRotation, [number, number, number]> = {
      0: [0, height * 0.5 + 0.25, Math.PI / 2],
      1: [-width * 0.5 - 0.25, 0, -Math.PI / 2],
      2: [0, -height * 0.5 - 0.25, -Math.PI / 2],
      3: [width * 0.5 + 0.25, 0, Math.PI / 2],
    };
    const [ox, oz] = dirOffsets[placementRotation];
    arrow.position.set(hoverTile.x + width * 0.5 + ox, 0.28, hoverTile.y + height * 0.5 + oz);
    arrow.scale.set(0.28, 0.36, 0.28);
    if (placementRotation === 0) arrow.rotation.x = Math.PI / 2;
    else if (placementRotation === 2) arrow.rotation.x = -Math.PI / 2;
    else if (placementRotation === 1) arrow.rotation.z = Math.PI / 2;
    else arrow.rotation.z = -Math.PI / 2;
    this.ghostGroup.add(arrow);
  }

  public render(sim: ParkSimulation, opts: Render3DOptions): void {
    this.applyCamera(opts.camera);
    const isNight = this.updateAtmosphere(sim);
    this.syncTerrain(sim);
    this.syncPaths(sim);
    this.syncTrees(sim);
    this.syncBuildings(sim, isNight);
    this.syncActorsAndLitter(sim);
    this.syncGhost(sim, opts);
    this.renderer.render(this.scene, this.camera);
  }

  public pickGroundTile(
    clientX: number,
    clientY: number,
    rect: DOMRect
  ): GridPoint | null {
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
      return null;
    }
    return { x: Math.floor(hit.x), y: Math.floor(hit.z) };
  }

  public pickAtScreen(
    clientX: number,
    clientY: number,
    rect: DOMRect,
    sim: ParkSimulation
  ): Pick3DResult {
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);

    const actorHits = this.raycaster.intersectObjects(this.actorsGroup.children, true);
    for (const h of actorHits) {
      if (h.object.userData.staffId) {
        return { type: 'staff', id: h.object.userData.staffId };
      }
      if (h.object.userData.visitorId) {
        return { type: 'visitor', id: h.object.userData.visitorId };
      }
      if (h.object.userData.litterKey) {
        const [lx, ly] = (h.object.userData.litterKey as string).split(',').map(Number);
        return { type: 'litter', x: lx, y: ly };
      }
    }

    const buildingHits = this.raycaster.intersectObjects(this.buildingsGroup.children, true);
    for (const h of buildingHits) {
      if (h.object.userData.buildingId) {
        const b = sim.buildings.find((item) => item.id === h.object.userData.buildingId);
        return {
          type: 'building',
          id: h.object.userData.buildingId,
          tile: b ? { x: b.x, y: b.y } : { x: Math.floor(h.point.x), y: Math.floor(h.point.z) },
        };
      }
    }

    const tile = this.pickGroundTile(clientX, clientY, rect);
    return tile ? { type: 'ground', tile } : null;
  }

  public dispose(): void {
    this.renderer.dispose();
  }
}

const thumbCache = new Map<string, string>();
let thumbRenderer: THREE.WebGLRenderer | null = null;
let thumbScene: THREE.Scene | null = null;
let thumbCamera: THREE.PerspectiveCamera | null = null;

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
  thumbCache.set(kind, dataUrl);
  return dataUrl;
}
