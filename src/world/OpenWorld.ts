import * as THREE from 'three';
import { animateCharacter, type AnimState } from '../core/animator';
import {
  animateMagicCarpet,
  createAladdinMesh,
  createGodRayCone,
  createHollowHorseshoeArch,
  createMagicCarpetMesh,
  createMagicRingMesh,
  createOilLampMesh
} from '../core/builders';
import { loadEnvModel, loadModelOrFallback } from '../core/modelLoader';
import {
  createCharacterBody,
  resolveHorizontalCollisions,
  stepCharacterPhysics,
  type CircleCollider,
  type ColliderBox,
  type PhysicsWorld
} from '../core/physics';
import { clearSaveData, loadSaveData, writeSaveData } from '../core/saveSystem';
import {
  createCarvedStonePBR,
  createCarvedWoodPBR,
  createCaveStonePBR,
  createCobblestonePBR,
  createDesertSandPBR,
  createGoldTreasurePBR,
  createMarbleTilePBR,
  createSandstoneWallPBR
} from '../core/textures';
import type { ChapterId, ChapterContext, OpenWorldController, QuestInfo, WishCardOption } from '../core/types';
import { createContactShadow, disposeSceneResources } from '../chapters/common';
import { CombatSystem, type EnemyArchetype } from './CombatSystem';
import type { WorldPin } from './Minimap';
import { SkyAndAtmosphere, type TimeMood } from './SkyAndAtmosphere';

const WORLD_BOUND = 110;

interface InteractTarget {
  id: string;
  label: string;
  pos: THREE.Vector3;
  radius: number;
  mesh: THREE.Object3D;
  enabled: () => boolean;
  onTrigger: () => void;
}

interface ShardItem {
  x: number;
  z: number;
  yOffset: number;
  collected: boolean;
  mesh: THREE.Mesh;
}

interface SkyRingItem {
  pos: THREE.Vector3;
  cleared: boolean;
  mesh: THREE.Mesh;
}

interface WanderingCitizen {
  group: THREE.Group;
  waypoints: THREE.Vector3[];
  wpIdx: number;
  speed: number;
  pauseTimer: number;
  roleState: AnimState;
  behaviorTimer: number;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes seamless continuous terrain & architectural ramp height across the 240m x 240m open world.
 */
export function getWorldGroundY(x: number, z: number): number {
  const distPlaza = Math.hypot(x, z);
  let y = 0;

  // Rolling golden desert dunes outside paved plazas
  const duneMask = smoothstep(28, 52, distPlaza);
  if (duneMask > 0.001) {
    const d1 = Math.sin(x * 0.065) * Math.cos(z * 0.058) * 1.15;
    const d2 = Math.sin((x + z) * 0.042 + 1.1) * 0.85;
    y += (d1 + d2) * duneMask;
  }

  // Oasis gentle basin depression around (42, 18)
  const distOasis = Math.hypot(x - 42, z - 18);
  if (distOasis < 16) {
    const basin = 1 - smoothstep(6, 16, distOasis);
    y = y * (1 - basin) + -0.45 * basin;
  }

  // Flat paved Eastern Cave entrance + interior cavern vault (x: 52..100, z: -28..-4)
  if (x >= 50 && x <= 104 && z >= -30 && z <= -2) {
    const inVault = smoothstep(50, 58, x) * (1 - smoothstep(2, 12, Math.abs(z + 16) - 6));
    y = y * (1 - inVault) + 0.06 * inVault;
    // Walkable 3-tier circular mirror & lamp dais centered at (83, -16) inside Lion Cave
    const distDais = Math.hypot(x - 83, z + 16);
    if (distDais <= 2.6) {
      y = Math.max(y, 0.78);
    } else if (distDais <= 4.35) {
      const daisClimb = 1 - (distDais - 2.6) / 1.75;
      y = Math.max(y, 0.06 + daisClimb * 0.72);
    }
  }

  // Western Old Town Rooftop Terrace (-48, -10) at y = 3.2m + eastern sandstone ramp
  if (x <= -22 && x >= -64 && z >= -24 && z <= 4) {
    const sideMask = 1 - smoothstep(8, 13, Math.abs(z + 10));
    if (x <= -36 && x >= -60 && Math.abs(z + 10) <= 12) {
      y = Math.max(y, 3.2);
    } else if (x > -36 && x <= -23 && sideMask > 0) {
      const rampT = Math.max(0, Math.min(1, (-23 - x) / 13));
      y = Math.max(y, rampT * 3.2 * sideMask);
    }
  }

  // Northern Marble Palace Courtyard (0, -68) at y = 2.8m + grand southern stepped ramp (18m wide stairs)
  if (Math.abs(x) <= 25 && z <= -35 && z >= -89) {
    if (z <= -49 && z >= -86 && Math.abs(x) <= 23) {
      y = Math.max(y, 2.8);
    } else if (z > -49 && z <= -36 && Math.abs(x) <= 9.0) {
      const rampT = Math.max(0, Math.min(1, (-36 - z) / 13));
      y = Math.max(y, rampT * 2.8);
    }
  }

  return y;
}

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
  }
];

function createFallbackFountain(): THREE.Group {
  const g = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ color: 0xc99c6b, roughness: 0.72 });
  const tile = new THREE.MeshStandardMaterial({ color: 0x1ea1a8, roughness: 0.35 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.5, 0.75, 8), stone);
  base.position.y = 0.38;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 0.25, 8), tile);
  rim.position.y = 0.78;
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 2.2, 8), stone);
  pillar.position.y = 1.65;
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 0.6, 0.45, 10), stone);
  bowl.position.y = 2.65;
  const spire = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshStandardMaterial({ color: 0xf4c552, metalness: 0.85, roughness: 0.28 }));
  spire.position.y = 3.5;
  g.add(base, rim, pillar, bowl, spire);
  return g;
}

function createFallbackPalm(): THREE.Group {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8b5e34, roughness: 0.88 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3b7d3b, roughness: 0.75, side: THREE.DoubleSide });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.38, 6.2, 8), trunkMat);
  trunk.position.y = 3.1;
  trunk.rotation.z = 0.06;
  trunk.castShadow = true;
  g.add(trunk);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const frond = new THREE.Mesh(new THREE.ConeGeometry(0.65, 3.1, 4), leafMat);
    frond.position.set(Math.cos(a) * 1.15 - 0.15, 6.1, Math.sin(a) * 1.15);
    frond.rotation.z = -1.15;
    frond.rotation.y = a;
    frond.castShadow = true;
    g.add(frond);
  }
  return g;
}

function createFallbackHouse(): THREE.Group {
  const g = new THREE.Group();
  const pbr = createSandstoneWallPBR(2, 2);
  const wallMat = new THREE.MeshStandardMaterial({ map: pbr.map, bumpMap: pbr.bumpMap, bumpScale: 0.05, roughness: 0.86 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6f4324, roughness: 0.75 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(6.8, 6.6, 5.8), wallMat);
  body.position.y = 3.3;
  body.castShadow = true;
  body.receiveShadow = true;
  const balcony = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.0, 1.1), woodMat);
  balcony.position.set(0, 4.4, 3.2);
  balcony.castShadow = true;
  g.add(body, balcony);
  return g;
}

function createFallbackTigerGate(): THREE.Group {
  const g = new THREE.Group();
  const pbr = createCarvedStonePBR(3, 3);
  const arch = createHollowHorseshoeArch(8.4, 8.6, 4.2, pbr, 0.58, 0.72);
  arch.rotation.y = Math.PI / 2;
  g.add(arch);
  return g;
}

