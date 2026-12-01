import * as THREE from 'three';
import type { WorldPin } from './Minimap';
import { pbr } from '../core/pbrMaterials';
import { distanceToPath, HARBOR_SEA, OASIS_POOL, WALKABLE_BUILDINGS } from './WorldLayout';
import { getDesertGravelTexture, getOasisTurfTexture, oasisGrassCoverage } from './WorldEcology';

export { createOasisVegetation, oasisGrassCoverage } from './WorldEcology';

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
  quay: { x: 0, z: 104, width: 68, depth: 20, y: 0.6 },
  pier: { x: 0, minZ: 113.5, maxZ: 148.5, halfWidth: 2.7 },
  lighthouse: { x: -29.4, z: 110 },
  sailor: { x: -6, z: 96 },
  shipA: { x: 8.6, z: 135 },
  shipB: { x: -9.0, z: 146 }
};

// Cliff widths are proportional to their authored height. The fronts face the basin.
export const CANYON_WALLS = [
  [-68, 43, 15.5, -Math.PI / 2 + 0.18],
  [-94, 43, 17.8, 0],
  [-117, 43, 19.3, 0],
  [-140, 59, 19.0, Math.PI / 2 + 0.12],
  [-145, 83, 21.2, Math.PI / 2],
  [-139, 107, 19.4, Math.PI / 2 - 0.28],
  [-117, 123, 18.6, Math.PI],
  [-89, 126, 16.8, Math.PI],
  [-63, 112, 15.8, -Math.PI / 2 + 0.22]
] as const;

export const CANYON_ANCHOR = {
  floor: { x: -100, z: 82, y: -3.1 },
  camp: { x: -105, z: 92 },
  barricade: { x: 46, z: -13.85 },
  ambush: { x: -78, z: 62 },
  lookout: { x: -114, z: 92 }
};

export const RUINS_ANCHOR = {
  temple: { x: -105, z: -92, y: 1.45 },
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
  { id: 'isle_a', x: -24, z: 34, y: 24, radius: 8.0 },
  { id: 'isle_b', x: 8, z: 50, y: 30, radius: 8.6 },
  { id: 'isle_c', x: -48, z: 24, y: 36, radius: 7.4 }
];

/** Shrine island used as the final stop of the dual magic-carpet date. */
export const SKY_SHRINE = SKY_ISLES[1];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Continuous terrain shared by the visible ground and the height sampler. */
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
  const { x: poolX, z: poolZ, radius: poolRadius, surfaceY: poolY, depth: poolDepth } = OASIS_POOL;
  const distOasis = Math.hypot(x - poolX, z - poolZ);
  if (distOasis < 17) {
    const basin = 1 - smoothstep(poolRadius, 17, distOasis);
    const bedY = poolY - 0.02 - poolDepth * Math.max(0, 1 - (distOasis / poolRadius) ** 2);
    y = THREE.MathUtils.lerp(y, bedY, basin);
  }

  // --- Lion Cave plateau + interior dais -----------------------------------
  if (x >= 50 && x <= 112 && z >= -40 && z <= 6) {
    const inVault = smoothstep(50, 58, x) * (1 - smoothstep(2, 16, Math.abs(z + 16) - 8));
    y = y * (1 - inVault) + 0.06 * inVault;
  }

  // Foundations sit on level sand. Their stairs and floors provide support above it.
  const terraceGrade = smoothstep(-70, -61, x) * (1 - smoothstep(-22, -16, x)) * (1 - smoothstep(13, 20, Math.abs(z + 10)));
  const palaceGrade = (1 - smoothstep(24, 33, Math.abs(x))) * smoothstep(-95, -86, z) * (1 - smoothstep(-36, -29, z));
  y *= 1 - Math.max(terraceGrade, palaceGrade);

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

  if (z > 96) {
    const sea = HARBOR_SEA;
    const distSea = Math.hypot(x - sea.x, z - sea.z);
    const bedY = sea.surfaceY - 0.02 - sea.depth * Math.max(0, 1 - (distSea / sea.radius) ** 2);
    y = THREE.MathUtils.lerp(y, bedY, 1 - smoothstep(sea.radius, sea.radius + 3, distSea));
  }

  for (const plan of WALKABLE_BUILDINGS) {
    if (plan.padY === undefined) continue;
    const radius = Math.hypot(plan.width, plan.depth) * 0.5 + 1.4;
    const dist = Math.hypot(x - plan.x, z - plan.z);
    const pad = 1 - smoothstep(radius, radius + 5, dist);
    y = THREE.MathUtils.lerp(y, plan.padY, pad);
  }

  return y;
}

