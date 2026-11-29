import * as THREE from 'three';
import type { WorldPin } from './Minimap';
import { createDesertSandPBR } from '../core/textures';

/** 420m × 420m playable world (was 240m × 240m). */
export const WORLD_BOUND = 200;

/** Southern sea starts here (beach -> shallow -> deep). */
export const COAST_Z = 112;

export type RegionId = 'bazaar' | 'cave' | 'terrace' | 'palace' | 'harbor' | 'canyon' | 'ruins' | 'sky';

export interface RegionAnchor {
  id: RegionId;
  label: string;
  center: { x: number; z: number };
  radius: number;
}

/** Zone centers used by the streaming loader (加载/激活半径). */
export const REGION_ANCHORS: Record<RegionId, RegionAnchor> = {
  bazaar: { id: 'bazaar', label: '暮色集市', center: { x: 0, z: 8 }, radius: 70 },
  cave: { id: 'cave', label: '奇迹狮窟', center: { x: 66, z: -16 }, radius: 70 },
  terrace: { id: 'terrace', label: '月光露台', center: { x: -48, z: -10 }, radius: 60 },
  palace: { id: 'palace', label: '白玉王宫', center: { x: 0, z: -68 }, radius: 80 },
  harbor: { id: 'harbor', label: '新月商港', center: { x: 0, z: 104 }, radius: 90 },
  canyon: { id: 'canyon', label: '枯骨峡谷', center: { x: -100, z: 82 }, radius: 90 },
  ruins: { id: 'ruins', label: '星象遗迹', center: { x: -105, z: -82 }, radius: 90 },
  sky: { id: 'sky', label: '云海浮岛', center: { x: -20, z: 34 }, radius: 110 }
};

export const HARBOR_ANCHOR = {
  quay: { x: 0, z: 102 },
  pier: { x: 8, z: 130 },
  lighthouse: { x: -36, z: 122 },
  sailor: { x: -6, z: 96 },
  shipA: { x: 22, z: 140 },
  shipB: { x: -12, z: 148 }
};

export const CANYON_ANCHOR = {
  floor: { x: -100, z: 82, y: -3.1 },
  camp: { x: -96, z: 78 },
  barricade: { x: 46, z: -4 },
  ambush: { x: -78, z: 62 },
  lookout: { x: -114, z: 92 }
};

export const RUINS_ANCHOR = {
  temple: { x: -105, z: -86, y: 1.2 },
  sundial: { x: -105, z: -76, y: 1.2 },
  hatch: { x: -122, z: -70, y: 1.2 },
  astronomer: { x: -100, z: -70, y: 1.2 }
};

export interface SkyIsleSpec {
  id: string;
  x: number;
  z: number;
  y: number;
  radius: number;
}

export const SKY_ISLES: SkyIsleSpec[] = [
  { id: 'isle_a', x: -24, z: 34, y: 24, radius: 13 },
  { id: 'isle_b', x: 8, z: 50, y: 30, radius: 14 },
  { id: 'isle_c', x: -48, z: 24, y: 36, radius: 11 }
];

/** Shrine island used as the final stop of the dual magic-carpet date. */
export const SKY_SHRINE = SKY_ISLES[1];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Analytic fallback terrain for the 420m world.
 *
 * This is only the *collision/height placeholder* until the sculpted
 * `terrain_*.glb` tiles stream in: once they exist, `GroundHeightField` bakes
 * their real surfaces with raycasts and overrides this function cell by cell.
 */
