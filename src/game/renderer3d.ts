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
  BuildingInstance,
  BuildingKind,
  BuildingRotation,
  GridPoint,
  PathStyle,
  ToolId,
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
  // Right vector on XZ plane for current yaw
  const rightX = Math.cos(cam.yaw);
  const rightZ = -Math.sin(cam.yaw);
  // Forward vector on XZ plane (towards lookAt target)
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
const SHARED_CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
const SHARED_CONE = new THREE.ConeGeometry(0.5, 1, 12);
const SHARED_SPHERE = new THREE.SphereGeometry(0.5, 10, 8);
const SHARED_TORUS = new THREE.TorusGeometry(0.5, 0.08, 8, 20);

function makeMat(color: number, roughness = 0.65, metalness = 0.05): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function makeEmissiveMat(
  color: number,
  emissive: number,
  emissiveIntensity = 0.65
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    roughness: 0.4,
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

  // Base pad for rides & shops
  const kind: BuildingKind = b.kind;
  const baseMat = makeMat(
    isRideKind(kind)
      ? 0xe2dccb
      : isShopKind(kind)
        ? 0xefe7d6
        : 0xdad2bf,
    0.85
  );

  if (kind !== 'flower_bed' && kind !== 'park_tree' && kind !== 'cherry_tree' && kind !== 'hedge_fence' && kind !== 'lamp_post' && kind !== 'trash_bin' && kind !== 'bench' && kind !== 'picnic_table') {
    addPart(content, SHARED_BOX, baseMat, 0, 0.05, 0, w * 0.94, 0.1, h * 0.94, false);
  }

  switch (kind) {
    case 'entrance': {
      const pillarMat = makeMat(0xe8dcc4);
      const archMat = makeMat(0xe54d3c);
      const goldMat = makeMat(0xf59e0b, 0.4, 0.25);
      addPart(content, SHARED_BOX, pillarMat, -0.35, 0.55, 0, 0.2, 1.0, 0.22);
      addPart(content, SHARED_BOX, pillarMat, 0.35, 0.55, 0, 0.2, 1.0, 0.22);
      addPart(content, SHARED_BOX, archMat, 0, 1.12, 0, 0.98, 0.24, 0.26);
      addPart(content, SHARED_BOX, goldMat, 0, 1.3, 0, 0.55, 0.14, 0.16);
      break;
    }

    case 'carousel': {
      const deckMat = makeMat(0xd99b52);
      const poleMat = makeMat(0xfacc15, 0.3, 0.4);
      const roofMat = makeMat(0xe54d3c);
      const trimMat = makeMat(0xfffdf7);
      const spin = new THREE.Group();
      spin.name = 'spin';
      addPart(spin, SHARED_CYL, deckMat, 0, 0.18, 0, 1.6, 0.16, 1.6);
      addPart(spin, SHARED_CYL, poleMat, 0, 0.72, 0, 0.18, 1.0, 0.18);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        addPart(
          spin,
          SHARED_CYL,
          poleMat,
          Math.cos(a) * 0.56,
          0.62,
          Math.sin(a) * 0.56,
          0.06,
          0.75,
          0.06
        );
        addPart(
          spin,
          SHARED_BOX,
          i % 2 === 0 ? trimMat : roofMat,
          Math.cos(a) * 0.56,
          0.42,
          Math.sin(a) * 0.56,
          0.2,
          0.18,
          0.14
        );
      }
      addPart(spin, SHARED_CONE, roofMat, 0, 1.38, 0, 1.75, 0.72, 1.75);
      addPart(spin, SHARED_SPHERE, poleMat, 0, 1.78, 0, 0.18, 0.18, 0.18);
      content.add(spin);
      break;
    }

    case 'teacups': {
      const saucerMat = makeMat(0xf3e8ff);
      const rimMat = makeMat(0xa855f7);
      const spin = new THREE.Group();
      spin.name = 'spin';
      addPart(spin, SHARED_CYL, saucerMat, 0, 0.14, 0, 1.7, 0.12, 1.7);
      addPart(spin, SHARED_CYL, rimMat, 0, 0.42, 0, 0.36, 0.45, 0.36);
      const cupColors = [0xec4899, 0x38bdf8, 0xf59e0b, 0x22c55e];
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        addPart(
          spin,
          SHARED_CYL,
          makeMat(cupColors[i]),
          Math.cos(a) * 0.55,
          0.34,
          Math.sin(a) * 0.55,
          0.38,
          0.32,
          0.38
        );
      }
      content.add(spin);
      break;
    }

    case 'ferris_wheel': {
      const legMat = makeMat(0x475569, 0.5, 0.3);
      const ringMat = makeMat(0x2e86de, 0.4, 0.25);
      const hubMat = makeMat(0xf2a922);
      addPart(content, SHARED_BOX, legMat, -0.55, 0.85, 0, 0.12, 1.65, 0.45);
      addPart(content, SHARED_BOX, legMat, 0.55, 0.85, 0, 0.12, 1.65, 0.45);
      const wheel = new THREE.Group();
      wheel.name = 'wheel';
      wheel.position.set(0, 1.65, 0);
      addPart(wheel, SHARED_TORUS, ringMat, 0, 0, 0, 1.25, 1.25, 1.25);
      addPart(wheel, SHARED_CYL, hubMat, 0, 0, 0, 0.24, 0.7, 0.24).rotation.x = Math.PI / 2;
      const cabColors = [0xe54d3c, 0x22a06b, 0xf2a922, 0x38bdf8, 0xa855f7, 0xf472b6];
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        addPart(
          wheel,
          SHARED_BOX,
          makeMat(cabColors[i]),
          Math.cos(a) * 1.25,
          Math.sin(a) * 1.25,
          0,
          0.26,
          0.28,
          0.34
        );
      }
      content.add(wheel);
      break;
    }

    case 'drop_tower': {
      const spireMat = makeMat(0x64748b, 0.4, 0.4);
      const topMat = makeMat(0xf59e0b);
      const carMat = makeMat(0x0ea5e9);
      addPart(content, SHARED_BOX, spireMat, 0, 1.85, 0, 0.38, 3.6, 0.38);
      addPart(content, SHARED_SPHERE, topMat, 0, 3.72, 0, 0.42, 0.34, 0.42);
      const gondola = new THREE.Group();
      gondola.name = 'gondola';
      gondola.position.set(0, 0.9, 0);
      addPart(gondola, SHARED_CYL, carMat, 0, 0, 0, 1.05, 0.26, 1.05);
      content.add(gondola);
      break;
    }

    case 'panoramic_tower': {
      const spireMat = makeMat(0x0d9488, 0.4, 0.3);
      const topMat = makeMat(0xfacc15);
      const ringMat = makeMat(0x14b8a6);
      addPart(content, SHARED_CYL, spireMat, 0, 1.65, 0, 0.32, 3.2, 0.32);
      addPart(content, SHARED_CONE, topMat, 0, 3.4, 0, 0.46, 0.42, 0.46);
      const gondola = new THREE.Group();
      gondola.name = 'gondola';
      gondola.position.set(0, 1.4, 0);
      addPart(gondola, SHARED_CYL, ringMat, 0, 0, 0, 1.15, 0.24, 1.15);
      content.add(gondola);
      break;
    }

    case 'viking_ship': {
      const frameMat = makeMat(0x7a4f2b);
      const boatMat = makeMat(0x8b4513);
      const trimMat = makeMat(0xf2a922);
      addPart(content, SHARED_BOX, frameMat, -0.65, 1.05, 0, 0.14, 2.0, 0.65);
      addPart(content, SHARED_BOX, frameMat, 0.65, 1.05, 0, 0.14, 2.0, 0.65);
      addPart(content, SHARED_CYL, trimMat, 0, 2.05, 0, 0.16, 1.45, 0.16).rotation.z =
        Math.PI / 2;
      const swing = new THREE.Group();
      swing.name = 'swing';
      swing.position.set(0, 2.05, 0);
      addPart(swing, SHARED_BOX, frameMat, 0, -0.65, -0.22, 0.08, 1.3, 0.08);
      addPart(swing, SHARED_BOX, frameMat, 0, -0.65, 0.22, 0.08, 1.3, 0.08);
      addPart(swing, SHARED_BOX, boatMat, 0, -1.35, 0, 0.55, 0.36, 1.5);
      addPart(swing, SHARED_CONE, trimMat, 0, -1.15, 0.8, 0.26, 0.34, 0.26);
      addPart(swing, SHARED_CONE, trimMat, 0, -1.15, -0.8, 0.26, 0.34, 0.26);
      content.add(swing);
      break;
    }

    case 'roller_coaster':
    case 'mega_looping': {
      const isLoop = kind === 'mega_looping';
      const trackMat = makeMat(isLoop ? 0xe11d48 : 0xf29f05, 0.4, 0.2);
      const supportMat = makeMat(0x64748b);
      const carMat = makeMat(isLoop ? 0xfacc15 : 0xe54d3c);
      addPart(content, SHARED_BOX, supportMat, -0.9, 0.65, -0.6, 0.1, 1.2, 0.1);
      addPart(content, SHARED_BOX, supportMat, 0.9, 0.65, 0.6, 0.1, 1.2, 0.1);
      addPart(content, SHARED_BOX, supportMat, 0, 0.85, 0, 0.1, 1.6, 0.1);
      addPart(content, SHARED_TORUS, trackMat, 0, 1.25, 0, isLoop ? 1.0 : 1.1, isLoop ? 1.2 : 0.85, 1.0);
      addPart(content, SHARED_BOX, trackMat, 0, 0.22, 0, w * 0.85, 0.14, 0.4);
      const spin = new THREE.Group();
      spin.name = 'spin';
      addPart(spin, SHARED_BOX, carMat, 0.75, 0.45, 0, 0.34, 0.22, 0.24);
      content.add(spin);
      break;
    }

    case 'bumper_cars': {
      addPart(content, SHARED_BOX, makeMat(0x334155), 0, 0.18, 0, w * 0.88, 0.16, h * 0.88);
      addPart(content, SHARED_BOX, makeMat(0x9333ea), 0, 0.95, 0, w * 0.9, 0.24, h * 0.9);
      addPart(content, SHARED_BOX, makeMat(0xfacc15), 0, 1.12, 0, w * 0.78, 0.08, h * 0.78);
      for (const sx of [-0.7, 0.7]) {
        for (const sz of [-0.7, 0.7]) {
          addPart(content, SHARED_CYL, makeMat(0x64748b), sx, 0.55, sz, 0.1, 0.75, 0.1);
        }
      }
      break;
    }

    case 'haunted_house': {
      addPart(content, SHARED_BOX, makeMat(0x5b21b6), 0, 0.62, 0, w * 0.82, 1.05, h * 0.82);
      addPart(content, SHARED_CONE, makeMat(0x312e81), 0, 1.48, 0, w * 0.9, 0.75, h * 0.9);
      const winMat = makeEmissiveMat(0xa3e635, 0xa3e635, 0.75);
      addPart(content, SHARED_BOX, winMat, -0.35, 0.65, h * 0.42, 0.24, 0.28, 0.06);
      addPart(content, SHARED_BOX, winMat, 0.35, 0.65, h * 0.42, 0.24, 0.28, 0.06);
      break;
    }

    case 'cinema_4d': {
      addPart(content, SHARED_BOX, makeMat(0x0f172a), 0, 0.42, 0, w * 0.86, 0.65, h * 0.86);
      addPart(content, SHARED_SPHERE, makeMat(0x0284c7), 0, 0.78, 0, w * 0.72, 0.65, h * 0.72);
      addPart(
        content,
        SHARED_TORUS,
        makeEmissiveMat(0x38bdf8, 0x38bdf8, 0.55),
        0,
        0.78,
        0,
        w * 0.42,
        w * 0.42,
        w * 0.42
      ).rotation.x = Math.PI / 2;
      break;
    }

    case 'water_splash': {
      addPart(content, SHARED_BOX, makeMat(0x0284c7), 0, 0.16, 0, w * 0.88, 0.16, h * 0.88);
      addPart(content, SHARED_BOX, makeMat(0x475569), -0.55, 0.72, -0.45, 0.65, 1.25, 0.65);
      const chute = addPart(content, SHARED_BOX, makeMat(0x38bdf8), 0.15, 0.68, 0.15, 0.45, 0.14, 1.65);
      chute.rotation.x = 0.55;
      chute.rotation.y = 0.65;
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
        addPart(content, SHARED_CYL, makeMat(0xea580c), 0, 0.72, 0, 0.28, 1.35, 0.28);
        addPart(spin, SHARED_CONE, makeMat(c1), 0, 1.48, 0, 1.65, 0.55, 1.65);
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2;
          addPart(spin, SHARED_SPHERE, makeMat(c2), Math.cos(a) * 0.72, 0.95, Math.sin(a) * 0.72, 0.2, 0.2, 0.2);
        }
      } else if (kind === 'samba_disc') {
        addPart(spin, SHARED_CYL, makeMat(c1), 0, 0.35, 0, 1.65, 0.22, 1.65);
        addPart(spin, SHARED_TORUS, makeMat(c2), 0, 0.45, 0, 0.8, 0.8, 0.8).rotation.x = Math.PI / 2;
      } else if (kind === 'kamikaze') {
        addPart(content, SHARED_BOX, makeMat(0x475569), 0, 1.1, -0.45, 0.2, 2.1, 0.2);
        addPart(content, SHARED_BOX, makeMat(0x475569), 0, 1.1, 0.45, 0.2, 2.1, 0.2);
        addPart(spin, SHARED_BOX, makeMat(c1), 0, 1.4, 0, 0.22, 1.85, 0.22);
        addPart(spin, SHARED_BOX, makeMat(c2), 0, 0.5, 0, 0.65, 0.28, 0.38);
      } else if (kind === 'space_simulator') {
        addPart(content, SHARED_CYL, makeMat(0xcbd5e1), 0, 0.35, 0, 1.5, 0.45, 1.5);
        addPart(content, SHARED_SPHERE, makeMat(c1), 0, 0.65, 0, 1.1, 0.6, 1.1);
        addPart(content, SHARED_SPHERE, makeEmissiveMat(c2, c2, 0.5), 0.25, 0.78, 0.25, 0.5, 0.3, 0.5);
      } else if (kind === 'rainbow_slide') {
        addPart(content, SHARED_BOX, makeMat(c1), -0.45, 0.72, 0, 0.55, 1.3, 1.1);
        const s = addPart(content, SHARED_BOX, makeMat(c2), 0.28, 0.62, 0, 1.25, 0.14, 0.95);
        s.rotation.z = -0.62;
      } else if (kind === 'mirror_maze') {
        addPart(content, SHARED_BOX, makeMat(c2), 0, 0.52, 0, w * 0.82, 0.85, h * 0.82);
        addPart(content, SHARED_CONE, makeMat(c1), 0, 1.22, 0, w * 0.9, 0.6, h * 0.9);
      } else {
        // mini_train
        addPart(content, SHARED_TORUS, makeMat(0x475569), 0, 0.14, 0, 0.85, 0.85, 0.85).rotation.x = Math.PI / 2;
        addPart(spin, SHARED_BOX, makeMat(c1), 0.75, 0.32, 0, 0.32, 0.28, 0.42);
        addPart(spin, SHARED_CYL, makeMat(c2), 0.75, 0.5, 0.1, 0.12, 0.2, 0.12);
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
      addPart(content, SHARED_BOX, makeMat(0xfff7e6), 0, 0.38, 0, 0.72, 0.58, 0.72);
      addPart(content, SHARED_BOX, makeMat(bodyC), 0, 0.24, 0.34, 0.74, 0.24, 0.12);
      addPart(content, SHARED_BOX, makeMat(roofC), 0, 0.74, 0, 0.86, 0.18, 0.86);
      addPart(content, SHARED_SPHERE, makeMat(bodyC), 0, 0.98, 0, 0.28, 0.28, 0.28);
      break;
    }

    case 'restroom': {
      addPart(content, SHARED_BOX, makeMat(0xf5efe2), 0, 0.38, 0, 0.76, 0.58, 0.76);
      addPart(content, SHARED_BOX, makeMat(0x2a9d8f), 0, 0.72, 0, 0.84, 0.16, 0.84);
      break;
    }

    case 'trash_bin': {
      addPart(content, SHARED_CYL, makeMat(0x3b82f6), 0, 0.24, 0, 0.3, 0.42, 0.3);
      addPart(content, SHARED_SPHERE, makeMat(0xcbd5e1), 0, 0.47, 0, 0.31, 0.18, 0.31);
      break;
    }

    case 'flower_bed': {
      addPart(content, SHARED_BOX, makeMat(0x8c6239), 0, 0.1, 0, 0.74, 0.18, 0.74);
      addPart(content, SHARED_BOX, makeMat(0x22c55e), 0, 0.22, 0, 0.64, 0.1, 0.64);
      addPart(content, SHARED_SPHERE, makeMat(0xec4899), -0.15, 0.32, -0.1, 0.16, 0.16, 0.16);
      addPart(content, SHARED_SPHERE, makeMat(0xf59e0b), 0.15, 0.34, 0.1, 0.16, 0.16, 0.16);
      addPart(content, SHARED_SPHERE, makeMat(0xa855f7), 0.02, 0.32, -0.18, 0.15, 0.15, 0.15);
      break;
    }

    case 'park_tree':
    case 'cherry_tree': {
      const leafMat = makeMat(kind === 'cherry_tree' ? 0xf472b6 : 0x22c55e);
      const leafMat2 = makeMat(kind === 'cherry_tree' ? 0xf9a8d4 : 0x16a34a);
      addPart(content, SHARED_CYL, makeMat(0x7c4d2b), 0, 0.3, 0, 0.16, 0.6, 0.16);
      addPart(content, SHARED_SPHERE, leafMat, 0, 0.78, 0, 0.62, 0.56, 0.62);
      addPart(content, SHARED_SPHERE, leafMat2, 0.14, 0.92, -0.1, 0.42, 0.38, 0.42);
      break;
    }

    case 'bench': {
      addPart(content, SHARED_BOX, makeMat(0xb77942), 0, 0.2, 0, 0.66, 0.08, 0.28);
      addPart(content, SHARED_BOX, makeMat(0xc68b53), 0, 0.34, -0.11, 0.66, 0.2, 0.06);
      addPart(content, SHARED_BOX, makeMat(0x334155), -0.24, 0.1, 0, 0.07, 0.2, 0.24);
      addPart(content, SHARED_BOX, makeMat(0x334155), 0.24, 0.1, 0, 0.07, 0.2, 0.24);
      break;
    }

    case 'picnic_table':
    case 'food_court_umbrella': {
      addPart(content, SHARED_BOX, makeMat(0xb77942), 0, 0.24, 0, 0.66, 0.08, 0.44);
      addPart(content, SHARED_BOX, makeMat(0x9a6332), 0, 0.14, -0.28, 0.64, 0.06, 0.12);
      addPart(content, SHARED_BOX, makeMat(0x9a6332), 0, 0.14, 0.28, 0.64, 0.06, 0.12);
      if (kind === 'food_court_umbrella') {
        addPart(content, SHARED_CYL, makeMat(0x64748b), 0, 0.52, 0, 0.06, 0.62, 0.06);
        addPart(content, SHARED_CONE, makeMat(0xe54d3c), 0, 0.9, 0, 0.85, 0.26, 0.85);
      }
      break;
    }

    case 'lamp_post': {
      addPart(content, SHARED_CYL, makeMat(0x334155), 0, 0.48, 0, 0.08, 0.95, 0.08);
      addPart(
        content,
        SHARED_SPHERE,
        isNight ? makeEmissiveMat(0xfef08a, 0xfde047, 1.4) : makeMat(0xfef08a),
        0,
        1.0,
        0,
        0.22,
        0.22,
        0.22
      );
      break;
    }

    case 'fountain':
    case 'light_fountain':
    case 'koi_pond': {
      addPart(content, SHARED_CYL, makeMat(0xcbd5e1), 0, 0.16, 0, 0.84, 0.2, 0.84);
      addPart(
        content,
        SHARED_CYL,
        kind === 'light_fountain' && isNight
          ? makeEmissiveMat(0x38bdf8, 0x38bdf8, 0.8)
          : makeMat(0x38bdf8),
        0,
        0.24,
        0,
        0.72,
        0.08,
        0.72
      );
      if (kind !== 'koi_pond') {
        addPart(content, SHARED_CYL, makeMat(0x94a3b8), 0, 0.45, 0, 0.2, 0.45, 0.2);
        addPart(content, SHARED_SPHERE, makeEmissiveMat(0xbae6fd, 0x38bdf8, 0.35), 0, 0.74, 0, 0.28, 0.28, 0.28);
      }
      break;
    }

    case 'statue':
    case 'sun_obelisk': {
      addPart(content, SHARED_BOX, makeMat(0xcbd5e1), 0, 0.22, 0, 0.56, 0.32, 0.56);
      if (kind === 'sun_obelisk') {
        addPart(content, SHARED_CONE, makeMat(0xf59e0b, 0.3, 0.4), 0, 0.88, 0, 0.36, 1.05, 0.36);
      } else {
        addPart(content, SHARED_CYL, makeMat(0xf59e0b, 0.3, 0.4), 0, 0.66, 0, 0.26, 0.55, 0.26);
        addPart(content, SHARED_SPHERE, makeMat(0xfacc15, 0.3, 0.4), 0, 1.04, 0, 0.28, 0.28, 0.28);
      }
      break;
    }

    default: {
      // hedge_fence, park_map, park_arch, festival_banners, garden_gazebo
      const cMap: Record<string, number> = {
        hedge_fence: 0x22a06b,
        park_map: 0x3b82f6,
        park_arch: 0xe54d3c,
        festival_banners: 0xf59e0b,
        garden_gazebo: 0x10b981,
      };
      addPart(
        content,
        SHARED_BOX,
        makeMat(cMap[kind] ?? 0x22a06b),
        0,
        0.45,
        0,
        w * 0.7,
        0.75,
        h * 0.7
      );
      break;
    }
  }

  // Tag every child mesh for instant 3D raycasting back to buildingId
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
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9bd6f2);
    this.scene.fog = new THREE.Fog(0x9bd6f2, 34, 72);

    this.camera = new THREE.PerspectiveCamera(44, 1, 0.3, 140);

    this.hemiLight = new THREE.HemisphereLight(0xfffaf0, 0x5c7c48, 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e0, 1.45);
    this.sunLight.position.set(22, 32, 18);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 85;
    this.sunLight.shadow.camera.left = -24;
    this.sunLight.shadow.camera.right = 24;
    this.sunLight.shadow.camera.top = 24;
    this.sunLight.shadow.camera.bottom = -24;
    this.sunLight.shadow.bias = -0.0008;
    this.scene.add(this.sunLight);

    this.scene.add(this.terrainGroup);
    this.scene.add(this.pathGroup);
    this.scene.add(this.treesGroup);
    this.scene.add(this.buildingsGroup);
    this.scene.add(this.actorsGroup);
    this.scene.add(this.ghostGroup);

    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.55, 24),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide })
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.position.y = 0.04;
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
    let sunIntensity = 1.45;
    let hemiIntensity = 0.92;
    let isNight = false;

    if (frac >= 0.78) {
      skyColor = 0x1e2948;
      sunIntensity = 0.55;
      hemiIntensity = 0.48;
      isNight = true;
    } else if (frac >= 0.62) {
      skyColor = 0xe89c78;
      sunIntensity = 1.1;
      hemiIntensity = 0.75;
    } else if (isRain) {
      skyColor = 0x7b96ad;
      sunIntensity = 0.9;
      hemiIntensity = 0.78;
    }

    (this.scene.background as THREE.Color).setHex(skyColor);
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.setHex(skyColor);
    }
    this.sunLight.intensity = sunIntensity;
    this.hemiLight.intensity = hemiIntensity;
    return isNight;
  }

  private syncTerrain(sim: ParkSimulation): void {
    const plots = getVisiblePlots(sim.unlockedPlots);
    const sig = plots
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
    const borderMat = makeMat(0xf59e0b, 0.6);

    for (const p of plots) {
      const unlocked = sim.unlockedPlots.has(p.id);
      const plotCenterX = p.x + p.width * 0.5;
      const plotCenterZ = p.y + p.height * 0.5;

      // Earth base slab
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
        // Subtle corner markers
        addPart(this.terrainGroup, SHARED_BOX, borderMat, plotCenterX, 0.02, p.y + 0.08, p.width - 0.2, 0.03, 0.08, false);
        addPart(this.terrainGroup, SHARED_BOX, borderMat, plotCenterX, 0.02, p.y + p.height - 0.08, p.width - 0.2, 0.03, 0.08, false);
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
    const leafMat = makeMat(0x2ea043);
    for (const t of sim.trees) {
      const s = t.scale;
      addPart(this.treesGroup, SHARED_CYL, trunkMat, t.x + 0.5, 0.22 * s, t.y + 0.5, 0.14 * s, 0.45 * s, 0.14 * s);
      addPart(this.treesGroup, SHARED_CONE, leafMat, t.x + 0.5, 0.65 * s, t.y + 0.5, 0.55 * s, 0.72 * s, 0.55 * s);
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

      // Animate moving parts
      const grp = this.buildingMeshes.get(b.id)!.group;
      const content = grp.children[0];
      if (content) {
        const spin = content.getObjectByName('spin');
        if (spin) spin.rotation.y = b.animPhase;
        const wheel = content.getObjectByName('wheel');
        if (wheel) wheel.rotation.z = b.animPhase;
        const swing = content.getObjectByName('swing');
        if (swing) swing.rotation.x = Math.sin(b.animPhase) * 0.72;
        const gondola = content.getObjectByName('gondola');
        if (gondola) {
          const t = (Math.sin(b.animPhase) + 1) * 0.5;
          gondola.position.y = 0.45 + t * 2.55;
        }
      }
    }

    this.buildingMeshes.forEach((entry, id) => {
      if (!activeIds.has(id)) {
        this.buildingsGroup.remove(entry.group);
        this.buildingMeshes.delete(id);
      }
    });

    // Selection ring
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

    // Staff
    for (const s of sim.staff) {
      const key = `staff:${s.id}`;
      activeIds.add(key);
      let grp = this.actorMeshes.get(key);
      if (!grp) {
        grp = new THREE.Group();
        const roleColor =
          s.role === 'janitor' ? 0x2563eb : s.role === 'mechanic' ? 0xea580c : 0x16a34a;
        addPart(grp, SHARED_CYL, makeMat(roleColor), 0, 0.22, 0, 0.2, 0.34, 0.2);
        addPart(grp, SHARED_SPHERE, makeMat(0xfde68a), 0, 0.46, 0, 0.18, 0.18, 0.18);
        addPart(grp, SHARED_CYL, makeMat(roleColor), 0, 0.56, 0, 0.21, 0.08, 0.21);
        grp.traverse((o) => {
          o.userData.staffId = s.id;
        });
        this.actorsGroup.add(grp);
        this.actorMeshes.set(key, grp);
      }
      grp.position.set(s.x, 0, s.y);
    }

    // Visitors
    for (const v of sim.visitors) {
      if (v.state === 'USING_BUILDING') continue;
      const key = `visitor:${v.id}`;
      activeIds.add(key);
      let grp = this.actorMeshes.get(key);
      if (!grp) {
        grp = new THREE.Group();
        const shirt = new THREE.Color(v.shirtColor).getHex();
        const skin = new THREE.Color(v.skinColor).getHex();
        addPart(grp, SHARED_CYL, makeMat(shirt), 0, 0.2, 0, 0.18, 0.3, 0.18);
        addPart(grp, SHARED_SPHERE, makeMat(skin), 0, 0.42, 0, 0.16, 0.16, 0.16);
        grp.traverse((o) => {
          o.userData.visitorId = v.id;
        });
        this.actorsGroup.add(grp);
        this.actorMeshes.set(key, grp);
      }
      grp.position.set(v.x, 0, v.y);
    }

    this.actorMeshes.forEach((grp, key) => {
      if (!activeIds.has(key)) {
        this.actorsGroup.remove(grp);
        this.actorMeshes.delete(key);
      }
    });

    // Litter
    const activeLitter = new Set<string>();
    sim.litter.forEach((_count, key) => {
      activeLitter.add(key);
      if (!this.litterMeshes.has(key)) {
        const [lx, ly] = key.split(',').map(Number);
        const m = new THREE.Mesh(SHARED_SPHERE, makeMat(0xe5e7eb));
        m.position.set(lx + 0.5, 0.12, ly + 0.5);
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
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.45 })
    );
    box.position.set(hoverTile.x + width * 0.5, 0.45, hoverTile.y + height * 0.5);
    box.scale.set(width * 0.94, 0.85, height * 0.94);
    this.ghostGroup.add(box);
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

    // 1. Actors & litter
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

    // 2. Buildings (exact 3D mesh intersection)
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

    // 3. Ground plane
    const tile = this.pickGroundTile(clientX, clientY, rect);
    return tile ? { type: 'ground', tile } : null;
  }

  public dispose(): void {
    this.renderer.dispose();
  }
}