export async function createOpenWorld(
  ctx: ChapterContext,
  onProgress?: (pct: number, label?: string) => void
): Promise<OpenWorldController> {
  const nextFrame = () =>
    new Promise<void>((resolve) => {
      const done = () => resolve();
      window.setTimeout(done, 32);
      requestAnimationFrame(done);
    });
  onProgress?.(12, '正在雕琢沙海与绿洲地貌');
  await nextFrame();

  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2(0x3b2d52, 0.0055);
  scene.fog = fog;

  const forced = ctx.input.forceLandscapeRotated;
  const initAspect = forced ? window.innerHeight / window.innerWidth : window.innerWidth / window.innerHeight;
  const camera = new THREE.PerspectiveCamera(56, initAspect, 0.1, 450);

  // Rich Multi-Light Rig with tuned 1024 shadow frustum following Aladdin
  const hemi = new THREE.HemisphereLight(0x8870b5, 0x4f3220, 1.05);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffbe7d, 2.35);
  sun.position.set(-45, 58, -40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 4;
  sun.shadow.camera.far = 120;
  sun.shadow.camera.left = -28;
  sun.shadow.camera.right = 28;
  sun.shadow.camera.top = 28;
  sun.shadow.camera.bottom = -28;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  scene.add(sun.target);

  const skyAtmo = new SkyAndAtmosphere(scene, sun, hemi, fog);

  // --- 1. CONTINUOUS SCULPTED 240m x 240m OPEN-WORLD TERRAIN ---
  const sandPBR = createDesertSandPBR(30, 30);
  const terrainGeo = new THREE.PlaneGeometry(240, 240, 112, 112);
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(tPos.count * 3);
  const colSand = new THREE.Color(0xf4d2a6);
  const colOasis = new THREE.Color(0x6da654);
  const colCave = new THREE.Color(0x5a6594);

  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i);
    let y = getWorldGroundY(x, z);
    // Sink underlying desert terrain vertices slightly beneath flat stone/marble plazas to eliminate z-fighting
    const inPlaza = Math.hypot(x, z) < 26.5;
    const inTerrace = x <= -36.5 && x >= -59.5 && z >= -21.5 && z <= 1.5;
    const inPalace = Math.abs(x) <= 22.5 && z <= -49.5 && z >= -85.5;
    if (inPlaza || inTerrace || inPalace) {
      y -= 0.45;
    }
    tPos.setY(i, y);

    const dOasis = Math.hypot(x - 42, z - 18);
    const oasisMix = 1 - smoothstep(10, 21, dOasis);
    const caveMix = x > 60 && Math.abs(z + 16) < 15 ? smoothstep(60, 72, x) : 0;

    const c = colSand.clone().lerp(colOasis, oasisMix * 0.85).lerp(colCave, caveMix);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMesh = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      map: sandPBR.map,
      bumpMap: sandPBR.bumpMap,
      bumpScale: 0.08,
      roughnessMap: sandPBR.roughnessMap,
      roughness: 0.88,
      vertexColors: true
    })
  );
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // --- 2. ARCHITECTURAL PAVED PLAZAS, TERRACES & RAMPS ---
  const cobblePBR = createCobblestonePBR(11, 11);
  const cobbleMat = new THREE.MeshStandardMaterial({
    map: cobblePBR.map,
    bumpMap: cobblePBR.bumpMap,
    bumpScale: 0.05,
    roughnessMap: cobblePBR.roughnessMap,
    roughness: 0.84
  });
  const wallPBR = createSandstoneWallPBR(4, 2);
  const marblePBR = createMarbleTilePBR(8, 7);
  const marbleMat = new THREE.MeshStandardMaterial({
    map: marblePBR.map,
    bumpMap: marblePBR.bumpMap,
    bumpScale: 0.02,
    roughnessMap: marblePBR.roughnessMap,
    roughness: 0.24,
    metalness: 0.08
  });
  const carvedPBR = createCarvedStonePBR(3, 2);
  const carvedMat = new THREE.MeshStandardMaterial({
    map: carvedPBR.map,
    bumpMap: carvedPBR.bumpMap,
    bumpScale: 0.05,
    roughness: 0.72
  });
  const cavePBR = createCaveStonePBR(5, 4);
  const goldPBR = createGoldTreasurePBR(5, 5);
  const goldPileMat = new THREE.MeshStandardMaterial({
    map: goldPBR.map,
    bumpMap: goldPBR.bumpMap,
    bumpScale: 0.04,
    roughnessMap: goldPBR.roughnessMap,
    color: 0xc9963a,
    metalness: 0.36,
    roughness: 0.64,
    emissive: 0x1a0f02,
    emissiveIntensity: 0.12
  });

  // Central Bazaar Courtyard Disc + Cross Avenues
  const plazaDisc = new THREE.Mesh(new THREE.CylinderGeometry(28, 28.6, 0.14, 48), cobbleMat);
  plazaDisc.position.set(0, -0.02, 0);
  plazaDisc.receiveShadow = true;
  scene.add(plazaDisc);

  const nsRoad = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.12, 74), cobbleMat);
  nsRoad.position.set(0, -0.02, -4);
  nsRoad.receiveShadow = true;
  const ewRoad = new THREE.Mesh(new THREE.BoxGeometry(82, 0.12, 10.5), cobbleMat);
  ewRoad.position.set(14, -0.02, -8);
  ewRoad.receiveShadow = true;
  scene.add(nsRoad, ewRoad);

  // Western Old Town Rooftop Terrace + Flush Ramp
  const terraceBox = new THREE.Mesh(new THREE.BoxGeometry(24, 3.2, 24), carvedMat);
  terraceBox.position.set(-48, 1.6, -10);
  terraceBox.castShadow = true;
  terraceBox.receiveShadow = true;
  scene.add(terraceBox);
  const terraceRamp = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.45, 16), cobbleMat);
  terraceRamp.position.set(-29.5, 1.36, -10);
  terraceRamp.rotation.z = -Math.atan2(3.2, 13);
  terraceRamp.receiveShadow = true;
  terraceRamp.castShadow = true;
  scene.add(terraceRamp);

  // Northern Marble Palace Platform + Grand 14-Step Staircase & Gold Balustrades
  const palaceBase = new THREE.Mesh(new THREE.BoxGeometry(46, 2.8, 37), marbleMat);
  palaceBase.position.set(0, 1.4, -67.5);
  palaceBase.receiveShadow = true;
  palaceBase.castShadow = true;
  scene.add(palaceBase);
  const palaceRamp = new THREE.Mesh(new THREE.BoxGeometry(18, 0.4, 13.4), marbleMat);
  palaceRamp.position.set(0, 1.17, -42.5);
  palaceRamp.rotation.x = Math.atan2(2.8, 13);
  palaceRamp.receiveShadow = true;
  palaceRamp.castShadow = true;
  scene.add(palaceRamp);
  for (let s = 0; s < 14; s++) {
    const tStep = (s + 0.5) / 14;
    const stepTop = tStep * 2.8;
    const stepZ = -36 - (s + 0.5) * (13 / 14);
    const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(18, stepTop, 1.02), marbleMat);
    stepMesh.position.set(0, stepTop * 0.5, stepZ);
    stepMesh.receiveShadow = true;
    stepMesh.castShadow = true;
    scene.add(stepMesh);
  }
  for (const bx of [-9.2, 9.2]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.75, 13.6), marbleMat);
    rail.position.set(bx, 1.62, -42.5);
    rail.rotation.x = Math.atan2(2.8, 13);
    rail.castShadow = true;
    scene.add(rail);
  }

  // Eastern Oasis Animated Realistic Water Basin + Coastal Sandstone Rocks & Reeds
  const oasisWater = skyAtmo.createOasisWaterSystem(10.6);
  oasisWater.position.set(42, -0.04, 18);
  scene.add(oasisWater);
  const shoreRockMat = new THREE.MeshStandardMaterial({ color: 0x9b7e5b, roughness: 0.88 });
  const reedMat = new THREE.MeshStandardMaterial({ color: 0x4c7c3e, roughness: 0.72, side: THREE.DoubleSide });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    const rx = 42 + Math.cos(a) * 10.6;
    const rz = 18 + Math.sin(a) * 10.6;
    const ry = getWorldGroundY(rx, rz);
    const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65 + (i % 3) * 0.2, 0), shoreRockMat);
    boulder.scale.set(1.3, 0.72, 1.1);
    boulder.position.set(rx, ry + 0.15, rz);
    boulder.rotation.y = a;
    boulder.castShadow = true;
    boulder.receiveShadow = true;
    scene.add(boulder);
    const reedGroup = new THREE.Group();
    reedGroup.position.set(rx - Math.cos(a) * 0.75, ry + 0.05, rz - Math.sin(a) * 0.75);
    for (let k = 0; k < 4; k++) {
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.05, 1.05 + (k % 2) * 0.28, 4), reedMat);
      blade.position.set((k - 1.5) * 0.12, 0.5, ((k * 7) % 3 - 1) * 0.1);
      blade.rotation.z = (k - 1.5) * 0.12;
      reedGroup.add(blade);
    }
    scene.add(reedGroup);
    skyAtmo.windTargets.push({ obj: reedGroup, amp: 0.09, freq: 2.1, phase: i * 1.1, axis: 'z' });
  }

  // Eastern Interior Cave Vault Shell (expanded for 2-route Wind & Light Escape Challenge)
  const caveDome = new THREE.Mesh(
    new THREE.SphereGeometry(23, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.56),
    new THREE.MeshStandardMaterial({ map: cavePBR.map, bumpMap: cavePBR.bumpMap, bumpScale: 0.08, roughness: 0.85, side: THREE.BackSide })
  );
  caveDome.scale.set(1.32, 0.84, 1.0);
  caveDome.position.set(82, 0, -16);
  scene.add(caveDome);

  // Falling Lion Cave Stone Portcullis (starts open above gate; drops shut on lamp grab)
  const caveSealDoor = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 7.6, 8.6),
    new THREE.MeshStandardMaterial({ map: carvedPBR.map, roughness: 0.88 })
  );
  caveSealDoor.position.set(66.5, 11.8, -16);
  caveSealDoor.castShadow = true;
  scene.add(caveSealDoor);

  // Wind Route Clues: 4 fluttering blue silk streamers leading eyes to Lion Eye High Window
  const streamerMat = new THREE.MeshStandardMaterial({ color: 0x3ad4ff, emissive: 0x105577, roughness: 0.45, side: THREE.DoubleSide });
  const blueStreamers: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.28, 4, 1), streamerMat);
    ribbon.position.set(73 - i * 1.9, 8.2 + i * 0.85, -16 + (i % 2 === 0 ? -0.9 : 0.9));
    ribbon.rotation.z = 0.22;
    scene.add(ribbon);
    blueStreamers.push(ribbon);
  }

  // Lion Eye High Window Rim, Wind Seal & Hanging Golden Wind Chimes at (66.2, 11.4, -16)
  const highWindowFrameMat = new THREE.MeshStandardMaterial({
    color: 0x62f2ff,
    emissive: 0x1cb4ff,
    emissiveIntensity: 0.9
  });
  const highWindowFrame = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.28, 10, 28), highWindowFrameMat);
  highWindowFrame.position.set(66.2, 11.4, -16);
  highWindowFrame.rotation.y = Math.PI / 2;
  scene.add(highWindowFrame);

  const highWindowSeal = new THREE.Mesh(
    new THREE.CircleGeometry(2.45, 24),
    new THREE.MeshBasicMaterial({ color: 0xff7e4a, transparent: true, opacity: 0.24, side: THREE.DoubleSide })
  );
  highWindowSeal.position.set(66.2, 11.4, -16);
  highWindowSeal.rotation.y = Math.PI / 2;
  highWindowSeal.visible = false;
  scene.add(highWindowSeal);

  const windChimeProp = new THREE.Group();
  const chimeBarMat = new THREE.MeshStandardMaterial({ color: 0xffdc76, emissive: 0x8c5c12, metalness: 0.86, roughness: 0.22 });
  const chimeDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 12), chimeBarMat);
  windChimeProp.add(chimeDisc);
  for (let k = 0; k < 5; k++) {
    const ca = (k / 5) * Math.PI * 2;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.85 + (k % 2) * 0.25, 6), chimeBarMat);
    rod.position.set(Math.cos(ca) * 0.28, -0.52, Math.sin(ca) * 0.28);
    windChimeProp.add(rod);
  }
  windChimeProp.position.set(66.2, 12.6, -16);
  scene.add(windChimeProp);

  // Updraft Glow Rings + Safety Stone Ledge inside Cave
  const updraftGroup = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.75 + i * 0.25, 0.06, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0x6ef6ff, transparent: true, opacity: 0.55 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.2 + i * 1.45;
    updraftGroup.add(ring);
  }
  updraftGroup.position.set(80.5, 0.4, -15);
  updraftGroup.visible = false;
  scene.add(updraftGroup);

  const caveSafetyLedge = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.7, 4.2), carvedMat);
  caveSafetyLedge.position.set(79, 4.0, -12.5);
  caveSafetyLedge.receiveShadow = true;
  scene.add(caveSafetyLedge);

  const caveRings = [
    new THREE.Vector3(76.0, 7.2, -10.5),
    new THREE.Vector3(71.5, 10.2, -19.5)
  ].map((p) => {
    const m = new THREE.Mesh(
      new THREE.TorusGeometry(2.4, 0.24, 10, 28),
      new THREE.MeshStandardMaterial({
        color: 0x52f2ff,
        emissive: 0x1cb4ff,
        emissiveIntensity: 0.95,
        transparent: true,
        opacity: 1
      })
    );
    m.position.copy(p);
    m.rotation.y = Math.PI * 0.35;
    m.visible = false;
    scene.add(m);
    return { pos: p, mesh: m, cleared: false };
  });

  // Light Route Props: High-contrast Bronze Mirrors on Lapis Pedestals, Beams, Secret Steps, Mural & Side Exit
  const mirrorDishMat = new THREE.MeshStandardMaterial({
    color: 0xa8f7ff,
    metalness: 0.65,
    roughness: 0.14,
    emissive: 0x2a88a8,
    emissiveIntensity: 0.65
  });
  const mirrorPedMat = new THREE.MeshStandardMaterial({ color: 0x1c2c58, roughness: 0.52, metalness: 0.25 });
  function createBronzeMirrorMesh(x: number, z: number): THREE.Group {
    const g = new THREE.Group();
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.95, 1.2, 10), mirrorPedMat);
    ped.position.y = 0.6;
    const baseHaloMat = new THREE.MeshBasicMaterial({ color: 0x5ce8ff, transparent: true, opacity: 0.78, side: THREE.DoubleSide });
    const baseHalo = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.38, 24), baseHaloMat);
    baseHalo.rotation.x = -Math.PI / 2;
    baseHalo.position.y = 0.08;
    const lockRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.86, 0.08, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x38ffae, transparent: true, opacity: 0.92 })
    );
    lockRing.position.y = 1.55;
    lockRing.visible = false;
    const rotor = new THREE.Group();
    rotor.position.y = 1.55;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.7, 0.09, 8, 20),
      new THREE.MeshStandardMaterial({ color: 0xf4c356, metalness: 0.85, roughness: 0.22 })
    );
    const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 0.12, 18), mirrorDishMat);
    dish.rotation.x = Math.PI / 2;
    const gemMat = new THREE.MeshStandardMaterial({ color: 0xffe47a, emissive: 0xffaa2b, emissiveIntensity: 1.0 });
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), gemMat);
    gem.position.y = 0.88;
    rotor.add(rim, dish, gem);
    g.add(ped, baseHalo, lockRing, rotor);
    g.userData.rotor = rotor;
    g.userData.gem = gem;
    g.userData.baseHalo = baseHalo;
    g.userData.lockRing = lockRing;
    g.position.set(x, getWorldGroundY(x, z), z);
    scene.add(g);
    return g;
  }
  const mirror1Obj = createBronzeMirrorMesh(78.0, -9.8);
  const mirror2Obj = createBronzeMirrorMesh(89.0, -20.2);

  const beamMat = new THREE.MeshBasicMaterial({ color: 0x7effd8, transparent: true, opacity: 0.72 });
  const mirrorBeam1 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 1, 8), beamMat);
  mirrorBeam1.geometry.translate(0, 0.5, 0);
  mirrorBeam1.geometry.rotateX(Math.PI / 2);
  mirrorBeam1.position.set(78.0, 1.68, -9.8);
  mirrorBeam1.visible = false;
  scene.add(mirrorBeam1);

  const mirrorBeam2 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 1, 8), beamMat);
  mirrorBeam2.geometry.translate(0, 0.5, 0);
  mirrorBeam2.geometry.rotateX(Math.PI / 2);
  mirrorBeam2.position.set(89.0, 1.68, -20.2);
  mirrorBeam2.visible = false;
  scene.add(mirrorBeam2);

  const crescentWallSign = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.14, 8, 24, Math.PI * 1.35),
    new THREE.MeshStandardMaterial({ color: 0xffe484, emissive: 0xffa82b, emissiveIntensity: 0.95 })
  );
  crescentWallSign.position.set(95.5, 2.4, -22.5);
  crescentWallSign.rotation.y = -Math.PI * 0.25;
  scene.add(crescentWallSign);

  const secretChamberGroup = new THREE.Group();
  const stepMat = new THREE.MeshStandardMaterial({ color: 0x6ef6ff, emissive: 0x2088aa, emissiveIntensity: 0.72, roughness: 0.35 });
  for (let s = 0; s < 5; s++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.32, 1.35), stepMat);
    step.position.set(92 - s * 1.4, 0.16 + (s % 2) * 0.08, -23.5 - s * 1.0);
    secretChamberGroup.add(step);
  }
  const muralTex = new THREE.TextureLoader().load('./textures/mural_genie_chimes.jpg');
  muralTex.colorSpace = THREE.SRGBColorSpace;
  const muralFrame = new THREE.Mesh(
    new THREE.BoxGeometry(6.4, 3.8, 0.35),
    new THREE.MeshStandardMaterial({ color: 0xb88438, roughness: 0.4, metalness: 0.5 })
  );
  muralFrame.position.set(85.5, 3.0, -28.2);
  const muralPainting = new THREE.Mesh(
    new THREE.PlaneGeometry(5.8, 3.25),
    new THREE.MeshStandardMaterial({ map: muralTex, emissive: 0x3b2a14, emissiveIntensity: 0.45, roughness: 0.5 })
  );
  muralPainting.position.set(85.5, 3.0, -28.0);
  const muralLight = new THREE.PointLight(0xffcf74, 20, 16);
  muralLight.position.set(85.5, 4.4, -25.4);

  // Glowing emerald-gold floor runes guiding from Mural -> Side Exit Portal (72, 2.0, -28.5)
  const guideRuneMat = new THREE.MeshStandardMaterial({ color: 0x52ffca, emissive: 0x1cb88a, emissiveIntensity: 0.85 });
  for (let gIdx = 0; gIdx < 5; gIdx++) {
    const rune = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.68, 0.14, 12), guideRuneMat);
    rune.position.set(84 - gIdx * 2.75, 0.12, -27.2 - gIdx * 0.3);
    secretChamberGroup.add(rune);
  }
  const secretExitPortal = new THREE.Mesh(
    new THREE.TorusGeometry(2.15, 0.24, 10, 28),
    new THREE.MeshStandardMaterial({ color: 0x5affc8, emissive: 0x20d696, emissiveIntensity: 1.0 })
  );
  secretExitPortal.position.set(72, 2.0, -28.5);
  const secretExitCore = new THREE.Mesh(
    new THREE.CircleGeometry(1.95, 24),
    new THREE.MeshBasicMaterial({ color: 0x8effdf, transparent: true, opacity: 0.32, side: THREE.DoubleSide })
  );
  secretExitCore.position.set(72, 2.0, -28.5);
  const secretExitLight = new THREE.PointLight(0x4bffc4, 18, 13);
  secretExitLight.position.set(72, 2.6, -27.5);
  secretChamberGroup.add(muralFrame, muralPainting, muralLight, secretExitPortal, secretExitCore, secretExitLight);
  secretChamberGroup.visible = false;
  scene.add(secretChamberGroup);

  // Walkable 3-Tier Stepped Central Dais + High-Contrast Pedestal & Rim Light for Old Oil Lamp
  const daisSteps: Array<[number, number, number, number, THREE.Material]> = [
    [4.1, 4.35, 0.28, 0.14, carvedMat],
    [3.35, 3.55, 0.26, 0.41, carvedMat],
    [2.6, 2.75, 0.24, 0.66, goldPileMat]
  ];
  for (const [rt, rb, h, py, mat] of daisSteps) {
    const tier = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 24), mat);
    tier.position.set(83, py, -16);
    tier.receiveShadow = true;
    scene.add(tier);
  }

  const lampPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.12, 1.3, 12), carvedMat);
  lampPedestal.position.set(83, 1.43, -16);
  lampPedestal.castShadow = true;
  scene.add(lampPedestal);

  const lampVelvetPad = new THREE.Mesh(
    new THREE.CylinderGeometry(0.84, 0.94, 0.16, 16),
    new THREE.MeshStandardMaterial({ color: 0x16285a, roughness: 0.55 })
  );
  lampVelvetPad.position.set(83, 2.16, -16);
  scene.add(lampVelvetPad);

  const lampHaloRing = new THREE.Mesh(
    new THREE.RingGeometry(1.3, 1.68, 24),
    new THREE.MeshBasicMaterial({ color: 0x6ef6ff, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
  );
  lampHaloRing.rotation.x = -Math.PI / 2;
  lampHaloRing.position.set(83, 0.81, -16);
  scene.add(lampHaloRing);

  const lampRimLight = new THREE.PointLight(0x8ff8ff, 14, 10);
  lampRimLight.position.set(83, 3.4, -16);
  scene.add(lampRimLight);

  const caveLight = new THREE.PointLight(0xffcb6e, 22, 34);
  caveLight.position.set(83, 9.5, -16);
  scene.add(caveLight);
  const caveGodRay = createGodRayCone(11, 3.2, 0xffd77d);
  (caveGodRay.material as THREE.MeshBasicMaterial).opacity = 0.12;
  caveGodRay.position.set(83, 7.2, -16);
  scene.add(caveGodRay);

  // Hollow Palace & Bazaar Arches with world-space stone pier colliders (doorway center stays passable)
  const colliders: ColliderBox[] = [];
  const circles: CircleCollider[] = [];

  function addObjectBoxCollider(obj: THREE.Object3D, inset = 0.25, padY = 0.35): void {
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    colliders.push({
      minX: box.min.x + inset,
      maxX: box.max.x - inset,
      minZ: box.min.z + inset,
      maxZ: box.max.z - inset,
      maxY: box.max.y + padY
    });
  }

  function addArchPierColliders(ax: number, az: number, ry: number, width: number, height: number, openRatio: number): void {
    const pierOffset = width * (0.5 + openRatio * 0.5) * 0.5;
    const pierR = Math.max(0.55, width * (0.5 - openRatio * 0.5) * 0.55);
    const baseY = getWorldGroundY(ax, az);
    for (const side of [-1, 1]) {
      circles.push({
        x: ax + side * pierOffset * Math.cos(ry),
        z: az - side * pierOffset * Math.sin(ry),
        radius: pierR,
        maxY: baseY + height + 0.5
      });
    }
  }

  const palaceArchPositions: Array<[number, number, number]> = [
    [0, -49, 0],
    [-14, -56, Math.PI * 0.25],
    [14, -56, -Math.PI * 0.25]
  ];
  for (const [ax, az, ry] of palaceArchPositions) {
    const arch = createHollowHorseshoeArch(8.2, 8.6, 1.4, wallPBR, 0.56, 0.74);
    arch.position.set(ax, getWorldGroundY(ax, az), az);
    arch.rotation.y = ry;
    scene.add(arch);
    addArchPierColliders(ax, az, ry, 8.2, 8.6, 0.56);
  }
  const bazaarArchPositions: Array<[number, number, number]> = [
    [-21, -8, Math.PI * 0.5],
    [25, -8, Math.PI * 0.5]
  ];
  for (const [ax, az, ry] of bazaarArchPositions) {
    const arch = createHollowHorseshoeArch(6.8, 7.2, 1.3, wallPBR, 0.58, 0.72);
    arch.position.set(ax, getWorldGroundY(ax, az), az);
    arch.rotation.y = ry;
    scene.add(arch);
    addArchPierColliders(ax, az, ry, 6.8, 7.2, 0.58);
  }

  // Elevated Marble Palace & Western Rooftop Parapet Boundaries (carpet can fly over maxY)
  colliders.push(
    { minX: -23.5, maxX: 23.5, minZ: -86.6, maxZ: -85.4, maxY: 4.6 },
    { minX: -23.6, maxX: -22.4, minZ: -86.2, maxZ: -48.8, maxY: 4.6 },
    { minX: 22.4, maxX: 23.6, minZ: -86.2, maxZ: -48.8, maxY: 4.6 },
    { minX: -23.2, maxX: -9.6, minZ: -49.6, maxZ: -48.4, maxY: 4.6 },
    { minX: 9.6, maxX: 23.2, minZ: -49.6, maxZ: -48.4, maxY: 4.6 },
    { minX: -60.6, maxX: -59.4, minZ: -22.2, maxZ: 2.2, maxY: 5.0 },
    { minX: -60.2, maxX: -35.8, minZ: -22.6, maxZ: -21.4, maxY: 5.0 },
    { minX: -60.2, maxX: -35.8, minZ: 1.4, maxZ: 2.6, maxY: 5.0 }
  );

  // Oasis Water Pool Boundary (walk along shore; carpet flies above maxY=1.6)
  circles.push({ x: 42, z: 18, radius: 8.6, maxY: 1.6 });
  // Smooth circular collider around central lamp pedestal ONLY (raised stepped dais remains walkable!)
  circles.push({ x: 83, z: -16, radius: 1.15, maxY: 2.6 });

  // Palace Carpet Runner leading to Dawn Balcony
  const palaceRunner = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 0.05, 32),
    new THREE.MeshStandardMaterial({ color: 0x8f2447, roughness: 0.72 })
  );
  palaceRunner.position.set(0, 2.83, -67);
  palaceRunner.receiveShadow = true;
  scene.add(palaceRunner);

  // Rooftop Genie Shrine Table & Terrace Prayer Rugs
  const woodPBR = createCarvedWoodPBR(2, 2);
  const shrineTable = new THREE.Mesh(
    new THREE.CylinderGeometry(0.9, 0.75, 1.15, 10),
    new THREE.MeshStandardMaterial({ map: woodPBR.map, roughness: 0.65 })
  );
  shrineTable.position.set(-48, 3.78, -11);
  shrineTable.castShadow = true;
  scene.add(shrineTable);
  colliders.push({ minX: -49.1, maxX: -46.9, minZ: -12.1, maxZ: -9.9, maxY: 5.5 });

  // --- 3. TWO-STAGE TRIPO 3D MODEL LOADING (SLIM STAGE 1 + STAGGERED DEDUPED STREAMING) ---
  onProgress?.(28, '正在搭建集市、狮窟与白玉王宫');
  await nextFrame();

  const texLoader = new THREE.TextureLoader();
  let carpetTex: THREE.Texture | null = null;
  let stage1Done = 0;
  const stage1Tick = (label: string) => {
    stage1Done += 1;
    onProgress?.(32 + Math.round((stage1Done / 4) * 50), label);
  };

  // Stage 1 (Blocking): Only the 4 essential hero/centerpiece assets
  const [loadedCarpetTex, aladdin, magician, fountainModel] = await Promise.all([
    texLoader
      .loadAsync('./textures/flying_carpet_uv.png')
      .then((tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
      })
      .catch(() => null)
      .finally(() => stage1Tick('正在编织魔毯与光影材质')),
    loadModelOrFallback('aladdin', 1.72, () => createAladdinMesh(false)).finally(() =>
      stage1Tick('正在唤醒阿拉丁与伙伴')
    ),
    loadModelOrFallback('magician', 1.86, () => createAladdinMesh(false)).finally(() =>
      stage1Tick('正在唤出星夜角色与摊位')
    ),
    loadEnvModel('oasis_fountain', 4.6, createFallbackFountain, 0).finally(() =>
      stage1Tick('正在引流集市喷泉星光')
    )
  ]);
  carpetTex = loadedCarpetTex;

  // Stable placeholder roots for Stage-2 heroes, NPCs & key props (interactions/animations valid on frame 1)
  const princess = createAladdinMesh(false);
  const genie = new THREE.Group();
  let genieAuraLight: THREE.PointLight | null = null;
  const tigerGateModel = new THREE.Group();
  const lampCaveModel = createOilLampMesh(false);
  const lampShrineModel = createOilLampMesh(true);
  const benchModel = new THREE.Group();
  const merchantNpc = createAladdinMesh(false);
  const bardNpc = createAladdinMesh(false);
  const weaverNpc = createAladdinMesh(false);
  const ferrymanNpc = createAladdinMesh(false);
  const astronomerNpc = createAladdinMesh(false);
  const guard1 = createAladdinMesh(false);
  const guard2 = createAladdinMesh(false);
  const citizenHeights = [1.7, 1.66, 1.76, 1.68, 1.74];
  const citizenClones = citizenHeights.map(() => createAladdinMesh(false));

  function markShadowKeep<T extends THREE.Object3D>(obj: T): T {
    obj.userData.keepOnSwap = true;
    return obj;
  }

  type NpcPropKind = 'lute' | 'carpet' | 'staff' | 'astrolabe' | 'basket' | 'lantern' | 'jug' | 'scroll';

  function createNpcAccessory(kind: NpcPropKind): THREE.Object3D {
    const g = new THREE.Group();
    const goldM = new THREE.MeshStandardMaterial({ color: 0xf4c556, metalness: 0.8, roughness: 0.25 });
    const woodM = new THREE.MeshStandardMaterial({ color: 0x7b4c26, roughness: 0.72 });
    const clothM = new THREE.MeshStandardMaterial({ color: 0x2694a8, roughness: 0.6 });
    if (kind === 'lute') {
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), woodM);
      body.scale.set(0.9, 1.25, 0.55);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.42, 6), woodM);
      neck.position.y = 0.28;
      g.add(body, neck);
      g.position.set(0.24, 0.96, 0.22);
      g.rotation.z = 0.45;
    } else if (kind === 'carpet') {
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.75, 10), clothM);
      roll.rotation.z = Math.PI * 0.35;
      g.add(roll);
      g.position.set(-0.28, 1.02, 0.12);
    } else if (kind === 'staff') {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 1.78, 8), woodM);
      pole.position.y = 0.89;
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), new THREE.MeshBasicMaterial({ color: 0x5effe4 }));
      orb.position.y = 1.82;
      g.add(pole, orb);
      g.position.set(0.32, 0, 0.18);
    } else if (kind === 'astrolabe') {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.018, 6, 16), goldM);
      const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), new THREE.MeshBasicMaterial({ color: 0xffd77d }));
      g.add(ring, inner);
      g.position.set(0.28, 1.08, 0.22);
    } else if (kind === 'basket') {
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.11, 0.16, 10), woodM);
      const spice = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.09, 10), new THREE.MeshStandardMaterial({ color: 0xd94e28, roughness: 0.7 }));
      spice.position.y = 0.1;
      g.add(bowl, spice);
      g.position.set(0.26, 0.98, 0.24);
    } else if (kind === 'lantern') {
      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.18, 6), goldM);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffcf64 }));
      g.add(lamp, core);
      g.position.set(0.28, 0.95, 0.24);
    } else if (kind === 'jug') {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 0.28, 10), new THREE.MeshStandardMaterial({ color: 0xc26d3d, roughness: 0.65 }));
      g.add(pot);
      g.position.set(-0.26, 0.98, 0.18);
    } else {
      const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.34, 8), new THREE.MeshStandardMaterial({ color: 0xf4e3b8, roughness: 0.7 }));
      scroll.rotation.x = Math.PI * 0.35;
      g.add(scroll);
      g.position.set(0.26, 1.0, 0.2);
    }
    return markShadowKeep(g);
  }

  function stylizeNpcInstance(holder: THREE.Group, tintHex: number, propKind?: NpcPropKind): void {
    holder.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || mesh.userData.keepOnSwap) return;
      if (mesh.material && !Array.isArray(mesh.material) && 'color' in mesh.material) {
        const cloned = mesh.material.clone() as THREE.MeshStandardMaterial;
        cloned.color.lerp(new THREE.Color(tintHex), 0.38);
        mesh.material = cloned;
      }
    });
    if (propKind && !holder.userData.propAdded) {
      holder.userData.propAdded = true;
      holder.add(createNpcAccessory(propKind));
    }
  }

  function swapLoadedModelIntoHolder(holder: THREE.Group, loaded: THREE.Group): void {
    const kept = holder.children.filter((ch) => ch.userData.keepOnSwap);
    holder.clear();
    for (const k of kept) {
      holder.add(k);
    }
    for (const child of [...loaded.children]) {
      holder.add(child);
    }
    holder.userData.isCustomGlb = loaded.userData.isCustomGlb;
    holder.userData.innerModel = loaded.userData.innerModel;
    holder.userData.isRigged = loaded.userData.isRigged;
    holder.userData.rig = loaded.userData.rig;
    holder.userData.mixer = loaded.userData.mixer;
    holder.userData.actions = loaded.userData.actions;
  }

  // Central Plaza Fountain + Dynamic 8-Arc Flowing Water & 180-Particle Splashes
  fountainModel.position.set(0, 0.04, 0);
  scene.add(fountainModel);
  const fountainWater = skyAtmo.createFountainWaterSystem();
  fountainWater.position.set(0, 0.04, 0);
  scene.add(fountainWater);
  circles.push({ x: 0, z: 0, radius: 3.15, maxY: 4.8 });

  // Open Walkable Lion Cave Horseshoe Archway + Overhead Carved Tiger Crest (Zero ground blocking!)
  const caveEntranceArch = createHollowHorseshoeArch(12.2, 10.6, 3.8, carvedPBR, 0.64, 0.78);
  caveEntranceArch.position.set(62, getWorldGroundY(62, -16), -16);
  caveEntranceArch.rotation.y = Math.PI * 0.5;
  scene.add(caveEntranceArch);

  tigerGateModel.position.set(62.5, 7.6, -16);
  scene.add(tigerGateModel);
  colliders.push({ minX: 60.2, maxX: 63.8, minZ: -22.8, maxZ: -20.0, maxY: 10.8 });
  colliders.push({ minX: 60.2, maxX: 63.8, minZ: -12.0, maxZ: -9.2, maxY: 10.8 });
  const eyeLight = new THREE.PointLight(0x2cf2b5, 22, 24);
  eyeLight.position.set(57, 7.5, -16);
  scene.add(eyeLight);

  // Bazaar Stalls (placed with upfront box colliders; GLB geometry streams cleanly in Batch 1)
  const stallSpots: Array<{ x: number; z: number; ry: number }> = [
    { x: -11, z: 9, ry: Math.PI * 0.32 },
    { x: 11, z: 9, ry: -Math.PI * 0.35 },
    { x: -12, z: -13, ry: Math.PI * 0.72 },
    { x: 12, z: -15, ry: -Math.PI * 0.75 }
  ];
  const stallHolders = stallSpots.map((st) => {
    const g = new THREE.Group();
    const gy = getWorldGroundY(st.x, st.z);
    g.position.set(st.x, gy, st.z);
    scene.add(g);
    colliders.push({ minX: st.x - 1.9, maxX: st.x + 1.9, minZ: st.z - 1.9, maxZ: st.z + 1.9, maxY: gy + 3.6 });
    return { holder: g, ry: st.ry };
  });

  // Treasure Chests beacons immediate, chest GLBs streamed in Batch 2
  const chestSpots: Array<[number, number, number]> = [
    [92, -12, 0.3],
    [93, -17, -0.5],
    [75, -21, 0.8],
    [41, 6.5, 0.1]
  ];
  const chestEntities: Array<{ x: number; z: number; y: number; beacon: THREE.Mesh; holder: THREE.Group; opened: boolean }> = [];
  const chestSparkGeo = new THREE.OctahedronGeometry(0.28, 0);
  const chestSparkMat = new THREE.MeshStandardMaterial({
    color: 0xffea75,
    emissive: 0xffa820,
    emissiveIntensity: 1.0,
    roughness: 0.2
  });
  for (let idx = 0; idx < chestSpots.length; idx++) {
    const [cx, cz] = chestSpots[idx];
    const cy = getWorldGroundY(cx, cz);
    const holder = new THREE.Group();
    holder.position.set(cx, cy, cz);
    scene.add(holder);
    const beacon = new THREE.Mesh(chestSparkGeo, chestSparkMat);
    beacon.position.set(cx, cy + 1.55, cz);
    scene.add(beacon);
    chestEntities.push({ x: cx, z: cz, y: cy, beacon, holder, opened: false });
  }

  // White Marble Palace 3 Identical Lamps (True/Fake reveal challenge in Chapter 4)
  const palaceAltLamps: THREE.Group[] = [];
  const palaceTrueLampAura = new THREE.PointLight(0x4bf2ff, 0, 12);
  [-2.2, 0, 2.2].forEach((lx, i) => {
    const m = createOilLampMesh(i === 1);
    m.position.set(lx, 3.45, -67);
    m.visible = false;
    scene.add(m);
    palaceAltLamps.push(m);
  });
  palaceTrueLampAura.position.set(0, 4.1, -67);
  scene.add(palaceTrueLampAura);

  // Stage 2 (Staggered non-blocking background streaming in 3 micro-batches with deduped GLBs)
  let worldDisposed = false;
  void (async () => {
    const housePlacements: Array<{ x: number; z: number; h: number; ry: number }> = [
      { x: -17, z: 16, h: 7.4, ry: Math.PI * 0.25 },
      { x: 18, z: 17, h: 7.8, ry: -Math.PI * 0.28 },
      { x: -19, z: -20, h: 7.2, ry: Math.PI * 0.75 },
      { x: 19, z: -21, h: 8.1, ry: -Math.PI * 0.8 },
      { x: -57, z: -20, h: 7.5, ry: Math.PI * 0.22 },
      { x: -57, z: 2, h: 6.9, ry: Math.PI * 0.65 }
    ];
    const palmSpots: Array<[number, number, number]> = [
      [32, 14, 7.2],
      [38, 28, 6.8],
      [52, 22, 7.6],
      [49, 8, 6.4],
      [-14, 24, 6.9],
      [13, 25, 7.3],
      [-20, -48, 7.8],
      [20, -48, 7.8],
      [-38, 12, 6.5],
      [27, -25, 7.1]
    ];
    const domeSpots: Array<[number, number, number]> = [
      [0, -88, 15.5],
      [-19, -78, 11.5],
      [19, -78, 11.5]
    ];
    const lanternSpots: Array<[number, number, number]> = [
      [-7, 6, 3.2],
      [7, 6, 3.2],
      [-7, -7, 3.2],
      [7, -7, 3.2],
      [-42, -5, 6.2],
      [-54, -5, 6.2],
      [35, 12, 2.8],
      [-8, -55, 6.5],
      [8, -55, 6.5]
    ];
    const pauseBatch = () => new Promise<void>((r) => window.setTimeout(r, 150));

    try {
      // Micro-batch 1: Lion Cave essentials, Bazaar stalls, and shared Bazaar NPC archetypes
      await Promise.all([
        loadModelOrFallback('lamp', 0.95, () => createOilLampMesh(false), 0).then((m) =>
          swapLoadedModelIntoHolder(lampCaveModel, m)
        ),
        loadModelOrFallback('lamp', 0.75, () => createOilLampMesh(true), 0).then((m) =>
          swapLoadedModelIntoHolder(lampShrineModel, m)
        ),
        loadModelOrFallback('genie', 4.3, () => new THREE.Group(), 0).then((m) => {
          swapLoadedModelIntoHolder(genie, m);
          const aura = new THREE.PointLight(0x4be3ff, 26, 22);
          aura.position.set(0, 2.2, 0);
          genie.add(aura);
          genieAuraLight = aura;
        }),
        loadEnvModel('cave_tiger_gate', 6.0, createFallbackTigerGate, -Math.PI / 2).then((m) =>
          swapLoadedModelIntoHolder(tigerGateModel, m)
        ),
        ...stallHolders.map(async (sh) => {
          const stall = await loadEnvModel('bazaar_stall', 3.4, () => new THREE.Group(), sh.ry);
          swapLoadedModelIntoHolder(sh.holder, stall);
        }),
        loadModelOrFallback('npc_merchant', 1.72, () => createAladdinMesh(false)).then((m) => {
          swapLoadedModelIntoHolder(merchantNpc, m);
          stylizeNpcInstance(merchantNpc, 0xd85c38, 'basket');
        }),
        loadModelOrFallback('npc_merchant', 1.74, () => createAladdinMesh(false)).then((m) => {
          swapLoadedModelIntoHolder(bardNpc, m);
          stylizeNpcInstance(bardNpc, 0x3b86c4, 'lute');
        }),
        ...(['npc_astronomer', 'npc_elder', 'npc_merchant', 'npc_astronomer', 'npc_merchant'] as const).map(
          (archetype, idx) =>
            loadModelOrFallback(archetype, citizenHeights[idx], () => createAladdinMesh(false)).then((m) => {
              swapLoadedModelIntoHolder(citizenClones[idx], m);
              const tints = [0x2a9d8f, 0xc87d32, 0x9b3b5a, 0x457b9d, 0x6a994e];
              const props: NpcPropKind[] = ['lantern', 'staff', 'jug', 'scroll', 'basket'];
              stylizeNpcInstance(citizenClones[idx], tints[idx], props[idx]);
            })
        ),
        loadModelOrFallback('npc_elder', 1.74, () => createAladdinMesh(false)).then((m) => {
          swapLoadedModelIntoHolder(weaverNpc, m);
          stylizeNpcInstance(weaverNpc, 0x2692a6, 'carpet');
        }),
        loadModelOrFallback('npc_elder', 1.75, () => createAladdinMesh(false)).then((m) => {
          swapLoadedModelIntoHolder(ferrymanNpc, m);
          stylizeNpcInstance(ferrymanNpc, 0x4f78b8, 'staff');
        })
      ]);
      if (worldDisposed) return;
      await pauseBatch();
      if (worldDisposed) return;

      // Micro-batch 2: Princess, Guards, Astronomer, Bench & Chests
      await Promise.all([
        loadModelOrFallback('princess', 1.66, () => createAladdinMesh(false)).then((m) =>
          swapLoadedModelIntoHolder(princess, m)
        ),
        loadModelOrFallback('npc_guard', 1.84, () => createAladdinMesh(false)).then((m) =>
          swapLoadedModelIntoHolder(guard1, m)
        ),
        loadModelOrFallback('npc_guard', 1.84, () => createAladdinMesh(false)).then((m) =>
          swapLoadedModelIntoHolder(guard2, m)
        ),
        loadModelOrFallback('npc_astronomer', 1.68, () => createAladdinMesh(false)).then((m) =>
          swapLoadedModelIntoHolder(astronomerNpc, m)
        ),
        loadEnvModel('marble_bench', 1.35, () => new THREE.Group(), 0).then((m) => {
          swapLoadedModelIntoHolder(benchModel, m);
          addObjectBoxCollider(benchModel, 0.12);
        }),
        ...chestSpots.map(async ([_cx, _cz, ry], idx) => {
          const ch = await loadEnvModel('treasure_chest', 1.35, () => new THREE.Group(), ry);
          swapLoadedModelIntoHolder(chestEntities[idx].holder, ch);
          addObjectBoxCollider(chestEntities[idx].holder, 0.12);
        })
      ]);
      if (worldDisposed) return;
      await pauseBatch();
      if (worldDisposed) return;

      // Micro-batch 3: Outer Houses, Palms, Palace Domes & Proximity Lanterns
      await Promise.all([
        ...housePlacements.map(async (hp) => {
          const m = await loadEnvModel('arabian_house', hp.h, createFallbackHouse, hp.ry);
          m.position.set(hp.x, getWorldGroundY(hp.x, hp.z) - 0.08, hp.z);
          scene.add(m);
          addObjectBoxCollider(m, 0.35);
        }),
        ...palmSpots.map(async ([px, pz, ph], idx) => {
          const palm = await loadEnvModel('desert_palm', ph, createFallbackPalm, idx * 0.9);
          palm.position.set(px, getWorldGroundY(px, pz) - 0.06, pz);
          scene.add(palm);
          skyAtmo.windTargets.push({ obj: palm, amp: 0.024, freq: 1.45, phase: idx * 0.8, axis: 'z' });
          circles.push({ x: px, z: pz, radius: 0.55, maxY: 7.5 });
        }),
        ...domeSpots.map(async ([dx, dz, dh]) => {
          const dome = await loadEnvModel('palace_dome', dh, () => new THREE.Group(), 0);
          dome.position.set(dx, 2.75, dz);
          scene.add(dome);
          addObjectBoxCollider(dome, 0.45);
        }),
        ...lanternSpots.map(async ([lx, lz, ly], idx) => {
          const lan = await loadEnvModel('lantern', 0.9, () => new THREE.Group(), 0);
          lan.position.set(lx, ly, lz);
          scene.add(lan);
          skyAtmo.windTargets.push({ obj: lan, amp: 0.06, freq: 2.1, phase: idx * 0.7, axis: 'x' });
          if (idx % 2 === 0) {
            const pt = new THREE.PointLight(0xffb454, 14, 20);
            pt.position.set(lx, ly - 0.3, lz);
            scene.add(pt);
            skyAtmo.registerLanternLight(pt, 14);
          }
        })
      ]);
    } catch {
      // Background non-blocking stream error is handled silently; placeholders remain functional
    }
  })();

  // --- 4. HERO CHARACTERS, CARPETS & LIVING TOWN NPCS ---
  aladdin.position.set(0, 0, 12);
  aladdin.rotation.y = Math.PI; // Spawn facing North (-Z) toward Fountain & Palace so chase cam looks from behind
  aladdin.add(markShadowKeep(createContactShadow(0.62)));
  scene.add(aladdin);

  // Player's Magic Carpet attached neatly under feet when flying
  const playerCarpet = createMagicCarpetMesh(carpetTex);
  playerCarpet.position.set(0, -0.05, 0);
  playerCarpet.visible = false;
  aladdin.add(playerCarpet);

  // Parked Carpet at Rooftop Terrace before unlocking
  const rooftopCarpet = createMagicCarpetMesh(carpetTex);
  rooftopCarpet.position.set(-44, 3.55, -14);
  scene.add(rooftopCarpet);

  // Mysterious Uncle / Magician: starts in Bazaar (20, -5), teleports to Palace (0, -61) later
  magician.position.set(20, getWorldGroundY(20, -5), -5);
  magician.rotation.y = -Math.PI * 0.55;
  magician.add(markShadowKeep(createContactShadow(0.66)));
  scene.add(magician);

  // Genie: starts hidden; appears in Cave on lamp rub or at Rooftop (-49, 3.8, -15)
  genie.position.set(-49, 3.8, -15);
  genie.rotation.y = Math.PI * 0.3;
  genie.visible = false;
  scene.add(genie);

  // Princess on Dawn Balcony beside Carved Marble Bench
  benchModel.position.set(0, 2.8, -73);
  scene.add(benchModel);
  princess.position.set(2.1, 2.82, -72.5);
  princess.rotation.y = 0;
  princess.add(markShadowKeep(createContactShadow(0.58)));
  scene.add(princess);

  const princessCircle: CircleCollider = { x: princess.position.x, z: princess.position.z, radius: 0.52, maxY: 4.8 };
  const magicianCircle: CircleCollider = { x: magician.position.x, z: magician.position.z, radius: 0.56, maxY: 4.8 };
  const genieCircle: CircleCollider = { x: genie.position.x, z: genie.position.z, radius: 0, maxY: 8.5 };
  circles.push(princessCircle, magicianCircle, genieCircle);

  // Cave Lamp & Rooftop Shrine Lamp
  lampCaveModel.position.set(83, 2.26, -16);
  scene.add(lampCaveModel);
  lampShrineModel.position.set(-48, 4.35, -11);
  lampShrineModel.visible = false;
  scene.add(lampShrineModel);

  // Floating Guardian Magic Ring inside Bazaar
  const ringProp = createMagicRingMesh();
  ringProp.position.set(20, 1.35, -3.5);
  ringProp.visible = false;
  scene.add(ringProp);

  // Named Story/Side-Quest NPCs positioned cleanly outside bazaar stalls & palm trunks
  bardNpc.position.set(4.6, 0, 4.2);
  bardNpc.rotation.y = -Math.PI * 0.65;
  bardNpc.add(markShadowKeep(createContactShadow(0.55)));
  scene.add(bardNpc);

  merchantNpc.position.set(-7.6, 0, 6.8);
  merchantNpc.rotation.y = Math.PI * 0.65;
  merchantNpc.add(markShadowKeep(createContactShadow(0.55)));
  scene.add(merchantNpc);

  weaverNpc.position.set(7.6, 0, 6.8);
  weaverNpc.rotation.y = -Math.PI * 0.65;
  weaverNpc.add(markShadowKeep(createContactShadow(0.55)));
  scene.add(weaverNpc);

  ferrymanNpc.position.set(32.5, getWorldGroundY(32.5, 19.5), 19.5);
  ferrymanNpc.rotation.y = -Math.PI * 0.6;
  ferrymanNpc.add(markShadowKeep(createContactShadow(0.55)));
  scene.add(ferrymanNpc);

  astronomerNpc.position.set(-43, getWorldGroundY(-43, -14.5), -14.5);
  astronomerNpc.rotation.y = Math.PI * 0.35;
  astronomerNpc.add(markShadowKeep(createContactShadow(0.55)));
  scene.add(astronomerNpc);

  circles.push(
    { x: bardNpc.position.x, z: bardNpc.position.z, radius: 0.48, maxY: 2.5 },
    { x: merchantNpc.position.x, z: merchantNpc.position.z, radius: 0.48, maxY: 2.5 },
    { x: weaverNpc.position.x, z: weaverNpc.position.z, radius: 0.48, maxY: 2.5 },
    { x: ferrymanNpc.position.x, z: ferrymanNpc.position.z, radius: 0.48, maxY: 2.5 },
    { x: astronomerNpc.position.x, z: astronomerNpc.position.z, radius: 0.48, maxY: 5.5 }
  );

  // 7 Patrolling Palace Guards & Strolling Bazaar Citizens
  for (const g of [guard1, guard2]) {
    g.add(markShadowKeep(createContactShadow(0.55)));
    const spear = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 2.1, 6),
      new THREE.MeshStandardMaterial({ color: 0xe8bd58, metalness: 0.85, roughness: 0.25 })
    );
    spear.position.set(-0.34, 1.15, 0.12);
    g.add(markShadowKeep(spear));
  }

  const citizens: WanderingCitizen[] = [
    {
      group: citizenClones[0],
      waypoints: [new THREE.Vector3(-8, 0, 11), new THREE.Vector3(9, 0, 11), new THREE.Vector3(8, 0, -10), new THREE.Vector3(-8, 0, -10)],
      wpIdx: 0,
      speed: 1.65,
      pauseTimer: 0,
      roleState: 'look_around',
      behaviorTimer: 2.4
    },
    {
      group: citizenClones[1],
      waypoints: [new THREE.Vector3(14, 0, 3), new THREE.Vector3(24, 0, 6), new THREE.Vector3(29, 0, -2), new THREE.Vector3(18, 0, -8)],
      wpIdx: 0,
      speed: 1.5,
      pauseTimer: 1.2,
      roleState: 'talk',
      behaviorTimer: 3.1
    },
    {
      group: citizenClones[2],
      waypoints: [new THREE.Vector3(-15, 0, -4), new THREE.Vector3(-6, 0, 15), new THREE.Vector3(6, 0, 16), new THREE.Vector3(15, 0, -2)],
      wpIdx: 0,
      speed: 1.4,
      pauseTimer: 0.6,
      roleState: 'stretch',
      behaviorTimer: 2.8
    },
    {
      group: citizenClones[3],
      waypoints: [new THREE.Vector3(26, 0, 12), new THREE.Vector3(34, 0, 22), new THREE.Vector3(46, 0, 6), new THREE.Vector3(36, 0, 2)],
      wpIdx: 0,
      speed: 1.55,
      pauseTimer: 1.0,
      roleState: 'look_around',
      behaviorTimer: 3.5
    },
    {
      group: citizenClones[4],
      waypoints: [new THREE.Vector3(-3, 0, -14), new THREE.Vector3(-3, 0, -34), new THREE.Vector3(3, 0, -34), new THREE.Vector3(3, 0, -14)],
      wpIdx: 0,
      speed: 1.6,
      pauseTimer: 0.4,
      roleState: 'wave',
      behaviorTimer: 2.9
    },
    {
      group: guard1,
      waypoints: [new THREE.Vector3(-7.5, 2.8, -51), new THREE.Vector3(-7.5, 2.8, -68), new THREE.Vector3(-12, 2.8, -68), new THREE.Vector3(-12, 2.8, -52)],
      wpIdx: 0,
      speed: 1.5,
      pauseTimer: 0.9,
      roleState: 'salute',
      behaviorTimer: 3.2
    },
    {
      group: guard2,
      waypoints: [new THREE.Vector3(7.5, 2.8, -68), new THREE.Vector3(7.5, 2.8, -51), new THREE.Vector3(12, 2.8, -52), new THREE.Vector3(12, 2.8, -68)],
      wpIdx: 0,
      speed: 1.5,
      pauseTimer: 0.9,
      roleState: 'salute',
      behaviorTimer: 3.6
    }
  ];
  const citizenCircles: CircleCollider[] = [];
  for (const c of citizens) {
    c.group.position.copy(c.waypoints[0]);
    if (!c.group.children.some((ch) => ch.userData.keepOnSwap)) {
      c.group.add(markShadowKeep(createContactShadow(0.55)));
    }
    scene.add(c.group);
    const cc: CircleCollider = { x: c.group.position.x, z: c.group.position.z, radius: 0.45, maxY: 3.5 };
    citizenCircles.push(cc);
    circles.push(cc);
  }

  // --- 5. COLLECTIBLES: 12 STAR SHARDS + 6 SKY FLIGHT RINGS ---
  const shardCoords: Array<[number, number, number]> = [
    [0, 5.5, 1.4],
    [-11, 6.2, 1.4],
    [13, 12, 1.4],
    [35, 19, 1.4],
    [48, 15, 1.4],
    [58, -16, 1.4],
    [77, -14, 1.4],
    [-31, -10, 1.4],
    [-53, -15, 1.4],
    [-8, -56, 1.4],
    [10, -64, 1.4],
    [0, -76, 1.4]
  ];
  const shardGeo = new THREE.OctahedronGeometry(0.45, 0);
  const shardMat = new THREE.MeshStandardMaterial({
    color: 0xffe46b,
    emissive: 0xffaa2b,
    emissiveIntensity: 0.9,
    metalness: 0.4,
    roughness: 0.2
  });
  const shards: ShardItem[] = shardCoords.map(([sx, sz, yo]) => {
    const m = new THREE.Mesh(shardGeo, shardMat);
    m.position.set(sx, getWorldGroundY(sx, sz) + yo, sz);
    scene.add(m);
    return { x: sx, z: sz, yOffset: yo, collected: false, mesh: m };
  });

  const ringCoords: Array<[number, number, number, number]> = [
    [-22, 14.5, -10, 0.3],
    [8, 14.5, -22, 0],
    [38, 12.5, 4, 0.7],
    [52, 15, -16, 1.1],
    [-18, 16, -42, -0.4],
    [0, 18, -62, 0]
  ];
  const skyRingGeo = new THREE.TorusGeometry(3.2, 0.24, 12, 32);
  const skyRings: SkyRingItem[] = ringCoords.map(([rx, ry, rz, rot]) => {
    const m = new THREE.Mesh(
      skyRingGeo,
      new THREE.MeshStandardMaterial({
        color: 0x52f2ff,
        emissive: 0x1cb4ff,
        emissiveIntensity: 0.85,
        roughness: 0.25
      })
    );
    m.position.set(rx, ry, rz);
    m.rotation.y = rot;
    scene.add(m);
    return { pos: new THREE.Vector3(rx, ry, rz), cleared: false, mesh: m };
  });

  // --- 6. OPEN-WORLD PROGRESSION, DUAL-ROUTE LION CAVE, QUEST CATALOG & SAVE STATE ---
  const body = createCharacterBody(0.45);
  let storyStage = 0;
  let hasRing = false;
  let hasLamp = false;
  let hasHerb = false;
  let hasCape = false;
  let hasCarpet = false;
  let flying = false;
  let sittingOnBench = false;
  let magicianAsleep = false;
  let genieActivated = false;
  let wishDoneCape = false;
  let wishDoneCarpet = false;
  let gold = 0;
  let exp = 0;
  let fountainWished = false;
  let ferrymanTalked = false;
  let saffronFound = false;
  let spiceDelivered = false;
  let weaverTalked = false;
  let astronomerTalked = false;
  let trackedQuestId = 'm1_uncle';

  // Replayable 2-Route Lion Cave State
  let caveChallengeActive = false;
  let caveActiveWish: 'wind' | 'light' | null = null;
  let caveNeedWish = false;
  let caveWindDone = false;
  let caveLightDone = false;
  let caveRewardClaimed = false;
  let pendingCavePostcardRoute: 'wind' | 'light' | null = null;
  let mirror1Step = 0;
  let mirror2Step = 0;
  let lightDoorOpen = false;
  let muralDiscovered = false;
  let windChimePlayed = false;
  const windSafePos = new THREE.Vector3(81.5, 4.6, -15.5);
  let windSafeYaw = Math.atan2(76.0 - 81.5, -10.5 - -15.5);
  let windGateHintCooldown = 0;
  let palaceTruthRevealed = false;
  let palaceChoiceHintShown = false;
  let finaleChoice: 'free_genie' | 'bless_city' | null = null;
  let banditsDefeated = 0;
  let sentinelsDefeated = 0;
  let shadowBossDefeated = false;
  let startVoiceTimer = !ctx.state.useSavedGame ? 1.2 : -1;

  let rubProgress = 0;
  let rubModeActive = false;
  let interactAnimTimer = 0;
  let dustAccum = 0;
  let autoSaveAccum = 0;
  let shardsCollected = 0;
  let ringsCleared = 0;
  let carpetCruiseY = 8;

  colliders.push({ minX: 76.7, maxX: 81.3, minZ: -14.6, maxZ: -10.4, topY: 4.35 });

  const physicsWorld: PhysicsWorld = {
    bounds: { minX: -WORLD_BOUND, maxX: WORLD_BOUND, minZ: -WORLD_BOUND, maxZ: WORLD_BOUND },
    colliders,
    circles,
    getGroundY: getWorldGroundY,
    customClamp: (pos, radius) => {
      if (pos.x > 66.2 && Math.abs(pos.z + 16) < 16.5 && pos.y < 13) {
        // Keep entrance open corridor completely passable when challenge hasn't sealed the door
        if (!caveChallengeActive && pos.x < 71.5 && Math.abs(pos.z + 16) < 5.0) return;
        const windExitReady =
          caveChallengeActive &&
          caveActiveWish === 'wind' &&
          caveRings[0].cleared &&
          caveRings[1].cleared &&
          pos.y >= 8.2 &&
          Math.abs(pos.z + 16) < 4.8;
        if (windExitReady && pos.x <= 68.5) return;
        if (lightDoorOpen && pos.z <= -23.5) {
          pos.x = THREE.MathUtils.clamp(pos.x, 68.5, 98.5);
          pos.z = Math.max(pos.z, -30.8);
          if (pos.x >= 81.8 && pos.x <= 89.2 && pos.z < -27.3) {
            pos.z = -27.3;
          }
          return;
        }

        if (caveChallengeActive && pos.x < 67.8 + radius && Math.abs(pos.z + 16) < 5.0 && pos.y < 8.5) {
          pos.x = 67.8 + radius;
        }
        const cx = 82;
        const cz = -16;
        const rx = 19.5 - radius;
        const rz = 13.5 - radius;
        const nx = (pos.x - cx) / rx;
        const nz = (pos.z - cz) / rz;
        const dSq = nx * nx + nz * nz;
        if (dSq > 1) {
          const d = Math.sqrt(dSq);
          pos.x = cx + (nx / d) * rx;
          pos.z = cz + (nz / d) * rz;
        }
      }
    }
  };

  let combat!: CombatSystem;

  const questBeacon = new THREE.Mesh(
    new THREE.RingGeometry(1.1, 1.45, 24),
    new THREE.MeshBasicMaterial({ color: 0xffd564, transparent: true, opacity: 0.78, side: THREE.DoubleSide })
  );
  questBeacon.rotation.x = -Math.PI / 2;
  scene.add(questBeacon);

  const questPillarGeo = new THREE.CylinderGeometry(0.16, 0.52, 6.0, 12, 1, true);
  questPillarGeo.translate(0, 3.0, 0);
  const questPillar = new THREE.Mesh(
    questPillarGeo,
    new THREE.MeshBasicMaterial({
      color: 0xffdf7a,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  scene.add(questPillar);

  const questDiamond = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.38, 0),
    new THREE.MeshStandardMaterial({ color: 0xffe47a, emissive: 0xffaa2b, emissiveIntensity: 1.0 })
  );
  scene.add(questDiamond);

  function snapCameraToInput(): void {
    const dist = flying ? 6.4 : sittingOnBench ? 4.8 : 5.2;
    const horiz = Math.cos(ctx.input.pitch) * dist;
    const vert = Math.sin(ctx.input.pitch) * dist + (flying ? 2.1 : 1.75);
    const camX = aladdin.position.x + Math.sin(ctx.input.yaw) * horiz;
    const camZ = aladdin.position.z + Math.cos(ctx.input.yaw) * horiz;
    const camGround = getWorldGroundY(camX, camZ);
    camera.position.set(camX, Math.max(camGround + 0.75, aladdin.position.y + vert), camZ);
    camera.lookAt(aladdin.position.x, aladdin.position.y + 1.25, aladdin.position.z);
  }

  function alignBehindPlayerCamera(pitch = 0.26): void {
    const behind = Math.atan2(Math.sin(aladdin.rotation.y + Math.PI), Math.cos(aladdin.rotation.y + Math.PI));
    ctx.input.resetCamera(behind, pitch);
    snapCameraToInput();
  }

  function syncCaveVisuals(): void {
    caveSealDoor.visible = caveChallengeActive;
    caveSealDoor.position.y = caveChallengeActive ? 3.4 : 15.0;
    const isWind = caveChallengeActive && caveActiveWish === 'wind';
    const isLight = caveChallengeActive && caveActiveWish === 'light';
    updraftGroup.visible = isWind;
    caveSafetyLedge.visible = isWind;
    lampHaloRing.visible = lampCaveModel.visible;
    lampRimLight.intensity = lampCaveModel.visible ? 14 : 0;
    caveGodRay.visible = !caveChallengeActive;

    for (let i = 0; i < caveRings.length; i++) {
      const r = caveRings[i];
      r.mesh.visible = isWind && !r.cleared;
      const mat = r.mesh.material as THREE.MeshStandardMaterial;
      if (i === 0) {
        mat.color.setHex(0x52f2ff);
        mat.emissive.setHex(0x1cb4ff);
        mat.opacity = 1;
      } else {
        const ring0Done = caveRings[0].cleared;
        mat.color.setHex(ring0Done ? 0x5effb8 : 0x52f2ff);
        mat.emissive.setHex(ring0Done ? 0x19c47d : 0x105577);
        mat.opacity = ring0Done ? 1 : 0.34;
      }
    }

    const bothWindCleared = caveRings[0].cleared && caveRings[1].cleared;
    highWindowSeal.visible = isWind && !bothWindCleared;
    if (isWind && bothWindCleared) {
      highWindowFrameMat.color.setHex(0x5affb0);
      highWindowFrameMat.emissive.setHex(0x1ec878);
    } else {
      highWindowFrameMat.color.setHex(0x62f2ff);
      highWindowFrameMat.emissive.setHex(0x1cb4ff);
    }

    const r1 = mirror1Obj.userData.rotor as THREE.Object3D | undefined;
    const r2 = mirror2Obj.userData.rotor as THREE.Object3D | undefined;
    const g1 = mirror1Obj.userData.gem as THREE.Mesh | undefined;
    const g2 = mirror2Obj.userData.gem as THREE.Mesh | undefined;
    const h1 = mirror1Obj.userData.baseHalo as THREE.Mesh | undefined;
    const h2 = mirror2Obj.userData.baseHalo as THREE.Mesh | undefined;
    const l1 = mirror1Obj.userData.lockRing as THREE.Mesh | undefined;
    const l2 = mirror2Obj.userData.lockRing as THREE.Mesh | undefined;

    const m1Angle = (mirror1Step % 8) * (Math.PI / 4);
    const m2Angle = (mirror2Step % 8) * (Math.PI / 4);
    if (r1) r1.rotation.y = m1Angle;
    if (r2) r2.rotation.y = m2Angle;

    const m1Aligned = mirror1Step % 8 === 2;
    const m2Aligned = m1Aligned && mirror2Step % 8 === 2;
    lightDoorOpen = isLight && m2Aligned;

    if (l1) l1.visible = isLight && m1Aligned;
    if (l2) l2.visible = isLight && m2Aligned;
    if (g1) {
      const m = g1.material as THREE.MeshStandardMaterial;
      m.color.setHex(m1Aligned ? 0x4bffb0 : 0xffe47a);
      m.emissive.setHex(m1Aligned ? 0x16c87a : 0xffaa2b);
    }
    if (h1) {
      (h1.material as THREE.MeshBasicMaterial).color.setHex(m1Aligned ? 0x38ffae : 0x5ce8ff);
    }
    if (g2) {
      const m = g2.material as THREE.MeshStandardMaterial;
      m.color.setHex(m2Aligned ? 0x4bffb0 : m1Aligned ? 0xffe47a : 0x7a8ca8);
      m.emissive.setHex(m2Aligned ? 0x16c87a : m1Aligned ? 0xffaa2b : 0x22334d);
    }
    if (h2) {
      const hm = h2.material as THREE.MeshBasicMaterial;
      hm.color.setHex(m2Aligned ? 0x38ffae : 0x5ce8ff);
      hm.opacity = m1Aligned ? 0.85 : 0.3;
    }

    mirrorBeam1.visible = isLight;
    if (isLight) {
      // Base angle points toward Mirror 2 when step===2 (from (78.0,-9.8) to (89.0,-20.2))
      const baseYaw1 = Math.atan2(89.0 - 78.0, -20.2 - -9.8);
      const offsetYaw1 = ((mirror1Step % 8) - 2) * (Math.PI / 4);
      const len1 = m1Aligned ? Math.hypot(89.0 - 78.0, -20.2 - -9.8) : 7.2;
      mirrorBeam1.scale.set(1, 1, len1);
      mirrorBeam1.rotation.y = baseYaw1 + offsetYaw1;
    }

    mirrorBeam2.visible = isLight && m1Aligned;
    if (mirrorBeam2.visible) {
      const baseYaw2 = Math.atan2(95.5 - 89.0, -22.5 - -20.2);
      const offsetYaw2 = ((mirror2Step % 8) - 2) * (Math.PI / 4);
      const len2 = m2Aligned ? Math.hypot(95.5 - 89.0, -22.5 - -20.2) : 6.4;
      mirrorBeam2.scale.set(1, 1, len2);
      mirrorBeam2.rotation.y = baseYaw2 + offsetYaw2;
    }

    secretChamberGroup.visible = isLight && m2Aligned;

    const showAltLamps = storyStage >= 3 && storyStage <= 4 && !magicianAsleep;
    palaceAltLamps.forEach((m, i) => {
      m.visible = showAltLamps;
      if (palaceTruthRevealed && i === 1) {
        m.scale.setScalar(1.22);
      } else {
        m.scale.setScalar(1.0);
      }
    });
    palaceTrueLampAura.intensity = showAltLamps && palaceTruthRevealed ? 26 : 0;
  }

  function syncPlayerEquipment(): void {
    const clothCape = aladdin.userData.clothCape as THREE.Object3D | undefined;
    if (clothCape) clothCape.visible = hasCape;
    playerCarpet.visible = flying;
    rooftopCarpet.visible = !flying && !hasCarpet;
    syncCaveVisuals();
  }

  function grantReward(addGold: number, addExp: number): void {
    const oldLv = 1 + Math.floor(exp / 100);
    gold += addGold;
    exp += addExp;
    const newLv = 1 + Math.floor(exp / 100);
    if (newLv > oldLv) {
      ctx.audio.playSummon();
      ctx.ui.showSubtitle(`✦ 冒险等级提升至 Lv.${newLv}！（+${addGold} 金币 / +${addExp} EXP）`, 3200);
    }
  }

  function buildQuests(): QuestInfo[] {
    const nextShard = shards.find((s) => !s.collected);
    const nextRing = skyRings.find((r) => !r.cleared);
    const nextChest = chestEntities.find((c) => !c.opened);
    const openedCount = chestEntities.filter((c) => c.opened).length;

    return [
      {
        id: 'm1_uncle',
        category: 'main',
        title: '集市初遇神秘“叔叔”',
        description: '穿过集市中心喷泉广场，向东口拜访神秘商旅，获取守护魔戒。',
        targetX: 20,
        targetZ: -5,
        current: storyStage >= 1 ? 1 : 0,
        target: 1,
        completed: storyStage >= 1,
        rewardText: '+30 金币 · 守护魔戒'
      },
      {
        id: 'm2_oasis',
        category: 'main',
        title: '沙海绿洲与摆渡老人',
        description: '沿着东侧大道前往绿洲边缘，向摆渡老人打听奇迹狮窟的入口。',
        targetX: 32.5,
        targetZ: 19.5,
        current: ferrymanTalked || storyStage >= 2 ? 1 : 0,
        target: 1,
        completed: ferrymanTalked || storyStage >= 2,
        rewardText: '+25 金币 · +30 EXP'
      },
      {
        id: 'm3_lamp',
        category: 'main',
        title: '奇迹狮窟取回旧油灯',
        description: '穿过东北岩壁的巨狮石门进入秘宝内殿，登上金币山巅取回旧油灯。',
        targetX: 83,
        targetZ: -16,
        current: hasLamp || storyStage >= 2 ? 1 : 0,
        target: 1,
        completed: hasLamp || storyStage >= 2,
        rewardText: '+80 金币 · 古老神灯'
      },
      {
        id: 'm4_genie',
        category: 'main',
        title: '月光露台唤醒星夜灯神',
        description: '前往西方紫夜阶梯露台擦亮神灯，许愿解锁皇家真丝披风与自由飞毯。',
        targetX: -48,
        targetZ: -11,
        current: genieActivated && storyStage >= 3 ? 1 : 0,
        target: 1,
        completed: genieActivated && storyStage >= 3,
        rewardText: '+100 金币 · 披风与飞毯'
      },
      {
        id: 'm5_herb',
        category: 'main',
        title: '集市采集【星夜安眠草】',
        description: '可在集市西侧草药商摊位挑选安眠星草用于智取魔法师（也可直赴白玉王宫高窗潜入、辨真灯或正面突破）。',
        targetX: -11,
        targetZ: 9,
        current: hasHerb ? 1 : 0,
        target: 1,
        completed: hasHerb,
        rewardText: '+30 金币 · 安眠药草'
      },
      {
        id: 'm6_palace',
        category: 'main',
        title: '白玉王宫智夺或力克神灯',
        description: '登上北方白玉王宫：可选【智取】（用安眠草 / 乘飞毯高窗潜入 / 圣坛凝光辨真灯），或【正面突破】击败魔导师暗影！',
        targetX: 0,
        targetZ: -61,
        current: magicianAsleep || storyStage >= 5 ? 1 : 0,
        target: 1,
        completed: magicianAsleep || storyStage >= 5,
        rewardText: '+120 金币 · +100 EXP'
      },
      {
        id: 'm7_dawn',
        category: 'main',
        title: '破晓露台共赏晨曦',
        description: '来到王宫北侧雕花白玉长椅旁，与公主并肩迎接阿格拉巴的破晓。',
        targetX: 0,
        targetZ: -73,
        current: storyStage >= 6 ? 1 : 0,
        target: 1,
        completed: storyStage >= 6,
        rewardText: '+200 金币 · 终章明信片'
      },
      {
        id: 's1_fountain',
        category: 'side',
        title: '【支线】集市喷泉的星愿',
        description: '向广场八角土耳其蓝喷泉投入金币许愿，祝福城邦夜色长明。',
        targetX: 0,
        targetZ: 0,
        current: fountainWished ? 1 : 0,
        target: 1,
        completed: fountainWished,
        rewardText: '+45 金币 · +40 EXP'
      },
      {
        id: 's2_saffron',
        category: 'side',
        title: '【支线】寻找番红花香料匣',
        description: saffronFound
          ? '已寻回番红花匣！回到集市西侧商摊交给香料商。'
          : '香料商遗落的宝箱落在绿洲码头北岸（x=41, z=6.5），快去开启取回吧。',
        targetX: saffronFound ? -7.6 : 41,
        targetZ: saffronFound ? 6.8 : 6.5,
        current: spiceDelivered ? 2 : saffronFound ? 1 : 0,
        target: 2,
        completed: spiceDelivered,
        rewardText: '+90 金币 · +70 EXP'
      },
      {
        id: 's3_shards',
        category: 'side',
        title: '【支线】星辉碎片收集家',
        description: '收集散落在集市、绿洲、狮窟、露台与王宫的 12 枚黄金星辉碎片。',
        targetX: nextShard ? nextShard.x : 0,
        targetZ: nextShard ? nextShard.z : 0,
        current: shardsCollected,
        target: shards.length,
        completed: shardsCollected >= shards.length,
        rewardText: '+150 金币 · +120 EXP'
      },
      {
        id: 's4_rings',
        category: 'side',
        title: '【支线】魔毯云霄穿过 6 道光环',
        description: '点击飞毯腾空而起，穿过天空中悬浮的 6 道星辉光环。',
        targetX: nextRing ? nextRing.pos.x : 0,
        targetZ: nextRing ? nextRing.pos.z : -20,
        current: ringsCleared,
        target: skyRings.length,
        completed: ringsCleared >= skyRings.length,
        rewardText: '+160 金币 · +130 EXP'
      },
      {
        id: 's5_chests',
        category: 'side',
        title: '【支线】沙海秘宝猎人',
        description: '探索狮窟内殿与绿洲码头，开启全地图全部 4 座镀金秘宝铜箱。',
        targetX: nextChest ? nextChest.x : 83,
        targetZ: nextChest ? nextChest.z : -16,
        current: openedCount,
        target: chestEntities.length,
        completed: openedCount >= chestEntities.length,
        rewardText: '+160 金币 · +140 EXP'
      },
      {
        id: 's6_bandits',
        category: 'side',
        title: '【战斗支线】清剿绿洲沙盗',
        description: '前往东方绿洲商道，用弯刀、格斗或秘法击败 3 名沙盗掠夺者，守护商旅平安。',
        targetX: 40,
        targetZ: 8,
        current: Math.min(3, banditsDefeated),
        target: 3,
        completed: banditsDefeated >= 3,
        rewardText: '+90 金币 · +85 EXP'
      },
      {
        id: 's7_sentinels',
        category: 'side',
        title: '【战斗支线】击破黑曜石守卫',
        description: '击败奇迹狮窟外域巡逻的 2 名黑曜石守卫，扫清通往东方秘境的威胁。',
        targetX: 48,
        targetZ: -16,
        current: Math.min(2, sentinelsDefeated),
        target: 2,
        completed: sentinelsDefeated >= 2,
        rewardText: '+110 金币 · +95 EXP'
      },
      {
        id: 's8_shadow_boss',
        category: 'side',
        title: '【精英挑战】正面击败魔导师暗影',
        description: '在白玉王宫庭院施展三大流派武艺正面击倒魔法师暗影分身！',
        targetX: 0,
        targetZ: -61,
        current: shadowBossDefeated ? 1 : 0,
        target: 1,
        completed: shadowBossDefeated,
        rewardText: '+180 金币 · 传奇勇者'
      }
    ];
  }

  function refreshAutoTrackedMainQuest(): void {
    const quests = buildQuests();
    const cur = quests.find((q) => q.id === trackedQuestId);
    const palaceDone = magicianAsleep || storyStage >= 5;

    // Never overwrite manual active side-quest tracking every frame.
    if (cur && cur.category === 'side' && !cur.completed) {
      return;
    }

    const dawnQuest = quests.find((q) => q.id === 'm7_dawn');
    if (palaceDone && dawnQuest && !dawnQuest.completed) {
      if (!cur || cur.completed || cur.category === 'main') {
        trackedQuestId = 'm7_dawn';
      }
      return;
    }

    if (!cur || cur.completed) {
      const nextMain = quests.find((q) => q.category === 'main' && !q.completed);
      const nextSide = quests.find((q) => !q.completed);
      trackedQuestId = nextMain?.id ?? nextSide?.id ?? 'm7_dawn';
    }
  }

  function saveNow(quiet = true): void {
    refreshAutoTrackedMainQuest();
    const quests = buildQuests();
    writeSaveData({
      version: 1,
      savedAt: Date.now(),
      playerPos: { x: aladdin.position.x, y: aladdin.position.y, z: aladdin.position.z },
      playerYaw: aladdin.rotation.y,
      worldHour: skyAtmo.getWorldHour(),
      storyStage,
      trackedQuestId,
      completedQuests: quests.filter((q) => q.completed).map((q) => q.id),
      shardsCollected: shards.map((s, i) => (s.collected ? i : -1)).filter((i) => i >= 0),
      ringsCleared: skyRings.map((r, i) => (r.cleared ? i : -1)).filter((i) => i >= 0),
      chestsOpened: chestEntities.map((c, i) => (c.opened ? i : -1)).filter((i) => i >= 0),
      gold,
      exp,
      hasRing,
      hasLamp,
      hasHerb,
      hasCape,
      hasCarpet,
      flying,
      magicianAsleep,
      genieActivated,
      fountainWished,
      ferrymanTalked,
      saffronFound,
      spiceDelivered,
      weaverTalked,
      astronomerTalked,
      caveWindDone,
      caveLightDone,
      caveRewardClaimed,
      pendingCavePostcardRoute,
      caveChallengeActive,
      caveActiveWish,
      caveNeedWish,
      caveRingsCleared: caveRings.map((r, i) => (r.cleared ? i : -1)).filter((i) => i >= 0),
      mirror1Step,
      mirror2Step,
      muralDiscovered,
      cameraYaw: ctx.input.yaw,
      cameraPitch: ctx.input.pitch,
      finaleChoice,
      combatMode: combat?.mode ?? 'scimitar',
      banditsDefeated,
      sentinelsDefeated,
      shadowBossDefeated
    });
    if (!quiet) {
      ctx.audio.playChime(2);
      ctx.ui.showSubtitle('✦ 冒险进度已保存至本地存档！', 2200);
    }
  }

  function restoreFromSave(): void {
    const saved = loadSaveData();
    if (!saved) return;
    storyStage = saved.storyStage ?? 0;
    trackedQuestId = saved.trackedQuestId ?? 'm1_uncle';
    gold = saved.gold ?? 0;
    exp = saved.exp ?? 0;
    hasRing = Boolean(saved.hasRing);
    hasLamp = Boolean(saved.hasLamp);
    hasHerb = Boolean(saved.hasHerb);
    hasCape = Boolean(saved.hasCape);
    hasCarpet = Boolean(saved.hasCarpet);
    flying = Boolean(saved.flying);
    magicianAsleep = Boolean(saved.magicianAsleep);
    genieActivated = Boolean(saved.genieActivated);
    wishDoneCape = hasCape;
    wishDoneCarpet = hasCarpet;
    fountainWished = Boolean(saved.fountainWished);
    ferrymanTalked = Boolean(saved.ferrymanTalked);
    saffronFound = Boolean(saved.saffronFound);
    spiceDelivered = Boolean(saved.spiceDelivered);
    weaverTalked = Boolean(saved.weaverTalked);
    astronomerTalked = Boolean(saved.astronomerTalked);
    caveWindDone = Boolean(saved.caveWindDone);
    caveLightDone = Boolean(saved.caveLightDone);
    caveRewardClaimed = Boolean(saved.caveRewardClaimed);
    pendingCavePostcardRoute = saved.pendingCavePostcardRoute ?? null;
    finaleChoice = saved.finaleChoice ?? null;
    banditsDefeated = saved.banditsDefeated ?? 0;
    sentinelsDefeated = saved.sentinelsDefeated ?? 0;
    shadowBossDefeated = Boolean(saved.shadowBossDefeated);
    combat?.setFirstBanditDone(banditsDefeated > 0);
    if (combat && saved.combatMode) {
      combat.mode = saved.combatMode;
      combat.syncHandGearVisibility();
    }

    if (typeof saved.worldHour === 'number') skyAtmo.setWorldHour(saved.worldHour);
    if (saved.playerPos) {
      aladdin.position.set(saved.playerPos.x, saved.playerPos.y, saved.playerPos.z);
      aladdin.rotation.y = saved.playerYaw ?? Math.PI;
      carpetCruiseY = Math.max(saved.playerPos.y, 4);
      if (typeof saved.cameraYaw === 'number') {
        ctx.input.resetCamera(saved.cameraYaw, saved.cameraPitch ?? 0.26);
        snapCameraToInput();
      } else {
        alignBehindPlayerCamera();
      }
    }

    const inCaveZone = Boolean(
      saved.playerPos && saved.playerPos.x > 65 && Math.abs(saved.playerPos.z + 16) < 16
    );
    let openCaveWishAfterLoad = false;

    if (typeof saved.caveChallengeActive === 'boolean') {
      caveChallengeActive = saved.caveChallengeActive;
      caveActiveWish = saved.caveActiveWish ?? null;
      caveNeedWish = Boolean(saved.caveNeedWish);
      mirror1Step = saved.mirror1Step ?? 0;
      mirror2Step = saved.mirror2Step ?? 0;
      muralDiscovered = Boolean(saved.muralDiscovered);
      for (const idx of saved.caveRingsCleared ?? []) {
        if (caveRings[idx]) caveRings[idx].cleared = true;
      }
      if (caveRings[1].cleared) {
        windSafePos.set(71.5, 10.2, -19.5);
        windSafeYaw = Math.atan2(66.2 - 71.5, -16 - -19.5);
      } else if (caveRings[0].cleared) {
        windSafePos.set(76.0, 7.2, -10.5);
        windSafeYaw = Math.atan2(71.5 - 76.0, -19.5 - -10.5);
      } else {
        windSafePos.set(81.5, 4.6, -15.5);
        windSafeYaw = Math.atan2(76.0 - 81.5, -10.5 - -15.5);
      }
      if (caveChallengeActive) {
        genieActivated = true;
        genie.visible = true;
        genie.position.set(87.5, 3.8, -16);
        genie.rotation.y = -Math.PI * 0.5;
        if (caveActiveWish === 'wind') {
          flying = true;
          carpetCruiseY = Math.max(saved.playerPos?.y ?? 4.6, 4.6);
          if (aladdin.position.y < 3.0) {
            aladdin.position.y = carpetCruiseY;
          }
          ctx.audio.startAmbient('flight');
        } else if (caveActiveWish === 'light') {
          flying = false;
          ctx.audio.startAmbient('mystic');
        } else {
          openCaveWishAfterLoad = true;
        }
      }
    } else if (inCaveZone && hasLamp && (!hasCarpet || (!caveWindDone && !caveLightDone))) {
      // Legacy save inside cave after grabbing lamp: recover cleanly to lamp wish checkpoint
      caveChallengeActive = true;
      caveActiveWish = null;
      caveNeedWish = true;
      genieActivated = true;
      genie.visible = true;
      genie.position.set(87.5, 3.8, -16);
      genie.rotation.y = -Math.PI * 0.5;
      mirror1Step = 0;
      mirror2Step = 0;
      muralDiscovered = false;
      for (const r of caveRings) r.cleared = false;
      aladdin.position.set(81.5, getWorldGroundY(81.5, -15) + 0.12, -15);
      aladdin.rotation.y = Math.PI * 0.5;
      alignBehindPlayerCamera();
      openCaveWishAfterLoad = true;
      window.setTimeout(() => {
        ctx.ui.showSubtitle('✦ 已从旧存档恢复至神灯前，可立即重新选择借风或借光路线！', 3800);
      }, 280);
    }

    if (genieActivated) genie.visible = true;
    if (hasLamp) {
      lampCaveModel.visible = false;
      lampShrineModel.visible = true;
    } else if (caveChallengeActive) {
      lampCaveModel.visible = false;
    }
    if (storyStage >= 3) {
      magician.position.set(0, 2.8, -61);
      magician.rotation.y = 0;
    }
    for (const idx of saved.shardsCollected ?? []) {
      if (shards[idx] && !shards[idx].collected) {
        shards[idx].collected = true;
        shards[idx].mesh.visible = false;
        shardsCollected += 1;
      }
    }
    for (const idx of saved.ringsCleared ?? []) {
      if (skyRings[idx] && !skyRings[idx].cleared) {
        skyRings[idx].cleared = true;
        (skyRings[idx].mesh.material as THREE.MeshStandardMaterial).color.setHex(0xffd75e);
        (skyRings[idx].mesh.material as THREE.MeshStandardMaterial).emissive.setHex(0xffa42b);
        ringsCleared += 1;
      }
    }
    for (const idx of saved.chestsOpened ?? []) {
      if (chestEntities[idx]) {
        chestEntities[idx].opened = true;
        chestEntities[idx].beacon.visible = false;
      }
    }
    refreshAutoTrackedMainQuest();
    syncPlayerEquipment();
    const isContinueSavedEntry = !ctx.state.entryMode || ctx.state.entryMode === 'saved';
    if (pendingCavePostcardRoute && !caveChallengeActive) {
      const pendingRoute = pendingCavePostcardRoute;
      if (isContinueSavedEntry) {
        ctx.input.setWorldInputLocked(true);
        window.setTimeout(() => {
          if (pendingCavePostcardRoute === pendingRoute) {
            openCavePostcardModalForRoute(pendingRoute);
          }
        }, 180);
      } else {
        // Explicit title-screen landmark / cave-trial / chapter entry clears stale pending postcard without wiping route records
        pendingCavePostcardRoute = null;
        window.setTimeout(() => saveNow(true), 0);
      }
    } else if (openCaveWishAfterLoad && isContinueSavedEntry) {
      ctx.input.setWorldInputLocked(true);
      window.setTimeout(() => showCaveWishModal(), 250);
    }
  }

  interface CaveStepObjective {
    title: string;
    description: string;
    x: number;
    y: number;
    z: number;
    aerial: boolean;
    color: number;
  }

  function getActiveCaveStepObjective(): CaveStepObjective | null {
    const insideCave = aladdin.position.x > 64 && Math.abs(aladdin.position.z + 16) < 16;
    if (!caveChallengeActive) {
      if (insideCave && !hasLamp) {
        return {
          title: '奇迹狮窟 · 取回旧油灯',
          description: '沿青金石光环走向中央山巅底座，拾取并擦拭旧油灯。',
          x: 83,
          y: 2.5,
          z: -16,
          aerial: false,
          color: 0x6ef6ff
        };
      }
      return null;
    }
    if (rubModeActive) {
      return {
        title: '奇迹狮窟 · 擦拭旧油灯',
        description: '在屏幕上方左右来回擦拭神灯，唤醒星夜灯神。',
        x: 83,
        y: 2.5,
        z: -16,
        aerial: false,
        color: 0xffd764
      };
    }
    if (caveActiveWish === null) {
      return {
        title: '奇迹狮窟 · 向灯神许愿选路',
        description: '面向星夜灯神选择「借我一阵风」或「照亮藏起来的路」。',
        x: 87.5,
        y: 2.8,
        z: -16,
        aerial: false,
        color: 0xffd764
      };
    }
    if (caveActiveWish === 'light') {
      if (mirror1Step % 8 !== 2) {
        return {
          title: '借光之路 (1/4) · 校准第一面铜镜',
          description: '前往南侧青金石台柱，转动古镜 #1 让金色光束直指东北古镜 #2。',
          x: 78.0,
          y: 1.8,
          z: -9.8,
          aerial: false,
          color: 0x6ef6ff
        };
      }
      if (mirror2Step % 8 !== 2) {
        return {
          title: '借光之路 (2/4) · 校准第二面铜镜',
          description: '顺光束前往东北侧，转动古镜 #2 点亮月牙符文石壁与密室阶梯。',
          x: 89.0,
          y: 1.8,
          z: -20.2,
          aerial: false,
          color: 0xffe47a
        };
      }
      if (!muralDiscovered) {
        return {
          title: '借光之路 (3/4) · 探访密室壁画',
          description: '走上发光星阶前往北侧壁画前，揭开十年前自由灯神的秘密。',
          x: 85.5,
          y: 2.4,
          z: -26.5,
          aerial: false,
          color: 0xffcf74
        };
      }
      return {
        title: '借光之路 (4/4) · 穿过西侧金色暗门',
        description: '沿壁画左前方发光地砖向西，穿过金色月牙暗门离开狮窟。',
        x: 72,
        y: 2.0,
        z: -28.5,
        aerial: false,
        color: 0x4bffc4
      };
    }
    if (!caveRings[0].cleared) {
      return {
        title: '借风之路 (1/3) · 穿过第 1/2 道气流光环',
        description: '按住「跳跃/上升」乘飞毯爬升，飞过西南空中第一道青蓝光环。',
        x: caveRings[0].pos.x,
        y: caveRings[0].pos.y,
        z: caveRings[0].pos.z,
        aerial: true,
        color: 0x52f2ff
      };
    }
    if (!caveRings[1].cleared) {
      return {
        title: '借风之路 (2/3) · 穿过第 2/2 道气流光环',
        description: '继续飞向西北高空，穿过第二道上升气流光环解锁狮首高窗。',
        x: caveRings[1].pos.x,
        y: caveRings[1].pos.y,
        z: caveRings[1].pos.z,
        aerial: true,
        color: 0x5effb8
      };
    }
    return {
      title: '借风之路 (3/3) · 飞跃狮首眼眶高窗',
      description: '两环已齐！正对正西方发光狮首眼眶高窗直接穿出洞窟！',
      x: 66.2,
      y: 11.4,
      z: -16,
      aerial: true,
      color: 0x5affb0
    };
  }

  function updateUI(elapsed: number): void {
    refreshAutoTrackedMainQuest();
    const quests = buildQuests();
    const activeQ = quests.find((q) => q.id === trackedQuestId) ?? quests[0];
    const caveStep = getActiveCaveStepObjective();

    const ox = caveStep ? caveStep.x : activeQ.targetX;
    const oz = caveStep ? caveStep.z : activeQ.targetZ;
    const oy = caveStep ? caveStep.y : getWorldGroundY(ox, oz);
    const distM = Math.round(Math.hypot(ox - aladdin.position.x, oz - aladdin.position.z));

    const beaconVisible = caveStep ? true : !activeQ.completed;
    const beaconColor = caveStep ? caveStep.color : 0xffd564;
    questBeacon.visible = beaconVisible && !(caveStep?.aerial);
    questPillar.visible = beaconVisible;
    questDiamond.visible = beaconVisible;
    (questBeacon.material as THREE.MeshBasicMaterial).color.setHex(beaconColor);
    (questPillar.material as THREE.MeshBasicMaterial).color.setHex(beaconColor);
    (questDiamond.material as THREE.MeshStandardMaterial).color.setHex(beaconColor);
    (questDiamond.material as THREE.MeshStandardMaterial).emissive.setHex(beaconColor);

    const groundAtTarget = getWorldGroundY(ox, oz);
    questBeacon.position.set(ox, groundAtTarget + 0.14, oz);
    const pulse = 1 + Math.sin(elapsed * 3.5) * 0.14;
    questBeacon.scale.setScalar(pulse);
    if (caveStep?.aerial) {
      questPillar.visible = false;
      questDiamond.position.set(ox, oy + 2.8 + Math.sin(elapsed * 3.2) * 0.28, oz);
    } else {
      questPillar.position.set(ox, groundAtTarget + 0.05, oz);
      questDiamond.position.set(ox, Math.max(groundAtTarget + 3.0, oy + 1.9) + Math.sin(elapsed * 3.2) * 0.26, oz);
    }
    questDiamond.rotation.y = elapsed * 2.2;

    const combatGuide = !caveStep ? combat?.getBanditHudGuidance() : null;
    if (caveStep) {
      ctx.ui.setQuest(`✦ ${caveStep.title}`, caveStep.description, `目标距离 ${distM}m`);
    } else if (combatGuide) {
      ctx.ui.setQuest(combatGuide.title, combatGuide.description, combatGuide.badge);
    } else {
      const tagPrefix = activeQ.category === 'main' ? '✦ 主线追踪' : '✧ 支线指引';
      ctx.ui.setQuest(`${tagPrefix} · ${activeQ.title}`, activeQ.description, `目标距离 ${distM}m`);
    }

    ctx.ui.updateHudState(
      {
        shards: shardsCollected,
        maxShards: shards.length,
        ringsCleared,
        maxRings: skyRings.length,
        gold,
        level: 1 + Math.floor(exp / 100),
        hp: Math.round(combat?.playerHp ?? 100),
        maxHp: combat?.playerMaxHp ?? 100,
        combatMode: combat?.mode ?? 'scimitar',
        activeBoss: combat?.getClosestActiveBoss() ?? null,
        hasRing,
        hasLamp,
        hasHerb,
        hasCape,
        hasCarpet,
        flying,
        sprinting: body.speed > 6.8 && !flying,
        stamina: body.stamina,
        mood: skyAtmo.getMood(),
        timeLabel: skyAtmo.getTimeLabel(),
        clockPhase: skyAtmo.getClockPhase()
      },
      {
        playerX: aladdin.position.x,
        playerZ: aladdin.position.z,
        playerYaw: aladdin.rotation.y,
        cameraYaw: ctx.input.yaw,
        objectiveX: ox,
        objectiveZ: oz,
        shards: shards.map((s) => ({ x: s.x, z: s.z, collected: s.collected })),
        pins: WORLD_PINS
      }
    );
  }

  function openCavePostcardModalForRoute(route: 'wind' | 'light'): void {
    body.vx = body.vy = body.vz = 0;
    body.speed = 0;
    ctx.input.setWorldInputLocked(true);
    ctx.ui.showCavePostcardModal({
      justCompleted: route,
      windDone: caveWindDone,
      lightDone: caveLightDone,
      onRetryWish: () => {
        pendingCavePostcardRoute = null;
        startCaveReplayCheckpoint();
      },
      onContinueTerrace: () => {
        pendingCavePostcardRoute = null;
        jumpToLandmark('terrace');
        saveNow(true);
      },
      onExportPostcard: () => {
        const link = document.createElement('a');
        link.download = `aladdin-cave-${route}-postcard-${Date.now()}.png`;
        link.href = ctx.ui.captureScreenshot
          ? ctx.ui.captureScreenshot()
          : document.querySelector<HTMLCanvasElement>('#game-canvas')!.toDataURL('image/png');
        link.click();
      }
    });
  }

  function showCaveWishModal(): void {
    body.vx = body.vy = body.vz = 0;
    body.speed = 0;
    ctx.input.setWorldInputLocked(true);
    const options: WishCardOption[] = [
      {
        id: 'wind',
        title: '✦ “借我一阵风。”',
        description: caveWindDone
          ? '飞毯展开借上升气流穿过双环与旧风铃，从狮首眼眶高窗飞出夜市！（可重玩）'
          : '展开飞毯借助上升气流爬升，依次穿过两道高空光环，寻路飞出狮首高窗。',
        done: caveWindDone,
        recommended: caveLightDone && !caveWindDone,
        statusTag: caveWindDone ? '✔ 已通关 · 可重玩' : caveLightDone ? '✦ 未探索 · 推荐尝试' : '✧ 未探索'
      },
      {
        id: 'light',
        title: '✦ “照亮藏起来的路。”',
        description: caveLightDone
          ? '灯光映出青铜古镜月牙符文，转镜点亮秘密石阶与壁画，从暗门走出洞窟！（可重玩）'
          : '循灯光靠近青铜古镜并转动校准方向，点亮符文石阶即可找到隐藏侧门。',
        done: caveLightDone,
        recommended: caveWindDone && !caveLightDone,
        statusTag: caveLightDone ? '✔ 已通关 · 可重玩' : caveWindDone ? '✦ 未探索 · 推荐尝试' : '✧ 未探索'
      }
    ];
    ctx.ui.showWishModal(
      options,
      (id) => {
        ctx.ui.hideWishModal();
        pendingCavePostcardRoute = null;
        caveChallengeActive = true;
        caveNeedWish = false;
      if (id === 'wind') {
        caveActiveWish = 'wind';
        flying = true;
        aladdin.position.set(81.5, 4.6, -15.5);
        carpetCruiseY = 4.6;
        windSafePos.set(81.5, 4.6, -15.5);
        windSafeYaw = Math.atan2(76.0 - 81.5, -10.5 - -15.5);
        for (const r of caveRings) {
          r.cleared = false;
        }
        aladdin.rotation.y = Math.atan2(caveRings[0].pos.x - aladdin.position.x, caveRings[0].pos.z - aladdin.position.z);
        alignBehindPlayerCamera(0.24);
        ctx.audio.playSummon();
        ctx.audio.playVoice('aladdin_wish_wind');
        ctx.audio.startAmbient('flight');
        ctx.ui.showSubtitle('✦ 飞毯腾空！依次穿过 2 道光环后，即可从高处狮首眼眶飞出！', 4000);
      } else {
        caveActiveWish = 'light';
        flying = false;
        mirror1Step = 0;
        mirror2Step = 0;
        muralDiscovered = false;
        aladdin.rotation.y = Math.atan2(78.0 - aladdin.position.x, -9.8 - aladdin.position.z);
        alignBehindPlayerCamera(0.26);
        ctx.audio.playSummon();
        ctx.audio.playVoice('aladdin_wish_light');
        ctx.audio.startAmbient('mystic');
        ctx.ui.showSubtitle('✦ 灯光指向南侧底座古镜 #1！校准两面青铜镜，把光束引向东北月牙石壁！', 4200);
      }
      syncPlayerEquipment();
      updateUI(0);
      saveNow(true);
    },
    true
    );
  }

  function completeCaveEscape(route: 'wind' | 'light'): void {
    caveChallengeActive = false;
    caveActiveWish = null;
    caveNeedWish = false;
    if (route === 'wind') {
      caveWindDone = true;
    } else {
      caveLightDone = true;
    }
    hasLamp = true;
    hasCarpet = true;
    hasCape = true;
    ctx.state.hasRoyalOutfit = true;
    storyStage = Math.max(storyStage, 3);
    if (!magicianAsleep && storyStage < 5) {
      magician.position.set(0, 2.8, -61);
      magician.rotation.y = 0;
    }
    genie.position.set(-49, 3.8, -15);
    genie.rotation.y = Math.PI * 0.3;
    lampShrineModel.visible = true;

    if (!caveRewardClaimed) {
      caveRewardClaimed = true;
      grantReward(100, 90);
    }

    if (route === 'wind') {
      flying = true;
      aladdin.position.set(55, 11.8, -16);
      aladdin.rotation.y = -Math.PI / 2;
      carpetCruiseY = 11.8;
      ctx.audio.playWindChime();
      window.setTimeout(() => ctx.audio.playVoice('genie_wind_chime'), 600);
      ctx.ui.showSubtitle('✦ 飞跃狮首眼眶！旧风铃响起，阿格拉巴的璀璨夜市尽收眼底！', 4200);
    } else {
      flying = false;
      aladdin.position.set(62.5, getWorldGroundY(62.5, -30.5) + 0.15, -30.5);
      aladdin.rotation.y = -Math.PI * 0.75;
      ctx.audio.playVoice('aladdin_escape_light');
      ctx.ui.showSubtitle('✦ 穿过月牙密道！壁画中灯神的秘密已记入旅途手札，自由飞毯也已解封！', 4200);
    }

    alignBehindPlayerCamera();
    syncPlayerEquipment();
    pendingCavePostcardRoute = route;
    updateUI(0);
    saveNow(true);
    openCavePostcardModalForRoute(route);
  }

  function startCaveReplayCheckpoint(): void {
    pendingCavePostcardRoute = null;
    sittingOnBench = false;
    flying = false;
    hasRing = true;
    hasLamp = true;
    lampCaveModel.visible = false;
    genieActivated = true;
    genie.visible = true;
    genie.position.set(87.5, 3.8, -16);
    genie.rotation.y = -Math.PI * 0.5;
    caveChallengeActive = true;
    caveActiveWish = null;
    caveNeedWish = true;
    mirror1Step = 0;
    mirror2Step = 0;
    lightDoorOpen = false;
    muralDiscovered = false;
    windChimePlayed = false;
    windSafePos.set(81.5, 4.6, -15.5);
    windSafeYaw = Math.atan2(76.0 - 81.5, -10.5 - -15.5);
    for (const r of caveRings) r.cleared = false;
    aladdin.position.set(81.5, getWorldGroundY(81.5, -15) + 0.12, -15);
    aladdin.rotation.y = Math.PI / 2;
    body.vx = body.vy = body.vz = 0;
    alignBehindPlayerCamera();
    syncPlayerEquipment();
    updateUI(0);
    saveNow(true);
    showCaveWishModal();
  }

  function enterCaveTrial(): void {
    pendingCavePostcardRoute = null;
    sittingOnBench = false;
    flying = false;
    hasRing = true;
    storyStage = Math.max(storyStage, 1);
    skyAtmo.setMood('dusk');
    ctx.audio.startAmbient('mystic');
    if (hasLamp) {
      startCaveReplayCheckpoint();
      return;
    }
    caveChallengeActive = false;
    caveActiveWish = null;
    caveNeedWish = false;
    trackedQuestId = 'm3_lamp';
    aladdin.position.set(74.5, getWorldGroundY(74.5, -16) + 0.15, -16);
    aladdin.rotation.y = Math.PI * 0.5;
    body.vx = body.vy = body.vz = 0;
    alignBehindPlayerCamera(0.24);
    syncPlayerEquipment();
    updateUI(0);
    ctx.ui.showSubtitle('✦ 进入奇迹狮窟秘宝内殿！登上山巅青金石底座取回旧油灯吧！', 3400);
  }

  function showGenieWishDialog(): void {
    const options: WishCardOption[] = [
      {
        id: 'cape',
        title: '✦ 赐予皇家星夜真丝披风',
        description: '换上随风翻涌的深蓝金绣真丝长披风',
        done: wishDoneCape
      },
      {
        id: 'carpet',
        title: '✦ 唤醒自由翱翔波斯飞毯',
        description: '随时在全地图召唤魔毯腾空飞行，穿越云霄光环',
        done: wishDoneCarpet
      },
      {
        id: 'cave_replay',
        title: '✦ 回溯奇迹狮窟重温双路许愿',
        description: '直接回到狮窟灯前，体验“借风”与“借光”未走过的另一条出口！',
        done: caveWindDone && caveLightDone
      }
    ];
    ctx.ui.showWishModal(options, (id) => {
      ctx.ui.hideWishModal();
      if (id === 'cave_replay') {
        startCaveReplayCheckpoint();
        return;
      }
      if (id === 'cape') {
        wishDoneCape = true;
        hasCape = true;
        ctx.state.hasRoyalOutfit = true;
        ctx.audio.playSummon();
        ctx.audio.playVoice('genie_wish_cape', '披风已系于双肩！微风掠过时它会随你的身姿起舞！');
        ctx.ui.showSubtitle('“披风已系于双肩！微风掠过时它会随你的身姿起舞。”', 3500);
      } else {
        wishDoneCarpet = true;
        hasCarpet = true;
        hasCape = true;
        ctx.state.hasRoyalOutfit = true;
        flying = true;
        carpetCruiseY = Math.max(aladdin.position.y + 2.2, 6);
        ctx.audio.playSummon();
        ctx.audio.playVoice('genie_wish_carpet', '波斯飞毯已认你为主人！点击右下角飞毯图标可随时起降！');
        ctx.ui.showSubtitle('“波斯飞毯已认你为主人！点击右下角飞毯图标可随时起降。”', 3600);
      }
      syncPlayerEquipment();
      storyStage = Math.max(storyStage, 3);
      magician.position.set(0, 2.8, -61);
      magician.rotation.y = 0;
    });
  }

  // Interactive Hotspots (used BOTH by Action button and direct 3D screen tap raycasting!)
  const interactTargets: InteractTarget[] = [
    {
      id: 'npc_magician_bazaar',
      label: '与神秘“叔叔”交谈',
      pos: new THREE.Vector3(20, 0, -5),
      radius: 4.5,
      mesh: magician,
      enabled: () => storyStage === 0,
      onTrigger: () => {
        interactAnimTimer = 0.7;
        hasRing = true;
        storyStage = 1;
        grantReward(30, 40);
        saveNow();
        ctx.audio.playChime(2);
        ctx.audio.playVoice('magician_bazaar');
        ctx.ui.showSubtitle('神秘“叔叔”：“收下这枚守护魔戒，去东方沙漠的巨狮洞窟替我取回旧油灯！”', 4500);
      }
    },
    {
      id: 'npc_bard',
      label: '与吟游诗人阿米尔交谈',
      pos: bardNpc.position.clone(),
      radius: 4.0,
      mesh: bardNpc,
      enabled: () => true,
      onTrigger: () => {
        interactAnimTimer = 0.6;
        ctx.audio.playChime(1.8);
        const msg = fountainWished
          ? '阿米尔：“喷泉的星愿已传遍阿格拉巴的夜风，谢谢你！”'
          : '阿米尔：“听说向中央土耳其蓝喷泉许愿，天上的飞鸟与商旅都会得到祝福，快去试试吧！”';
        ctx.audio.playVoice(fountainWished ? 'npc_bard_done' : 'npc_bard', msg);
        ctx.ui.showSubtitle(msg, 3600);
      }
    },
    {
      id: 'npc_merchant',
      get label() {
        return saffronFound && !spiceDelivered ? '归还【番红花香料匣】' : '与香料商贾法尔交谈';
      },
      pos: merchantNpc.position.clone(),
      radius: 4.0,
      mesh: merchantNpc,
      enabled: () => true,
      onTrigger: () => {
        interactAnimTimer = 0.65;
        if (saffronFound && !spiceDelivered) {
          spiceDelivered = true;
          grantReward(90, 70);
          saveNow();
          ctx.audio.playSummon();
          const msg = '香料商：“太感谢了！这匣珍贵番红花差点随沙暴流走！（+90金币 / +70 EXP）”';
          ctx.audio.playVoice('npc_merchant_thanks', msg);
          ctx.ui.showSubtitle(msg, 3800);
        } else {
          ctx.audio.playChime(1.6);
          const msg = spiceDelivered
            ? '香料商：“西摊的【星夜安眠草】随时为你备好，祝你顺利取回神灯！”'
            : '香料商：“我那盒番红花被装进铜箱落在东南绿洲码头北岸了（x=41, z=6.5），帮我找回重重有赏！”';
          ctx.audio.playVoice(spiceDelivered ? 'npc_merchant_done' : 'npc_merchant', msg);
          ctx.ui.showSubtitle(msg, 3800);
        }
      }
    },
    {
      id: 'npc_weaver',
      label: '与织毯大师哈桑交谈',
      pos: weaverNpc.position.clone(),
      radius: 4.0,
      mesh: weaverNpc,
      enabled: () => true,
      onTrigger: () => {
        interactAnimTimer = 0.6;
        weaverTalked = true;
        ctx.audio.playChime(2.1);
        const msg = hasCarpet
          ? `哈桑：“你驾驭魔毯穿过 ${ringsCleared}/6 道云霄光环的英姿真令人赞叹！”`
          : '哈桑：“传说奇迹狮窟里的神灯守护着千年飞毯，只有勇敢向灯神许愿的人才能驾驭它。”';
        ctx.audio.playVoice(hasCarpet ? 'npc_weaver_carpet' : 'npc_weaver', msg);
        ctx.ui.showSubtitle(msg, 3600);
      }
    },
    {
      id: 'npc_ferryman',
      label: '向绿洲摆渡老人问路',
      pos: ferrymanNpc.position.clone(),
      radius: 4.5,
      mesh: ferrymanNpc,
      enabled: () => true,
      onTrigger: () => {
        interactAnimTimer = 0.65;
        if (!ferrymanTalked) {
          ferrymanTalked = true;
          grantReward(25, 30);
          saveNow();
        }
        ctx.audio.playChime(1.9);
        const msg = '摆渡老人：“往东北走就是巨狮石门，石门落下时别慌，洞里藏着风和光两条生路！”';
        ctx.audio.playVoice('npc_ferryman', msg);
        ctx.ui.showSubtitle(msg, 4200);
      }
    },
    {
      id: 'npc_astronomer',
      label: '与天文学家莱拉观星',
      pos: astronomerNpc.position.clone(),
      radius: 4.5,
      mesh: astronomerNpc,
      enabled: () => true,
      onTrigger: () => {
        interactAnimTimer = 0.6;
        astronomerTalked = true;
        ctx.audio.playChime(2.4);
        const msg = `天文学家莱拉：“此刻天色正值【${skyAtmo.getTimeLabel()}】，日夜星辰都在阿格拉巴上空流转。”`;
        ctx.audio.playVoice(skyAtmo.getClockPhase() === 'night' ? 'npc_astronomer_night' : 'npc_astronomer', msg);
        ctx.ui.showSubtitle(msg, 3800);
      }
    },
    ...[guard1, guard2].map((g, gi) => ({
      id: `npc_guard_${gi + 1}`,
      label: `与王宫卫士${gi === 0 ? '塔里克' : '卡里姆'}交谈`,
      get pos() {
        return g.position;
      },
      radius: 3.6,
      mesh: g,
      enabled: () => true,
      onTrigger: () => {
        interactAnimTimer = 0.5;
        ctx.audio.playChime(1.4);
        const msg =
          gi === 0
            ? '王宫卫士：“王宫戒备森严，只有真正的勇者才配踏上白玉阶梯！”'
            : '王宫卫士：“听闻绿洲商道近来有沙盗出没，出门多加小心！”';
        ctx.audio.playVoice(gi === 0 ? 'npc_guard_1' : 'npc_guard_2', msg);
        ctx.ui.showSubtitle(msg, 3400);
      }
    })),
    ...citizenClones.map((c, ci) => ({
      id: `npc_citizen_${ci + 1}`,
      label: '与城邦居民闲聊',
      get pos() {
        return c.position;
      },
      radius: 3.4,
      mesh: c,
      enabled: () => true,
      onTrigger: () => {
        interactAnimTimer = 0.5;
        ctx.audio.playChime(1.7);
        const lines: Array<[string, string]> = [
          ['npc_citizen_1', '阿格拉巴居民：“阿格拉巴的傍晚最迷人了，集市的香料飘香十里！”'],
          ['npc_citizen_2', '阿格拉巴居民：“广场喷泉的水花清凉极了，许个愿或许真会灵验呢。”'],
          ['npc_citizen_3', '阿格拉巴居民：“城外绿洲藏着闪烁的星辉碎片，骑飞毯时别忘了抬头看看！”']
        ];
        const [vid, msg] = lines[ci % lines.length];
        ctx.audio.playVoice(vid, msg);
        ctx.ui.showSubtitle(msg, 3400);
      }
    })),
    ...chestSpots.map(([cx, cz], idx) => ({
      id: `prop_chest_${idx}`,
      label: idx === 3 ? '开启绿洲码头宝箱' : `开启秘宝铜箱 #${idx + 1}`,
      pos: new THREE.Vector3(cx, getWorldGroundY(cx, cz) + 0.6, cz),
      radius: 3.6,
      mesh: chestEntities[idx]?.beacon ?? plazaDisc,
      enabled: () => Boolean(chestEntities[idx] && !chestEntities[idx].opened),
      onTrigger: () => {
        interactAnimTimer = 0.7;
        const c = chestEntities[idx];
        if (!c || c.opened) return;
        c.opened = true;
        c.beacon.visible = false;
        grantReward(40, 35);
        skyAtmo.spawnDust(c.x, c.y + 1.0, c.z, 16, true);
        ctx.audio.playSummon();
        if (idx === 3) {
          saffronFound = true;
          const msg = '开启绿洲宝箱，获得 +40 金币并找回了香料商遗落的【番红花香料匣】！';
          ctx.audio.playVoice('aladdin_chest', msg);
          ctx.ui.showSubtitle(msg, 4000);
        } else {
          const msg = '打开秘宝铜箱！获得 +40 金币、+35 EXP！';
          ctx.audio.playVoice('aladdin_chest', msg);
          ctx.ui.showSubtitle(msg, 2800);
        }
        saveNow();
      }
    })),
    {
      id: 'prop_fountain',
      get label() {
        return fountainWished ? '欣赏集市喷泉' : '向集市喷泉许愿';
      },
      pos: new THREE.Vector3(0, 0.5, 0),
      radius: 5.5,
      mesh: fountainModel,
      enabled: () => true,
      onTrigger: () => {
        interactAnimTimer = 0.65;
        ctx.audio.playChime(3);
        combat.healFull();
        skyAtmo.spawnDust(0, 2.4, 0, 14, true);
        if (!fountainWished) {
          fountainWished = true;
          grantReward(45, 40);
          saveNow();
          const msg = '✦ 喷泉星愿达成！水光映出星河，生命已恢复满格，获得 +45 金币、+40 EXP！';
          ctx.audio.playVoice('aladdin_fountain', msg);
          ctx.ui.showSubtitle(msg, 3400);
        } else {
          const msg = '喷泉水光荡漾，清凉的水汽映出整座城邦的星河倒影（生命已恢复满格）。';
          ctx.audio.playVoice('aladdin_fountain', msg);
          ctx.ui.showSubtitle(msg, 2600);
        }
      }
    },
    {
      id: 'prop_herb_stall',
      label: '采集【星夜安眠草】',
      pos: new THREE.Vector3(-11, 0, 9),
      radius: 4.2,
      mesh: plazaDisc,
      enabled: () => !hasHerb,
      onTrigger: () => {
        interactAnimTimer = 0.7;
        hasHerb = true;
        grantReward(30, 35);
        saveNow();
        ctx.audio.playChime(1.5);
        const msg = '你从香料商摊挑出了带着淡淡紫罗兰香气的【星夜安眠草】！';
        ctx.audio.playVoice('aladdin_herb', msg);
        ctx.ui.showSubtitle(msg, 3200);
      }
    },
    {
      id: 'prop_cave_lamp',
      label: '拿起并擦拭旧油灯',
      pos: new THREE.Vector3(83, 2.2, -16),
      radius: 5.2,
      mesh: lampCaveModel,
      enabled: () => !hasLamp && !caveChallengeActive,
      onTrigger: () => {
        interactAnimTimer = 0.85;
        hasLamp = true;
        lampCaveModel.visible = false;
        lampShrineModel.visible = true;
        storyStage = Math.max(storyStage, 2);
        caveChallengeActive = true;
        caveActiveWish = null;
        caveNeedWish = true;
        genie.position.set(87.5, 3.8, -16);
        genie.rotation.y = -Math.PI * 0.5;
        syncPlayerEquipment();
        updateUI(0);
        saveNow(true);
        ctx.audio.playRumble();
        ctx.audio.playVoice('magician_cave_trap');
        skyAtmo.spawnDust(66.5, 2.5, -16, 18, false);
        rubModeActive = true;
        rubProgress = 0;
        ctx.input.rubActive = true;
        ctx.ui.showRubOverlay(true, 0);
        ctx.ui.showSubtitle('石门轰然落下！魔法师把你锁在了狮窟内！快擦拭手中的旧油灯！', 4600);
      }
    },
    {
      id: 'prop_cave_genie_wish',
      label: '向狮窟灯神许愿选路',
      pos: new THREE.Vector3(87.5, 2.0, -16),
      radius: 6.5,
      mesh: genie,
      enabled: () => caveChallengeActive && !rubModeActive && caveActiveWish === null,
      onTrigger: () => {
        interactAnimTimer = 0.6;
        showCaveWishModal();
      }
    },
    {
      id: 'prop_cave_mirror_1',
      get label() {
        return mirror1Step % 8 === 2 ? '青铜古镜 #1（✔ 已锁定对准古镜 #2）' : '转动青铜古镜 #1（校准光束）';
      },
      pos: mirror1Obj.position.clone().setY(1.2),
      radius: 4.4,
      mesh: mirror1Obj,
      enabled: () => caveChallengeActive && caveActiveWish === 'light',
      onTrigger: () => {
        interactAnimTimer = 0.5;
        if (mirror1Step % 8 === 2) {
          ctx.audio.playMirrorLock();
          ctx.ui.showSubtitle('✔ 古镜 #1 已锁定！顺着青绿光束前往东北侧第二面青铜古镜。', 3000);
          return;
        }
        mirror1Step = (mirror1Step + 1) % 8;
        syncCaveVisuals();
        updateUI(0);
        if (mirror1Step === 2) {
          ctx.audio.playMirrorLock();
          skyAtmo.spawnDust(78.0, 1.8, -9.8, 12, true);
          saveNow(true);
          const msg = '✦ 古镜 #1 光束锁定命中东北第二面铜镜！再去转动古镜 #2！';
          ctx.audio.playVoice('aladdin_mirror1_lock', msg);
          ctx.ui.showSubtitle(msg, 3400);
        } else {
          ctx.audio.playChime(1.4);
          ctx.ui.showSubtitle(`转动青铜古镜 #1（还差 ${(2 - mirror1Step + 8) % 8} 次锁定目标）`, 2200);
        }
      }
    },
    {
      id: 'prop_cave_mirror_2',
      get label() {
        return mirror2Step % 8 === 2 ? '青铜古镜 #2（✔ 已锁定照亮密室）' : '转动青铜古镜 #2（折射向石壁）';
      },
      pos: mirror2Obj.position.clone().setY(1.2),
      radius: 4.4,
      mesh: mirror2Obj,
      enabled: () => caveChallengeActive && caveActiveWish === 'light' && mirror1Step % 8 === 2,
      onTrigger: () => {
        interactAnimTimer = 0.5;
        if (mirror2Step % 8 === 2) {
          ctx.audio.playMirrorLock();
          ctx.ui.showSubtitle('✔ 双镜已锁定！顺着星光石阶前往壁画与西侧金色暗门。', 3200);
          return;
        }
        mirror2Step = (mirror2Step + 1) % 8;
        syncCaveVisuals();
        updateUI(0);
        if (mirror2Step === 2) {
          ctx.audio.playSummon();
          ctx.audio.playMirrorLock();
          skyAtmo.spawnDust(95.5, 2.4, -22.5, 22, true);
          saveNow(true);
          const msg = '✦ 月牙符文被光束点燃！顺着发光石阶去看壁画并从西侧金色暗门出去！';
          ctx.audio.playVoice('aladdin_mirror2_lock', msg);
          ctx.ui.showSubtitle(msg, 4600);
        } else {
          ctx.audio.playChime(1.6);
          ctx.ui.showSubtitle(`转动青铜古镜 #2（还差 ${(2 - mirror2Step + 8) % 8} 次锁定东北月牙石壁）`, 2200);
        }
      }
    },
    {
      id: 'prop_cave_mural',
      label: '细看壁画 · 自由灯神的秘密',
      pos: new THREE.Vector3(85.5, 1.6, -26.5),
      radius: 5.0,
      mesh: muralPainting,
      enabled: () => caveChallengeActive && caveActiveWish === 'light' && lightDoorOpen && !muralDiscovered,
      onTrigger: () => {
        if (muralDiscovered) return;
        interactAnimTimer = 0.6;
        muralDiscovered = true;
        ctx.audio.playChime(2.6);
        ctx.audio.playVoice('genie_light_mural');
        updateUI(0);
        saveNow(true);
        ctx.ui.showSubtitle('✦ 你照亮了密室壁画！顺着壁画西侧发光地砖，穿过金色暗门走出狮窟！', 4600);
      }
    },
    {
      id: 'prop_cave_light_exit',
      label: '穿过西侧月牙暗门离开狮窟',
      pos: new THREE.Vector3(72, 1.8, -28.5),
      radius: 4.5,
      mesh: secretExitPortal,
      enabled: () => caveChallengeActive && caveActiveWish === 'light' && lightDoorOpen,
      onTrigger: () => completeCaveEscape('light')
    },
    {
      id: 'prop_rooftop_shrine',
      get label() {
        return genieActivated ? '向灯神许愿 / 重游狮窟分支' : '擦拭神灯 · 唤醒灯神';
      },
      pos: new THREE.Vector3(-48, 3.8, -11),
      radius: 4.6,
      mesh: genieActivated ? genie : shrineTable,
      enabled: () => storyStage >= 2,
      onTrigger: () => {
        interactAnimTimer = 0.7;
        if (!genieActivated) {
          rubModeActive = true;
          rubProgress = 0;
          ctx.input.rubActive = true;
          ctx.ui.showRubOverlay(true, 0);
        } else {
          genie.position.set(-49, 3.8, -15);
          showGenieWishDialog();
        }
      }
    },
    {
      id: 'prop_palace_tactics_notice',
      label: '✦ 查看王宫破局抉择：【智取】或【正面突破】',
      pos: new THREE.Vector3(0, 2.8, -51.5),
      radius: 4.6,
      mesh: palaceRamp,
      enabled: () => storyStage >= 3 && storyStage <= 4 && !magicianAsleep,
      onTrigger: () => {
        interactAnimTimer = 0.5;
        ctx.audio.playChime(1.8);
        ctx.ui.showSubtitle(
          hasHerb
            ? '✦ 王宫抉择：【智取】可找魔法师用星夜安眠草、乘飞毯潜入西侧高窗或圣坛凝光辨真灯；【正面突破】可直接按攻击键击败魔导师暗影！'
            : '✦ 王宫抉择：【智取】乘飞毯从西侧高窗潜入 / 圣坛星光辨真灯 / 回集市采安眠草；【正面突破】直接攻击击败魔导师暗影！',
          4800
        );
      }
    },
    {
      id: 'prop_palace_window_stealth',
      label: '✦ 【智取·高窗奇袭】借风从高窗潜入藏宝殿夺灯',
      pos: new THREE.Vector3(-15, 10.5, -75),
      radius: 5.2,
      mesh: princess,
      enabled: () => flying && storyStage >= 3 && storyStage <= 4 && !magicianAsleep,
      onTrigger: () => {
        interactAnimTimer = 0.8;
        flying = false;
        magicianAsleep = true;
        storyStage = 5;
        hasLamp = true;
        aladdin.position.set(0, 2.9, -65);
        aladdin.rotation.y = Math.PI;
        alignBehindPlayerCamera();
        syncPlayerEquipment();
        skyAtmo.setMood('dawn');
        updateUI(lastElapsed);
        ctx.audio.playSummon();
        saveNow();
        const msg = '✦ 借风奇袭成功！你从高窗悄然滑入藏宝殿背身夺回了神灯！去北方露台见公主吧！';
        ctx.audio.playVoice('aladdin_palace_stealth', msg);
        ctx.ui.showSubtitle(msg, 4400);
      }
    },
    {
      id: 'prop_palace_lamps_reveal',
      get label() {
        return palaceTruthRevealed ? '✦ 【智取·夺回真灯】拾起星光映出的真神灯' : '✦ 【智取·星光辨灯】凝聚星光辨认三盏真假神灯';
      },
      pos: new THREE.Vector3(0, 3.5, -67),
      radius: 4.2,
      mesh: palaceAltLamps[1],
      enabled: () => storyStage >= 3 && storyStage <= 4 && !magicianAsleep,
      onTrigger: () => {
        interactAnimTimer = 0.7;
        if (!palaceTruthRevealed) {
          palaceTruthRevealed = true;
          syncCaveVisuals();
          ctx.audio.playMirrorLock();
          skyAtmo.spawnDust(0, 4.0, -67, 16, true);
          const msg = '✦ 星光映出了风铃同源的青蓝灵韵！中央那盏才是真神灯，再次互动即可夺回！';
          ctx.audio.playVoice('aladdin_palace_reveal', msg);
          ctx.ui.showSubtitle(msg, 3800);
        } else {
          magicianAsleep = true;
          storyStage = 5;
          hasLamp = true;
          syncPlayerEquipment();
          skyAtmo.setMood('dawn');
          updateUI(lastElapsed);
          ctx.audio.playSummon();
          saveNow();
          const msg = '✦ 智辨真灯成功！魔法师大惊失措溃退，破晓照亮王宫，快去北方露台与公主相会！';
          ctx.audio.playVoice('aladdin_palace_win', msg);
          ctx.ui.showSubtitle(msg, 4400);
        }
      }
    },
    {
      id: 'npc_magician_palace',
      get label() {
        return hasHerb
          ? '✦ 【智取·安眠药草】用星夜安眠草迷晕魔法师夺灯'
          : '⚔ 【正面突破】迎战魔导师暗影（或改走圣坛辨灯/西侧高窗智取）';
      },
      pos: new THREE.Vector3(0, 2.8, -61),
      radius: 4.8,
      mesh: magician,
      enabled: () => storyStage >= 3 && storyStage <= 4 && !magicianAsleep,
      onTrigger: () => {
        interactAnimTimer = 0.8;
        if (!hasHerb) {
          ctx.audio.playRumble();
          ctx.audio.playVoice('magician_palace_alert');
          aladdin.position.z += 3.2;
          skyAtmo.spawnDust(0, 3.5, -60, 12, false);
          ctx.ui.showSubtitle(
            '魔法师警觉地挥退了你！正面突破请直接攻击击败魔导师暗影；智取可回集市采【星夜安眠草】、飞向西侧高窗或前去圣坛辨真灯！',
            4800
          );
          return;
        }
        magicianAsleep = true;
        storyStage = 5;
        hasLamp = true;
        syncPlayerEquipment();
        skyAtmo.setMood('dawn');
        updateUI(lastElapsed);
        ctx.audio.playSummon();
        ctx.audio.playVoice('magician_sleep');
        skyAtmo.spawnDust(0, 3.8, -61, 16, true);
        saveNow();
        ctx.ui.showSubtitle('魔法师闻到紫罗兰安眠草沉沉睡去！晨曦照亮白玉王宫，快去北方露台与公主相会！', 4400);
      }
    },
    {
      id: 'npc_princess_bench',
      label: '坐在白玉长椅旁赏破晓云海',
      pos: new THREE.Vector3(0, 2.8, -73),
      radius: 4.6,
      mesh: princess,
      enabled: () => true,
      onTrigger: () => {
        interactAnimTimer = 0.6;
        sittingOnBench = true;
        flying = false;
        syncPlayerEquipment();
        aladdin.position.set(-0.6, 2.85, -73.1);
        aladdin.rotation.y = Math.PI;
        alignBehindPlayerCamera(0.22);
        skyAtmo.setMood('dawn');
        ctx.audio.startAmbient('dawn');
        ctx.audio.playVoice('princess_greet');
        storyStage = 6;
        const choices: WishCardOption[] = [
          {
            id: 'free_genie',
            title: '✦ 许愿让灯神重获自由',
            description: '金色枷锁化作漫天星辰散落破晓天空'
          },
          {
            id: 'bless_city',
            title: '✦ 祈愿千夜城邦永远风调雨顺',
            description: '让绿洲与集市永远洋溢温暖烟火与欢歌'
          }
        ];
        ctx.ui.showFinaleModal(
          choices,
          (id) => {
            finaleChoice = id as 'free_genie' | 'bless_city';
            grantReward(200, 150);
            ctx.audio.playSummon();
            ctx.audio.playVoice(id === 'free_genie' ? 'genie_free' : 'princess_bless');
            skyAtmo.spawnDust(0, 4.5, -80, 28, true);
            saveNow();
            ctx.ui.showSubtitle(
              id === 'free_genie'
                ? '“你终于自由了，朋友！”漫天星雨落入晨曦云海！'
                : '千夜城邦的每一盏灯都在破晓中闪闪发光！',
              4400
            );
          },
          () => {
            const link = document.createElement('a');
            link.download = `aladdin-openworld-postcard-${Date.now()}.png`;
            link.href = ctx.ui.captureScreenshot
              ? ctx.ui.captureScreenshot()
              : document.querySelector<HTMLCanvasElement>('#game-canvas')!.toDataURL('image/png');
            link.click();
          },
          () => {
            sittingOnBench = false;
            ctx.ui.hideFinaleModal();
          }
        );
      }
    }
  ];

  // Collect Interactable meshes for raycasting on screen tap
  const raycaster = new THREE.Raycaster();
  const tapNdc = new THREE.Vector2();

  function jumpToLandmark(pinId: string): void {
    const pin = WORLD_PINS.find((p) => p.id === pinId);
    if (!pin) return;
    pendingCavePostcardRoute = null;
    sittingOnBench = false;
    caveChallengeActive = false;
    caveActiveWish = null;
    caveNeedWish = false;
    aladdin.position.set(pin.x, (pin.y ?? getWorldGroundY(pin.x, pin.z)) + 0.15, pin.z);
    body.vx = body.vy = body.vz = 0;
    if (pinId === 'bazaar') {
      aladdin.rotation.y = Math.PI;
    } else if (pinId === 'cave') {
      hasRing = true;
      storyStage = Math.max(storyStage, 1);
      aladdin.rotation.y = Math.PI * 0.5;
    } else if (pinId === 'terrace') {
      hasRing = true;
      hasLamp = true;
      lampShrineModel.visible = true;
      storyStage = Math.max(storyStage, 2);
      if (genieActivated) {
        genie.position.set(-49, 3.8, -15);
        genie.rotation.y = Math.PI * 0.3;
      }
      aladdin.rotation.y = -Math.PI * 0.5;
    } else if (pinId === 'palace') {
      hasRing = true;
      hasLamp = true;
      hasCape = true;
      hasCarpet = true;
      genieActivated = true;
      genie.visible = true;
      genie.position.set(-49, 3.8, -15);
      storyStage = Math.max(storyStage, 3);
      if (!magicianAsleep && storyStage < 5) {
        magician.position.set(0, 2.8, -61);
        magician.rotation.y = 0;
      }
      aladdin.rotation.y = Math.PI;
    }
    alignBehindPlayerCamera();
    syncPlayerEquipment();
    updateUI(0);
    if (pinId === 'palace' && !magicianAsleep && storyStage <= 4) {
      palaceChoiceHintShown = true;
      ctx.ui.showSubtitle(
        '✦ 已抵白玉王宫！可选【智取】（安眠草 / 飞毯高窗 / 圣坛辨真灯）或【正面突破】（直击魔导师暗影）！',
        4600
      );
    } else {
      ctx.ui.showSubtitle(`✦ 已快速传送至【${pin.label}】`, 2200);
    }
  }

  function jumpToChapterBeat(id: ChapterId): void {
    pendingCavePostcardRoute = null;
    sittingOnBench = false;
    caveChallengeActive = false;
    caveActiveWish = null;
    caveNeedWish = false;
    if (id === 'ch1') {
      flying = false;
      skyAtmo.setMood('dusk');
      ctx.audio.startAmbient('warm');
      jumpToLandmark('bazaar');
    } else if (id === 'ch2') {
      enterCaveTrial();
    } else if (id === 'ch3a') {
      flying = false;
      skyAtmo.setMood('night');
      ctx.audio.startAmbient('mystic');
      jumpToLandmark('terrace');
    } else if (id === 'ch3b') {
      hasRing = true;
      hasLamp = true;
      hasCape = true;
      hasCarpet = true;
      genieActivated = true;
      genie.visible = true;
      flying = true;
      storyStage = Math.max(storyStage, 3);
      skyAtmo.setMood('night');
      ctx.audio.startAmbient('flight');
      aladdin.position.set(-18, 12, -10);
      aladdin.rotation.y = Math.PI * 0.5;
      carpetCruiseY = 12;
      alignBehindPlayerCamera();
      syncPlayerEquipment();
      updateUI(0);
      ctx.ui.showSubtitle('✦ 魔毯已凌空！穿过闪烁的青蓝云霄光环吧！', 3200);
    } else if (id === 'ch4') {
      flying = false;
      skyAtmo.setMood('night');
      ctx.audio.startAmbient('mystic');
      jumpToLandmark('palace');
    } else if (id === 'ch5') {
      flying = false;
      hasRing = true;
      hasLamp = true;
      hasCape = true;
      hasCarpet = true;
      genieActivated = true;
      genie.visible = true;
      magicianAsleep = true;
      storyStage = Math.max(storyStage, 5);
      skyAtmo.setMood('dawn');
      ctx.audio.startAmbient('dawn');
      aladdin.position.set(0, 2.9, -65);
      aladdin.rotation.y = Math.PI;
      alignBehindPlayerCamera(0.24);
      syncPlayerEquipment();
      updateUI(0);
    }
  }

  combat = new CombatSystem(scene, aladdin, body, {
    getWorldGroundY,
    physicsWorld,
    audio: ctx.audio,
    skyAtmo,
    showSubtitle: (text, ms) => ctx.ui.showSubtitle(text, ms),
    grantReward,
    onPlayerHurtUI: () => ctx.ui.flashDamage?.(),
    onPlayerDefeated: () => {
      flying = false;
      aladdin.position.set(0, 0.15, 10);
      aladdin.rotation.y = Math.PI;
      body.vx = body.vy = body.vz = 0;
      alignBehindPlayerCamera();
      syncPlayerEquipment();
      ctx.ui.showSubtitle('✦ 体力不支，守护魔戒将你安全送回集市喷泉！休整后再次迎战吧！', 3600);
    },
    onEnemyDefeated: (arch: EnemyArchetype) => {
      if (arch === 'bandit') {
        banditsDefeated += 1;
        ctx.ui.showSubtitle(`✦ 击败沙盗！(${Math.min(3, banditsDefeated)}/3 · +25金币 +22 EXP)`, 2400);
      } else if (arch === 'sentinel') {
        sentinelsDefeated += 1;
        ctx.ui.showSubtitle(`✦ 击破黑曜石守卫！(${Math.min(2, sentinelsDefeated)}/2 · +40金币 +35 EXP)`, 2400);
      } else if (arch === 'shadow_boss') {
        shadowBossDefeated = true;
        magicianAsleep = true;
        storyStage = Math.max(storyStage, 5);
        hasLamp = true;
        skyAtmo.setMood('dawn');
        syncPlayerEquipment();
        updateUI(lastElapsed);
        ctx.ui.showSubtitle('✦ 正面击败魔导师暗影！破晓晨曦照亮白玉王宫，神灯重回掌心！', 4600);
      }
      saveNow();
      updateUI(lastElapsed);
    }
  });
  combat.setShadowBossEnabledCheck(() => storyStage >= 3 && !magicianAsleep);
  combat.setFirstBanditDone(banditsDefeated > 0);
  combat.spawnInitialEnemies();

  (window as unknown as { __aladdinDebug?: unknown }).__aladdinDebug = {
    getPlayerPos: () => ({ x: aladdin.position.x, y: aladdin.position.y, z: aladdin.position.z }),
    getBodyState: () => {
      const combatOverride = combat.getActiveAnimOverride();
      return {
        grounded: body.grounded,
        vy: body.vy,
        speed: body.speed,
        hp: combat.playerHp,
        combatMode: combat.mode,
        comboStep: combat.comboStep,
        animState: combatOverride?.state ?? (body.stopTimer > 0 ? 'stop' : body.pivotTimer > 0 ? 'pivot' : 'loco'),
        attackProgress: combatOverride?.progress ?? 0
      };
    },
    getEnemies: () => combat.getEnemySnapshots(),
    getCombatState: () => combat.getCombatDebugState(),
    getNpcPositions: () => ({
      merchant: { x: merchantNpc.position.x, y: merchantNpc.position.y, z: merchantNpc.position.z },
      weaver: { x: weaverNpc.position.x, y: weaverNpc.position.y, z: weaverNpc.position.z },
      ferryman: { x: ferrymanNpc.position.x, y: ferrymanNpc.position.y, z: ferrymanNpc.position.z },
      bard: { x: bardNpc.position.x, y: bardNpc.position.y, z: bardNpc.position.z },
      astronomer: { x: astronomerNpc.position.x, y: astronomerNpc.position.y, z: astronomerNpc.position.z }
    }),
    getCameraState: () => ({
      cameraYaw: ctx.input.yaw,
      cameraPitch: ctx.input.pitch,
      playerYaw: aladdin.rotation.y,
      manualOrbit: ctx.input.manualOrbit
    }),
    teleport: (x: number, y: number, z: number) => {
      aladdin.position.set(x, y, z);
      body.vx = body.vy = body.vz = body.speed = 0;
    },
    triggerCaveLamp: () => {
      const target = interactTargets.find((t) => t.id === 'prop_cave_lamp');
      target?.onTrigger();
    },
    setMirrorsAligned: () => {
      mirror1Step = 2;
      mirror2Step = 2;
      syncCaveVisuals();
    },
    completeCaveExit: (route: 'wind' | 'light') => completeCaveEscape(route),
    getCollidersCount: () => ({ boxes: colliders.length, circles: circles.length })
  };

  onProgress?.(92, '正在同步光影与任务指引');
  if (ctx.state.useSavedGame) {
    restoreFromSave();
  }
  syncPlayerEquipment();
  ctx.audio.startAmbient('warm');
  updateUI(0);
  onProgress?.(98, '即将进入阿格拉巴');

  let uiRefreshAccum = 0;
  let moveHoldTimer = 0;
  let lastElapsed = 0;
  let lightCullAccum = 0.25;
  let npcAnimFrame = 0;
  const camDesired = new THREE.Vector3();

  function animateNpcWithLod(
    group: THREE.Group,
    opts: Parameters<typeof animateCharacter>[1],
    slot: number
  ): void {
    const dx = group.position.x - aladdin.position.x;
    const dz = group.position.z - aladdin.position.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < 28 * 28) {
      animateCharacter(group, opts);
    } else if (dSq < 58 * 58 && (npcAnimFrame + slot) % 3 === 0) {
      animateCharacter(group, { ...opts, dt: (opts.dt ?? 0.016) * 3 });
    }
  }
  (window as unknown as { __aladdinTelemetry?: () => unknown }).__aladdinTelemetry = () => {
    const caveStep = getActiveCaveStepObjective();
    const quests = buildQuests();
    const activeQ = quests.find((q) => q.id === trackedQuestId) ?? quests[0];
    const ox = caveStep ? caveStep.x : activeQ.targetX;
    const oz = caveStep ? caveStep.z : activeQ.targetZ;
    return {
      camYaw: ctx.input.yaw,
      camAspect: camera.aspect,
      camPos: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
      playerYaw: aladdin.rotation.y,
      x: aladdin.position.x,
      y: aladdin.position.y,
      z: aladdin.position.z,
      simTime: lastElapsed,
      questTitle: caveStep ? caveStep.title : activeQ.title,
      questDist: Math.round(Math.hypot(ox - aladdin.position.x, oz - aladdin.position.z)),
      caveChallengeActive,
      caveActiveWish,
      caveNeedWish,
      mirror1Step,
      mirror2Step,
      muralDiscovered,
      caveRingsCleared: caveRings.map((r) => r.cleared),
      caveWindDone,
      caveLightDone,
      caveRewardClaimed,
      pendingCavePostcardRoute,
      modalLocked: Boolean(ctx.ui.isCaveModalOpen?.()),
      storyStage,
      trackedQuestId,
      hasHerb,
      magicianAsleep,
      objectiveX: ox,
      objectiveZ: oz,
      gold,
      hp: Math.round(combat.playerHp),
      combatMode: combat.mode,
      banditsDefeated,
      sentinelsDefeated,
      shadowBossDefeated,
      hasLamp,
      hasCarpet,
      flying,
      rubModeActive,
      questDesc: document.getElementById('hud-quest')?.textContent ?? '',
      subtitle: document.getElementById('subtitle-text')?.textContent ?? '',
      interactLabel: document.getElementById('interact-prompt')?.classList.contains('hidden')
        ? ''
        : (document.getElementById('interact-label')?.textContent ?? '')
    };
  };

  return {
    scene,
    camera,
    getPins: () => WORLD_PINS,
    getQuests: () => {
      refreshAutoTrackedMainQuest();
      return { quests: buildQuests(), trackedId: trackedQuestId };
    },
    trackQuest: (id: string) => {
      trackedQuestId = id;
      saveNow();
      updateUI(0);
    },
    saveNow: () => saveNow(false),
    resetProgress: () => {
      clearSaveData();
      ctx.ui.showSubtitle('已清除本地存档，可重新体验完整主线', 2400);
    },
    skipTimeHours: (deltaHours: number) => {
      skyAtmo.advanceHours(deltaHours);
      updateUI(0);
    },
    fastTravelTo: jumpToLandmark,
    jumpToChapterBeat,
    enterCaveTrial,
    startCaveReplayCheckpoint,
    toggleCarpetFlight: () => {
      if (ctx.input.isWorldInputLocked() || ctx.ui.isCaveModalOpen?.()) return;
      if (caveChallengeActive && caveActiveWish === 'light') {
        ctx.audio.playChime(1.2);
        ctx.ui.showSubtitle('本轮许下了【借光】之愿，利用洞内的青铜古镜照亮密道吧！', 2800);
        return;
      }
      if (!hasCarpet && !(caveChallengeActive && caveActiveWish === 'wind')) {
        ctx.audio.playChime(1.1);
        ctx.ui.showSubtitle('尚未唤醒自由飞毯！前往东方【奇迹狮窟】取回旧油灯并向灯神许愿吧。', 3000);
        return;
      }
      sittingOnBench = false;
      flying = !flying;
      if (flying) {
        carpetCruiseY = Math.max(aladdin.position.y + 2.2, getWorldGroundY(aladdin.position.x, aladdin.position.z) + 2.4);
        ctx.audio.startAmbient('flight');
      } else {
        body.vy = 0;
        ctx.audio.startAmbient(skyAtmo.getMood() === 'dawn' ? 'dawn' : 'warm');
      }
      syncPlayerEquipment();
      saveNow();
    },
    triggerAttack: () => {
      if (sittingOnBench || rubModeActive || flying || ctx.input.isWorldInputLocked() || ctx.ui.isCaveModalOpen?.()) return;
      combat.triggerAttack();
    },
    cycleCombatMode: (modeIndex?: number) => {
      if (ctx.input.isWorldInputLocked() || ctx.ui.isCaveModalOpen?.()) return combat.mode;
      return combat.cycleMode(modeIndex);
    },
    cycleMood: (): TimeMood => {
      const order: TimeMood[] = ['dusk', 'night', 'dawn'];
      const next = order[(order.indexOf(skyAtmo.getMood()) + 1) % order.length];
      skyAtmo.setMood(next);
      return next;
    },
    update: (dt: number, elapsed: number) => {
      lastElapsed = elapsed;
      npcAnimFrame += 1;
      ctx.input.update(dt);
      skyAtmo.update(dt, elapsed, aladdin.position);

      if (startVoiceTimer > 0) {
        startVoiceTimer -= dt;
        if (startVoiceTimer <= 0) {
          ctx.audio.playVoice('aladdin_start');
        }
      }

      // District PointLight visibility culling (~5Hz) to eliminate distant fragment light passes
      lightCullAccum += dt;
      if (lightCullAccum >= 0.2) {
        lightCullAccum = 0;
        const px = aladdin.position.x;
        const pz = aladdin.position.z;
        const inCaveBand = px > 52 && pz > -36 && pz < 4;
        caveLight.visible = inCaveBand;
        lampRimLight.visible = inCaveBand && lampCaveModel.visible;
        muralLight.visible = inCaveBand && lightDoorOpen;
        secretExitLight.visible = inCaveBand && lightDoorOpen;
        eyeLight.visible = (px - 57) * (px - 57) + (pz + 16) * (pz + 16) < 42 * 42;
        palaceTrueLampAura.visible = palaceTrueLampAura.intensity > 0.01 && pz < -38;
        if (genieAuraLight) {
          const gx = genie.position.x - px;
          const gz = genie.position.z - pz;
          genieAuraLight.visible = genie.visible && gx * gx + gz * gz < 42 * 42;
        }
        skyAtmo.updateLanternProximity(px, pz);
      }

      // Animate Lion Cave Wind Streamers & Updraft Rings only when player is near/inside Cave
      if (aladdin.position.x > 48) {
        for (let i = 0; i < blueStreamers.length; i++) {
          blueStreamers[i].rotation.y = Math.sin(elapsed * 5.2 + i * 0.9) * 0.25;
          blueStreamers[i].rotation.x = Math.cos(elapsed * 4.4 + i) * 0.14;
        }
        windChimeProp.rotation.z = Math.sin(elapsed * 2.8) * 0.12;
        if (updraftGroup.visible) {
          updraftGroup.children.forEach((ring, idx) => {
            ring.position.y = ((elapsed * 2.4 + idx * 1.4) % 5.6) + 0.8;
          });
        }
      }

      // Update dynamic 24h orbital solar/lunar shadow light around Aladdin
      sun.position.copy(aladdin.position).addScaledVector(skyAtmo.getSkyLightDir(), 56);
      sun.target.position.copy(aladdin.position);
      sun.target.updateMatrixWorld();

      // Rotate chest quest beacons smoothly
      for (const c of chestEntities) {
        if (!c.opened) {
          c.beacon.rotation.y = elapsed * 2.2;
          c.beacon.position.y = c.y + 1.55 + Math.sin(elapsed * 3.0 + c.x) * 0.14;
        }
      }

      // Show clear tactical choice prompt once on arriving at White Marble Palace stairs/courtyard
      if (!magicianAsleep && storyStage >= 3 && storyStage <= 4) {
        if (!palaceChoiceHintShown && aladdin.position.z < -41 && Math.abs(aladdin.position.x) < 25) {
          palaceChoiceHintShown = true;
          ctx.ui.showSubtitle(
            '✦ 已抵白玉王宫前！可选【智取】（星夜安眠草 / 飞毯高窗潜入 / 圣坛凝光辨真灯）或【正面突破】（攻击魔导师暗影）！',
            4800
          );
        } else if (aladdin.position.z > -28) {
          palaceChoiceHintShown = false;
        }
      }

      // Periodically auto-save every 10s
      autoSaveAccum += dt;
      if (autoSaveAccum >= 10) {
        autoSaveAccum = 0;
        saveNow(true);
      }

      // Rub lamp ceremony handling (supports both inside Lion Cave & Rooftop Terrace)
      if (rubModeActive) {
        const delta = ctx.input.consumeRubDelta();
        if (delta > 0) {
          rubProgress = Math.min(100, rubProgress + delta * 0.11);
          ctx.ui.showRubOverlay(true, Math.round(rubProgress));
          skyAtmo.spawnDust(aladdin.position.x, aladdin.position.y + 1.1, aladdin.position.z, 2, true);
          if (rubProgress >= 100) {
            rubModeActive = false;
            genieActivated = true;
            genie.visible = true;
            ctx.input.rubActive = false;
            ctx.ui.showRubOverlay(false);
            ctx.audio.playSummon();
            ctx.audio.playVoice('genie_awake');
            updateUI(elapsed);
            saveNow(true);
            if (caveChallengeActive) {
              showCaveWishModal();
            } else {
              showGenieWishDialog();
            }
          }
        }
      }

      // Movement & Flight Physics
      const modalLocked = ctx.input.isWorldInputLocked() || Boolean(ctx.ui.isCaveModalOpen?.());
      let horizSpeed = 0;
      if (!sittingOnBench && !rubModeActive && !modalLocked) {
        if (flying) {
          const move = ctx.input.getMoveVector();
          const mag = Math.hypot(move.x, move.z);
          const cruiseSpeed = ctx.input.isSprinting() ? 15.0 : 10.5;
          if (mag > 0.05) {
            body.backwardLockActive = false;
            body.moveRefYaw = ctx.input.yaw;
            const sinY = Math.sin(body.moveRefYaw);
            const cosY = Math.cos(body.moveRefYaw);
            const wx = move.x * cosY + move.z * sinY;
            const wz = -move.x * sinY + move.z * cosY;
            body.vx += (wx * cruiseSpeed - body.vx) * Math.min(1, dt * 6);
            body.vz += (wz * cruiseSpeed - body.vz) * Math.min(1, dt * 6);
            const targetRot = Math.atan2(wx, wz);
            const diff = Math.atan2(Math.sin(targetRot - aladdin.rotation.y), Math.cos(targetRot - aladdin.rotation.y));
            const maxFlyTurn = 4.6 * dt;
            aladdin.rotation.y += THREE.MathUtils.clamp(diff * Math.min(1, dt * 5.2), -maxFlyTurn, maxFlyTurn);
            aladdin.rotation.y = Math.atan2(Math.sin(aladdin.rotation.y), Math.cos(aladdin.rotation.y));
            // Smooth camera-pitch steering climb/dive while flying forward
            if (Math.abs(ctx.input.pitch - 0.28) > 0.14) {
              carpetCruiseY -= (ctx.input.pitch - 0.28) * dt * 8.0 * mag;
            }
          } else {
            body.backwardLockActive = false;
            body.moveRefYaw = ctx.input.yaw;
            body.vx *= Math.exp(-5 * dt);
            body.vz *= Math.exp(-5 * dt);
          }

          const wantAscend = ctx.input.consumeJump() || ctx.input.ascendHeld;
          const wantDescend = ctx.input.descendHeld;
          if (wantAscend && !wantDescend) {
            carpetCruiseY = Math.max(carpetCruiseY, aladdin.position.y) + dt * 9.0;
          } else if (wantDescend && !wantAscend) {
            carpetCruiseY = Math.min(carpetCruiseY, aladdin.position.y) - dt * 9.0;
          }

          aladdin.position.x = THREE.MathUtils.clamp(aladdin.position.x + body.vx * dt, -WORLD_BOUND, WORLD_BOUND);
          aladdin.position.z = THREE.MathUtils.clamp(aladdin.position.z + body.vz * dt, -WORLD_BOUND, WORLD_BOUND);
          resolveHorizontalCollisions(aladdin.position, 0.85, physicsWorld, false);
          const minY = getWorldGroundY(aladdin.position.x, aladdin.position.z) + 0.65;
          carpetCruiseY = THREE.MathUtils.clamp(carpetCruiseY, minY, 34);
          aladdin.position.y += (carpetCruiseY + Math.sin(elapsed * 2.5) * 0.14 - aladdin.position.y) * Math.min(1, dt * 10);
          horizSpeed = Math.hypot(body.vx, body.vz);
          animateMagicCarpet(playerCarpet, elapsed, 1 + horizSpeed * 0.08);
        } else {
          horizSpeed = stepCharacterPhysics(aladdin, body, ctx.input, physicsWorld, dt, {
            walkSpeed: 2.4,
            jogSpeed: 5.4,
            sprintSpeed: 8.8
          });
        }
      } else {
        body.vx = body.vz = 0;
        body.speed = 0;
      }

      // Active Dual-Route Lion Cave Runtime Progress
      if (windGateHintCooldown > 0) windGateHintCooldown = Math.max(0, windGateHintCooldown - dt);
      if (caveChallengeActive && caveActiveWish === 'wind') {
        if (!caveRings[0].cleared) {
          caveRings[0].mesh.rotation.z = elapsed * 0.9;
          if (aladdin.position.distanceTo(caveRings[0].pos) < 3.1) {
            caveRings[0].cleared = true;
            windSafePos.set(76.0, 7.2, -10.5);
            windSafeYaw = Math.atan2(71.5 - 76.0, -19.5 - -10.5);
            syncCaveVisuals();
            updateUI(elapsed);
            saveNow(true);
            ctx.audio.playChime(3.2);
            skyAtmo.spawnDust(caveRings[0].pos.x, caveRings[0].pos.y, caveRings[0].pos.z, 16, true);
            const msg = '✦ 已穿过第 1/2 道气流光环！继续飞向西北高空的第 2 道光环！';
            ctx.audio.playVoice('aladdin_wind_ring1', msg);
            ctx.ui.showSubtitle(msg, 3000);
          }
        } else if (!caveRings[1].cleared) {
          caveRings[1].mesh.rotation.z = elapsed * 1.1;
          if (aladdin.position.distanceTo(caveRings[1].pos) < 3.1) {
            caveRings[1].cleared = true;
            windSafePos.set(71.5, 10.2, -19.5);
            windSafeYaw = Math.atan2(66.2 - 71.5, -16 - -19.5);
            syncCaveVisuals();
            updateUI(elapsed);
            saveNow(true);
            ctx.audio.playSummon();
            skyAtmo.spawnDust(caveRings[1].pos.x, caveRings[1].pos.y, caveRings[1].pos.z, 18, true);
            const msg = '✦ 已穿过全部 2/2 道光环！狮首高窗风幕已开，飞出洞窟吧！';
            ctx.audio.playVoice('aladdin_wind_ring2', msg);
            ctx.ui.showSubtitle(msg, 3400);
          }
        }

        // Gentle updraft lift assist at center rising column
        if (Math.hypot(aladdin.position.x - 80.5, aladdin.position.z + 15) < 4.0 && carpetCruiseY < 7.2) {
          carpetCruiseY += dt * 3.2;
        }

        if (flying && aladdin.position.distanceTo(windChimeProp.position) < 4.5 && !windChimePlayed) {
          windChimePlayed = true;
          ctx.audio.playWindChime();
        }
        // Friendly nearest safe-point recovery if player dips low before exiting
        if (aladdin.position.x > 67.2 && aladdin.position.y < 2.2) {
          aladdin.position.copy(windSafePos);
          carpetCruiseY = windSafePos.y;
          aladdin.rotation.y = windSafeYaw;
          body.vx = body.vz = 0;
          alignBehindPlayerCamera();
          skyAtmo.spawnDust(windSafePos.x, windSafePos.y, windSafePos.z, 12, true);
          ctx.ui.showSubtitle('✦ 上升气流将你稳稳托回最近安全点，继续飞向下一目标吧！', 2800);
        }
        if (aladdin.position.x <= 67.8 && aladdin.position.y >= 8.2 && Math.abs(aladdin.position.z + 16) < 4.8) {
          if (caveRings[0].cleared && caveRings[1].cleared) {
            completeCaveEscape('wind');
          } else {
            aladdin.position.x = 68.8;
            const doneCount = (caveRings[0].cleared ? 1 : 0) + (caveRings[1].cleared ? 1 : 0);
            if (windGateHintCooldown <= 0) {
              windGateHintCooldown = 2.5;
              ctx.audio.playChime(1.0);
              ctx.ui.showSubtitle(`✦ 狮首高窗风幕尚未开启，请先依次穿过 2 道气流光环（当前 ${doneCount}/2）！`, 3000);
            }
          }
        }
      } else if (caveChallengeActive && caveActiveWish === 'light' && lightDoorOpen) {
        if (!muralDiscovered && Math.hypot(aladdin.position.x - 85.5, aladdin.position.z + 26.5) < 5.0) {
          muralDiscovered = true;
          ctx.audio.playChime(2.6);
          ctx.audio.playVoice('genie_light_mural');
          updateUI(elapsed);
          saveNow(true);
          ctx.ui.showSubtitle('✦ 你照亮了密室壁画！顺着壁画西侧发光地砖，穿过金色暗门走出狮窟！', 4600);
        }
        if (Math.hypot(aladdin.position.x - 72, aladdin.position.z + 28.5) < 3.6) {
          completeCaveEscape('light');
        }
      }

      // Footstep / Skid Pivot / Jump / Landing / Carpet Sparkle Trail
      if (!flying) {
        if (body.justPivoted) {
          skyAtmo.spawnDust(aladdin.position.x, aladdin.position.y, aladdin.position.z, 5, false);
        } else if (body.justLanded) {
          skyAtmo.spawnDust(aladdin.position.x, aladdin.position.y, aladdin.position.z, 4, false);
        } else if (body.justJumped) {
          skyAtmo.spawnDust(aladdin.position.x, aladdin.position.y, aladdin.position.z, 3, false);
        }
      }
      if (horizSpeed > 0.8 || flying) {
        dustAccum += dt;
        if (dustAccum > (flying ? 0.08 : horizSpeed > 6.8 ? 0.14 : 0.26)) {
          dustAccum = 0;
          skyAtmo.spawnDust(aladdin.position.x, aladdin.position.y, aladdin.position.z, flying ? 2 : 1, flying);
        }
      }

      // Combat Mode Switching, Attack Inputs, & Bazaar Fountain Healing Aura
      const swMode = modalLocked ? null : ctx.input.consumeSwitchCombatMode();
      if (swMode !== null) {
        combat.cycleMode(swMode === 'next' ? undefined : swMode);
      }
      if (!modalLocked && ctx.input.consumeAttack() && !sittingOnBench && !rubModeActive && !flying) {
        combat.triggerAttack();
      }
      if (Math.hypot(aladdin.position.x, aladdin.position.z) < 5.5 && combat.playerHp < combat.playerMaxHp) {
        combat.healFull();
      }
      combat.update(dt, elapsed, sittingOnBench || rubModeActive || caveChallengeActive || modalLocked || aladdin.position.y > 4.5);

      // Determine Aladdin's Zelda-style Multi-Phase Locomotion & Combat State
      if (interactAnimTimer > 0) interactAnimTimer -= dt;
      const combatAnim = combat.getActiveAnimOverride();
      let aladdinState: AnimState = 'idle';
      if (sittingOnBench || flying) aladdinState = 'sit';
      else if (combatAnim) aladdinState = combatAnim.state;
      else if (interactAnimTimer > 0) aladdinState = 'interact';
      else if (!body.grounded) aladdinState = body.vy > 1.4 ? 'jump' : 'fall';
      else if (body.pivotTimer > 0) aladdinState = 'pivot';
      else if (body.stopTimer > 0 && horizSpeed < 3.6) aladdinState = 'stop';
      else if (horizSpeed > 6.8) aladdinState = 'run';
      else if (horizSpeed > 3.6) aladdinState = 'jog';
      else if (horizSpeed > 0.16) aladdinState = 'walk';

      animateCharacter(aladdin, {
        state: aladdinState,
        speed: horizSpeed,
        vy: body.vy,
        turnRate: body.turnRate,
        turnInputDelta: body.turnInputDelta,
        pivotTimer: body.pivotTimer,
        pivotDir: body.pivotDir,
        landTimer: body.landTimer,
        landImpact: body.landImpact,
        attackProgress: combatAnim?.progress,
        elapsed,
        dt,
        flying,
        onFootstep: () => {
          if (!flying && body.grounded && horizSpeed > 3.4) {
            skyAtmo.spawnDust(aladdin.position.x, aladdin.position.y, aladdin.position.z, 1, false);
          }
        }
      });

      // Animate Named & Strolling NPCs with randomized organic gestures & player-aware facing
      const NPC_LIVING_CYCLE: AnimState[] = ['idle', 'look_around', 'talk', 'wave', 'stretch', 'salute'];
      const animateLivingNpc = (
        npc: THREE.Group,
        baseRot: number,
        slot: number,
        phaseOffset: number,
        forcedState?: AnimState
      ) => {
        const dxP = aladdin.position.x - npc.position.x;
        const dzP = aladdin.position.z - npc.position.z;
        const distSq = dxP * dxP + dzP * dzP;
        if (distSq < 5.2 * 5.2) {
          const facePlayer = Math.atan2(dxP, dzP);
          const diff = Math.atan2(Math.sin(facePlayer - npc.rotation.y), Math.cos(facePlayer - npc.rotation.y));
          npc.rotation.y += diff * Math.min(1, dt * 4.5);
        } else {
          const diff = Math.atan2(Math.sin(baseRot - npc.rotation.y), Math.cos(baseRot - npc.rotation.y));
          npc.rotation.y += diff * Math.min(1, dt * 2.0);
        }
        const bucket = Math.floor((elapsed + phaseOffset) / 4.2 + slot * 1.7) % NPC_LIVING_CYCLE.length;
        const picked = forcedState ?? (distSq < 4.5 * 4.5 ? 'talk' : NPC_LIVING_CYCLE[bucket]);
        animateNpcWithLod(npc, { state: picked, speed: 0, elapsed: elapsed + phaseOffset, dt }, slot);
      };

      animateNpcWithLod(
        princess,
        {
          state: sittingOnBench ? 'sit' : 'wave',
          speed: 0,
          elapsed,
          dt
        },
        0
      );
      animateNpcWithLod(
        magician,
        {
          state: magicianAsleep ? 'sleep' : 'cast',
          speed: 0,
          elapsed,
          dt
        },
        1
      );
      if (genie.visible) {
        animateNpcWithLod(genie, { state: 'wave', speed: 0, elapsed, dt }, 2);
      }
      animateLivingNpc(bardNpc, -Math.PI * 0.65, 0, 1.1);
      animateLivingNpc(merchantNpc, Math.PI * 0.65, 1, 2.3);
      animateLivingNpc(weaverNpc, -Math.PI * 0.65, 2, 3.7);
      animateLivingNpc(ferrymanNpc, -Math.PI * 0.6, 0, 0.6);
      animateLivingNpc(astronomerNpc, Math.PI * 0.35, 1, 1.9);
      if (rooftopCarpet.visible) animateMagicCarpet(rooftopCarpet, elapsed, 0.7);
      if (lampCaveModel.visible) lampCaveModel.rotation.y = elapsed * 0.7;

      // Sync Dynamic NPC Collision Bounds & Update Strolling Townspeople
      magicianCircle.x = magician.position.x;
      magicianCircle.z = magician.position.z;
      magicianCircle.maxY = magician.position.y + 3.0;
      princessCircle.x = princess.position.x;
      princessCircle.z = princess.position.z;
      genieCircle.radius = genie.visible ? 1.0 : 0;

      for (let i = 0; i < citizens.length; i++) {
        const c = citizens[i];
        if (c.pauseTimer > 0) {
          c.pauseTimer -= dt;
          c.behaviorTimer -= dt;
          if (c.behaviorTimer <= 0) {
            c.behaviorTimer = 2.4 + Math.random() * 2.5;
            c.roleState = NPC_LIVING_CYCLE[Math.floor(Math.random() * NPC_LIVING_CYCLE.length)];
          }
          animateNpcWithLod(c.group, { state: c.roleState, speed: 0, elapsed: elapsed + i * 0.9, dt }, i);
          continue;
        }
        const wp = c.waypoints[c.wpIdx];
        const dx = wp.x - c.group.position.x;
        const dz = wp.z - c.group.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.7) {
          c.wpIdx = (c.wpIdx + 1) % c.waypoints.length;
          c.pauseTimer = 2.0 + ((i * 7) % 3) * 0.8;
          c.roleState = NPC_LIVING_CYCLE[(Math.floor(elapsed) + i) % NPC_LIVING_CYCLE.length];
          animateNpcWithLod(c.group, { state: c.roleState, speed: 0, elapsed: elapsed + i * 0.9, dt }, i);
        } else {
          const step = Math.min(dist, c.speed * dt);
          c.group.position.x += (dx / dist) * step;
          c.group.position.z += (dz / dist) * step;
          c.group.position.y = getWorldGroundY(c.group.position.x, c.group.position.z);
          c.group.rotation.y = Math.atan2(dx, dz);
          animateNpcWithLod(c.group, { state: 'walk', speed: c.speed, elapsed, dt }, i);
        }
        citizenCircles[i].x = c.group.position.x;
        citizenCircles[i].z = c.group.position.z;
      }

      // Collect Star Shards automatically on touch/walk-by
      for (const s of shards) {
        if (s.collected) continue;
        s.mesh.rotation.y = elapsed * 2.4;
        s.mesh.position.y = getWorldGroundY(s.x, s.z) + s.yOffset + Math.sin(elapsed * 3.1 + s.x) * 0.22;
        if (aladdin.position.distanceTo(s.mesh.position) < 2.2) {
          s.collected = true;
          s.mesh.visible = false;
          shardsCollected += 1;
          ctx.audio.playChime(2.5 + shardsCollected * 0.2);
          skyAtmo.spawnDust(s.mesh.position.x, s.mesh.position.y, s.mesh.position.z, 10, true);
          grantReward(15, 20);
          ctx.ui.showSubtitle(`✦ 获得星辉碎片 (${shardsCollected}/${shards.length}) · +15金币 +20经验`, 2200);
          saveNow();
        }
      }

      // Clear Sky Flight Rings
      for (const ring of skyRings) {
        if (ring.cleared) continue;
        ring.mesh.rotation.z = elapsed * 0.6;
        if (aladdin.position.distanceTo(ring.pos) < 4.2) {
          ring.cleared = true;
          ringsCleared += 1;
          (ring.mesh.material as THREE.MeshStandardMaterial).color.setHex(0xffd75e);
          (ring.mesh.material as THREE.MeshStandardMaterial).emissive.setHex(0xffa42b);
          ctx.audio.playChime(3 + ringsCleared * 0.3);
          skyAtmo.spawnDust(ring.pos.x, ring.pos.y, ring.pos.z, 14, true);
          grantReward(25, 25);
          ctx.ui.showSubtitle(`✦ 飞越云霄光环 (${ringsCleared}/${skyRings.length})！+25金币 +25经验`, 2400);
          saveNow();
        }
      }

      // Nearest Interactable Hotspot + Direct 3D Tap Raycast
      let nearest: InteractTarget | null = null;
      let bestDist = Infinity;
      for (const t of interactTargets) {
        if (!t.enabled()) continue;
        const d = aladdin.position.distanceTo(t.pos);
        const effDist = caveChallengeActive && t.id.startsWith('prop_chest_') ? d + 3.5 : d;
        if (d < t.radius && effDist < bestDist) {
          bestDist = effDist;
          nearest = t;
        }
      }

      if (!modalLocked && nearest && ctx.input.consumeInteract()) {
        nearest.onTrigger();
      } else {
        ctx.input.consumeInteract();
      }

      ctx.ui.setInteractPrompt(!modalLocked && nearest && nearest.enabled() ? nearest.label : null);

      // Check direct 3D screen tap on interactive landmarks/NPCs
      const tap = modalLocked ? null : ctx.input.consumeTap();
      if (tap && !rubModeActive) {
        const tapW = ctx.input.forceLandscapeRotated ? window.innerHeight : window.innerWidth;
        const tapH = ctx.input.forceLandscapeRotated ? window.innerWidth : window.innerHeight;
        const stageX = ctx.input.forceLandscapeRotated ? tap.clientY : tap.clientX;
        const stageY = ctx.input.forceLandscapeRotated ? window.innerWidth - tap.clientX : tap.clientY;
        tapNdc.set((stageX / tapW) * 2 - 1, -(stageY / tapH) * 2 + 1);
        raycaster.setFromCamera(tapNdc, camera);
        const candidates = interactTargets.filter((t) => t.enabled());
        const hits = raycaster.intersectObjects(
          candidates.map((c) => c.mesh),
          true
        );
        if (hits.length > 0) {
          const hitObj = hits[0].object;
          const matched = candidates.find((c) => {
            let cur: THREE.Object3D | null = hitObj;
            while (cur) {
              if (cur === c.mesh) return true;
              cur = cur.parent;
            }
            return false;
          });
          if (matched) {
            if (aladdin.position.distanceTo(matched.pos) <= matched.radius + 4.0) {
              matched.onTrigger();
            } else {
              ctx.ui.showSubtitle(`✦ 再靠近一点即可【${matched.label}】`, 1800);
            }
          }
        }
      }

      // Calm, rate-limited behind-the-back chase camera (zero spin on lateral/back/idle joystick)
      const moveVec = ctx.input.getMoveVector();
      const moveMag = Math.hypot(moveVec.x, moveVec.z);
      const isMoving = moveMag > 0.05;
      const isMovingBackward = isMoving && moveVec.z > 0.30;
      const behindYaw = Math.atan2(Math.sin(aladdin.rotation.y + Math.PI), Math.cos(aladdin.rotation.y + Math.PI));

      if (isMoving && !isMovingBackward) {
        moveHoldTimer += dt;
      } else {
        moveHoldTimer = 0;
      }

      if (!ctx.input.isCameraDragging() && ctx.input.manualOrbitCooldown <= 0 && !rubModeActive && !sittingOnBench) {
        if (isMoving && !isMovingBackward) {
          ctx.input.manualOrbit = false;
          const yawDiff = Math.atan2(Math.sin(behindYaw - ctx.input.yaw), Math.cos(behindYaw - ctx.input.yaw));
          const forwardFactor = THREE.MathUtils.clamp((-moveVec.z + 0.35) / 1.15, 0.32, 1.0);
          const ramp = THREE.MathUtils.clamp((moveHoldTimer - 0.18) / 0.25, 0, 1);
          const maxAutoRate = (flying ? 1.65 : 1.05) * forwardFactor * ramp;
          const yawStep = THREE.MathUtils.clamp(yawDiff * 1.45, -maxAutoRate, maxAutoRate) * dt;
          ctx.input.yaw = Math.atan2(Math.sin(ctx.input.yaw + yawStep), Math.cos(ctx.input.yaw + yawStep));
          if (!flying) {
            ctx.input.pitch += (0.26 - ctx.input.pitch) * Math.min(1, dt * 0.9);
          }
        }
      }

      const targetFov = flying ? 65 : aladdinState === 'run' ? 62 : aladdinState === 'pivot' ? 59 : 56;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5);
        camera.updateProjectionMatrix();
      }
      const dist = flying ? 6.4 : sittingOnBench ? 4.8 : 5.2;
      const horiz = Math.cos(ctx.input.pitch) * dist;
      const vert = Math.sin(ctx.input.pitch) * dist + (flying ? 2.1 : 1.75);
      const camX = aladdin.position.x + Math.sin(ctx.input.yaw) * horiz;
      const camZ = aladdin.position.z + Math.cos(ctx.input.yaw) * horiz;
      const camGround = getWorldGroundY(camX, camZ);
      camDesired.set(
        camX,
        Math.max(camGround + 0.75, aladdin.position.y + vert),
        camZ
      );

      // Inside Lion Cave: prevent camera from clipping outside dome walls or being occluded by gold mound / lamp pedestal
      if (aladdin.position.x > 64 && aladdin.position.y < 14) {
        const focusX = aladdin.position.x;
        const focusY = aladdin.position.y + 1.35;
        const focusZ = aladdin.position.z;
        let hitT = 1.0;
        for (let s = 1; s <= 6; s++) {
          const t = s / 6;
          const px = focusX + (camDesired.x - focusX) * t;
          const py = focusY + (camDesired.y - focusY) * t;
          const pz = focusZ + (camDesired.z - focusZ) * t;
          const moundDist =
            ((px - 83) / 4.3) ** 2 + ((Math.max(0, py - 0.35)) / 1.55) ** 2 + ((pz + 16) / 4.0) ** 2;
          const pedHit = Math.hypot(px - 83, pz + 16) < 1.75 && py < 3.1;
          if ((moundDist < 1 && py < 1.6) || pedHit) {
            hitT = Math.min(hitT, t);
            break;
          }
        }
        if (hitT < 1.0) {
          const scale = Math.max(0.58, hitT * 0.85);
          camDesired.x = focusX + (camDesired.x - focusX) * scale;
          camDesired.z = focusZ + (camDesired.z - focusZ) * scale;
          camDesired.y = Math.max(camDesired.y + 1.05, focusY + 1.65);
        }
        const dxC = (camDesired.x - 82) / 18.2;
        const dzC = (camDesired.z + 16) / 12.2;
        const dDome = Math.hypot(dxC, dzC);
        if (dDome > 1) {
          camDesired.x = 82 + (dxC / dDome) * 18.2;
          camDesired.z = -16 + (dzC / dDome) * 12.2;
        }
        if (aladdin.position.x > 75 && camDesired.z < -26.8) {
          camDesired.z = -26.8;
        }
        camDesired.y = Math.min(camDesired.y, 15.2);
      }

      camera.position.lerp(camDesired, 1 - Math.exp(-9.5 * dt));
      camera.lookAt(aladdin.position.x, aladdin.position.y + 1.25, aladdin.position.z);

      // Update Minimap & HUD telemetry ~12Hz to save mobile CPU
      uiRefreshAccum += dt;
      if (uiRefreshAccum >= 0.08) {
        uiRefreshAccum = 0;
        updateUI(elapsed);
      }
    },
    dispose: () => {
      worldDisposed = true;
      disposeSceneResources(scene);
    }
  };
}