export function analyticGroundY(x: number, z: number): number {
  const distPlaza = Math.hypot(x, z);
  let y = 0;

  // --- rolling golden dunes outside the paved core -------------------------
  const duneMask = smoothstep(30, 90, distPlaza) * smoothstep(COAST_Z + 16, COAST_Z - 6, z);
  if (duneMask > 0.001) {
    const d1 = Math.sin(x * 0.038) * Math.cos(z * 0.041) * 2.6;
    const d2 = Math.sin((x + z) * 0.024 + 1.1) * 1.9;
    const d3 = Math.cos(x * 0.085 + z * 0.05) * 0.55;
    y += (d1 + d2 + d3) * duneMask;
  }

  // --- eastern oasis basin -------------------------------------------------
  const distOasis = Math.hypot(x - 42, z - 18);
  if (distOasis < 17) {
    const basin = 1 - smoothstep(6, 17, distOasis);
    y = y * (1 - basin) + -0.45 * basin;
  }

  // --- Lion Cave plateau + interior dais -----------------------------------
  if (x >= 50 && x <= 112 && z >= -40 && z <= 6) {
    const inVault = smoothstep(50, 58, x) * (1 - smoothstep(2, 16, Math.abs(z + 16) - 8));
    y = y * (1 - inVault) + 0.06 * inVault;
    const distDais = Math.hypot(x - 83, z + 16);
    if (distDais <= 2.6) y = Math.max(y, 0.78);
    else if (distDais <= 4.35) y = Math.max(y, 0.06 + (1 - (distDais - 2.6) / 1.75) * 0.72);
  }

  // --- western rooftop terrace (y = 3.2) + eastern ramp --------------------
  if (x <= -22 && x >= -62 && z >= -24 && z <= 4) {
    const sideMask = 1 - smoothstep(10, 14, Math.abs(z + 10));
    if (x <= -36 && x >= -60 && Math.abs(z + 10) <= 12) {
      y = Math.max(y, 3.2);
    } else if (x > -36 && x <= -23 && sideMask > 0) {
      const rampT = Math.max(0, Math.min(1, (-23 - x) / 13));
      y = Math.max(y, rampT * 3.2 * sideMask);
    }
  }

  // --- northern marble palace (y = 2.8) + 14-step grand ramp ---------------
  if (Math.abs(x) <= 27 && z <= -35 && z >= -92) {
    if (z <= -49 && z >= -90 && Math.abs(x) <= 25) {
      y = Math.max(y, 2.8);
    } else if (z > -49 && z <= -36 && Math.abs(x) <= 10) {
      const rampT = Math.max(0, Math.min(1, (-36 - z) / 13));
      y = Math.max(y, rampT * 2.8);
    }
  }

  // --- southern crescent harbour: quay -> beach -> sea ---------------------
  if (z > 70) {
    const harborMask = smoothstep(78, 95, z) * (1 - smoothstep(150, 190, Math.abs(x)));
    if (harborMask > 0.001) {
      let harborY = 0.05;
      if (z > COAST_Z) {
        const depth = Math.min(1, (z - COAST_Z) / 16);
        harborY = 0.05 - depth * 1.35; // gentle beach into the sea
      }
      y = y * (1 - harborMask) + harborY * harborMask;
    }
  }

  // --- south-west crimson canyon floor -------------------------------------
  const canyonMask =
    smoothstep(-58, -68, x) * smoothstep(34, 48, z) * smoothstep(140, 126, z) * smoothstep(-40, -28, z);
  if (canyonMask > 0.001) {
    const floor = -3.2 + Math.sin(x * 0.09) * 0.18 + Math.cos(z * 0.07) * 0.14;
    y = y * (1 - canyonMask) + floor * canyonMask;
  }

  // --- north-west sunken starlight ruins mound -----------------------------
  const distRuins = Math.hypot(x + 105, (z + 82) * 0.85);
  if (distRuins < 30) {
    const mound = (1 - smoothstep(8, 30, distRuins)) * 1.35;
    y = Math.max(y, mound);
  }

  return y;
}

/**
 * Low-poly fallback terrain shell, replaced visually by `terrain_*.glb` tiles
 * once they are produced. Kept to a single draw call.
 */
export function createFallbackTerrain(): THREE.Mesh {
  const sandPBR = createDesertSandPBR(42, 42);
  const geo = new THREE.PlaneGeometry(WORLD_BOUND * 2.08, WORLD_BOUND * 2.08, 168, 168);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const colSand = new THREE.Color(0xf2cfa2);
  const colOasis = new THREE.Color(0x6da654);
  const colCave = new THREE.Color(0x5a6594);
  const colCanyon = new THREE.Color(0xa8502f);
  const colHarbor = new THREE.Color(0xe8d3a6);
  const colRuins = new THREE.Color(0xd8c08f);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, analyticGroundY(x, z) - (Math.hypot(x, z) < 28 ? 0.22 : 0));
    const c = colSand.clone();
    const oasisMix = 1 - smoothstep(10, 22, Math.hypot(x - 42, z - 18));
    const caveMix = x > 60 && Math.abs(z + 16) < 16 ? smoothstep(60, 74, x) * 0.85 : 0;
    const canyonMix = smoothstep(-58, -70, x) * smoothstep(34, 50, z) * smoothstep(140, 124, z);
    const harborMix = smoothstep(90, 108, z) * 0.7;
    const ruinsMix = 1 - smoothstep(8, 30, Math.hypot(x + 105, (z + 82) * 0.85));
    c.lerp(colOasis, oasisMix * 0.85)
      .lerp(colCave, caveMix)
      .lerp(colCanyon, canyonMix * 0.9)
      .lerp(colHarbor, harborMix)
      .lerp(colRuins, ruinsMix * 0.5);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      map: sandPBR.map,
      bumpMap: sandPBR.bumpMap,
      bumpScale: 0.09,
      roughnessMap: sandPBR.roughnessMap,
      roughness: 0.9,
      vertexColors: true
    })
  );
  mesh.receiveShadow = true;
  mesh.name = 'fallbackTerrain';
  mesh.userData.isFallbackTerrain = true;
  return mesh;
}

/** 40m modular terrain tile placements (GLB-first, art replaces the fallback shell). */
export interface TerrainTileSpec {
  name: string;
  x: number;
  z: number;
  size: number;
  rotY: number;
}