/** Continuous terrain and its grass, shore, road and rocky soil materials in one draw call. */
export function createFallbackTerrain(): { mesh: THREE.Mesh; getY: (x: number, z: number) => number } {
  const extent = WORLD_BOUND * 1.04;
  const divisions = 320;
  const stride = divisions + 1;
  const geo = new THREE.PlaneGeometry(extent * 2, extent * 2, divisions, divisions);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const surfaceCover = new Float32Array(pos.count * 2);
  const colSand = new THREE.Color(0xffffff);
  const colBanks = new THREE.Color(0xa4956d);
  const colGravel = new THREE.Color(0xb3a18b);
  const colAlluvium = new THREE.Color(0xc5aa8b);
  const colCave = new THREE.Color(0x5a6594);
  const colCanyon = new THREE.Color(0xc68b69);
  const colHarbor = new THREE.Color(0xe8d3a6);
  const colRuins = new THREE.Color(0xd8c08f);
  const colTrail = new THREE.Color(0xbc9563);
  const colPavedTrail = new THREE.Color(0xc6aa83);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, analyticGroundY(x, z));
    c.copy(colSand);
    const shoreDist = Math.hypot(x - OASIS_POOL.x, z - OASIS_POOL.z);
    const caveMix = 0.85 * smoothstep(60, 74, x) * (1 - smoothstep(98, 108, x)) *
      (1 - smoothstep(12, 17, Math.abs(z + 16)));
    const canyonMix = smoothstep(-58, -70, x) * smoothstep(34, 50, z) * smoothstep(140, 124, z);
    const harborMix = smoothstep(90, 108, z) * 0.7;
    const ruinsMix = 1 - smoothstep(8, 30, Math.hypot(x + 105, (z + 82) * 0.85));
    // Exposed stone between the western cliffs and ruins, with silt in the southern valley.
    const gravelMask = 1 - smoothstep(28, 63, Math.hypot((x + 106) * 0.69, z + 25));
    const siltMask = 1 - smoothstep(13, 37, Math.hypot(x * 0.68, (z - 64) * 0.65));
    const bankMask = 1 - smoothstep(OASIS_POOL.radius - 0.2, OASIS_POOL.radius + 3.7, shoreDist);
    const trail = 1 - smoothstep(-0.9, 1.2, distanceToPath(x, z, false));
    const pavedTrail = 1 - smoothstep(-0.9, 1.2, distanceToPath(x, z, true));
    c.lerp(colGravel, gravelMask * 0.76)
      .lerp(colAlluvium, siltMask * 0.56)
      .lerp(colBanks, bankMask * 0.92)
      .lerp(colCave, caveMix)
      .lerp(colCanyon, canyonMix * 0.9)
      .lerp(colHarbor, harborMix)
      .lerp(colRuins, ruinsMix * 0.5);
    c.lerp(colTrail, 0.95 * trail);
    c.lerp(colPavedTrail, pavedTrail);
    surfaceCover[i * 2] = oasisGrassCoverage(x, z);
    surfaceCover[i * 2 + 1] = gravelMask * (1 - Math.max(trail, pavedTrail));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('surfaceCover', new THREE.BufferAttribute(surfaceCover, 2));
  geo.computeVertexNormals();
  // Shared CC0 sand: identical material on the fallback shell and region plates so
  // there is no visible seam, with a second high-frequency layer breaking the tiling.
  const sandMat = pbr(
    { id: 'warmsand', repeat: 69, normalStrength: 0.7, roughness: 0.95, useRoughnessMap: false },
    0xe0bf8a,
    { base: './textures/pbr/sand_diff', repeat: 400, weight: 0.42 }
  );
  sandMat.vertexColors = true;
  if (!sandMat.userData.hasOasisTurf) {
    // Keep the existing sand PBR maps and their detail pass. The turf has its own
    // albedo and fades the sand's normal map away so green ground loses its dune ripples.
    const configureSand = sandMat.onBeforeCompile.bind(sandMat);
    const turf = getOasisTurfTexture();
    const gravel = getDesertGravelTexture();
    sandMat.onBeforeCompile = (shader, renderer) => {
      configureSand(shader, renderer);
      shader.uniforms.uOasisTurfMap = { value: turf };
      shader.uniforms.uRockGroundMap = { value: gravel };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec2 surfaceCover;
          varying vec2 vSurfaceCover;
          varying vec2 vTerrainXZ;
        `)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vSurfaceCover = surfaceCover;
          vTerrainXZ = position.xz;
        `);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D uOasisTurfMap;
          uniform sampler2D uRockGroundMap;
          varying vec2 vSurfaceCover;
          varying vec2 vTerrainXZ;
        `)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float turfWeight = smoothstep(0.04, 0.92, vSurfaceCover.x);
          float rockWeight = smoothstep(0.12, 0.96, vSurfaceCover.y);
          vec2 groundDx = dFdx(vTerrainXZ);
          vec2 groundDy = dFdy(vTerrainXZ);
          if (rockWeight > 0.001) {
            float rockScale = 0.38;
            vec3 rockColor = textureGrad(uRockGroundMap, vTerrainXZ * rockScale,
              groundDx * rockScale, groundDy * rockScale).rgb;
            diffuseColor.rgb = mix(diffuseColor.rgb, rockColor * vec3(0.78, 0.74, 0.67), rockWeight);
          }
          if (turfWeight > 0.001) {
            float turfScale = 0.38;
            vec2 turfUV = vTerrainXZ * turfScale;
            vec3 turfColor = textureGrad(uOasisTurfMap, turfUV, groundDx * turfScale, groundDy * turfScale).rgb;
            float patchShade = 0.96 + 0.10 * sin(turfUV.x * 1.73 + sin(turfUV.y * 0.9))
              + 0.066 * sin(turfUV.y * 3.0 - turfUV.x * 1.4);
            diffuseColor.rgb = mix(diffuseColor.rgb, turfColor * patchShade, turfWeight);
          }
        `)
        .replace('#include <normal_fragment_maps>', `
          vec3 terrainNormal = normal;
          #include <normal_fragment_maps>
          normal = normalize(mix(normal, terrainNormal, max(turfWeight * 0.92, rockWeight * 0.80)));
        `);
    };
    sandMat.customProgramCacheKey = () => 'sand-turf-rock-surfaces';
    sandMat.userData.hasOasisTurf = true;
  }
  const mesh = new THREE.Mesh(geo, sandMat);
  mesh.receiveShadow = true;
  mesh.name = 'fallbackTerrain';
  mesh.userData.isFallbackTerrain = true;
  const cellsPerMetre = divisions / (extent * 2);
  const getY = (x: number, z: number): number => {
    if (x < -extent || x > extent || z < -extent || z > extent) return analyticGroundY(x, z);
    const gx = (x + extent) * cellsPerMetre;
    const gz = (z + extent) * cellsPerMetre;
    const col = Math.min(divisions - 1, Math.floor(gx));
    const row = Math.min(divisions - 1, Math.floor(gz));
    const tx = gx - col;
    const tz = gz - row;
    const vertex = row * stride + col;
    const east = pos.getY(vertex + 1);
    const south = pos.getY(vertex + stride);
    if (tx + tz <= 1) return pos.getY(vertex) * (1 - tx - tz) + east * tx + south * tz;
    return pos.getY(vertex + stride + 1) * (tx + tz - 1) + east * (1 - tz) + south * (1 - tx);
  };
  return { mesh, getY };
}

/** Small dioramas placed alongside routes, at their original proportions. */
interface TerrainScenerySpec {
  name: string;
  x: number;
  z: number;
  height: number;
  rotY: number;
  sink: number;
}

export const TERRAIN_SCENERY: TerrainScenerySpec[] = [
  { name: 'terrain_dune_ridge_a', x: -119, z: -117, height: 2.8, rotY: Math.PI / 2, sink: 0.8 },
  { name: 'terrain_dune_ridge_b', x: -133, z: -108, height: 4.2, rotY: -Math.PI / 2, sink: 1.45 },
  { name: 'terrain_dune_ridge_b', x: 105, z: 69, height: 4.7, rotY: Math.PI / 2, sink: 1.65 }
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
    y: HARBOR_ANCHOR.quay.y,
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
    z: -70,
    y: 1.3,
    color: '#9b8cff'
  },
  {
    id: 'sky',
    label: '云海浮岛',
    sublabel: '高空 y=24~42 · 魔毯专属',
    tag: '空中探索',
    image: './scenes/scene_ch3_magic_carpet_sky.jpg',
    x: SKY_SHRINE.x,
    z: SKY_SHRINE.z,
    y: SKY_SHRINE.y,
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