export const TERRAIN_TILES: TerrainTileSpec[] = [
  // eastern + western desert ring
  { name: 'terrain_dune_ridge_a', x: 80, z: 40, size: 40, rotY: 0 },
  { name: 'terrain_dune_ridge_b', x: 80, z: 80, size: 40, rotY: 1.2 },
  { name: 'terrain_dune_ridge_a', x: 120, z: 40, size: 40, rotY: 2.1 },
  { name: 'terrain_dune_ridge_b', x: -100, z: -10, size: 40, rotY: 0.6 },
  { name: 'terrain_dune_ridge_a', x: -140, z: -50, size: 40, rotY: 1.7 },
  { name: 'terrain_dune_ridge_b', x: -150, z: 100, size: 40, rotY: 0.3 },
  { name: 'terrain_dune_ridge_a', x: 60, z: -100, size: 40, rotY: 2.6 },
  { name: 'terrain_dune_ridge_b', x: 120, z: -80, size: 40, rotY: 1.1 },
  { name: 'terrain_dune_ridge_a', x: -60, z: 140, size: 40, rotY: 0.9 },
  { name: 'terrain_dune_ridge_b', x: 100, z: -150, size: 40, rotY: 2.2 },
  // oasis basin
  { name: 'terrain_oasis_basin', x: 42, z: 18, size: 40, rotY: 0 },
  // harbour coast
  { name: 'terrain_harbor_coast', x: 40, z: 110, size: 40, rotY: 0 },
  { name: 'terrain_harbor_coast', x: -40, z: 110, size: 40, rotY: 0.2 },
  // canyon cliffs
  { name: 'terrain_canyon_cliff', x: -70, z: 50, size: 40, rotY: 0.4 },
  { name: 'terrain_canyon_cliff', x: -130, z: 50, size: 40, rotY: 1.9 },
  { name: 'terrain_canyon_cliff', x: -70, z: 120, size: 40, rotY: 2.7 },
  { name: 'terrain_canyon_cliff', x: -130, z: 120, size: 40, rotY: 0.8 }
];

/**
 * World atlas pins: original four landmarks plus the four expansion regions.
 * `main.ts` renders these in the map / fast-travel list, so order matters.
 */
export const WORLD_PINS: WorldPin[] = [
  {
    id: 'bazaar',
    label: '集市喷泉',
    sublabel: '繁华中心 · 香料集市',
    tag: '城邦中心',
    image: './scenes/scene_ch1_dusk_bazaar.jpg',
    x: 0,
    z: 8,
    y: 0,
    color: '#f4b942'
  },
  {
    id: 'cave',
    label: '奇迹狮窟',
    sublabel: '东方秘境 · 神灯双线',
    tag: '双线试炼',
    image: './scenes/scene_ch2_treasure_cave.jpg',
    x: 54,
    z: -16,
    y: 0.1,
    color: '#39d1b4'
  },
  {
    id: 'terrace',
    label: '月光露台',
    sublabel: '西城高台 · 灯神圣坛',
    tag: '星夜高台',
    image: './scenes/scene_ch3_rooftop_genie.jpg',
    x: -46,
    z: -4,
    y: 3.3,
    color: '#6ea8ff'
  },
  {
    id: 'palace',
    label: '白玉王宫',
    sublabel: '北境宫殿 · 破晓云海',
    tag: '王室圣殿',
    image: './scenes/scene_ch4a_sunset_palace.jpg',
    x: 0,
    z: -56,
    y: 2.9,
    color: '#f78fb3'
  },
  {
    id: 'harbor',
    label: '新月商港',
    sublabel: '南方丝路 · 三角帆码头',
    tag: '扩张区域',
    image: './scenes/scene_ch1_dusk_bazaar.jpg',
    x: 0,
    z: 100,
    y: 0.1,
    color: '#3fc7d6'
  },
  {
    id: 'canyon',
    label: '枯骨峡谷',
    sublabel: '西南赤壁 · 沙盗营地',
    tag: '战斗试炼',
    image: './scenes/scene_ch4b_cliff_palace_heist.jpg',
    x: -96,
    z: 78,
    y: -3,
    color: '#d06a3a'
  },
  {
    id: 'ruins',
    label: '古城星象遗迹',
    sublabel: '西北半埋神庙 · 日晷密道',
    tag: '昼夜解谜',
    image: './scenes/scene_ch4a_sunset_palace.jpg',
    x: -105,
    z: -76,
    y: 1.3,
    color: '#9b8cff'
  },
  {
    id: 'sky',
    label: '云海浮岛',
    sublabel: '高空 y=24~42 · 魔毯专属',
    tag: '空中探索',
    image: './scenes/scene_ch3_magic_carpet_sky.jpg',
    x: 8,
    z: 50,
    y: 30,
    color: '#7fe6ff'
  }
];

/** Five golden rings of the m6 dual-carpet royal date (palace -> bazaar -> harbour -> oasis -> palace). */
export const ROYAL_DATE_RINGS: Array<{ x: number; y: number; z: number; rotY: number }> = [
  { x: 6, y: 12, z: -40, rotY: 0 },
  { x: 0, y: 16, z: 6, rotY: 0.2 },
  { x: 6, y: 20, z: 96, rotY: 0.1 },
  { x: 42, y: 15, z: 18, rotY: 0.7 },
  { x: 10, y: 11, z: -48, rotY: 0 }
];
