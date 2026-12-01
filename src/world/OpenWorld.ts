import { citizenSpeakers } from '../core/dialoguePortraits';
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
import { getMissingAssets, loadEnvModel, loadModelOrFallback } from '../core/modelLoader';
import { installDistanceLod } from '../core/distanceLod';
import {
  createCharacterBody,
  resolveHorizontalCollisions,
  stepCharacterPhysics,
  type CircleCollider,
  type ColliderBox,
  type PhysicsWorld
} from '../core/physics';
import { pbr } from '../core/pbrMaterials';
import { createWaterPhysics, type WaterSample, type WaterZone } from './WaterPhysics';
import { addOasisJetty, harborPierExitFloorY } from './PierDetails';
import { createFootprintSystem } from './Footprints';
import { STORY_STAGE, clearSaveData, loadSaveData, writeSaveData } from '../core/saveSystem';
import {
  createCarvedStonePBR,
  createCarvedWoodPBR,
  createCaveStonePBR,
  createGoldTreasurePBR,
  createMarbleTilePBR
} from '../core/textures';
import type {
  ChapterId,
  ChapterContext,
  FateNode,
  GameUI,
  OpenWorldController,
  PostcardInfo,
  QuestInfo,
  WishCardOption
} from '../core/types';
import { createContactShadow, disposeSceneResources } from '../chapters/common';
import { CombatSystem, type EnemyArchetype } from './CombatSystem';
import { SkyAndAtmosphere, type TimeMood } from './SkyAndAtmosphere';
import { GroundHeightField } from './GroundHeightField';
import { LocalPointLights } from './LocalPointLights';
import { AutoColliderBinder } from './AutoCollision';
import { EXPANSION_REGIONS, buildExpansionRegion, buildPremiumDecor, setArtColliderBinder, type ExpansionRegionId, type RegionDeps } from './Regions';
import { buildWalkableBuildings } from './WalkableBuildings';
import { sampleWalkableLandmarkFloor } from './WalkableLandmarkArt';
import { loadFittedScenePart } from './SceneModelFit';
import { createOasisVegetation, oasisGrassCoverage } from './WorldEcology';
import {
  BAZAAR_PLAZA, CARAVAN_GATE, GROVES, HARBOR_SEA, MARKET_HOUSES, MARKET_STALLS, OASIS_POOL,
  PALACE_COURT, PALACE_PAVILIONS, PATH_LAMPS, TERRACE_COURT, TERRACE_LANTERNS, TERRACE_PLANTERS, WAYSIDE_ROCKS
} from './WorldLayout';
import {
  CANYON_ANCHOR,
  HARBOR_ANCHOR,
  ROYAL_DATE_RINGS,
  RUINS_ANCHOR,
  SKY_ISLES,
  TERRAIN_SCENERY,
  WORLD_BOUND,
  WORLD_PINS,
  analyticGroundY,
  createFallbackTerrain
} from './WorldTerrain';

export { WORLD_PINS };
export { WORLD_BOUND };

/**
 * Shared support heights for player, NPC and combat placement in the active world.
 */
let activeHeightField: GroundHeightField | null = null;

/** Ambient NPC gesture cycle — module-level so the frame loop allocates nothing. */
const NPC_LIVING_CYCLE: AnimState[] = ['idle', 'look_around', 'talk', 'wave', 'stretch', 'salute'];
const expansionRegionIds = Object.keys(EXPANSION_REGIONS) as ExpansionRegionId[];
const PALACE_BENCH = { x: -5.7, y: 2.8, z: -71.9 };
const PALACE_TUNNEL_EXIT = { x: -11.6, z: -72.0 };
const CAVE_WIND_WINDOW = { x: 66.2, y: 11.4, z: -16, clearRadius: 2.07 };
const CAVE_LIGHT_EXIT = { x: 72, z: -28.5, halfOpening: 2.1 };
const PALACE_DATE_COURT = { x: 12, z: -55, y: PALACE_COURT.y };
const PALACE_APPROACH_HINT = '✦ 已抵白玉王宫！请选择四路破局之一：秘法碎柱 / 星夜高窗 / 腰牌正门 / 遗迹密道。';
const OASIS_DOCK_CHEST = { x: 44.15, z: 5.35 };

function isInLionCaveArea(x: number, z: number): boolean {
  return x > 64 && x < 108 && Math.abs(z + 16) < 16.5;
}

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
  /** Sky-island shards use an absolute Y instead of ground + offset */
  absoluteY?: boolean;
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

/**
 * Height of the continuous terrain and authored walkable platforms.
 */
export function getWorldGroundY(x: number, z: number): number {
  return activeHeightField ? activeHeightField.getY(x, z) : analyticGroundY(x, z);
}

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
  // Poly Haven CC0 brown brick (brown_brick_02) instead of a 256px canvas pattern.
  const wallMat = pbr({ id: 'brick', repeat: 2, normalStrength: 0.9, roughness: 0.88 }, 0xb08050);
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
  let worldDisposed = false;
  const restoreDistanceLod = installDistanceLod(scene);
  const pointLights = new LocalPointLights(scene);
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

  // --- 1. ART-DRIVEN TERRAIN + BAKED HEIGHT FIELD (420m x 420m) ---
  const colliders: ColliderBox[] = [];
  // Generated architecture has no authored collision, so bake AABBs from the art itself.
  // This is what stops the player walking through GLB buildings.
  const autoColliderBinder = new AutoColliderBinder(colliders);
  setArtColliderBinder((holder) => {
    if (worldDisposed) return;
    // Defer a frame so the swapped-in mesh has final matrices.
    autoColliderBinder.bind(holder, undefined, 60);
  });
  const circles: CircleCollider[] = [];

  // Use the rendered terrain triangles immediately, including before region art streams.
  const terrain = createFallbackTerrain();
  const heightField = new GroundHeightField(terrain.getY);
  activeHeightField = heightField;
  scene.add(terrain.mesh);
  const oasisVegetation = createOasisVegetation(terrain.getY);
  scene.add(oasisVegetation.group);

  let waterAccum = 0;
  let printAccum = 0;
  let swimTilt = 0;
  let playerWaterMode: WaterSample['mode'] = 'dry';
  let swimIdleTime = 0;
  let swimPropelling = false;
  let swimSubmersion = 0;
  let drowningTick = 0;
  let warnedAboutSinking = false;
  let printFlip = 1;
  for (const item of TERRAIN_SCENERY) {
    void loadEnvModel(item.name, item.height, () => new THREE.Group(), item.rotY).then((model) => {
      if (worldDisposed || !model.userData.isCustomGlb) return;
      model.name = item.name;
      model.position.set(item.x, getWorldGroundY(item.x, item.z) - item.sink, item.z);
      scene.add(model);
      addObjectBoxCollider(model, 0.35);
    });
  }

  /** Convex story-prop collider in world space. */
  function pushStoryBoxCollider(x: number, z: number, halfX: number, halfZ: number, maxY: number, minY?: number): ColliderBox {
    const collider = { minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ, maxY, minY };
    colliders.push(collider);
    return collider;
  }

  // --- 2. ARCHITECTURAL PAVED PLAZAS, TERRACES & RAMPS ---
  // Poly Haven CC0 cobblestone paving for the bazaar lanes and plaza.
  const cobbleMat = pbr({ id: 'cobblestone_pave', repeat: 11, normalStrength: 1.0, roughness: 0.86 }, 0xc9c2b4);
  const wallMat = pbr({ id: 'brick', repeat: 3, normalStrength: 0.85, roughness: 0.88 }, 0xb08050);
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

  // Central bazaar court. Roads outside the court are drawn on the continuous terrain.
  const plazaDisc = new THREE.Mesh(new THREE.CylinderGeometry(BAZAAR_PLAZA.radius, BAZAAR_PLAZA.radius, 0.16, 48), cobbleMat);
  plazaDisc.name = 'bazaar-court-floor';
  plazaDisc.position.set(0, BAZAAR_PLAZA.y - 0.08, 0);
  plazaDisc.receiveShadow = true;
  scene.add(plazaDisc);
  heightField.registerDisc(0, 0, BAZAAR_PLAZA.radius, BAZAAR_PLAZA.y, 48);

  // Western Old Town Rooftop Terrace + Flush Ramp
  const terrace = TERRACE_COURT;
  const terraceBox = new THREE.Mesh(new THREE.BoxGeometry(terrace.width, terrace.y, terrace.depth), carvedMat);
  terraceBox.position.set(terrace.x, terrace.y * 0.5, terrace.z);
  terraceBox.castShadow = true;
  terraceBox.receiveShadow = true;
  scene.add(terraceBox);
  let terraceArtFloor: ((x: number, z: number) => number) | null = null;
  heightField.registerPlatform(terrace.x - terrace.width / 2, terrace.x + terrace.width / 2,
    terrace.z - terrace.depth / 2, terrace.z + terrace.depth / 2, () => terraceArtFloor ? -Infinity : terrace.y);
  const terraceRamp = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.45, 16), cobbleMat);
  terraceRamp.name = 'terrace-ramp-floor';
  terraceRamp.position.set(-29.5, 1.36, -10);
  terraceRamp.rotation.z = -Math.atan2(3.2, 13);
  terraceRamp.receiveShadow = true;
  terraceRamp.castShadow = true;
  scene.add(terraceRamp);
  terraceRamp.updateMatrixWorld();
  const rampHigh = terraceRamp.localToWorld(new THREE.Vector3(-6.8, 0.225, 0));
  const rampLow = terraceRamp.localToWorld(new THREE.Vector3(6.8, 0.225, 0));
  heightField.registerPlatform(rampHigh.x, rampLow.x, -18, -2,
    (x) => terraceArtFloor ? -Infinity
      : THREE.MathUtils.lerp(rampHigh.y, rampLow.y, (x - rampHigh.x) / (rampLow.x - rampHigh.x)));
  const terraceParapet = [
    pushStoryBoxCollider(-60, -10, 0.6, 12.2, 5),
    pushStoryBoxCollider(-48, -22, 12.2, 0.6, 5),
    pushStoryBoxCollider(-48, 2, 12.2, 0.6, 5)
  ];
  const terraceWestEdge = -58.2;
  const terraceToe = -22.8;
  heightField.registerPlatform(terraceWestEdge, terraceToe, -20.55, 0.55, (x, z) => {
    const halfLane = x > -36.5 ? 9.55 : 10.55;
    return Math.abs(z - terrace.z) <= halfLane ? terraceArtFloor?.(x, z) ?? -Infinity : -Infinity;
  });
  void loadFittedScenePart('moonlight_terrace_ramp_v30', 37.6, 5.68, 24, -Math.PI / 2).then((model) => {
    if (worldDisposed || !model) return;
    model.position.set(-41.6, -0.035, terrace.z);
    const floor = sampleWalkableLandmarkFloor(model);
    if (!Number.isFinite(floor(-23.45, terrace.z)) || Math.abs(floor(terrace.x, terrace.z) - terrace.y) > 0.08) return;
    terraceArtFloor = floor;
    scene.add(model);
    terraceBox.visible = terraceRamp.visible = false;
    Object.assign(terraceParapet[0], { minX: -59.55, maxX: terraceWestEdge, minZ: -21, maxZ: 1 });
    Object.assign(terraceParapet[1], { minX: -59.55, maxX: -36.5, minZ: -21.7, maxZ: -20.55 });
    Object.assign(terraceParapet[2], { minX: -59.55, maxX: -36.5, minZ: 0.55, maxZ: 1.7 });
    for (const side of [-1, 1]) {
      const railZ = terrace.z + side * 10.05;
      const railBounds = [-36.5, -33, -29.5, -26, -23.3];
      for (let i = 1; i < railBounds.length; i++) {
        const west = railBounds[i - 1];
        const east = railBounds[i];
        const baseY = Math.max(0, floor(east, terrace.z));
        const topY = floor(west, terrace.z) + 0.85;
        pushStoryBoxCollider((west + east) / 2, railZ, (east - west) / 2, 0.5, topY, baseY - 0.12);
      }
    }
  });

  // Northern Marble Palace Platform + Grand 14-Step Staircase & Gold Balustrades
  const palace = PALACE_COURT;
  const palaceBase = new THREE.Mesh(new THREE.BoxGeometry(palace.width, palace.y, palace.depth), marbleMat);
  palaceBase.position.set(palace.x, palace.y * 0.5, palace.z);
  palaceBase.receiveShadow = true;
  palaceBase.castShadow = true;
  palaceBase.name = 'palace-court-floor';
  scene.add(palaceBase);
  heightField.registerPlatform(palace.x - palace.width / 2, palace.x + palace.width / 2,
    palace.z - palace.depth / 2, palace.z + palace.depth / 2, palace.y);
  const palaceTunnelExit = new THREE.Group();
  palaceTunnelExit.name = 'palace-star-tunnel-exit';
  palaceTunnelExit.position.set(PALACE_TUNNEL_EXIT.x, palace.y, PALACE_TUNNEL_EXIT.z);
  const tunnelCover = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.46, 0.17, 12), carvedMat);
  tunnelCover.position.y = -0.044;
  tunnelCover.receiveShadow = true;
  const tunnelInlay = new THREE.Mesh(new THREE.TorusGeometry(1.23, 0.035, 6, 24),
    new THREE.MeshStandardMaterial({ color: 0xcab16b, emissive: 0x176d76, emissiveIntensity: 0.34, metalness: 0.64, roughness: 0.41 }));
  tunnelInlay.rotation.x = -Math.PI / 2;
  tunnelInlay.position.y = 0.05;
  palaceTunnelExit.add(tunnelCover, tunnelInlay);
  palaceTunnelExit.visible = false;
  scene.add(palaceTunnelExit);
  const stepDepth = 13 / 14;
  const riser = pbr({ id: 'sandstone', repeat: 2, normalStrength: 0.58, roughness: 0.86 }, 0xbda17f);
  const stepMaterials = [riser, riser, marbleMat, riser, riser, riser];
  const fallbackStairway = new THREE.Group();
  scene.add(fallbackStairway);
  let stairArtFloor: ((x: number, z: number) => number) | null = null;
  for (let s = 0; s < 14; s++) {
    const stepTop = (s + 1) * 0.2;
    const stepZ = -36 - (s + 0.5) * stepDepth;
    const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(18, stepTop, stepDepth), stepMaterials);
    stepMesh.position.set(0, stepTop * 0.5, stepZ);
    stepMesh.name = `palace-step-${s + 1}`;
    stepMesh.receiveShadow = true;
    stepMesh.castShadow = true;
    fallbackStairway.add(stepMesh);
  }
  heightField.registerPlatform(-9, 9, -49.06, -35.94, (x, z) => {
    if (stairArtFloor) return Math.abs(x) <= 8.05 ? stairArtFloor(x, z) : -Infinity;
    return z >= -49 && z <= -36 ? Math.min(14, Math.floor((-36 - z) / stepDepth) + 1) * 0.2 : -Infinity;
  });
  for (const bx of [-9.2, 9.2]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.75, 13.6), marbleMat);
    rail.position.set(bx, 1.62, -42.5);
    rail.rotation.x = Math.atan2(2.8, 13);
    rail.castShadow = true;
    fallbackStairway.add(rail);
  }
  void loadFittedScenePart('palace_grand_staircase_v30', 19.2, 3.58, 13.12, -Math.PI / 2).then((model) => {
    if (worldDisposed || !model) return;
    model.position.set(0, -0.015, -42.5);
    const floor = sampleWalkableLandmarkFloor(model);
    if (!Number.isFinite(floor(0, -36.35)) || Math.abs(floor(0, -48.85) - palace.y) > 0.15) return;
    stairArtFloor = floor;
    scene.add(model);
    fallbackStairway.visible = false;
    for (const railX of [-8.65, 8.65]) {
      for (let i = 0; i < 4; i++) {
        const south = -36.18 - i * 3.2;
        const north = south - 3.2;
        pushStoryBoxCollider(railX, (south + north) / 2, 0.6, 1.6, floor(0, north) + 0.86,
          floor(0, south) - 0.15);
      }
    }
  });
  buildWalkableBuildings(scene, heightField, colliders, carvedMat, marbleMat);

  // Eastern Oasis Animated Realistic Water Basin + Coastal Sandstone Rocks & Reeds
  // ---- Water physics: depth sampling, wading wakes, swimming ----
  const waterZones: WaterZone[] = ([['oasis', OASIS_POOL], ['sea', HARBOR_SEA]] as const).map(([id, water]) => ({
    id,
    surfaceY: water.surfaceY,
    bedY: id === 'sea' ? (x, z) => Math.max(terrain.getY(x, z), harborPierExitFloorY(x, z)) : terrain.getY,
    contains: (x, z) => (x - water.x) ** 2 + (z - water.z) ** 2 < water.radius ** 2
  }));
  const waterPhysics = createWaterPhysics({ zones: waterZones, swimDepth: 1.15 });
  scene.add(waterPhysics.group);

  // ---- Footprints in sand, scuffs on stone, dust puffs on take-off / landing ----
  const footprints = createFootprintSystem();
  scene.add(footprints.group);
  const groundKindAt = (x: number, z: number): 'sand' | 'stone' => {
    if (Math.hypot(x, z) < BAZAAR_PLAZA.radius) return 'stone';
    if (z > 92 && z < 118 && Math.abs(x) < 36) return 'stone'; // harbour quay
    return 'sand';
  };

  const oasisWater = skyAtmo.createOasisWaterSystem(OASIS_POOL.radius, 'oasis', OASIS_POOL.depth);
  oasisWater.position.set(OASIS_POOL.x, OASIS_POOL.surfaceY, OASIS_POOL.z);
  scene.add(oasisWater);

  addOasisJetty(scene, heightField, circles, terrain.getY);
  const shoreRockMat = new THREE.MeshStandardMaterial({ color: 0x9b7e5b, roughness: 0.88 });
  // Keep the shore rocks clear of both the caravan path and the jetty approach.
  const shoreRockAngles = [0.35, 1.24, 3.15, 3.49, 4.22, 5.59];
  for (const [i, a] of shoreRockAngles.entries()) {
    const rx = OASIS_POOL.x + Math.cos(a) * OASIS_POOL.radius;
    const rz = OASIS_POOL.z + Math.sin(a) * OASIS_POOL.radius;
    const ry = getWorldGroundY(rx, rz);
    const radius = 0.65 + (i % 3) * 0.2;
    const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(radius, 0), shoreRockMat);
    boulder.scale.set(1.3, 0.72, 1.1);
    boulder.position.set(rx, ry + 0.15, rz);
    boulder.rotation.y = a;
    boulder.castShadow = true;
    boulder.receiveShadow = true;
    scene.add(boulder);
    circles.push({ x: rx, z: rz, radius: radius * 1.16, maxY: ry + 0.15 + radius * 0.72 });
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
  const caveSealSize = { width: 8.6, height: 7.6, depth: 1.4 };
  const caveSealDoor = new THREE.Group();
  caveSealDoor.name = 'lion-cave-portcullis';
  caveSealDoor.position.set(66.5, 11.8, -16);
  const caveSealFallback = new THREE.Mesh(
    new THREE.BoxGeometry(caveSealSize.depth, caveSealSize.height, caveSealSize.width),
    new THREE.MeshStandardMaterial({ map: carvedPBR.map, roughness: 0.88 })
  );
  caveSealFallback.castShadow = true;
  caveSealDoor.add(caveSealFallback);
  scene.add(caveSealDoor);
  const caveSealCollider: ColliderBox = {
    minX: caveSealDoor.position.x - caveSealSize.depth / 2,
    maxX: caveSealDoor.position.x + caveSealSize.depth / 2,
    minZ: caveSealDoor.position.z - caveSealSize.width / 2,
    maxZ: caveSealDoor.position.z + caveSealSize.width / 2,
    maxY: -Infinity
  };
  colliders.push(caveSealCollider);
  void loadFittedScenePart('lion_cave_portcullis', caveSealSize.depth, caveSealSize.height, caveSealSize.width, -Math.PI / 2)
    .then((door) => {
      if (!door || worldDisposed) return;
      door.position.y = -caveSealSize.height / 2;
      caveSealDoor.add(door);
      caveSealFallback.visible = false;
    });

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
  highWindowFrame.position.set(CAVE_WIND_WINDOW.x, CAVE_WIND_WINDOW.y, CAVE_WIND_WINDOW.z);
  highWindowFrame.rotation.y = Math.PI / 2;
  scene.add(highWindowFrame);
  const highWindowMasonry = new THREE.Group();
  const highWindowColliders: { collider: ColliderBox; top: number }[] = [];
  for (const [y, height] of [[8.53, 0.46], [14.48, 0.48]]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.88, height, 10.5), carvedMat);
    beam.position.set(CAVE_WIND_WINDOW.x, y, CAVE_WIND_WINDOW.z);
    beam.castShadow = true;
    highWindowMasonry.add(beam);
    highWindowColliders.push({
      collider: pushStoryBoxCollider(CAVE_WIND_WINDOW.x, CAVE_WIND_WINDOW.z, 0.44, 5.25, -Infinity, y - height / 2),
      top: y + height / 2
    });
  }
  for (const side of [-1, 1]) {
    const z = CAVE_WIND_WINDOW.z + side * 4.79;
    const foot = getWorldGroundY(CAVE_WIND_WINDOW.x, z) - 0.1;
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.88, 14.68 - foot, 0.82), carvedMat);
    pillar.position.set(CAVE_WIND_WINDOW.x, (foot + 14.68) / 2, z);
    pillar.castShadow = true;
    highWindowMasonry.add(pillar);
    highWindowColliders.push({ collider: pushStoryBoxCollider(CAVE_WIND_WINDOW.x, z, 0.44, 0.41, -Infinity, foot), top: 14.68 });
  }
  scene.add(highWindowMasonry);

  const highWindowSeal = new THREE.Mesh(
    new THREE.CircleGeometry(2.45, 24),
    new THREE.MeshBasicMaterial({ color: 0xff7e4a, transparent: true, opacity: 0.24, side: THREE.DoubleSide })
  );
  highWindowSeal.position.copy(highWindowFrame.position);
  highWindowSeal.rotation.y = Math.PI / 2;
  highWindowSeal.visible = false;
  scene.add(highWindowSeal);

  const windChimeProp = new THREE.Group();
  const chimeBarMat = new THREE.MeshStandardMaterial({ color: 0xffdc76, emissive: 0x8c5c12, metalness: 0.86, roughness: 0.22 });
  const chimeDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 12), chimeBarMat);
  windChimeProp.add(chimeDisc);
  const chimeCord = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.68, 6), chimeBarMat);
  chimeCord.position.y = 0.87;
  windChimeProp.add(chimeCord);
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
  const safetyLedgeSupports = new THREE.Group();
  const safetyLedgeColliders: CircleCollider[] = [];
  for (const x of [77.55, 80.45]) {
    const z = -12.5;
    const base = getWorldGroundY(x, z) - 0.08;
    const top = caveSafetyLedge.position.y - 0.31;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.61, 0.85, top - base, 6), carvedMat);
    leg.position.set(x, (top + base) / 2, z);
    leg.castShadow = true;
    leg.receiveShadow = true;
    safetyLedgeSupports.add(leg);
    const collider = { x, z, radius: 0.73, minY: base, maxY: -Infinity };
    circles.push(collider);
    safetyLedgeColliders.push(collider);
  }
  scene.add(safetyLedgeSupports);
  heightField.registerPlatform(76.7, 81.3, -14.6, -10.4, () => caveSafetyLedge.visible ? 4.35 : -Infinity, true);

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
  function createBronzeMirrorMesh(x: number, z: number, pedestalMaterial = mirrorPedMat): THREE.Group {
    const g = new THREE.Group();
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.95, 1.2, 10), pedestalMaterial);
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
    g.visible = false;
    scene.add(g);
    return g;
  }
  const mirror1Obj = createBronzeMirrorMesh(78.0, -9.8);
  const mirror2Obj = createBronzeMirrorMesh(89.0, -20.2);
  const caveMirrorColliders = [mirror1Obj, mirror2Obj].map(({ position }) => ({
    x: position.x, z: position.z, radius: 0.93, minY: position.y, maxY: -Infinity
  }));
  circles.push(...caveMirrorColliders);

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
  const stepMat = new THREE.MeshStandardMaterial({ color: 0x85b9a8, emissive: 0x176d5c, emissiveIntensity: 0.4, roughness: 0.75 });
  for (let s = 0; s < 5; s++) {
    const x = 92 - s * 1.4;
    const z = -23.5 - s;
    const step = new THREE.Mesh(new THREE.BoxGeometry(2.25, 0.19, 1.48), stepMat);
    step.rotation.y = Math.atan2(1.4, 1);
    step.position.set(x, getWorldGroundY(x, z) + 0.02, z);
    secretChamberGroup.add(step);
  }
  const muralTex = new THREE.TextureLoader().load('./textures/mural_genie_chimes.jpg');
  muralTex.colorSpace = THREE.SRGBColorSpace;
  const muralFrame = new THREE.Mesh(
    new THREE.BoxGeometry(6.4, 3.8, 0.35),
    new THREE.MeshStandardMaterial({ color: 0xb88438, roughness: 0.4, metalness: 0.5 })
  );
  muralFrame.position.set(85.5, 3.0, -28.2);
  const muralFoot = getWorldGroundY(85.5, -28.2) - 0.09;
  const muralWall = new THREE.Mesh(new THREE.BoxGeometry(6.9, 5.25 - muralFoot, 0.8), carvedMat);
  muralWall.position.set(85.5, (muralFoot + 5.25) / 2, -28.48);
  muralWall.castShadow = true;
  muralWall.receiveShadow = true;
  const muralPainting = new THREE.Mesh(
    new THREE.PlaneGeometry(5.8, 3.25),
    new THREE.MeshStandardMaterial({ map: muralTex, emissive: 0x3b2a14, emissiveIntensity: 0.45, roughness: 0.5 })
  );
  muralPainting.position.set(85.5, 3.0, -28.0);
  const muralLight = pointLights.create(0xffcf74, 20, 16);
  muralLight.position.set(85.5, 4.4, -25.4);

  // Glowing emerald-gold floor runes guiding from Mural -> Side Exit Portal (72, 2.0, -28.5)
  const guideRuneMat = new THREE.MeshStandardMaterial({ color: 0x52ffca, emissive: 0x1cb88a, emissiveIntensity: 0.85 });
  for (let gIdx = 0; gIdx < 5; gIdx++) {
    const x = 84 - gIdx * 2.75;
    const z = -27.2 - gIdx * 0.3;
    const rune = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.54, 0.07, 12), guideRuneMat);
    rune.position.set(x, getWorldGroundY(x, z) + 0.025, z);
    secretChamberGroup.add(rune);
  }
  const caveExitFloor = getWorldGroundY(CAVE_LIGHT_EXIT.x, CAVE_LIGHT_EXIT.z) - 0.1;
  const secretExitStonework = createHollowHorseshoeArch(6.8, 5.25, 0.85, carvedMat, CAVE_LIGHT_EXIT.halfOpening * 2 / 6.8, 0.86);
  secretExitStonework.position.set(CAVE_LIGHT_EXIT.x, caveExitFloor, CAVE_LIGHT_EXIT.z);
  secretExitStonework.rotation.y = Math.PI / 2;
  const secretExitPortal = new THREE.Mesh(
    new THREE.TorusGeometry(2.15, 0.24, 10, 28),
    new THREE.MeshStandardMaterial({ color: 0x5affc8, emissive: 0x20d696, emissiveIntensity: 1.0 })
  );
  secretExitPortal.position.set(CAVE_LIGHT_EXIT.x + 0.46, caveExitFloor + 2.28, CAVE_LIGHT_EXIT.z);
  secretExitPortal.rotation.y = Math.PI / 2;
  const secretExitCore = new THREE.Mesh(
    new THREE.CircleGeometry(1.95, 24),
    new THREE.MeshBasicMaterial({ color: 0x8effdf, transparent: true, opacity: 0.32, side: THREE.DoubleSide })
  );
  secretExitCore.position.copy(secretExitPortal.position);
  secretExitCore.rotation.y = Math.PI / 2;
  const secretExitLight = pointLights.create(0x4bffc4, 18, 13);
  secretExitLight.position.set(72, 2.6, -27.5);
  secretChamberGroup.add(muralWall, muralFrame, muralPainting, muralLight, secretExitStonework, secretExitPortal, secretExitCore, secretExitLight);
  secretChamberGroup.visible = false;
  scene.add(secretChamberGroup);
  const lightRouteWalls = [
    { collider: pushStoryBoxCollider(85.5, -28.48, 3.45, 0.4, -Infinity, muralFoot), top: 5.25 },
    ...[-1, 1].map((side) => ({
      collider: pushStoryBoxCollider(CAVE_LIGHT_EXIT.x, CAVE_LIGHT_EXIT.z + side * 2.75, 0.425, 0.65, -Infinity, caveExitFloor),
      top: caveExitFloor + 5.25
    }))
  ];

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
    heightField.registerDisc(83, -16, rt, py + h / 2, 24);
  }

  const lampPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.12, 1.3, 12), carvedMat);
  lampPedestal.position.set(83, 1.43, -16);
  lampPedestal.castShadow = true;
  scene.add(lampPedestal);
  circles.push({ x: 83, z: -16, radius: 1.07, minY: 0.78, maxY: 2.24 });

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

  const lampRimLight = pointLights.create(0x8ff8ff, 14, 10);
  lampRimLight.position.set(83, 3.4, -16);
  scene.add(lampRimLight);

  const caveLight = pointLights.create(0xffcb6e, 22, 34);
  caveLight.position.set(83, 9.5, -16);
  scene.add(caveLight);
  const caveGodRay = createGodRayCone(11, 3.2, 0xffd77d);
  (caveGodRay.material as THREE.MeshBasicMaterial).opacity = 0.12;
  caveGodRay.position.set(83, 7.2, -16);
  scene.add(caveGodRay);

  // Hollow Palace & Bazaar Arches with world-space stone pier colliders (doorway center stays passable)
  function addObjectBoxCollider(obj: THREE.Object3D, inset = 0.25, padY = 0.35): void {
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    colliders.push({
      minX: box.min.x + inset,
      maxX: box.max.x - inset,
      minZ: box.min.z + inset,
      maxZ: box.max.z - inset,
      minY: box.min.y,
      maxY: box.max.y + padY
    });
  }

  function placeGateway(x: number, z: number, yaw: number, width: number, height: number, depth: number, opening: number) {
    const arch = createHollowHorseshoeArch(width, height, depth, wallMat, opening, 0.79);
    const y = getWorldGroundY(x, z);
    arch.position.set(x, y, z);
    arch.rotation.y = yaw;
    scene.add(arch);
    const pierOffset = width * (1 + opening) * 0.25;
    const pierWidth = width * (1 - opening) * 0.5;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const halfX = (Math.abs(c) * pierWidth + Math.abs(s) * depth) / 2;
    const halfZ = (Math.abs(s) * pierWidth + Math.abs(c) * depth) / 2;
    const piers = [-1, 1].map((side) =>
      pushStoryBoxCollider(x + side * pierOffset * c, z - side * pierOffset * s, halfX, halfZ, y + height, y - 0.05));
    return { arch, piers, y };
  }

  const palaceGateway = placeGateway(0, -49.25, 0, 9.0, 6.7, 1.4, 0.66);
  void loadFittedScenePart('palace_main_gate_v30', 9, 6.7, 1.65, Math.PI / 2).then((model) => {
    if (worldDisposed || !model) return;
    model.position.set(0, palaceGateway.y - 0.025, -49.25);
    model.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      part.castShadow = true;
      part.name = model.name;
    });
    scene.add(model);
    palaceGateway.arch.visible = false;
    Object.assign(palaceGateway.piers[0], { maxX: -2.47, minZ: -50.075, maxZ: -48.425 });
    Object.assign(palaceGateway.piers[1], { minX: 2.47, minZ: -50.075, maxZ: -48.425 });
  });
  placeGateway(-14, -56, Math.PI / 4, 5.6, 4.8, 1.18, 0.66);
  placeGateway(14, -62.5, 0, 5.6, 4.8, 1.18, 0.66);
  placeGateway(-21, -9.25, Math.PI / 2, 6.8, 5.45, 1.3, 0.64);
  placeGateway(25, -8, Math.PI / 2, 6.8, 5.45, 1.3, 0.64);
  const caravanGate = CARAVAN_GATE;
  const bazaarGateway = placeGateway(caravanGate.x, caravanGate.z, 0, caravanGate.width, caravanGate.height, caravanGate.depth, 0.68);
  const bazaarGateDepth = 2.1;
  void loadFittedScenePart('bazaar_south_gate_v30', caravanGate.width, caravanGate.height, bazaarGateDepth, Math.PI / 2)
    .then((art) => {
      if (!art || worldDisposed) return;
      const openingHalfWidth = caravanGate.width * 0.24;
      art.position.set(caravanGate.x, bazaarGateway.y - 0.05, caravanGate.z);
      scene.add(art);
      bazaarGateway.arch.visible = false;
      const minZ = caravanGate.z - bazaarGateDepth / 2;
      const maxZ = caravanGate.z + bazaarGateDepth / 2;
      Object.assign(bazaarGateway.piers[0], { maxX: caravanGate.x - openingHalfWidth, minZ, maxZ });
      Object.assign(bazaarGateway.piers[1], { minX: caravanGate.x + openingHalfWidth, minZ, maxZ });
    });

  // Elevated Marble Palace Parapet Boundaries (carpet can fly over maxY)
  colliders.push(
    { minX: -23.5, maxX: 23.5, minZ: -86.6, maxZ: -85.4, maxY: 4.6 },
    { minX: -23.6, maxX: -22.4, minZ: -86.2, maxZ: -48.8, maxY: 4.6 },
    { minX: 22.4, maxX: 23.6, minZ: -86.2, maxZ: -48.8, maxY: 4.6 },
    { minX: -23.2, maxX: -9.6, minZ: -49.6, maxZ: -48.4, maxY: 4.6 },
    { minX: 9.6, maxX: 23.2, minZ: -49.6, maxZ: -48.4, maxY: 4.6 }
  );

  // Smooth circular collider around central lamp pedestal ONLY (raised stepped dais remains walkable!)
  circles.push({ x: 83, z: -16, radius: 1.15, maxY: 2.6 });

  // Palace Carpet Runner leading to Dawn Balcony
  const palaceRunner = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 0.04, 22.8),
    new THREE.MeshStandardMaterial({ color: 0x8f2447, roughness: 0.72 })
  );
  palaceRunner.position.set(0, 2.82, -62);
  palaceRunner.receiveShadow = true;
  scene.add(palaceRunner);

  // The ritual surface meets the lamp base at y=4.35.
  const shrineTable = new THREE.Group();
  shrineTable.name = 'terrace-altar';
  shrineTable.position.set(-48, terrace.y, -11);
  const shrineLayers = [
    { width: 2.18, height: 0.19, depth: 1.74, centerY: 0.095, material: marbleMat },
    { width: 1.68, height: 0.77, depth: 1.26, centerY: 0.575, material: carvedMat },
    { width: 2.12, height: 0.19, depth: 1.68, centerY: 1.055, material: marbleMat }
  ];
  for (const { width, height, depth, centerY, material } of shrineLayers) {
    const layer = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    layer.name = shrineTable.name;
    layer.position.y = centerY;
    layer.castShadow = layer.receiveShadow = true;
    shrineTable.add(layer);
  }
  scene.add(shrineTable);
  pushStoryBoxCollider(-48, -11, 1.09, 0.87, terrace.y + 1.15, terrace.y);

  const terraceSoil = new THREE.MeshStandardMaterial({ color: 0x5d422b, roughness: 1 });
  for (const { x, z, model: treeModel, height, yaw } of TERRACE_PLANTERS) {
    if (treeModel === 'tree_olive_courtyard') {
      void loadEnvModel(treeModel, height, createFallbackPalm, yaw).then((tree) => {
        if (worldDisposed) return;
        const base = terrace.y - 0.025;
        tree.name = 'terrace-olive-planter';
        tree.position.set(x, base, z);
        scene.add(tree);
        if (!tree.userData.isCustomGlb) {
          circles.push({ x, z, radius: 0.3, maxY: base + height });
          return;
        }

        const halfWidth = height * 0.259;
        const halfDepth = height * 0.263;
        const top = base + height * 0.273;
        pushStoryBoxCollider(x, z, halfWidth, halfDepth, top, base);
        heightField.registerPlatform(x - halfWidth, x + halfWidth, z - halfDepth, z + halfDepth, top, true);
        circles.push({ x, z, radius: height * 0.14, minY: top, maxY: base + height });
      });
      continue;
    }
    const planter = new THREE.Mesh(new THREE.CylinderGeometry(1.04, 0.87, 0.52, 12), carvedMat);
    planter.name = 'terrace-planter';
    planter.position.set(x, terrace.y + 0.26, z);
    planter.castShadow = planter.receiveShadow = true;
    const bed = new THREE.Mesh(new THREE.CircleGeometry(0.88, 24), terraceSoil);
    bed.rotation.x = -Math.PI / 2;
    bed.position.y = 0.261;
    bed.receiveShadow = true;
    planter.add(bed);
    scene.add(planter);
    circles.push({ x, z, radius: 1.04, maxY: terrace.y + 0.52 });
    void loadEnvModel(treeModel, height, createFallbackPalm, yaw).then((tree) => {
      if (worldDisposed) return;
      tree.name = 'terrace-planter-tree';
      tree.position.set(x, terrace.y + 0.50, z);
      scene.add(tree);
      circles.push({ x, z, radius: 0.3, maxY: terrace.y + 0.5 + height });
    });
  }
  for (const [x, z] of TERRACE_LANTERNS) {
    void loadEnvModel('street_lantern', 0.62, () => new THREE.Group(), Math.PI / 8).then((lantern) => {
      if (worldDisposed || !lantern.userData.isCustomGlb) return;
      lantern.name = 'terrace-floor-light';
      lantern.position.set(x, terrace.y, z);
      scene.add(lantern);
      circles.push({ x, z, radius: 0.15, maxY: terrace.y + 0.62 });
      const light = pointLights.create(0xffb454, 6, 8);
      light.position.set(x, terrace.y + 0.5, z);
      scene.add(light);
      skyAtmo.registerLanternLight(light, 6);
    });
  }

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
  // Water pitch is relative to the player's heading.
  aladdin.rotation.order = 'YXZ';
  const motionMode = new URLSearchParams(location.search).get('motion');
  const comparisonMode = motionMode === 'preview' || motionMode === 'legacy';
  const heroMotion = motionMode === 'legacy'
    ? undefined
    : await import('../core/aladdinMotion').then(({ AladdinMotion }) => AladdinMotion.create(aladdin)).catch((error) => {
        console.warn('Could not load Aladdin motion clips', error);
        return undefined;
      });
  aladdin.userData.heroMotion = heroMotion;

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
  const propHandHeight: Record<NpcPropKind, number> = {
    lute: 0.19, carpet: 0.04, staff: 0.92, astrolabe: 0, basket: 0.13, lantern: 0.14, jug: 0.12, scroll: 0.03
  };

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
      g.rotation.z = 0.45;
    } else if (kind === 'carpet') {
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.75, 10), clothM);
      roll.rotation.z = Math.PI * 0.35;
      g.add(roll);
    } else if (kind === 'staff') {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 1.78, 8), woodM);
      pole.position.y = 0.89;
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), new THREE.MeshBasicMaterial({ color: 0x5effe4 }));
      orb.position.y = 1.82;
      g.add(pole, orb);
    } else if (kind === 'astrolabe') {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.018, 6, 16), goldM);
      const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), new THREE.MeshBasicMaterial({ color: 0xffd77d }));
      g.add(ring, inner);
    } else if (kind === 'basket') {
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.11, 0.16, 10), woodM);
      const spice = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.09, 10), new THREE.MeshStandardMaterial({ color: 0xd94e28, roughness: 0.7 }));
      spice.position.y = 0.1;
      g.add(bowl, spice);
    } else if (kind === 'lantern') {
      const cap = new THREE.CylinderGeometry(0.048, 0.05, 0.022, 8);
      const top = new THREE.Mesh(cap, goldM);
      top.position.y = 0.06;
      const base = new THREE.Mesh(cap, goldM);
      base.position.y = -0.06;
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.006, 6, 12), goldM);
      handle.position.y = 0.101;
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.038, 0.1, 8), new THREE.MeshBasicMaterial({ color: 0xffcf64 }));
      g.add(top, base, handle, core);
    } else if (kind === 'jug') {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 0.28, 10), new THREE.MeshStandardMaterial({ color: 0xc26d3d, roughness: 0.65 }));
      g.add(pot);
    } else {
      const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.34, 8), new THREE.MeshStandardMaterial({ color: 0xf4e3b8, roughness: 0.7 }));
      scroll.rotation.x = Math.PI * 0.35;
      g.add(scroll);
    }
    return g;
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
      const handName = propKind === 'jug' || propKind === 'carpet' ? 'L_Hand' : 'R_Hand';
      const hand = holder.userData.rig?.bones[handName] as THREE.Object3D | undefined;
      if (hand) {
        const prop = createNpcAccessory(propKind);
        holder.userData.propAdded = true;
        holder.userData.heldProp = { object: prop, hand, gripHeight: propHandHeight[propKind] };
        holder.add(prop);
        updateNpcAccessory(holder);
      }
    }
  }

  function updateNpcAccessory(holder: THREE.Group): void {
    const held = holder.userData.heldProp as { object: THREE.Object3D; hand: THREE.Object3D; gripHeight: number } | undefined;
    if (!held) return;
    held.hand.getWorldPosition(held.object.position);
    holder.worldToLocal(held.object.position);
    held.object.position.y -= held.gripHeight;
  }

  function swapLoadedModelIntoHolder(holder: THREE.Group, loaded: THREE.Group): void {
    const kept = holder.children.filter((ch) => ch.userData.keepOnSwap);
    holder.clear();
    delete holder.userData.heldProp;
    delete holder.userData.propAdded;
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
    holder.userData.npcMotion = loaded.userData.npcMotion;
    holder.userData.originalSkin = loaded.userData.originalSkin;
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

  // Keep the playable cave opening clear. The carved tiger stands on a flank beside it.
  const caveArch = { x: 62, z: -16, width: 12.2, height: 9.6, depth: 3.8, halfOpening: 3.02, sill: 0.20 };
  const archGroundY = getWorldGroundY(caveArch.x, caveArch.z);
  const caveEntranceArch = new THREE.Group();
  caveEntranceArch.name = 'lion-cave-entrance';
  caveEntranceArch.position.set(caveArch.x, archGroundY, caveArch.z);
  const caveArchFallback = createHollowHorseshoeArch(
    caveArch.width, caveArch.height, caveArch.depth, carvedPBR, caveArch.halfOpening * 2 / caveArch.width, 0.78
  );
  caveArchFallback.rotation.y = Math.PI / 2;
  caveArchFallback.position.y = -caveArch.sill;
  caveEntranceArch.add(caveArchFallback);
  scene.add(caveEntranceArch);
  void loadFittedScenePart('lion_cave_open_arch', caveArch.depth, caveArch.height, caveArch.width).then((arch) => {
    if (!arch || worldDisposed) return;
    // The imported sill is about 20 cm high; set its walking face at the existing path level.
    arch.position.y = -caveArch.sill;
    caveEntranceArch.add(arch);
    caveArchFallback.visible = false;
  });

  tigerGateModel.position.set(64.6, getWorldGroundY(64.6, -25.8) - 0.05, -25.8);
  scene.add(tigerGateModel);
  const caveArchBounds = {
    minX: caveArch.x - caveArch.depth / 2,
    maxX: caveArch.x + caveArch.depth / 2,
    maxY: archGroundY + caveArch.height - caveArch.sill
  };
  colliders.push({ ...caveArchBounds, minZ: caveArch.z - caveArch.width / 2, maxZ: caveArch.z - caveArch.halfOpening });
  colliders.push({ ...caveArchBounds, minZ: caveArch.z + caveArch.halfOpening, maxZ: caveArch.z + caveArch.width / 2 });
  colliders.push({ ...caveArchBounds, minZ: caveArch.z - caveArch.halfOpening, maxZ: caveArch.z + caveArch.halfOpening,
    minY: archGroundY + 6.75 });
  const eyeLight = pointLights.create(0x2cf2b5, 22, 24);
  eyeLight.position.set(57, 7.5, -16);
  scene.add(eyeLight);

  const stallHolders = MARKET_STALLS.map((st) => {
    const g = new THREE.Group();
    const gy = getWorldGroundY(st.x, st.z);
    g.position.set(st.x, gy, st.z);
    scene.add(g);
    return { holder: g, ...st };
  });

  // Treasure Chests beacons immediate, chest GLBs streamed in Batch 2
  const chestSpots: Array<[number, number, number]> = [
    [92, -12, 0.3],
    [93, -17, -0.5],
    [75, -21, 0.8],
    [OASIS_DOCK_CHEST.x, OASIS_DOCK_CHEST.z, 0.1]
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
  const palaceTrueLampAura = pointLights.create(0x4bf2ff, 0, 12);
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
  const initialStreaming = (async () => {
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
          const aura = pointLights.create(0x4be3ff, 26, 22);
          aura.position.set(0, 2.2, 0);
          genie.add(aura);
          genieAuraLight = aura;
        }),
        loadEnvModel('cave_tiger_gate', 6.8, () => new THREE.Group(), Math.PI).then((m) => {
          if (!m.userData.isCustomGlb) return;
          swapLoadedModelIntoHolder(tigerGateModel, m);
          addObjectBoxCollider(tigerGateModel, 0.4);
        }),
        loadEnvModel('cave_vault_interior', 7.6, () => new THREE.Group(), -Math.PI / 2).then((m) => {
          if (!m.userData.isCustomGlb || worldDisposed) return;
          m.position.set(100.5, getWorldGroundY(100.5, -16), -16);
          m.name = 'cave_rear_altar';
          scene.add(m);
          addObjectBoxCollider(m, 0.55);
        }),
        ...stallHolders.map(async (sh) => {
          const stallName = sh.z > 22 || sh.x > 16 ? 'bazaar_stall_carpet' : 'bazaar_stall';
          const stall = await loadEnvModel(stallName, sh.h, () => new THREE.Group(), sh.ry);
          if (worldDisposed) return;
          swapLoadedModelIntoHolder(sh.holder, stall);
          addObjectBoxCollider(sh.holder, 0.35);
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
        ...MARKET_HOUSES.map(async (hp) => {
          const m = await loadEnvModel('arabian_house', hp.h, createFallbackHouse, hp.ry);
          if (worldDisposed) return;
          m.position.set(hp.x, getWorldGroundY(hp.x, hp.z) - 0.08, hp.z);
          scene.add(m);
          addObjectBoxCollider(m, 0.35);
        }),
        ...GROVES.map(async ({ x, z, model, height, planter }, idx) => {
          const palm = await loadEnvModel(model, height, createFallbackPalm, planter ? 0 : idx * 0.9);
          if (worldDisposed) return;
          const y = getWorldGroundY(x, z);
          if (planter && palm.userData.isCustomGlb) {
            const base = y - 0.025;
            palm.position.set(x, base, z);
            palm.name = z < -49 ? 'palace-olive-planter' : 'bazaar-olive-planter';
            scene.add(palm);

            // The planter is baked into this olive GLB. Its measured footprint is about half the tree model's height.
            const halfWidth = height * 0.259;
            const halfDepth = height * 0.263;
            const top = base + height * 0.273;
            pushStoryBoxCollider(x, z, halfWidth, halfDepth, top, base);
            heightField.registerPlatform(x - halfWidth, x + halfWidth, z - halfDepth, z + halfDepth, top, true);
            circles.push({ x, z, radius: height * 0.14, minY: top, maxY: y + height });
            return;
          }
          palm.position.set(x, y - 0.07, z);
          scene.add(palm);
          skyAtmo.windTargets.push({ obj: palm, amp: 0.024, freq: 1.45, phase: idx * 0.8, axis: 'z' });
          circles.push({ x, z, radius: 0.48, maxY: y + height });
        }),
        ...WAYSIDE_ROCKS.map(async ({ x, z, height, yaw }) => {
          const model = await loadEnvModel('rock_desert_cluster', height, () => new THREE.Group(), yaw);
          if (worldDisposed || !model.userData.isCustomGlb) return;
          model.position.set(x, getWorldGroundY(x, z) - 0.17, z);
          scene.add(model);
          addObjectBoxCollider(model, 0.22);
        }),
        ...PALACE_PAVILIONS.map(async ({ x, z, height }) => {
          const dome = await loadEnvModel('palace_dome', height, () => new THREE.Group(), -Math.PI / 2);
          if (worldDisposed) return;
          dome.position.set(x, getWorldGroundY(x, z) - 0.05, z);
          scene.add(dome);
          addObjectBoxCollider(dome, 0.45);
        }),
        ...PATH_LAMPS.map(async ([lx, lz], idx) => {
          const lan = await loadEnvModel('street_lantern', 0.72, () => new THREE.Group(), 0);
          if (!lan.userData.isCustomGlb || worldDisposed) return;
          const height = lz < -45 ? 2.45 : 2.28;
          const groundY = getWorldGroundY(lx, lz);
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.13, height, 8), carvedMat);
          post.position.set(lx, groundY + height * 0.5, lz);
          post.castShadow = true;
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.76), carvedMat);
          arm.position.set(lx, groundY + height, lz + 0.27);
          arm.castShadow = true;
          lan.position.set(lx, groundY + height - 0.72, lz + 0.6);
          scene.add(post, arm, lan);
          circles.push({ x: lx, z: lz, radius: 0.13, maxY: groundY + height });
          if (idx % 2 === 0) {
            const pt = pointLights.create(0xffb454, 14, 20);
            pt.position.set(lx, groundY + height - 0.38, lz + 0.6);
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
  rooftopCarpet.position.set(-50.2, terrace.y + 0.12, -6.3);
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
  benchModel.position.set(PALACE_BENCH.x, PALACE_BENCH.y, PALACE_BENCH.z);
  scene.add(benchModel);
  princess.position.set(PALACE_BENCH.x + 1.8, PALACE_BENCH.y + 0.02, PALACE_BENCH.z + 0.45);
  princess.rotation.y = 0;
  princess.add(markShadowKeep(createContactShadow(0.58)));
  scene.add(princess);

  const princessCircle: CircleCollider = { x: princess.position.x, z: princess.position.z, radius: 0.52 };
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

  ferrymanNpc.position.set(38.65, getWorldGroundY(38.65, 6.85), 6.85);
  ferrymanNpc.rotation.y = Math.PI * 0.25;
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
      waypoints: [new THREE.Vector3(7.5, 2.8, -68), new THREE.Vector3(7.5, 2.8, -51), new THREE.Vector3(9.8, 2.8, -52), new THREE.Vector3(9.8, 2.8, -68)],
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

  // --- 5. COLLECTIBLES: 24 STAR SHARDS + 6 SKY FLIGHT RINGS ---
  const shardCoords: Array<[number, number, number, boolean?]> = [
    [0, 5.5, 1.4],
    [-11, 6.2, 1.4],
    [13, 12, 1.4],
    [35, 19, 1.4],
    [48, 15, 1.4],
    [58, -16, 1.4],
    [77, -14, 1.4],
    [-32.5, -5.3, 1.15],
    [-55.75, -12.8, 1.15],
    [-8, -56, 1.4],
    [10, -64, 1.4],
    [0, -76, 1.4],
    // 新月商港
    [0, 104, 1.4],
    [24, 108, 1.4],
    [-28, 100, 1.4],
    // 枯骨峡谷
    [-96, 78, 1.4],
    [-70, 60, 1.4],
    [-122, 96, 1.4],
    // 古城星象遗迹
    [-105, -80, 1.4],
    [-88, -100, 1.4],
    [-124, -64, 1.4],
    // 云海浮岛（绝对高度）
    [-24, 34, 25.4, true],
    [8, 50, 31.4, true],
    [-48, 24, 37.4, true]
  ];
  const shardGeo = new THREE.OctahedronGeometry(0.45, 0);
  const shardMat = new THREE.MeshStandardMaterial({
    color: 0xffe46b,
    emissive: 0xffaa2b,
    emissiveIntensity: 0.9,
    metalness: 0.4,
    roughness: 0.2
  });
  const shards: ShardItem[] = shardCoords.map(([sx, sz, yo, absY]) => {
    const m = new THREE.Mesh(shardGeo, shardMat);
    m.position.set(sx, absY ? yo : getWorldGroundY(sx, sz) + yo, sz);
    scene.add(m);
    return { x: sx, z: sz, yOffset: yo, absoluteY: absY, collected: false, mesh: m };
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
    m.visible = false;
    scene.add(m);
    return { pos: new THREE.Vector3(rx, ry, rz), cleared: false, mesh: m };
  });


  // --- 5b. EXPANSION REGIONS (zone streamed) + 12-STEP STORY PROPS ---
  const loadedRegions = new Set<ExpansionRegionId>();
  const regionGroups = new Map<ExpansionRegionId, THREE.Group>();
  const unloadedRegionProp = new THREE.Group();
  const islandFloors = new Map<string, (x: number, z: number) => number>();
  const regionDeps: RegionDeps = {
    heightField,
    colliders,
    circles,
    windTargets: skyAtmo.windTargets,
    makeWater: (radius: number) => skyAtmo.createOasisWaterSystem(radius, 'harbor', HARBOR_SEA.depth),
    makePointLight: (color, intensity, distance) => pointLights.create(color, intensity, distance),
    registerLantern: (light, base) => skyAtmo.registerLanternLight(light, base),
    registerIslandFloor: (id, sample) => { islandFloors.set(id, sample); }
  };

  function ensureRegionLoaded(id: ExpansionRegionId): void {
    if (loadedRegions.has(id)) return;
    loadedRegions.add(id);
    try {
      const group = buildExpansionRegion(id, regionDeps);
      if (id !== 'sky') group.add(buildPremiumDecor(id));
      scene.add(group);
      regionGroups.set(id, group);
    } catch (err) {
      console.warn(`[region] ${id} build failed`, err);
    }
  }

  // --- 集市北口：假铜灯推车 + 紫色魔晶碎屑（m7 失窃调查） ---
  const cartHolder = new THREE.Group();
  cartHolder.position.set(4, getWorldGroundY(4, -8), -8);
  cartHolder.rotation.y = -0.5;
  cartHolder.visible = false;
  const cartFallback = new THREE.Group();
  {
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 1.3), new THREE.MeshStandardMaterial({ map: createCarvedWoodPBR(2, 2).map, roughness: 0.8 }));
    box.position.y = 1.0;
    box.castShadow = true;
    cartFallback.add(box);
    for (const wx of [-0.8, 0.8]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.16, 12), new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.9 }));
      wheel.rotation.z = Math.PI * 0.5;
      wheel.position.set(wx, 0.55, 0.1);
      cartFallback.add(wheel);
    }
    const brass = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 0.8, roughness: 0.28 });
    for (let i = 0; i < 10; i++) {
      const lamp = new THREE.Group();
      lamp.add(new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), brass));
      const spout = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 6), brass);
      spout.rotation.z = Math.PI * 0.5;
      spout.position.x = 0.18;
      lamp.add(spout);
      lamp.position.set(-0.9 + (i % 5) * 0.45, 1.5 + Math.floor(i / 5) * 0.42, (i % 2 === 0 ? 0.3 : -0.3));
      cartFallback.add(lamp);
    }
  }
  cartHolder.add(cartFallback);
  void loadEnvModel('fake_lamp_cart', 2.2, () => new THREE.Group(), 0).then((art) => {
    if (!art.userData.isCustomGlb) return;
    cartHolder.clear();
    cartHolder.add(art);
  });
  scene.add(cartHolder);
  const cartCrystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.22, 0),
    new THREE.MeshStandardMaterial({ color: 0xc07bff, emissive: 0x7a2bd6, emissiveIntensity: 1.2, roughness: 0.2 })
  );
  cartCrystal.position.set(4.6, getWorldGroundY(4, -8) + 0.24, -8.6);
  cartCrystal.visible = false;
  scene.add(cartCrystal);
  const cartCollider = pushStoryBoxCollider(4, -8, 1.6, 1.2, -Infinity);

  // Purple smoke trail from the cart toward the palace (m7 tracking)
  const heistTrail = new THREE.Group();
  const trailMat = new THREE.MeshBasicMaterial({ color: 0x9b5bff, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  const trailPuffs: THREE.Mesh[] = [];
  for (let i = 0; i < 34; i++) {
    const t = i / 33;
    const puff = new THREE.Mesh(new THREE.CircleGeometry(0.32 + t * 0.4, 10), trailMat);
    puff.rotation.x = -Math.PI * 0.5;
    const px = 4 + Math.sin(t * Math.PI * 2.2) * 2.2 + t * 2.5;
    const pz = -8 - t * 34;
    puff.position.set(px, getWorldGroundY(px, pz) + 0.12, pz);
    puff.visible = false;
    heistTrail.add(puff);
    trailPuffs.push(puff);
  }
  heistTrail.visible = false;
  scene.add(heistTrail);

  // Purple thunderstorm column above the palace (m7 scene mood)
  const heistStorm = new THREE.Group();
  const stormMat = new THREE.MeshBasicMaterial({ color: 0x8f4bff, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });
  const stormColumn = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 7.5, 52, 16, 1, true), stormMat);
  stormColumn.position.set(0, 28, -70);
  heistStorm.add(stormColumn);
  for (let i = 0; i < 5; i++) {
    const cloud = new THREE.Mesh(new THREE.SphereGeometry(3.6 + i * 0.6, 8, 6), new THREE.MeshBasicMaterial({ color: 0x4a2a7a, transparent: true, opacity: 0.35 }));
    cloud.position.set(-6 + i * 3, 46 + (i % 2) * 3, -70 + (i % 3) * 2);
    heistStorm.add(cloud);
  }
  heistStorm.visible = false;
  scene.add(heistStorm);

  // --- C. 枯骨峡谷路障（m2 沙盗封锁） ---
  const barricadeHolder = new THREE.Group();
  const barricadeGroundY = getWorldGroundY(CANYON_ANCHOR.barricade.x, CANYON_ANCHOR.barricade.z);
  barricadeHolder.position.set(CANYON_ANCHOR.barricade.x, barricadeGroundY, CANYON_ANCHOR.barricade.z);
  barricadeHolder.rotation.y = Math.PI * 0.5;
  const barricadeFallback = new THREE.Group();
  {
    const woodM = new THREE.MeshStandardMaterial({ map: createCarvedWoodPBR(2, 2).map, roughness: 0.85 });
    for (let i = -3; i <= 3; i++) {
      const stake = new THREE.Mesh(new THREE.ConeGeometry(0.22, 2.0, 5), woodM);
      stake.position.set(i * 0.82, 1.0, 0);
      stake.castShadow = true;
      barricadeFallback.add(stake);
    }
    for (const y of [0.55, 1.35]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.16, 0.24), woodM);
      bar.position.set(0, y, 0.1);
      barricadeFallback.add(bar);
    }
  }
  barricadeHolder.add(barricadeFallback);
  void loadEnvModel('bandit_barricade', 2.2, () => new THREE.Group(), 0).then((art) => {
    if (!art.userData.isCustomGlb) return;
    barricadeHolder.clear();
    barricadeHolder.add(art);
  });
  scene.add(barricadeHolder);
  const barricadeCollider: ColliderBox = {
    minX: CANYON_ANCHOR.barricade.x - 1.2,
    maxX: CANYON_ANCHOR.barricade.x + 1.2,
    minZ: CANYON_ANCHOR.barricade.z - 3.2,
    maxZ: CANYON_ANCHOR.barricade.z + 3.2,
    maxY: barricadeGroundY + 2.4
  };
  colliders.push(barricadeCollider);

  // Also prevents approaching around the sides of the lowered door before the trade road opens.
  const caveRoadLockCollider: ColliderBox = {
    minX: caveSealCollider.minX, maxX: caveSealCollider.maxX, minZ: -24, maxZ: -8, maxY: 12
  };
  colliders.push(caveRoadLockCollider);

  // --- D. 王宫台阶紫晶封印柱 ×2（m9 秘法强攻路线） ---
  const barrierPillars: Array<{ group: THREE.Group; crystal: THREE.Mesh; collider: ColliderBox; destroyed: boolean }> = [];
  for (const px of [-9.5, 9.5]) {
    const g = new THREE.Group();
    const gy = getWorldGroundY(px, -50);
    g.position.set(px, gy, -50);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.05, 3.4, 10), carvedMat);
    base.position.y = 1.7;
    base.castShadow = true;
    g.add(base);
    const crystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.62, 0),
      new THREE.MeshStandardMaterial({ color: 0xc58bff, emissive: 0x7a2bd6, emissiveIntensity: 1.4, roughness: 0.18 })
    );
    crystal.position.y = 3.9;
    g.add(crystal);
    scene.add(g);
    void loadEnvModel('magic_barrier_pillar', 4.2, () => new THREE.Group(), 0).then((art) => {
      if (!art.userData.isCustomGlb) return;
      g.clear();
      g.add(art);
      g.add(crystal);
      crystal.position.y = 3.9;
    });
    const collider: ColliderBox = { minX: px - 1.1, maxX: px + 1.1, minZ: -51.2, maxZ: -48.8, maxY: gy + 4.6 };
    colliders.push(collider);
    barrierPillars.push({ group: g, crystal, collider, destroyed: false });
  }

  // --- E. 王宫东偏殿：星光牢笼 + 铜锣 + 安眠茶盘（m10 里应外合） ---
  const cageGroup = new THREE.Group();
  cageGroup.position.set(16, 2.8, -68);
  const cageFrameMat = new THREE.MeshStandardMaterial({ color: 0xe8c264, metalness: 0.85, roughness: 0.22 });
  for (const [cx, cz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]] as Array<[number, number]>) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 3.4, 6), cageFrameMat);
    bar.position.set(cx, 1.7, cz);
    cageGroup.add(bar);
  }
  for (const y of [0.12, 3.4]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.09, 6, 20), cageFrameMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = y;
    cageGroup.add(ring);
  }
  const cageGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(2.0, 2.0, 3.3, 6, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false })
  );
  cageGlass.position.y = 1.7;
  cageGroup.add(cageGlass);
  scene.add(cageGroup);
  void loadEnvModel('palace_cage_prism', 3.6, () => new THREE.Group(), 0).then((art) => {
    if (!art.userData.isCustomGlb) return;
    cageGroup.clear();
    cageGroup.add(art);
  });
  heightField.registerPlatform(14, 18, -70, -66, 2.85);
  const cageCollider = pushStoryBoxCollider(16, -68, 2.1, 2.1, -2);

  // Gong (里应外合·声东击西)
  const gongGroup = new THREE.Group();
  gongGroup.position.set(22, 2.8, -66);
  const gongPost = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 2.4, 6), carvedMat);
  gongPost.position.y = 1.2;
  gongGroup.add(gongPost);
  const gongDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.09, 20), new THREE.MeshStandardMaterial({ color: 0xc98f36, metalness: 0.9, roughness: 0.3 }));
  gongDisc.rotation.x = Math.PI * 0.5;
  gongDisc.position.set(0, 2.1, 0.06);
  gongGroup.add(gongDisc);
  gongGroup.visible = false;
  scene.add(gongGroup);
  const gongCollider = pushStoryBoxCollider(22, -66, 1.0, 0.4, -2);

  // Tea tray (安眠茶路线)
  const teaTray = new THREE.Group();
  teaTray.position.set(13.2, 2.82, -65.6);
  const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.06, 12), new THREE.MeshStandardMaterial({ color: 0xbfc7d2, metalness: 0.75, roughness: 0.3 }));
  teaTray.add(tray);
  const pot = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshStandardMaterial({ color: 0x8f6fd6, roughness: 0.45 }));
  pot.position.set(-0.12, 0.24, 0);
  teaTray.add(pot);
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.16, 10), new THREE.MeshStandardMaterial({ color: 0xe8e2ff, roughness: 0.5 }));
  cup.position.set(0.24, 0.12, 0.1);
  teaTray.add(cup);
  teaTray.visible = false;
  scene.add(teaTray);
  void loadEnvModel('tea_tray_sleeping', 0.5, () => new THREE.Group(), 0).then((art) => {
    if (!art.userData.isCustomGlb) return;
    teaTray.clear();
    teaTray.add(art);
  });

  // --- F. 圣坛三灯（真灯 + 2 假灯）+ 双折射镜（m11） ---
  const palaceFakeLamps: THREE.Group[] = [];
  [0, 2].forEach((idx) => {
    const g = palaceAltLamps[idx];
    void loadEnvModel('fake_oil_lamp', 0.5, () => new THREE.Group(), 0).then((art) => {
      if (!art.userData.isCustomGlb) return;
      g.clear();
      g.add(art);
    });
    palaceFakeLamps.push(g);
  });
  const altarMirror1 = createBronzeMirrorMesh(-15.4, -73.8, marbleMat);
  const altarMirror2 = createBronzeMirrorMesh(15.4, -73.8, marbleMat);

  // --- G. 双人魔毯夜游 · 5 道金色玫瑰光环（m6） ---
  const dateRings: Array<{ pos: THREE.Vector3; mesh: THREE.Mesh }> = ROYAL_DATE_RINGS.map((r) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(3.6, 0.22, 8, 32),
      new THREE.MeshStandardMaterial({ color: 0xffc069, emissive: 0xff8a3c, emissiveIntensity: 0.9, roughness: 0.3 })
    );
    ring.position.set(r.x, r.y, r.z);
    ring.rotation.y = r.rotY;
    ring.visible = false;
    scene.add(ring);
    return { pos: new THREE.Vector3(r.x, r.y, r.z), mesh: ring };
  });

  // --- H. 云海浮岛 · 4 道金环竞速（支线） ---
  const skyRaceItems: Array<{ pos: THREE.Vector3; mesh: THREE.Mesh; cleared: boolean }> = [
    [-8, 26, 30, 0.4],
    [26, 31, 44, 1.1],
    [-30, 33, 62, -0.5],
    [-58, 39, 40, 0.2]
  ].map(([rx, ry, rz, rot]) => {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(3.4, 0.18, 8, 30),
      new THREE.MeshStandardMaterial({ color: 0x7fe6ff, emissive: 0x2ba6c8, emissiveIntensity: 0.8, roughness: 0.3 })
    );
    mesh.position.set(rx, ry, rz);
    mesh.rotation.y = rot;
    mesh.visible = false;
    scene.add(mesh);
    return { pos: new THREE.Vector3(rx, ry, rz), mesh, cleared: false };
  });

  // --- I. 新月商港老水手（m2 暗号 / m8 皇家腰牌） ---
  const sailorNpc = createAladdinMesh(false);
  sailorNpc.position.set(HARBOR_ANCHOR.sailor.x, HARBOR_ANCHOR.quay.y, HARBOR_ANCHOR.sailor.z);
  sailorNpc.rotation.y = -Math.PI * 0.75;
  sailorNpc.add(markShadowKeep(createContactShadow(0.55)));
  scene.add(sailorNpc);
  circles.push({ x: sailorNpc.position.x, z: sailorNpc.position.z, radius: 0.5, maxY: 2.6 });
  void loadModelOrFallback('npc_sailor', 1.72, () => createAladdinMesh(false)).then((m) => {
    swapLoadedModelIntoHolder(sailorNpc, m);
    stylizeNpcInstance(sailorNpc, 0x3f7f9e, 'jug');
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
  let carpetLanding = false;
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
  let palaceChoiceHintShown = false;
  let finaleChoice: 'free_genie' | 'bless_city' | 'adventure' | null = null;
  let banditsDefeated = 0;
  let sentinelsDefeated = 0;
  let shadowBossDefeated = false;
  let startVoiceTimer = !ctx.state.useSavedGame ? 1.2 : -1;

  /* ---------------- 12-step main quest expansion state ---------------- */
  const STAGE = STORY_STAGE;
  let banditRoadCleared = false;
  let roadClearedVia: 'combat' | 'harbor' | null = null;
  let banditLeaderDefeated = false;
  let royalDateDone = false;
  const dateRingsCleared = [false, false, false, false, false];
  let dateFlightActive = false;
  let heistTriggered = false;
  let heistSolved = false;
  const heistClues = new Set<'merchant' | 'bard' | 'cart'>();
  let dayPrepDone = false;
  let nightPrepDone = false;
  const palaceRoutes = new Set<'magic' | 'window' | 'badge' | 'tunnel'>();
  let palaceGateBreached = false;
  let princessRescued = false;
  let princessCoopDone = false;
  let coopPlan: 'tea' | 'gong' | null = null;
  let cageHits = 0;
  let threeLampsRevealed = false;
  let lampMirror1Step = 0;
  let lampMirror2Step = 0;
  let threeLampsSolved = false;
  let colossusDefeated = false;
  let bossSummoned = false;
  let finaleSeen = false;
  let hasRoyalBadge = false;
  let hasStarToken = false;
  let ruinsSecretOpen = false;
  let skyRaceCleared = 0;
  let gongDistractionTimer = 0;
  let finaleAnim: { kind: 'free_genie' | 'bless_city' | 'adventure'; t: number; burst: number } | null = null;
  const unlockedPostcards = new Set<string>();
  let princessTravelModel: THREE.Group | null = null;
  let storyZoneTimer = 0;

  let rubProgress = 0;
  let rubModeActive = false;
  let interactAnimTimer = 0;
  let dustAccum = 0;
  let autoSaveAccum = 0;
  let shardsCollected = 0;
  let ringsCleared = 0;
  let carpetCruiseY = 8;

  colliders.push({ minX: 76.7, maxX: 81.3, minZ: -14.6, maxZ: -10.4, topY: 4.35 });


  colliders.push({ minX: 76.7, maxX: 81.3, minZ: -14.6, maxZ: -10.4, topY: 4.35 });

  /* ================================================================== *
   * 12-STEP STORY ENGINE
   * m1 集市初遇 -> m2 商道封锁 -> m3 狮窟取灯 -> m4 借风/借光出洞
   * -> m5 露台赐毯 -> m6 双人夜游 -> m7 新灯换旧灯 -> m8 昼夜筹备
   * -> m9 王宫突破 -> m10 偏殿协作 -> m11 三灯辨真 -> m12 破晓终章
   * ================================================================== */
  const STAGE_LABELS: string[] = [
    '序幕 · 暮色集市',
    '第一幕 · 守护魔戒',
    '第一幕 · 商道封锁',
    '第一幕 · 狮窟取灯',
    '第二幕 · 借风 / 借光',
    '第二幕 · 月光露台赐毯',
    '第三幕 · 双人魔毯夜游',
    '第三幕 · 新灯换旧灯',
    '第四幕 · 昼夜筹备',
    '第四幕 · 突入王宫',
    '第四幕 · 偏殿会合',
    '第四幕 · 三灯辨真',
    '终章 · 破晓祈愿'
  ];

  const POSTCARDS: PostcardInfo[] = [
    {
      id: 'p1_fountain',
      index: 1,
      title: '喷泉星愿',
      caption: '向土耳其蓝喷泉投下第一枚金币，水面映出整座城邦的星河。',
      image: './scenes/scene_ch1_dusk_bazaar.jpg',
      stamp: '阿格拉巴 · 星愿印',
      unlocked: false
    },
    {
      id: 'p2_cave_wind',
      index: 2,
      title: '狮窟 · 借风跃眼眶',
      caption: '双环气流托起飞毯，从狮首眼眶冲出洞窟，夜市灯火扑面而来。',
      image: './ui/postcard_wind.jpg',
      stamp: '狮窟 · 风铃印',
      unlocked: false
    },
    {
      id: 'p3_cave_light',
      index: 3,
      title: '狮窟 · 借光寻壁画',
      caption: '两面青铜古镜折射月光，密室壁画里未戴金枷的灯神握着同一只风铃。',
      image: './ui/postcard_light.jpg',
      stamp: '狮窟 · 月牙印',
      unlocked: false
    },
    {
      id: 'p4_sky_date',
      index: 4,
      title: '天穹 · 双人魔毯夜游',
      caption: '穿过五道金色玫瑰光环，公主的笑声落进云海，星月信物在掌心发烫。',
      image: './scenes/scene_ch3_magic_carpet_sky.jpg',
      stamp: '天穹 · 星月印',
      unlocked: false
    },
    {
      id: 'p5_heist',
      index: 5,
      title: '暗夜 · 新灯换旧灯',
      caption: '假铜灯换走真神灯，紫烟从集市北口一路烧向王宫，警钟长鸣。',
      image: './scenes/scene_ch4b_cliff_palace_heist.jpg',
      stamp: '暗夜 · 紫烟印',
      unlocked: false
    },
    {
      id: 'p6_palace',
      index: 6,
      title: '王宫 · 玫瑰安眠茶 / 高窗影袭',
      caption: '无论是一盏安眠茶还是一道高窗身影，王宫的星光牢笼终被打开。',
      image: './scenes/scene_ch4a_sunset_palace.jpg',
      stamp: '王宫 · 玫瑰印',
      unlocked: false
    },
    {
      id: 'p7_colossus',
      index: 7,
      title: '王宫 · 破晓巨像决战',
      caption: '暗影巨像在晨光里崩解，真神灯脱手飞回掌心，天边烧成金红。',
      image: './scenes/scene_ch4b_cliff_palace_heist.jpg',
      stamp: '圣坛 · 破晓印',
      unlocked: false
    },
    {
      id: 'p8_finale',
      index: 8,
      title: '终章 · 自由 / 丰饶 / 远航',
      caption: '白玉长椅上许下最后一个愿望：灯神自由、城邦丰饶，或与她共赴沙漠尽头。',
      image: './scenes/scene_ch5_dawn_finale.jpg',
      stamp: '千夜 · 终章印',
      unlocked: false
    }
  ];

  function notify(text: string, durationMs = 3200): void {
    const ui: GameUI = ctx.ui;
    ui.showSubtitle(text, durationMs);
  }

  function unlockPostcard(id: string): void {
    if (unlockedPostcards.has(id)) return;
    const card = POSTCARDS.find((c) => c.id === id);
    if (!card) return;
    unlockedPostcards.add(id);
    ctx.audio.playChime(3.4);
    ctx.ui.showToast?.(`✦ 解锁旅途明信片《${card.title}》（${unlockedPostcards.size}/8）`, 'unlock');
    saveNow(true);
  }

  function setStoryStage(next: number): void {
    const clamped = Math.max(0, Math.min(12, Math.floor(next)));
    if (clamped <= storyStage) return;
    storyStage = clamped;
    placePrincessForStage();
    syncStoryVisuals();
    updateUI(0);
    saveNow(true);
  }

  function placePrincessForStage(): void {
    if (dateFlightActive) return;
    princess.scale.setScalar(1);
    if (storyStage >= STAGE.LAMP_WON) {
      princess.position.set(PALACE_BENCH.x + 1.8, PALACE_BENCH.y + 0.02, PALACE_BENCH.z + 0.45);
      princess.rotation.y = 0;
    } else if (storyStage >= STAGE.COOP && !princessCoopDone) {
      princess.position.set(16, 2.82, -68);
      princess.rotation.y = Math.PI;
    } else if (storyStage >= STAGE.COOP) {
      princess.position.set(12.5, 2.82, -66.5);
      princess.rotation.y = Math.PI * 0.35;
    } else if (storyStage >= STAGE.TERRACE) {
      princess.position.set(PALACE_DATE_COURT.x, PALACE_DATE_COURT.y + 0.02, PALACE_DATE_COURT.z + 0.6);
      princess.rotation.y = 0;
    } else {
      princess.position.set(PALACE_BENCH.x + 1.8, PALACE_BENCH.y + 0.02, PALACE_BENCH.z + 0.45);
      princess.rotation.y = 0;
    }
    syncPrincessCollider();
  }

  function syncPrincessCollider(): void {
    princessCircle.x = princess.position.x;
    princessCircle.z = princess.position.z;
    princessCircle.minY = princess.position.y - 0.03;
    princessCircle.maxY = princess.position.y + 1.7;
    princessCircle.radius = dateFlightActive ? 0 : 0.52;
  }

  function palaceMirrorsActive(): boolean {
    return storyStage === STAGE.COOP && !threeLampsRevealed;
  }

  /** Story-prop visibility, called on every stage change and after load. */
  function syncStoryVisuals(): void {
    palaceTunnelExit.visible = palaceRoutes.has('tunnel');
    const heistActive = heistTriggered && !heistSolved;
    cartHolder.visible = heistActive;
    cartCollider.maxY = heistActive ? cartHolder.position.y + 2.6 : -Infinity;
    cartCrystal.visible = heistActive;
    heistTrail.visible = heistActive;
    heistStorm.visible = heistActive;
    for (const puff of trailPuffs) puff.visible = heistActive;

    barricadeHolder.visible = !banditRoadCleared;
    barricadeCollider.maxY = banditRoadCleared ? -2 : barricadeGroundY + 2.4;
    syncCaveSealDoor();

    for (const p of barrierPillars) {
      p.group.visible = !p.destroyed && storyStage >= STAGE.DAYNIGHT;
      p.collider.maxY = p.group.visible ? p.group.position.y + 4.6 : -2;
      p.crystal.visible = !p.destroyed;
    }

    cageGroup.visible = storyStage >= STAGE.BREACH && !princessRescued;
    gongGroup.visible = princessRescued && !princessCoopDone;
    cageCollider.maxY = cageGroup.visible ? cageGroup.position.y + 3.6 : -2;
    gongCollider.maxY = gongGroup.visible ? gongGroup.position.y + 2.6 : -2;
    teaTray.visible = princessRescued && !princessCoopDone && hasHerb;

    const lampWindow = storyStage >= STAGE.COOP && storyStage < STAGE.LAMP_WON;
    palaceAltLamps.forEach((lamp, index) => {
      lamp.visible = lampWindow;
      lamp.scale.setScalar(lampWindow && threeLampsRevealed && index === 1 ? 1.22 : 1);
    });
    altarMirror1.visible = altarMirror2.visible = palaceMirrorsActive();
    palaceTrueLampAura.intensity = lampWindow && threeLampsRevealed ? 30 : 0;

    for (const r of dateRings) r.mesh.visible = dateFlightActive;
    if (princessTravelModel) princessTravelModel.visible = finaleAnim?.kind === 'adventure';
  }

  /* ---------------------------- m2 商道封锁 ---------------------------- */
  function clearBanditRoad(via: 'combat' | 'harbor'): void {
    if (banditRoadCleared) return;
    banditRoadCleared = true;
    syncCaveSealDoor();
    roadClearedVia = via;
    ctx.audio.playSummon();
    if (via === 'combat') {
      banditLeaderDefeated = true;
      grantReward(120, 90);
      notify('✦ 沙盗头目被击败！你夺回《狮窟通行符》，路障已被拆除，东方狮窟道路畅通！', 4600);
    } else {
      grantReward(40, 40);
      notify('✦ 老水手把【沙盗暗号布条】与【皇家送货腰牌】塞给你：“走暗号那条路，别硬拼！”路障放行！', 4600);
    }
    setStoryStage(STAGE.ROAD_CLEAR);
    saveNow(true);
  }

  /* ---------------------------- m6 双人夜游 ---------------------------- */
  function startRoyalDate(): void {
    if (royalDateDone || dateFlightActive) return;
    if (!hasCarpet) {
      notify('魔毯还未真正觉醒，先去月光露台完成第一愿望吧。', 3000);
      return;
    }
    dateFlightActive = true;
    carpetLanding = false;
    for (let i = 0; i < dateRingsCleared.length; i++) dateRingsCleared[i] = false;
    for (const r of dateRings) {
      r.mesh.visible = true;
      (r.mesh.material as THREE.MeshStandardMaterial).color.setHex(0xffc069);
    }
    playerCarpet.add(princess);
    princess.position.set(0.0, 0.18, 1.15);
    princess.rotation.set(0, 0, 0);
    princess.scale.setScalar(0.96);
    flying = true;
    sittingOnBench = false;
    aladdin.position.set(PALACE_DATE_COURT.x, 8.8, PALACE_DATE_COURT.z + 5);
    aladdin.rotation.y = Math.PI;
    carpetCruiseY = 9.2;
    alignBehindPlayerCamera(0.2);
    ctx.audio.playSummon();
    ctx.audio.playVoice('princess_balcony_greet');
    notify('✦ 公主踏上魔毯：“带我看看这座城邦的星夜吧！”穿过 5 道金色玫瑰光环！', 5200);
    syncPlayerEquipment();
    saveNow(true);
  }

  function endRoyalDate(abandoned: boolean): void {
    if (!dateFlightActive) return;
    dateFlightActive = false;
    for (const r of dateRings) r.mesh.visible = false;
    scene.add(princess);
    princess.scale.setScalar(1);
    placePrincessForStage();
    if (abandoned) {
      notify('✦ 公主先回了南庭：“想再飞一次时，随时来找我。”', 3000);
    }
  }

  function completeRoyalDate(): void {
    if (royalDateDone) return;
    royalDateDone = true;
    hasStarToken = true;
    flying = false;
    dateFlightActive = false;
    for (const r of dateRings) r.mesh.visible = false;
    scene.add(princess);
    princess.scale.setScalar(1);
    aladdin.position.set(PALACE_DATE_COURT.x, PALACE_DATE_COURT.y + 0.12, PALACE_DATE_COURT.z + 2);
    aladdin.rotation.y = 0;
    body.vx = body.vy = body.vz = 0;
    carpetCruiseY = 7;
    grantReward(140, 120);
    unlockPostcard('p4_sky_date');
    setStoryStage(STAGE.DATE);
    placePrincessForStage();
    alignBehindPlayerCamera(0.22);
    ctx.audio.playVoice('princess_sky_3');
    notify('✦ 五环尽穿！你们在云端互赠【星月信物】，公主把信物系在了你的披风扣上。', 5200);
    syncPlayerEquipment();
    saveNow(true);
  }

  /* ------------------------- m7 新灯换旧灯 ------------------------- */
  function triggerLampHeist(): void {
    if (heistTriggered || storyStage < STAGE.DATE) return;
    heistTriggered = true;
    hasLamp = false;
    skyAtmo.setWorldHour(22.5);
    ctx.audio.startAmbient('mystic');
    ctx.audio.playRumble();
    notify('✦ 集市警钟骤响！一个驼背商人用新铜灯换走了王宫书房里的旧油灯——你的神灯不见了！', 5600);
    window.setTimeout(() => {
      notify('✦ 调查集市北口的假铜灯推车、香料商与吟游诗人，找出至少 2 条线索，追踪紫烟去向。', 5200);
    }, 2600);
    syncStoryVisuals();
    saveNow(true);
  }

  function collectHeistClue(kind: 'merchant' | 'bard' | 'cart', text: string): void {
    if (heistSolved) return;
    const fresh = !heistClues.has(kind);
    heistClues.add(kind);
    ctx.audio.playChime(2.2);
    notify(`${fresh ? '✦ 新线索' : '· 线索'}（${heistClues.size}/3）：${text}`, 4400);
    if (heistClues.size >= 2) completeHeist();
    saveNow(true);
  }

  function completeHeist(): void {
    if (heistSolved) return;
    heistSolved = true;
    cartHolder.visible = false;
    heistStorm.visible = false;
    unlockPostcard('p5_heist');
    grantReward(90, 80);
    setStoryStage(STAGE.HEIST);
    magician.position.set(0, 2.8, -61);
    magician.rotation.y = 0;
    notify('✦ 三条紫烟线索指向王宫！魔法师就藏在白玉王宫的圣坛之后，去西北古城星象遗迹找莱拉拨动日晷吧。', 5600);
    syncStoryVisuals();
    saveNow(true);
  }

  /* ------------------------- m8 昼夜筹备 ------------------------- */
  function openSundialPanel(): void {
    if (storyStage < STAGE.HEIST) {
      notify('星象日晷此刻沉寂无光，先找回关于神灯的线索吧。', 3000);
      return;
    }
    ctx.input.setWorldInputLocked(true);
    ctx.ui.showSundialModal({
      currentLabel: skyAtmo.getTimeLabel(),
      dayPrepared: dayPrepDone,
      nightPrepared: nightPrepDone,
      options: [
        {
          id: 'day',
          hour: 10,
          title: '☀ 白昼市集 · 10:00',
          description: '草药摊营业可采【星夜安眠草】；新月商港老水手白天才肯交付【皇家送货腰牌】；王宫卫兵视野最大。',
          statusTag: dayPrepDone ? '✔ 已完成白昼筹备' : '待完成',
          done: dayPrepDone
        },
        {
          id: 'night',
          hour: 23.5,
          title: '☾ 星夜潜行 · 23:30',
          description: '古城星柱亮起星图、地底密道开启；王宫西侧升起夜风气流；三盏神灯底座浮现月牙灵韵。',
          statusTag: nightPrepDone ? '✔ 已完成星夜筹备' : '待完成',
          done: nightPrepDone
        }
      ],
      onSelect: (id) => {
        ctx.ui.hideSundialModal();
        applyDayNight(id);
        ctx.input.setWorldInputLocked(false);
      },
      onClose: () => {
        ctx.ui.hideSundialModal();
        ctx.input.setWorldInputLocked(false);
      }
    });
  }

  function applyDayNight(phase: 'day' | 'night'): void {
    if (phase === 'day') {
      skyAtmo.setWorldHour(10);
      dayPrepDone = hasHerb || hasRoyalBadge || dayPrepDone;
      ctx.audio.startAmbient('warm');
      notify('☀ 日晷金针拨向白昼。草药摊开张，港口老水手在码头等你；王宫卫兵正睁大眼睛。', 4400);
    } else {
      skyAtmo.setWorldHour(23.5);
      nightPrepDone = true;
      ruinsSecretOpen = true;
      ctx.audio.startAmbient('mystic');
      notify('☾ 日晷金针拨向星夜。古城石柱亮起星图连线，王宫西侧夜风上升，三灯月牙灵韵浮现。', 4400);
    }
    if (dayPrepDone && nightPrepDone && storyStage < STAGE.DAYNIGHT) {
      setStoryStage(STAGE.DAYNIGHT);
      grantReward(110, 100);
      window.setTimeout(() => {
        notify('✦ 昼夜两端都已备好：白昼的安眠草与腰牌、星夜的密道与气流。王宫四路突破已经开启！', 5200);
      }, 1800);
    }
    syncStoryVisuals();
    updateUI(0);
    saveNow(true);
  }

  function isRuinsPassageOpen(): boolean {
    return storyStage >= STAGE.DAYNIGHT && ruinsSecretOpen && skyAtmo.getClockPhase() === 'night' && !palaceRoutes.has('tunnel');
  }

  /* ------------------------- m9 王宫突破 ------------------------- */
  function completePalaceBreach(route: 'magic' | 'window' | 'badge' | 'tunnel'): void {
    const first = palaceRoutes.size === 0;
    palaceRoutes.add(route);
    palaceGateBreached = true;
    const routeNames: Record<typeof route, string> = {
      magic: '秘法碎柱强攻',
      window: '夜风高窗影袭',
      badge: '腰牌伪装混入',
      tunnel: '星象密道潜入'
    };
    unlockPostcard('p6_palace');
    grantReward(120, 110);
    notify(`✦ 突破成功：【${routeNames[route]}】！公主被软禁在东侧偏殿的星光牢笼里，快去会合。`, 5000);
    if (first) setStoryStage(STAGE.BREACH);
    placePrincessForStage();
    syncStoryVisuals();
    saveNow(true);
  }

  /* ------------------------- m10 偏殿协作 ------------------------- */
  function freePrincessFromCage(): void {
    if (princessRescued) return;
    princessRescued = true;
    cageHits = 0;
    cageGroup.visible = false;
    skyAtmo.spawnDust(16, 3.6, -68, 26, true);
    ctx.audio.playSummon();
    princess.position.set(16, 2.82, -66.2);
    syncPrincessCollider();
    notify('✦ 星光牢笼碎裂！公主握住你的手：“魔法师就在圣坛，我们得里应外合。”', 4600);
    if (storyStage < STAGE.COOP) setStoryStage(STAGE.COOP);
    syncStoryVisuals();
    saveNow(true);
  }

  function completePrincessCoop(plan: 'tea' | 'gong'): void {
    if (princessCoopDone) return;
    princessCoopDone = true;
    coopPlan = plan;
    if (plan === 'tea' && hasHerb) {
      hasHerb = false;
      magicianAsleep = true;
      teaTray.visible = true;
      ctx.audio.playVoice('princess_tea_plan');
      notify('✦ 公主端着【玫瑰安眠茶】走近魔法师，他闻到紫罗兰香气后沉沉睡去——圣坛任你取灯！', 5200);
    } else {
      gongDistractionTimer = 15;
      gongGroup.visible = true;
      ctx.audio.playVoice('princess_tea_plan');
      notify('✦ 公主敲响铜锣！魔法师被引开 15 秒，趁现在冲向圣坛辨认真灯！', 4800);
    }
    grantReward(100, 90);
    setStoryStage(STAGE.COOP);
    syncStoryVisuals();
    saveNow(true);
  }

  /* ------------------------- m9 紫晶封印柱 ------------------------- */
  function hitBarrierPillar(idx: number): void {
    const pillar = barrierPillars[idx];
    if (!pillar || pillar.destroyed) return;
    interactAnimTimer = 0.4;
    if (combat.mode !== 'magic') {
      ctx.audio.playChime(1.0);
      notify('紫晶封印只吃秘法：按 [切换流派] 切到【秘法】，蓄力一击即可崩碎。', 3600);
      return;
    }
    pillar.destroyed = true;
    pillar.crystal.visible = false;
    const py = pillar.group.position.y;
    skyAtmo.spawnDust(pillar.group.position.x, py + 3.9, pillar.group.position.z, 24, true);
    ctx.audio.playRumble();
    ctx.audio.playSummon();
    const left = barrierPillars.filter((p) => !p.destroyed).length;
    if (left === 0) {
      completePalaceBreach('magic');
    } else {
      notify('✦ 紫晶封印柱崩碎！还有一座（另一侧台阶）。', 3000);
    }
    syncStoryVisuals();
    saveNow(true);
  }

    /* ------------------------- m11 三灯辨真 ------------------------- */
  function revealThreeLamps(source: 'mirror' | 'mural'): void {
    if (threeLampsRevealed) return;
    threeLampsRevealed = true;
    skyAtmo.spawnDust(0, 4.2, -67, 30, true);
    ctx.audio.playMirrorLock();
    notify(
      source === 'mural'
        ? '✦ 壁画记忆与月光共鸣：中央那盏泛着风铃青蓝灵韵的，才是真神灯！'
        : '✦ 双镜聚光成一道月柱，中央神灯浮现青蓝符文——就是它！',
      4800
    );
    syncStoryVisuals();
  }

  function checkLampMirrors(): void {
    if (storyStage < STAGE.COOP || threeLampsRevealed) return;
    if (lampMirror1Step % 8 === 2 && lampMirror2Step % 8 === 2) {
      revealThreeLamps('mirror');
    }
  }

    function completeThreeLamps(method: 'wit' | 'fight' = 'wit'): void {
    if (threeLampsSolved) return;
    threeLampsSolved = true;
    hasLamp = true;
    threeLampsRevealed = false;
    palaceTrueLampAura.intensity = 0;
    combat.clearColossusBoss?.();
    bossSummoned = false;
    grantReward(200, 180);
    skyAtmo.setWorldHour(6.5);
    skyAtmo.setWorldHour(5.6);
    setStoryStage(STAGE.LAMP_WON);
    if (method === 'wit') {
      unlockPostcard('p6_palace');
      notify('✦ 魔法师端着玫瑰安眠茶沉沉睡去，你轻轻取回真神灯。破晓的金红染亮王宫，去北侧长椅与公主迎接晨曦吧。', 5600);
    } else {
      unlockPostcard('p7_colossus');
      notify('✦ 暗影巨像在晨光中崩解，真神灯脱手飞回你的掌心！去北侧长椅与公主迎接晨曦吧。', 5600);
    }
    syncStoryVisuals();
    saveNow(true);
  }

  function startColossusFight(): void {
    if (bossSummoned || colossusDefeated) return;
    bossSummoned = true;
    magicianAsleep = false;
    threeLampsRevealed = true;
    combat.spawnColossusBoss(3.4, -63.5);
    ctx.audio.playVoice('boss_colossus_roar');
    notify('✦ 魔法师撕开人皮长袍，化作暗影巨像！先用秘法蓄力破盾，再在红圈冲击波里闪避近战！', 5600);
    saveNow(true);
  }

  function onColossusDefeated(): void {
    if (colossusDefeated) return;
    colossusDefeated = true;
    bossSummoned = false;
    completeThreeLamps('fight');
  }

  /** 摸错假灯：紫焰反噬 + 刷出 2 只暗影小怪。 */
  function wrongLampBlast(): void {
    combat.spawnExtraBandits?.([{ x: -3, z: -63 }, { x: 3, z: -63 }]);
    skyAtmo.spawnDust(0, 3.6, -67, 26, false);
    ctx.audio.playRumble();
    notify('✦ 假灯炸开一团紫焰！两只暗影怪从烟火里扑了出来——先看清真灯再动手！', 4200);
  }

  /* ------------------------- m12 破晓终章 ------------------------- */
  function adventureEndingUnlocked(): boolean {
    return caveWindDone && caveLightDone && palaceRoutes.size >= 2;
  }

  function chooseFinale(id: string): void {
    if (finaleSeen) return;
    const choice = id as 'free_genie' | 'bless_city' | 'adventure';
    if (choice === 'adventure' && !adventureEndingUnlocked()) {
      notify('隐藏结局需要：狮窟双线全通 + 王宫至少 2 条不同突破路线。', 4200);
      return;
    }
    finaleChoice = choice;
    finaleSeen = true;
    finaleAnim = { kind: choice, t: 0, burst: 0 };
    ctx.audio.playSummon();
    ctx.audio.playVoice(choice === 'free_genie' ? 'genie_free_finale' : 'aladdin_adventure_finale');
    grantReward(260, 220);
    unlockPostcard('p8_finale');
    setStoryStage(STAGE.FINALE);
    if (choice === 'free_genie') {
      notify('“你终于自由了，朋友。”金色枷锁化作 60 颗上升星辰，灯神向你深深鞠躬，飞向晨曦。', 6200);
    } else if (choice === 'bless_city') {
      notify('“愿千夜城邦永远灯火通明。”全城的灯笼次第亮起，烟火在破晓里开出三层水光。', 6200);
    } else {
      notify('✦ 隐藏结局【共赴沙漠尽头】：公主换上青蓝骑装，双飞毯并肩升空，朝金色朝阳驶去。', 6800);
      void loadModelOrFallback('princess_travel', 1.66, () => createAladdinMesh(false)).then((m) => {
        princessTravelModel = m;
        m.position.set(PALACE_BENCH.x - 2.2, PALACE_BENCH.y + 0.15, PALACE_BENCH.z + 0.4);
        scene.add(m);
        syncStoryVisuals();
      });
    }
    saveNow(true);
  }

  /* ------------------------- 命运树 / 明信片 ------------------------- */
  function buildFateNodes(): FateNode[] {
    return [
      {
        id: 'A',
        title: '检查点 A · 奇迹狮窟灯前',
        subtitle: '双线出口：借风穿过狮首眼眶 / 借光校准双镜走暗门',
        unlocked: storyStage >= STAGE.ESCAPED,
        branches: [
          { id: 'wind', label: '借风之路', done: caveWindDone, detail: '穿过 2 道气流光环，从狮首高窗飞出' },
          { id: 'light', label: '借光之路', done: caveLightDone, detail: '校准两面青铜古镜，发现壁画与月牙暗门' }
        ]
      },
      {
        id: 'B',
        title: '检查点 B · 王宫庭院门前',
        subtitle: '四路破局：秘法 / 高窗 / 腰牌 / 密道',
        unlocked: storyStage >= STAGE.BREACH,
        branches: [
          { id: 'magic', label: '秘法碎柱强攻', done: palaceRoutes.has('magic'), detail: '用秘法击碎两座紫晶封印柱' },
          { id: 'window', label: '夜风高窗影袭', done: palaceRoutes.has('window'), detail: '星夜乘飞毯从西侧高窗潜入' },
          { id: 'badge', label: '腰牌伪装混入', done: palaceRoutes.has('badge'), detail: '白昼持皇家送货腰牌走正门' },
          { id: 'tunnel', label: '星象密道潜入', done: palaceRoutes.has('tunnel'), detail: '夜晚解开星柱连线从地底钻入' },
          { id: 'colossus', label: '正面击败暗影巨像', done: colossusDefeated, detail: '破盾后在红圈冲击波里连斩巨像' }
        ]
      },
      {
        id: 'C',
        title: '检查点 C · 破晓露台长椅',
        subtitle: '三种终局愿望与隐藏冒险结局',
        unlocked: storyStage >= STAGE.LAMP_WON,
        branches: [
          { id: 'free_genie', label: '释放灯神自由', done: finaleChoice === 'free_genie', detail: '金枷碎裂，灯神化作青蓝流星' },
          { id: 'bless_city', label: '祝福千夜城邦', done: finaleChoice === 'bless_city', detail: '全城灯火与三层喷泉烟火' },
          { id: 'adventure', label: '【隐藏】共赴沙漠尽头', done: finaleChoice === 'adventure', detail: '双飞毯并肩驶向金色朝阳' }
        ]
      }
    ];
  }

  function openFateTree(): void {
    ctx.input.setWorldInputLocked(true);
    ctx.ui.showFateTreeModal({
      stage: storyStage,
      stageLabel: STAGE_LABELS[storyStage] ?? STAGE_LABELS[0],
      nodes: buildFateNodes(),
      onReplay: (nodeId, branchId) => {
        ctx.ui.hideFateTreeModal();
        ctx.input.setWorldInputLocked(false);
        replayCheckpoint(nodeId, branchId);
      },
      onOpenGallery: () => {
        ctx.ui.hideFateTreeModal();
        openPostcardGallery();
      },
      onClose: () => {
        ctx.ui.hideFateTreeModal();
        ctx.input.setWorldInputLocked(false);
      }
    });
  }

  function openPostcardGallery(): void {
    ctx.input.setWorldInputLocked(true);
    ctx.ui.showPostcardGallery({
      postcards: POSTCARDS.map((c) => ({ ...c, unlocked: unlockedPostcards.has(c.id) })),
      unlockedCount: POSTCARDS.filter((c) => unlockedPostcards.has(c.id)).length,
      onExport: (id: string) => {
        const link = document.createElement('a');
        link.download = `aladdin-postcard-${id}-${Date.now()}.png`;
        link.href = ctx.ui.captureScreenshot
          ? ctx.ui.captureScreenshot()
          : (document.querySelector<HTMLCanvasElement>('#game-canvas')?.toDataURL('image/png') ?? '');
        link.click();
      },
      onClose: () => {
        ctx.ui.hidePostcardGallery();
        ctx.input.setWorldInputLocked(false);
      }
    });
  }

  function replayCheckpoint(nodeId: string, branchId: string): void {
    if (nodeId === 'A') {
      startCaveReplayCheckpoint();
      return;
    }
    if (nodeId === 'B') {
      sittingOnBench = false;
      flying = false;
      princessRescued = false;
      princessCoopDone = false;
      coopPlan = null;
      cageHits = 0;
      magicianAsleep = false;
      threeLampsRevealed = false;
      threeLampsSolved = false;
      bossSummoned = false;
      colossusDefeated = false;
      for (const p of barrierPillars) p.destroyed = false;
      palaceGateBreached = palaceRoutes.size > 0;
      storyStage = Math.max(storyStage, STAGE.DAYNIGHT);
      if (branchId === 'badge' && !hasRoyalBadge) {
        hasRoyalBadge = true;
      }
      aladdin.position.set(0, 2.9, -47);
      aladdin.rotation.y = Math.PI;
      magician.position.set(0, 2.8, -61);
      magician.rotation.y = 0;
      body.vx = body.vy = body.vz = 0;
      placePrincessForStage();
      syncStoryVisuals();
      alignBehindPlayerCamera(0.24);
      notify(`✦ 命运树回溯至【王宫庭院 · ${branchId}】。此前的收集物与金币全部保留。`, 4200);
      saveNow(true);
      updateUI(0);
      return;
    }
    // Checkpoint C: dawn bench
    storyStage = Math.max(storyStage, STAGE.LAMP_WON);
    sittingOnBench = false;
    flying = false;
    aladdin.position.set(PALACE_BENCH.x, PALACE_BENCH.y + 0.1, PALACE_BENCH.z + 1.5);
    aladdin.rotation.y = Math.PI;
    body.vx = body.vy = body.vz = 0;
    placePrincessForStage();
    syncStoryVisuals();
    alignBehindPlayerCamera(0.22);
    skyAtmo.setWorldHour(6.2);
    notify('✦ 命运树回溯至【破晓露台长椅】。重新许下最后一个愿望吧。', 4000);
    saveNow(true);
    updateUI(0);
  }


  function playerSupportY(x: number, z: number): number {
    const island = SKY_ISLES.find((isle) =>
      aladdin.position.y >= isle.y - 0.45 && Math.hypot(isle.x - x, isle.z - z) < isle.radius * 0.86
    );
    if (island) return islandFloors.get(island.id)?.(x, z) ?? island.y;
    return heightField.getY(x, z, aladdin.position.y);
  }

  function fitsWindWindow(pos: THREE.Vector3): boolean {
    return pos.y >= 8.8 && Math.hypot(pos.y + 0.72 - CAVE_WIND_WINDOW.y, pos.z - CAVE_WIND_WINDOW.z) <= CAVE_WIND_WINDOW.clearRadius;
  }

  const physicsWorld: PhysicsWorld = {
    bounds: { minX: -WORLD_BOUND, maxX: WORLD_BOUND, minZ: -WORLD_BOUND, maxZ: WORLD_BOUND },
    colliders,
    circles,
    getGroundY: playerSupportY,
    customClamp: (pos, radius) => {
      if (pos.x > 66.2 && isInLionCaveArea(pos.x, pos.z) && pos.y < 13) {
        // Keep entrance open corridor completely passable when challenge hasn't sealed the door
        if (!caveChallengeActive && pos.x < 71.5 && Math.abs(pos.z + 16) < 5.0) return;
        const windExitReady =
          caveChallengeActive &&
          caveActiveWish === 'wind' &&
          caveRings[0].cleared &&
          caveRings[1].cleared &&
          fitsWindWindow(pos);
        if (windExitReady && pos.x <= 68.5) return;
        if (lightDoorOpen && pos.z <= -23.5) {
          pos.x = THREE.MathUtils.clamp(pos.x, 68.5, 98.5);
          pos.z = Math.max(pos.z, -30.8);
          return;
        }

        if (caveChallengeActive && pos.x < caveSealCollider.maxX + radius && Math.abs(pos.z + 16) < 5.0 && pos.y < 8.5) {
          pos.x = caveSealCollider.maxX + radius;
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

  function syncCaveSealDoor(): void {
    const sealed = !banditRoadCleared || caveChallengeActive;
    caveSealDoor.visible = sealed;
    caveSealDoor.position.y = sealed ? 3.4 : 15.0;
    caveSealCollider.minY = caveSealDoor.position.y - caveSealSize.height / 2;
    caveSealCollider.maxY = sealed ? caveSealDoor.position.y + caveSealSize.height / 2 : -Infinity;
    caveRoadLockCollider.maxY = banditRoadCleared ? -Infinity : 12;
  }

  function syncCaveVisuals(): void {
    syncCaveSealDoor();
    const isWind = caveChallengeActive && caveActiveWish === 'wind';
    const isLight = caveChallengeActive && caveActiveWish === 'light';
    mirror1Obj.visible = mirror2Obj.visible = isLight;
    for (const collider of caveMirrorColliders) collider.maxY = isLight ? collider.minY + 1.27 : -Infinity;
    highWindowFrame.visible = isWind;
    highWindowMasonry.visible = isWind;
    for (const { collider, top } of highWindowColliders) collider.maxY = isWind ? top : -Infinity;
    windChimeProp.visible = isWind;
    for (const streamer of blueStreamers) streamer.visible = isWind;
    updraftGroup.visible = isWind;
    caveSafetyLedge.visible = isWind;
    safetyLedgeSupports.visible = isWind;
    for (const collider of safetyLedgeColliders) collider.maxY = isWind ? 3.65 : -Infinity;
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
    for (const { collider, top } of lightRouteWalls) collider.maxY = lightDoorOpen ? top : -Infinity;

  }

  function syncPlayerCape(): void {
    const clothCape = aladdin.userData.clothCape as THREE.Object3D | undefined;
    if (clothCape) clothCape.visible = (hasCape || comparisonMode) && playerWaterMode !== 'swim';
  }

  function syncPlayerEquipment(): void {
    syncPlayerCape();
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
    const st = storyStage;

    const m4Target =
      caveChallengeActive && caveActiveWish === 'light'
        ? { x: 72, z: -28.5 }
        : caveChallengeActive && caveActiveWish === 'wind'
          ? { x: caveRings[0].cleared ? 66.2 : caveRings[0].pos.x, z: caveRings[0].cleared ? -16 : caveRings[0].pos.z }
          : { x: 66.2, z: -16 };

    return [
      {
        id: 'm1_uncle',
        category: 'main',
        title: '集市初遇神秘“叔叔”',
        description: '穿过集市中心喷泉广场，向东口拜访神秘商旅，取得【守护魔戒】。',
        targetX: 20,
        targetZ: -5,
        current: st >= STAGE.RING ? 1 : 0,
        target: 1,
        completed: st >= STAGE.RING,
        rewardText: '+30 金币 · 守护魔戒'
      },
      {
        id: 'm2_road',
        category: 'main',
        title: '沙道封锁 · 枯骨峡谷与新月商港',
        description: banditRoadCleared
          ? '商道已开，沿着东方绿洲大道前往巨狮石门。'
          : '绿洲通往狮窟的商道被沙盗路障封锁（46,-4）：可正面击败【沙盗头目·赤巾哈桑】，或白天去新月商港找老水手花 60 金币买【沙盗暗号布条】。',
        targetX: banditRoadCleared ? 54 : CANYON_ANCHOR.barricade.x,
        targetZ: banditRoadCleared ? -16 : CANYON_ANCHOR.barricade.z,
        current: banditRoadCleared || st >= STAGE.ROAD_CLEAR ? 1 : 0,
        target: 1,
        completed: banditRoadCleared || st >= STAGE.ROAD_CLEAR,
        rewardText: '+120 金币 · 狮窟通行符'
      },
      {
        id: 'm3_lamp',
        category: 'main',
        title: '奇迹狮窟取回旧油灯',
        description: '穿过东北岩壁的巨狮石门进入秘宝内殿，登顶金币山巅取回旧油灯。',
        targetX: 83,
        targetZ: -16,
        current: st >= STAGE.LAMP ? 1 : 0,
        target: 1,
        completed: st >= STAGE.LAMP,
        rewardText: '+80 金币 · 古老神灯'
      },
      {
        id: 'm4_escape',
        category: 'main',
        title: '擦灯择路 · 借风或借光逃出狮窟',
        description:
          '石门落下，你被锁在狮窟内。向灯神许愿【借一阵风】穿过双环飞出狮首眼眶，或【照亮藏起来的路】校准双镜走月牙暗门。',
        targetX: m4Target.x,
        targetZ: m4Target.z,
        current: st >= STAGE.ESCAPED ? 1 : 0,
        target: 1,
        completed: st >= STAGE.ESCAPED,
        rewardText: '临时的灯神飞毯 · 一段自由'
      },
      {
        id: 'm5_terrace',
        category: 'main',
        title: '月光露台 · 第一愿望正式赐毯',
        description:
          '魔毯的力量尚未完全觉醒。带上神灯登上西方月光露台（-48,-11）的祭坛擦亮神灯，正式解锁永久飞毯与皇家星夜披风。',
        targetX: -48,
        targetZ: -11,
        current: st >= STAGE.TERRACE ? 1 : 0,
        target: 1,
        completed: st >= STAGE.TERRACE,
        rewardText: '+100 金币 · 永久飞毯 + 皇家披风'
      },
      {
        id: 'm6_royal_date',
        category: 'main',
        title: '星夜赴约 · 携公主双人魔毯夜游',
        description:
          '前往王宫南庭（12,-55）接公主同乘魔毯。依次穿过 5 道金色玫瑰光环：王宫→集市喷泉→商港灯塔→绿洲→回到王宫，完成定情。',
        targetX: PALACE_DATE_COURT.x,
        targetZ: PALACE_DATE_COURT.z,
        current: st >= STAGE.DATE ? 1 : 0,
        target: 1,
        completed: st >= STAGE.DATE,
        rewardText: '+140 金币 · 星月信物'
      },
      {
        id: 'm7_lamp_heist',
        category: 'main',
        title: '新灯换旧灯 · 黑夜追踪',
        description:
          '回到集市触发失窃事件：调查香料商、吟游诗人与北口假铜灯推车，集齐 2 条以上线索后沿紫烟追踪至王宫。',
        targetX: heistClues.size >= 2 ? 0 : 4,
        targetZ: heistClues.size >= 2 ? -45 : -8,
        current: heistClues.size,
        target: 2,
        completed: heistSolved || st >= STAGE.HEIST,
        rewardText: '+90 金币 · 紫烟线索'
      },
      {
        id: 'm8_day_night',
        category: 'main',
        title: '观星破障 · 昼夜筹备',
        description:
          '去西北古城星象遗迹找天文学家莱拉拨动【星象日晷】：白昼采【星夜安眠草】、拿【皇家送货腰牌】；星夜打开星图密道与夜风气流。',
        targetX: RUINS_ANCHOR.sundial.x,
        targetZ: RUINS_ANCHOR.sundial.z,
        current: (dayPrepDone ? 1 : 0) + (nightPrepDone ? 1 : 0),
        target: 2,
        completed: dayPrepDone && nightPrepDone,
        rewardText: '+110 金币 · 昼夜双态解禁'
      },
      {
        id: 'm9_palace_breach',
        category: 'main',
        title: '突入白玉王宫庭院（四选一）',
        description:
          '四路破局：秘法击碎紫晶封印柱 / 星夜飞毯翻西高窗 / 白昼持皇家腰牌走正门 / 星夜从遗迹地底密道潜入。',
        targetX: 0,
        targetZ: -49,
        current: palaceRoutes.size,
        target: 1,
        completed: palaceGateBreached || st >= STAGE.BREACH,
        rewardText: '+120 金币 · 王宫通道'
      },
      {
        id: 'm10_princess_coop',
        category: 'main',
        title: '藏宝殿里应外合',
        description:
          '击碎东偏殿（16,-68）的星光牢笼救出公主，再与她定计：有【星夜安眠草】就献上玫瑰安眠茶，否则由她敲锣引开魔法师 15 秒。',
        targetX: 16,
        targetZ: -68,
        current: princessCoopDone ? 1 : princessRescued ? 1 : 0,
        target: 1,
        completed: princessCoopDone || st >= STAGE.COOP,
        rewardText: '+100 金币 · 里应外合'
      },
      {
        id: 'm11_boss_climax',
        category: 'main',
        title: '三灯辨真与魔导师决战',
        description:
          '圣坛并排三盏神灯：转过庭院两面青铜折射镜聚月光（或带壁画记忆在星夜辨认）。摸错会被紫焰反噬；识破真灯后可选安眠免战，或直面二阶段暗影巨像。',
        targetX: 0,
        targetZ: -67,
        current: threeLampsSolved ? 1 : threeLampsRevealed ? 1 : 0,
        target: 1,
        completed: threeLampsSolved || st >= STAGE.LAMP_WON,
        rewardText: '+200 金币 · 真神灯'
      },
      {
        id: 'm12_dawn',
        category: 'main',
        title: '破晓露台与最后的心愿',
        description:
          '在王宫正殿入口左侧的白玉长椅与公主会合，许下最后一个愿望：释放灯神 / 祝福城邦 / 【隐藏】共赴沙漠尽头。',
        targetX: PALACE_BENCH.x,
        targetZ: PALACE_BENCH.z,
        current: st >= STAGE.FINALE ? 1 : 0,
        target: 1,
        completed: st >= STAGE.FINALE,
        rewardText: '+260 金币 · 8 张旅途明信片'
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
          : '香料商遗落的宝箱在绿洲北岸栈桥东侧，快去开启取回吧。',
        targetX: saffronFound ? -7.6 : OASIS_DOCK_CHEST.x,
        targetZ: saffronFound ? 6.8 : OASIS_DOCK_CHEST.z,
        current: spiceDelivered ? 2 : saffronFound ? 1 : 0,
        target: 2,
        completed: spiceDelivered,
        rewardText: '+90 金币 · +70 EXP'
      },
      {
        id: 's3_shards',
        category: 'side',
        title: '【支线】星辉碎片收集家',
        description: '收集散落在集市、绿洲、狮窟、露台、王宫、商港、峡谷、遗迹与云海的 24 枚黄金星辉碎片。',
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
      },
      {
        id: 's9_delivery',
        category: 'side',
        title: '【支线】新月商港的送货腰牌',
        description: '白昼前往新月商港码头找老水手，接下丝路运货委托，取得【皇家送货腰牌】。',
        targetX: HARBOR_ANCHOR.sailor.x,
        targetZ: HARBOR_ANCHOR.sailor.z,
        current: hasRoyalBadge ? 1 : 0,
        target: 1,
        completed: hasRoyalBadge,
        rewardText: '+60 金币 · 皇家送货腰牌'
      },
      {
        id: 's10_skyrace',
        category: 'side',
        title: '【支线】云海浮岛金环竞速',
        description: '乘飞毯穿过云海浮岛周围的 4 道高空金环，试试真正的立体飞行技术。',
        targetX: SKY_ISLES[1].x,
        targetZ: SKY_ISLES[1].z,
        current: skyRaceCleared,
        target: skyRaceItems.length,
        completed: skyRaceCleared >= skyRaceItems.length,
        rewardText: '+140 金币 · +120 EXP'
      },
      {
        id: 's11_stars',
        category: 'side',
        title: '【支线】星夜观星者',
        description: '在星夜拨动星象日晷，让古城遗迹的石柱星图与地底密道一同苏醒。',
        targetX: RUINS_ANCHOR.sundial.x,
        targetZ: RUINS_ANCHOR.sundial.z,
        current: nightPrepDone ? 1 : 0,
        target: 1,
        completed: nightPrepDone,
        rewardText: '+80 金币 · +70 EXP'
      },
      {
        id: 's12_leader',
        category: 'side',
        title: '【战斗支线】击败沙盗头目赤巾哈桑',
        description: '在枯骨峡谷商道路障处正面击败沙盗头目，为往来商旅夺回通行权。',
        targetX: CANYON_ANCHOR.barricade.x,
        targetZ: CANYON_ANCHOR.barricade.z,
        current: banditLeaderDefeated ? 1 : 0,
        target: 1,
        completed: banditLeaderDefeated,
        rewardText: '+120 金币 · +100 EXP'
      }
    ];
  }

  function refreshAutoTrackedMainQuest(): void {
    const quests = buildQuests();
    const cur = quests.find((q) => q.id === trackedQuestId);
    // Never overwrite manual active side-quest tracking every frame.
    if (cur && cur.category === 'side' && !cur.completed) return;
    if (!cur || cur.completed) {
      const nextMain = quests.find((q) => q.category === 'main' && !q.completed);
      const nextSide = quests.find((q) => !q.completed);
      trackedQuestId = nextMain?.id ?? nextSide?.id ?? 'm12_dawn';
    }
  }

  function saveNow(quiet = true): void {
    refreshAutoTrackedMainQuest();
    if (comparisonMode) return;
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
      shadowBossDefeated,
      storyVersion: 2,
      banditRoadCleared,
      roadClearedVia,
      banditLeaderDefeated,
      royalDateDone,
      dateRingsCleared: dateRingsCleared.map((done, i) => (done ? i : -1)).filter((i) => i >= 0),
      heistTriggered,
      heistCluesFound: [...heistClues],
      lampStolen: heistTriggered && !hasLamp,
      dayPrepDone,
      nightPrepDone,
      sundialHour: skyAtmo.getWorldHour(),
      palaceGateBreached,
      palaceRoutesDone: [...palaceRoutes],
      princessCoopDone,
      coopPlan,
      princessRescued,
      threeLampsSolved,
      colossusDefeated,
      bossPhase: colossusDefeated ? 2 : bossSummoned ? 1 : 0,
      finaleSeen,
      unlockedPostcards: [...unlockedPostcards],
      fateTreeVisited: [],
      hasRoyalBadge,
      hasStarToken,
      ruinsSecretOpen,
      skyIslandsVisited: loadedRegions.has('sky')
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
    banditRoadCleared = Boolean(saved.banditRoadCleared) || storyStage >= STAGE.ROAD_CLEAR;
    roadClearedVia = saved.roadClearedVia ?? null;
    banditLeaderDefeated = Boolean(saved.banditLeaderDefeated);
    royalDateDone = Boolean(saved.royalDateDone);
    for (const idx of saved.dateRingsCleared ?? []) {
      if (idx >= 0 && idx < dateRingsCleared.length) dateRingsCleared[idx] = true;
    }
    heistTriggered = Boolean(saved.heistTriggered) || storyStage >= STAGE.HEIST;
    heistSolved = storyStage >= STAGE.HEIST;
    heistClues.clear();
    for (const clue of saved.heistCluesFound ?? []) {
      if (clue === 'merchant' || clue === 'bard' || clue === 'cart') heistClues.add(clue);
    }
    dayPrepDone = Boolean(saved.dayPrepDone);
    nightPrepDone = Boolean(saved.nightPrepDone);
    ruinsSecretOpen = Boolean(saved.ruinsSecretOpen) || nightPrepDone;
    palaceRoutes.clear();
    for (const route of saved.palaceRoutesDone ?? []) {
      if (route === 'magic' || route === 'window' || route === 'badge' || route === 'tunnel') palaceRoutes.add(route);
    }
    palaceGateBreached = Boolean(saved.palaceGateBreached) || storyStage >= STAGE.BREACH;
    princessRescued = Boolean(saved.princessRescued) || storyStage >= STAGE.COOP;
    princessCoopDone = Boolean(saved.princessCoopDone) || storyStage >= STAGE.COOP;
    coopPlan = saved.coopPlan ?? null;
    cageHits = princessRescued ? 2 : 0;
    threeLampsSolved = Boolean(saved.threeLampsSolved) || storyStage >= STAGE.LAMP_WON;
    threeLampsRevealed = threeLampsSolved || Boolean(saved.muralDiscovered);
    colossusDefeated = Boolean(saved.colossusDefeated);
    bossSummoned = false;
    finaleSeen = Boolean(saved.finaleSeen) || storyStage >= STAGE.FINALE;
    hasRoyalBadge = Boolean(saved.hasRoyalBadge);
    hasStarToken = Boolean(saved.hasStarToken);
    unlockedPostcards.clear();
    for (const id of saved.unlockedPostcards ?? []) unlockedPostcards.add(id);
    combat?.setFirstBanditDone(banditsDefeated > 0);
    if (combat && saved.combatMode) {
      combat.mode = saved.combatMode;
      combat.syncHandGearVisibility();
    }

    if (typeof saved.worldHour === 'number') skyAtmo.setWorldHour(saved.worldHour);
    if (saved.playerPos) {
      const { x, y, z } = saved.playerPos;
      const onOldBalcony = !flying && y >= 5.8 && y <= 6.7 &&
        Math.abs(x - PALACE_DATE_COURT.x) <= 5.5 && Math.abs(z - PALACE_DATE_COURT.z) <= 4;
      aladdin.position.set(x, onOldBalcony ? PALACE_DATE_COURT.y + 0.06 : y, z);
      aladdin.rotation.y = saved.playerYaw ?? Math.PI;
      carpetCruiseY = Math.max(aladdin.position.y, 4);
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
    } else if (inCaveZone && hasLamp && storyStage < STAGE.ESCAPED) {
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
    if (storyStage >= STAGE.LAMP) {
      magician.position.set(0, 2.8, -61);
      magician.rotation.y = 0;
    }
    if (storyStage >= STAGE.TERRACE) {
      genieActivated = true;
      genie.visible = true;
      genie.position.set(-49, 3.8, -15);
      genie.rotation.y = Math.PI * 0.3;
      lampShrineModel.visible = true;
    }
    if (heistTriggered && !heistSolved) skyAtmo.setWorldHour(22.5);
    placePrincessForStage();
    syncStoryVisuals();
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
    const insideCave = isInLionCaveArea(aladdin.position.x, aladdin.position.z) && aladdin.position.y < 14;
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
        skillCooldowns: combat?.getSkillCooldowns(),
        activeBoss: combat?.getClosestActiveBoss() ?? null,
        hasRing,
        hasLamp,
        hasHerb,
        hasCape,
        hasCarpet,
        flying,
        carpetLanding: flying && carpetLanding,
        sprinting: body.speed > 6.8 && !flying,
        stamina: body.stamina,
        mood: skyAtmo.getMood(),
        timeLabel: skyAtmo.getTimeLabel(),
        clockPhase: skyAtmo.getClockPhase(),
        storyStage,
        heistActive: heistTriggered && !heistSolved,
        dateFlightActive,
        hasRoyalBadge
      },
      {
        playerX: aladdin.position.x,
        playerY: aladdin.position.y,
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
    // IMPORTANT: the cave carpet is a "灯神临时召唤态" only. Permanent carpet +
    // royal cape are granted later at the Moonlight Terrace (m5), which fixes the
    // old bug where exiting the cave already unlocked everything.
    storyStage = Math.max(storyStage, STAGE.ESCAPED);
    if (!magicianAsleep && storyStage < STAGE.LAMP_WON) {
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
      hasCarpet = false;
      aladdin.position.set(55, 11.8, -16);
      aladdin.rotation.y = -Math.PI / 2;
      carpetCruiseY = 11.8;
      ctx.audio.playWindChime();
      window.setTimeout(() => ctx.audio.playVoice('genie_wind_chime'), 600);
      ctx.ui.showSubtitle('✦ 飞跃狮首眼眶！旧风铃响起，阿格拉巴的璀璨夜市尽收眼底！', 4200);
    } else {
      flying = false;
      aladdin.position.set(55.9, getWorldGroundY(55.9, -30.5) + 0.15, -30.5);
      aladdin.rotation.y = -Math.PI * 0.75;
      ctx.audio.playVoice('aladdin_escape_light');
      ctx.ui.showSubtitle('✦ 穿过月牙密道！壁画中灯神的秘密已记入旅途手札，自由飞毯也已解封！', 4200);
    }

    alignBehindPlayerCamera();
    syncPlayerEquipment();
    pendingCavePostcardRoute = route;
    updateUI(0);
    saveNow(true);
    window.setTimeout(() => {
      if (!hasCarpet) {
        flying = false;
        hasCape = false;
        syncPlayerEquipment();
        notify('✦ 临时的灯神飞毯化作青蓝星尘收回灯中。魔毯的力量尚未完全觉醒，带上神灯前往西方月光露台唤醒灯神吧！', 6000);
      }
    }, route === 'wind' ? 1500 : 700);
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
    storyStage = Math.max(storyStage, STAGE.RING);
    skyAtmo.setWorldHour(17.5);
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
        notify('“披风已系于双肩！微风掠过时它会随你的身姿起舞。”再许下飞毯之愿吧。', 3800);
      } else {
        wishDoneCarpet = true;
        hasCarpet = true;
        hasCape = true;
        ctx.state.hasRoyalOutfit = true;
        flying = true;
        carpetCruiseY = Math.max(aladdin.position.y + 2.2, 6);
        ctx.audio.playSummon();
        ctx.audio.playVoice('genie_wish_carpet', '波斯飞毯已认你为主人！点击右下角飞毯图标可随时起降！');
        notify('“波斯飞毯已认你为主人！”点击右下角飞毯图标可随时起降。公主在王宫南庭等你。', 4600);
      }
      syncPlayerEquipment();
      magician.position.set(0, 2.8, -61);
      magician.rotation.y = 0;
      if (hasCarpet || wishDoneCarpet) {
        setStoryStage(STAGE.TERRACE);
        grantReward(100, 90);
      }
      saveNow(true);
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
        grantReward(30, 40);
        setStoryStage(STAGE.RING);
        saveNow();
        ctx.audio.playChime(2);
        ctx.audio.playVoice('magician_bazaar');
        ctx.ui.showSubtitle('神秘“叔叔”：“收下这枚守护魔戒，去东方沙漠的巨狮洞窟替我取回旧油灯！”', 4500, 'magician');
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
        ctx.ui.showSubtitle(msg, 3600, 'bard');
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
          ctx.ui.showSubtitle(msg, 3800, 'merchant');
        } else {
          ctx.audio.playChime(1.6);
          const msg = spiceDelivered
            ? '香料商：“西摊的【星夜安眠草】随时为你备好，祝你顺利取回神灯！”'
            : '香料商：“我那盒番红花被装进铜箱，落在绿洲北岸栈桥东侧了。帮我找回，重重有赏！”';
          ctx.audio.playVoice(spiceDelivered ? 'npc_merchant_done' : 'npc_merchant', msg);
          ctx.ui.showSubtitle(msg, 3800, 'merchant');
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
        ctx.ui.showSubtitle(msg, 3600, 'weaver');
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
        ctx.ui.showSubtitle(msg, 4200, 'ferryman');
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
        ctx.ui.showSubtitle(msg, 3800, 'astronomer');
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
        ctx.ui.showSubtitle(msg, 3400, { portrait: 'guard', name: gi === 0 ? '王宫卫士塔里克' : '王宫卫士卡里姆' });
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
        ctx.ui.showSubtitle(msg, 3400, citizenSpeakers[ci % citizenSpeakers.length]);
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
          ctx.ui.showSubtitle(msg, 4000, 'aladdin');
        } else {
          const msg = '打开秘宝铜箱！获得 +40 金币、+35 EXP！';
          ctx.audio.playVoice('aladdin_chest', msg);
          ctx.ui.showSubtitle(msg, 2800, 'aladdin');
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
          ctx.ui.showSubtitle(msg, 3400, 'aladdin');
        } else {
          const msg = '喷泉水光荡漾，清凉的水汽映出整座城邦的星河倒影（生命已恢复满格）。';
          ctx.audio.playVoice('aladdin_fountain', msg);
          ctx.ui.showSubtitle(msg, 2600, 'aladdin');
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
        ctx.ui.showSubtitle(msg, 3200, 'merchant');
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
        setStoryStage(STAGE.LAMP);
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
        ctx.ui.showSubtitle('石门轰然落下！魔法师把你锁在了狮窟内！快擦拭手中的旧油灯！', 4600, 'magician');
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
          ctx.ui.showSubtitle('✔ 古镜 #1 已锁定！顺着青绿光束前往东北侧第二面青铜古镜。', 3000, 'aladdin');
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
          ctx.ui.showSubtitle(msg, 3400, 'aladdin');
        } else {
          ctx.audio.playChime(1.4);
          ctx.ui.showSubtitle(`转动青铜古镜 #1（还差 ${(2 - mirror1Step + 8) % 8} 次锁定目标）`, 2200, 'aladdin');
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
          ctx.ui.showSubtitle('✔ 双镜已锁定！顺着星光石阶前往壁画与西侧金色暗门。', 3200, 'aladdin');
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
          ctx.ui.showSubtitle(msg, 4600, 'aladdin');
        } else {
          ctx.audio.playChime(1.6);
          ctx.ui.showSubtitle(`转动青铜古镜 #2（还差 ${(2 - mirror2Step + 8) % 8} 次锁定东北月牙石壁）`, 2200, 'aladdin');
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
        ctx.ui.showSubtitle('✦ 你照亮了密室壁画！顺着壁画西侧发光地砖，穿过金色暗门走出狮窟！', 4600, 'genie');
      }
    },
    {
      id: 'prop_cave_light_exit',
      label: '穿过西侧月牙暗门离开狮窟',
      pos: secretExitPortal.position.clone(),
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
      enabled: () => storyStage >= STAGE.LAMP,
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
      label: '✦ 查看王宫四路破局：秘法 / 高窗 / 腰牌 / 密道',
      pos: new THREE.Vector3(0, 2.8, -31),
      radius: 5.0,
      mesh: plazaDisc,
      enabled: () => storyStage >= STAGE.DAYNIGHT && !palaceGateBreached,
      onTrigger: () => {
        interactAnimTimer = 0.5;
        ctx.audio.playChime(1.8);
        notify(
          `✦ 王宫四路破局：① 秘法击碎两座紫晶封印柱（${[...palaceRoutes].includes('magic') ? '✔' : '未'}） ② 星夜飞毯翻西高窗 ③ 白昼持【皇家送货腰牌】${hasRoyalBadge ? '（已有）' : '（未持）'}走正门 ④ 星夜解开遗迹星柱从地底密道潜入。`,
          6200
        );
      }
    },
    /* ---------------- m2 商道封锁 ---------------- */
    {
      id: 'prop_barricade',
      get label() {
        return banditRoadCleared ? '检查已拆除的沙盗路障' : '✦ 清除沙盗路障（正面迎战沙盗头目）';
      },
      pos: new THREE.Vector3(CANYON_ANCHOR.barricade.x, barricadeGroundY + 1.0, CANYON_ANCHOR.barricade.z),
      radius: 6.5,
      mesh: barricadeHolder,
      enabled: () => !banditRoadCleared,
      onTrigger: () => {
        interactAnimTimer = 0.6;
        if (combat.getBanditLeaderAlive()) {
          notify('赤巾哈桑就在路障后守着！用弯刀、格斗或秘法击倒他（或去商港买暗号绕行）。', 3600);
          return;
        }
        combat.spawnBanditLeader(CANYON_ANCHOR.barricade.x + 5.5, CANYON_ANCHOR.barricade.z - 3);
        ctx.audio.playTelegraphAlert();
        notify('✦ 赤巾哈桑拔出双弯刀：“想过这条道？先问问我的刀！”——击败他即可拆除路障。', 4600);
      }
    },
    {
      id: 'npc_sailor_harbor',
      get label() {
        if (!banditRoadCleared && !hasRoyalBadge) return '向新月商港老水手打听（可买暗号绕行）';
        if (!hasRoyalBadge) return '接下丝路运货委托 · 取得皇家送货腰牌';
        return '与老水手闲聊';
      },
      pos: sailorNpc.position.clone(),
      radius: 4.6,
      mesh: sailorNpc,
      enabled: () => true,
      onTrigger: () => {
        interactAnimTimer = 0.65;
        const passDay = skyAtmo.getClockPhase() === 'day' || dayPrepDone;
        // Day-time delivery commission (m8 prep + s9)
        if (!hasRoyalBadge && storyStage >= STAGE.HEIST) {
          if (!passDay) {
            notify('老水手：“腰牌要等白昼才盖得上王室印——去拨日晷吧，孩子。”', 3600);
            return;
          }
          hasRoyalBadge = true;
          grantReward(60, 55);
          ctx.audio.playSummon();
          notify('✦ 你接过【皇家送货腰牌】：白昼可凭它在王宫正门大摇大摆走进庭院。', 4600);
          saveNow(true);
          return;
        }
        if (!banditRoadCleared && !hasRoyalBadge) {
          if (gold >= 60) {
            gold -= 60;
            grantReward(0, 30);
            hasRoyalBadge = true;
            clearBanditRoad('harbor');
            notify('✦ 老水手收下 60 金币，塞给你【沙盗暗号布条】：从崖壁小舟绕过去，路障那里会放行。', 5000);
          } else {
            notify(`老水手：“暗号布条要 60 金币，你现在只有 ${gold}。也可以直接去峡谷打穿路障。”`, 4000);
          }
          saveNow(true);
          return;
        }
        ctx.audio.playChime(1.6);
        notify('老水手：“顺着丝路一路向北，就是那座白玉王宫。别在夜里靠近西墙——那里有风。”', 3800);
      }
    },
    /* ---------------- m5 露台正式赐毯 ---------------- */
    {
      id: 'prop_terrace_altar',
      get label() {
        return wishDoneCarpet ? '在露台祭坛回味第一愿望' : '✦ 登上祭坛 · 正式许下第一愿望（永久飞毯 + 皇家披风）';
      },
      pos: new THREE.Vector3(-48, 3.8, -11),
      radius: 5.2,
      mesh: shrineTable,
      enabled: () => storyStage === STAGE.ESCAPED,
      onTrigger: () => {
        interactAnimTimer = 0.7;
        if (!genieActivated) {
          genieActivated = true;
          genie.visible = true;
        }
        genie.position.set(-49, 3.8, -15);
        showGenieWishDialog();
      }
    },
    /* ---------------- m6 双人夜游 ---------------- */
    {
      id: 'npc_princess_balcony',
      get label() {
        if (dateFlightActive) return '（公主正与你同乘魔毯）';
        if (royalDateDone) return '与公主在南庭叙旧';
        return '✦ 邀请公主同乘魔毯 · 星夜夜游';
      },
      get pos() {
        return princess.position.clone();
      },
      radius: 5.0,
      mesh: princess,
      enabled: () => storyStage >= STAGE.TERRACE && storyStage < STAGE.COOP && !dateFlightActive,
      onTrigger: () => {
        interactAnimTimer = 0.7;
        if (royalDateDone) {
          ctx.audio.playChime(2.0);
          notify('公主：“那天晚上的星，我全记住了。”', 3200);
          return;
        }
        if (!hasCarpet) {
          notify('公主：“你的魔毯还没真正醒来呢——先去西边那座月光露台吧。”', 3400);
          return;
        }
        startRoyalDate();
      }
    },
    /* ---------------- m7 神灯失窃调查 ---------------- */
    {
      id: 'prop_fake_cart',
      label: '调查假铜灯推车（找出紫晶碎屑）',
      pos: new THREE.Vector3(4, 0.9, -8),
      radius: 4.2,
      mesh: cartHolder,
      enabled: () => heistTriggered && !heistSolved,
      onTrigger: () => {
        interactAnimTimer = 0.6;
        cartCrystal.visible = true;
        skyAtmo.spawnDust(4.6, 0.6, -8.6, 18, true);
        collectHeistClue('cart', '推车底下散落着一颗紫色魔晶碎屑，还有一串向王宫延伸的紫烟脚印。');
        heistTrail.visible = true;
      }
    },
    /* ---------------- m8 星象日晷 ---------------- */
    {
      id: 'prop_sundial',
      get label() {
        return `✦ 拨动星辰时钟（当前 ${skyAtmo.getTimeLabel()}）`;
      },
      pos: new THREE.Vector3(RUINS_ANCHOR.sundial.x, 3.0, RUINS_ANCHOR.sundial.z),
      radius: 5.2,
      get mesh() { return regionGroups.get('ruins')?.getObjectByName('ruins-sundial') ?? unloadedRegionProp; },
      enabled: () => storyStage >= STAGE.HEIST,
      onTrigger: () => {
        interactAnimTimer = 0.5;
        ctx.audio.playChime(2.6);
        openSundialPanel();
      }
    },
    {
      id: 'prop_ruins_hatch',
      get label() {
        return isRuinsPassageOpen() ? '✦ 从星图密道潜入王宫内庭（路线四）' : '星图石盖关闭 · 等待星夜';
      },
      get pos() {
        const { x, z } = RUINS_ANCHOR.hatch;
        return new THREE.Vector3(x, getWorldGroundY(x, z) + 0.4, z);
      },
      radius: 4.4,
      get mesh() { return regionGroups.get('ruins')?.getObjectByName('ruins-hatch') ?? unloadedRegionProp; },
      enabled: () => storyStage >= STAGE.DAYNIGHT && !palaceRoutes.has('tunnel'),
      onTrigger: () => {
        interactAnimTimer = 0.6;
        if (!isRuinsPassageOpen()) {
          notify('密道需要星夜星图的星线才能唤醒——拨日晷到【星夜潜行】。', 3600);
          return;
        }
        flying = false;
        aladdin.position.copy(palaceTunnelExit.position);
        aladdin.position.y += 0.15;
        aladdin.rotation.y = Math.PI / 2;
        body.vx = body.vy = body.vz = 0;
        alignBehindPlayerCamera(0.24);
        completePalaceBreach('tunnel');
      }
    },
    /* ---------------- m9 四路破局 ---------------- */
    {
      id: 'prop_barrier_pillar_0',
      label: '✦ 【路线一】秘法击碎紫晶封印柱',
      get pos() {
        return barrierPillars[0].group.position.clone().setY(barrierPillars[0].group.position.y + 2.0);
      },
      radius: 4.6,
      mesh: barrierPillars[0].group,
      enabled: () => storyStage >= STAGE.DAYNIGHT && !barrierPillars[0].destroyed,
      onTrigger: () => hitBarrierPillar(0)
    },
    {
      id: 'prop_barrier_pillar_1',
      label: '✦ 【路线一】秘法击碎紫晶封印柱',
      get pos() {
        return barrierPillars[1].group.position.clone().setY(barrierPillars[1].group.position.y + 2.0);
      },
      radius: 4.6,
      mesh: barrierPillars[1].group,
      enabled: () => storyStage >= STAGE.DAYNIGHT && !barrierPillars[1].destroyed,
      onTrigger: () => hitBarrierPillar(1)
    },
    {
      id: 'prop_palace_window_stealth',
      label: '✦ 【路线二】夜风高窗 · 乘飞毯翻入王宫',
      pos: new THREE.Vector3(-15, 10.5, -75),
      radius: 6.0,
      mesh: barricadeHolder,
      enabled: () => storyStage >= STAGE.DAYNIGHT && !palaceRoutes.has('window'),
      onTrigger: () => {
        interactAnimTimer = 0.8;
        if (!nightPrepDone) {
          notify('西高窗只有星夜才会有夜风气流托住魔毯——先把日晷拨到【星夜潜行】。', 4000);
          return;
        }
        if (!flying) {
          notify('需要先召唤魔毯腾空，再飞向西侧高窗（-15, 10.5, -75）。', 3400);
          return;
        }
        flying = false;
        aladdin.position.set(0, 2.9, -66);
        aladdin.rotation.y = Math.PI;
        body.vx = body.vy = body.vz = 0;
        alignBehindPlayerCamera(0.24);
        completePalaceBreach('window');
      }
    },
    {
      id: 'npc_guard_gate',
      label: '✦ 【路线三】向正门卫士出示皇家送货腰牌',
      get pos() {
        return guard1.position.clone().setY(2.8);
      },
      radius: 4.4,
      mesh: guard1,
      enabled: () => storyStage >= STAGE.DAYNIGHT && !palaceRoutes.has('badge'),
      onTrigger: () => {
        interactAnimTimer = 0.6;
        if (!hasRoyalBadge) {
          ctx.audio.playVoice('npc_guard_1');
          notify('卫士：“没有王室腰牌？退回去！”（白昼在商港找老水手接运货委托可得腰牌）', 4000);
          return;
        }
        aladdin.position.set(0, 2.95, -52);
        body.vx = body.vy = body.vz = 0;
        alignBehindPlayerCamera(0.24);
        completePalaceBreach('badge');
      }
    },
    /* ---------------- m10 偏殿协作 ---------------- */
    {
      id: 'prop_cage_prism',
      label: '✦ 击碎星光牢笼 · 救出公主',
      pos: new THREE.Vector3(16, 3.4, -68),
      radius: 4.4,
      mesh: cageGroup,
      enabled: () => storyStage >= STAGE.BREACH && !princessRescued,
      onTrigger: () => {
        interactAnimTimer = 0.5;
        cageHits += 1;
        ctx.audio.playChime(1.4 + cageHits * 0.4);
        if (cageHits >= 3) {
          freePrincessFromCage();
        } else {
          notify(`牢笼的金框嗡鸣了一下（${cageHits}/3）——再来两次就能震碎它！`, 2800);
        }
      }
    },
    {
      id: 'npc_princess_coop',
      get label() {
        if (!princessRescued) return '（先去东侧偏殿救出公主）';
        if (princessCoopDone) return '与公主并肩走向圣坛';
        return hasHerb ? '✦ 与公主定计：献上玫瑰安眠茶' : '✦ 与公主定计：让她敲锣引开魔法师';
      },
      get pos() {
        return princess.position.clone();
      },
      radius: 4.4,
      mesh: princess,
      enabled: () => princessRescued && !princessCoopDone,
      onTrigger: () => {
        interactAnimTimer = 0.6;
        completePrincessCoop(hasHerb ? 'tea' : 'gong');
      }
    },
    /* ---------------- m11 三灯辨真 ---------------- */
    {
      id: 'prop_lamp_mirror_1',
      label: '转动王宫左镜 · 折射月光',
      get pos() {
        return altarMirror1.position.clone().setY(altarMirror1.position.y + 1.2);
      },
      radius: 4.2,
      mesh: altarMirror1,
      enabled: palaceMirrorsActive,
      onTrigger: () => {
        interactAnimTimer = 0.4;
        lampMirror1Step = (lampMirror1Step + 1) % 8;
        altarMirror1.userData.rotor.rotation.y = (lampMirror1Step % 8) * (Math.PI / 4);
        ctx.audio.playChime(1.5);
        if (lampMirror1Step === 2) {
          ctx.audio.playMirrorLock();
          notify('✦ 左镜锁定了！再去右侧圣坛折射镜。', 3000);
        } else {
          notify(`左镜转动中（还差 ${(2 - lampMirror1Step + 8) % 8} 次对准）`, 2000);
        }
        checkLampMirrors();
      }
    },
    {
      id: 'prop_lamp_mirror_2',
      label: '转动王宫右镜 · 聚光圣坛',
      get pos() {
        return altarMirror2.position.clone().setY(altarMirror2.position.y + 1.2);
      },
      radius: 4.2,
      mesh: altarMirror2,
      enabled: palaceMirrorsActive,
      onTrigger: () => {
        interactAnimTimer = 0.4;
        lampMirror2Step = (lampMirror2Step + 1) % 8;
        altarMirror2.userData.rotor.rotation.y = (lampMirror2Step % 8) * (Math.PI / 4);
        ctx.audio.playChime(1.5);
        if (lampMirror2Step === 2) {
          ctx.audio.playMirrorLock();
          notify('✦ 右镜锁定！', 2400);
        } else {
          notify(`右镜转动中（还差 ${(2 - lampMirror2Step + 8) % 8} 次对准）`, 2000);
        }
        checkLampMirrors();
      }
    },
    {
      id: 'prop_lamp_mural_memory',
      label: '✦ 凭壁画记忆，星夜直接辨认真灯',
      pos: new THREE.Vector3(0, 3.4, -70.5),
      radius: 3.6,
      mesh: plazaDisc,
      enabled: () => storyStage >= STAGE.COOP && !threeLampsRevealed && muralDiscovered,
      onTrigger: () => {
        interactAnimTimer = 0.5;
        if (!nightPrepDone) {
          notify('壁画记忆要与月光共鸣才看得清——先把日晷拨到星夜。', 3600);
          return;
        }
        revealThreeLamps('mural');
      }
    },
    {
      id: 'prop_lamp_true',
      label: '✦ 拾起真神灯（青蓝灵韵）',
      pos: new THREE.Vector3(0, 3.5, -67),
      radius: 4.4,
      mesh: palaceAltLamps[1],
      enabled: () => storyStage >= STAGE.COOP && threeLampsRevealed && !threeLampsSolved,
      onTrigger: () => {
        interactAnimTimer = 0.6;
        if (magicianAsleep || coopPlan === 'tea') {
          completeThreeLamps('wit');
        } else if (!colossusDefeated) {
          startColossusFight();
        }
      }
    },
    {
      id: 'prop_lamp_fake_0',
      label: '摸一下左侧的灯（崭新铜光）',
      pos: new THREE.Vector3(-2.2, 3.5, -67),
      radius: 2.6,
      mesh: palaceAltLamps[0],
      enabled: () => storyStage >= STAGE.COOP && threeLampsRevealed && !threeLampsSolved,
      onTrigger: () => wrongLampBlast()
    },
    {
      id: 'prop_lamp_fake_1',
      label: '摸一下右侧的灯（崭新铜光）',
      pos: new THREE.Vector3(2.2, 3.5, -67),
      radius: 2.6,
      mesh: palaceAltLamps[2],
      enabled: () => storyStage >= STAGE.COOP && threeLampsRevealed && !threeLampsSolved,
      onTrigger: () => wrongLampBlast()
    },
    /* ---------------- m12 破晓终章 ---------------- */
    {
      id: 'npc_princess_bench',
      label: '坐在白玉长椅旁赏破晓云海 · 许下最后的心愿',
      pos: new THREE.Vector3(PALACE_BENCH.x, PALACE_BENCH.y, PALACE_BENCH.z),
      radius: 4.8,
      mesh: princess,
      enabled: () => storyStage >= STAGE.LAMP_WON,
      onTrigger: () => {
        interactAnimTimer = 0.6;
        sittingOnBench = true;
        flying = false;
        if (dateFlightActive) endRoyalDate(false);
        syncPlayerEquipment();
        aladdin.position.set(PALACE_BENCH.x - 0.6, PALACE_BENCH.y + 0.05, PALACE_BENCH.z - 0.1);
        aladdin.rotation.y = Math.PI;
        alignBehindPlayerCamera(0.22);
        skyAtmo.setWorldHour(5.6);
        ctx.audio.startAmbient('dawn');
        ctx.audio.playVoice('princess_greet');
        storyStage = Math.max(storyStage, STAGE.FINALE);
        const adventureReady = adventureEndingUnlocked();
        const choices: WishCardOption[] = [
          {
            id: 'free_genie',
            title: '释放灯神',
            description: '灯神重获自由。',
            done: finaleChoice === 'free_genie'
          },
          {
            id: 'bless_city',
            title: '祝福城邦',
            description: '城邦迎来丰饶。',
            done: finaleChoice === 'bless_city'
          },
          {
            id: 'adventure',
            title: adventureReady ? '一起远航' : '隐藏结局',
            description: '与公主一同飞向沙漠尽头。',
            unavailableReason: adventureReady ? undefined : '通关狮窟双线和王宫两条路线后解锁。',
            done: finaleChoice === 'adventure'
          }
        ];
        ctx.ui.showFinaleModal(
          choices,
          (id) => {
            if (id === 'adventure' && !adventureReady) {
              ctx.audio.playChime(1.0);
              notify('还差一点点：狮窟双线全通 + 王宫至少 2 条不同路线（可在【星夜命运树】查看）。', 4400);
              return;
            }
            chooseFinale(id);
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
    if (pinId === 'sky' && !hasCarpet) {
      notify('取得飞毯后，才能前往云海浮岛。', 2800);
      return;
    }
    if (pinId === 'cave' && !banditRoadCleared) {
      notify('先处理通往狮窟的沙盗路障，再传送到狮窟。', 3000);
      return;
    }
    carpetLanding = false;
    pendingCavePostcardRoute = null;
    sittingOnBench = false;
    caveChallengeActive = false;
    caveActiveWish = null;
    caveNeedWish = false;
    if (dateFlightActive) endRoyalDate(true);
    const region = expansionRegionIds.find((id) => id === pinId);
    if (region) ensureRegionLoaded(region);
    const palaceApproach = pinId === 'palace' && !palaceGateBreached;
    const z = palaceApproach ? -41 : pin.z;
    flying = pinId === 'sky';
    const y = flying ? (pin.y ?? 30) + 0.6 : getWorldGroundY(pin.x, z) + 0.15;
    aladdin.position.set(pin.x, y, z);
    carpetCruiseY = Math.max(y, 4);
    body.vx = body.vy = body.vz = 0;
    if (pinId === 'bazaar') {
      aladdin.rotation.y = Math.PI;
    } else if (pinId === 'cave') {
      hasRing = true;
      storyStage = Math.max(storyStage, STAGE.RING);
      aladdin.rotation.y = Math.PI * 0.5;
    } else if (pinId === 'terrace') {
      lampShrineModel.visible = hasLamp;
      if (genieActivated) {
        genie.position.set(-49, 3.8, -15);
        genie.rotation.y = Math.PI * 0.3;
      }
      aladdin.rotation.y = -Math.PI * 0.5;
    } else if (pinId === 'palace') {
      aladdin.rotation.y = Math.PI;
    } else if (pinId === 'harbor' || pinId === 'sky') {
      aladdin.rotation.y = 0;
    } else if (pinId === 'canyon') {
      aladdin.rotation.y = -Math.PI * 0.6;
    } else if (pinId === 'ruins') {
      aladdin.rotation.y = Math.PI;
    }
    alignBehindPlayerCamera();
    syncPlayerEquipment();
    updateUI(0);
    if (pinId === 'palace' && storyStage >= STAGE.DAYNIGHT && !palaceGateBreached) {
      palaceChoiceHintShown = true;
      notify(PALACE_APPROACH_HINT, 5000);
    } else {
      notify(`✦ 已快速传送至【${pin.label}】`, 2200);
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
      skyAtmo.setWorldHour(17.5);
      ctx.audio.startAmbient('warm');
      jumpToLandmark('bazaar');
    } else if (id === 'ch2') {
      enterCaveTrial();
    } else if (id === 'ch3a') {
      flying = false;
      hasRing = true;
      storyStage = Math.max(storyStage, STAGE.ROAD_CLEAR);
      skyAtmo.setWorldHour(21.5);
      ctx.audio.startAmbient('mystic');
      jumpToLandmark('terrace');
    } else if (id === 'ch3b') {
      hasRing = true;
      hasLamp = true;
      if (storyStage < STAGE.LAMP) storyStage = STAGE.LAMP;
      genieActivated = true;
      genie.visible = true;
      flying = hasCarpet;
      if (!hasCarpet && storyStage < STAGE.TERRACE) showGenieWishDialog();
      skyAtmo.setWorldHour(21.5);
      ctx.audio.startAmbient('flight');
      aladdin.position.set(-18, 12, -10);
      aladdin.rotation.y = Math.PI * 0.5;
      carpetCruiseY = 12;
      alignBehindPlayerCamera();
      syncPlayerEquipment();
      updateUI(0);
      notify('✦ 魔毯已凌空！穿过闪烁的青蓝云霄光环吧！', 3200);
    } else if (id === 'ch3c_date') {
      // Royal date begins on the courtyard paving.
      if (!hasCarpet) {
        hasCarpet = true;
        hasCape = true;
        wishDoneCarpet = true;
        wishDoneCape = true;
        ctx.state.hasRoyalOutfit = true;
      }
      storyStage = Math.max(storyStage, STAGE.TERRACE);
      genieActivated = true;
      flying = false;
      skyAtmo.setWorldHour(21.5);
      ctx.audio.startAmbient('mystic');
      aladdin.position.set(PALACE_DATE_COURT.x, PALACE_DATE_COURT.y + 0.12, PALACE_DATE_COURT.z + 3);
      aladdin.rotation.y = Math.PI;
      placePrincessForStage();
      body.vx = body.vy = body.vz = 0;
      alignBehindPlayerCamera(0.22);
      syncPlayerEquipment();
      updateUI(0);
      notify('✦ 王宫南庭：公主正等在这里。靠近邀请她同乘魔毯，开始 5 环星夜夜游。', 4200);
    } else if (id === 'ch3d_heist') {
      if (!hasCarpet) {
        hasCarpet = true;
        hasCape = true;
        wishDoneCarpet = true;
        wishDoneCape = true;
        ctx.state.hasRoyalOutfit = true;
      }
      storyStage = Math.max(storyStage, STAGE.DATE);
      royalDateDone = royalDateDone || storyStage >= STAGE.DATE;
      genieActivated = true;
      flying = false;
      jumpToLandmark('bazaar');
      triggerLampHeist();
    } else if (id === 'ch4a_ruins') {
      if (!hasCarpet || !hasCape) {
        hasCarpet = true;
        hasCape = true;
        wishDoneCarpet = true;
        wishDoneCape = true;
        ctx.state.hasRoyalOutfit = true;
      }
      genieActivated = true;
      genie.visible = true;
      heistTriggered = true;
      heistSolved = true;
      storyStage = Math.max(storyStage, STAGE.HEIST);
      flying = false;
      jumpToLandmark('ruins');
      syncStoryVisuals();
      openSundialPanel();
    } else if (id === 'ch4') {
      if (!hasCarpet || !hasCape) {
        hasCarpet = true;
        hasCape = true;
        wishDoneCarpet = true;
        wishDoneCape = true;
        ctx.state.hasRoyalOutfit = true;
      }
      genieActivated = true;
      genie.visible = true;
      heistTriggered = true;
      heistSolved = true;
      storyStage = Math.max(storyStage, STAGE.DAYNIGHT);
      flying = false;
      skyAtmo.setWorldHour(21.5);
      ctx.audio.startAmbient('mystic');
      jumpToLandmark('palace');
      syncStoryVisuals();
    } else if (id === 'ch5') {
      if (!hasCarpet || !hasCape) {
        hasCarpet = true;
        hasCape = true;
        wishDoneCarpet = true;
        wishDoneCape = true;
        ctx.state.hasRoyalOutfit = true;
      }
      flying = false;
      hasRing = true;
      hasLamp = true;
      genieActivated = true;
      genie.visible = true;
      magicianAsleep = true;
      threeLampsSolved = true;
      princessRescued = true;
      princessCoopDone = true;
      cageGroup.visible = false;
      palaceAltLamps.forEach((lamp) => {
        lamp.visible = false;
      });
      palaceTrueLampAura.intensity = 0;
      storyStage = Math.max(storyStage, STAGE.LAMP_WON);
      skyAtmo.setWorldHour(5.6);
      ctx.audio.startAmbient('dawn');
      aladdin.position.set(PALACE_BENCH.x, PALACE_BENCH.y + 0.2, PALACE_BENCH.z + 2);
      aladdin.rotation.y = Math.PI;
      placePrincessForStage();
      alignBehindPlayerCamera(0.24);
      syncStoryVisuals();
      syncPlayerEquipment();
      updateUI(0);
    }
  }

  /* ------------------------------------------------------------------ *
   * Chapter-scoped micro helpers referenced by the interaction table
   * ------------------------------------------------------------------ */

  /** Keep the 5 golden royal-date rings in sync with the dual-carpet flight. */
  function updateRoyalDateFlight(elapsed: number): void {
    if (!dateFlightActive) return;
    for (let i = 0; i < dateRings.length; i++) {
      const ring = dateRings[i];
      ring.mesh.rotation.z = elapsed * 0.8;
      if (dateRingsCleared[i]) {
        (ring.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.15;
        continue;
      }
      if (aladdin.position.distanceTo(ring.pos) < 4.6) {
        dateRingsCleared[i] = true;
        ctx.audio.playChime(3.2 + i * 0.25);
        skyAtmo.spawnDust(ring.pos.x, ring.pos.y, ring.pos.z, 20, true);
        const lines = [
          '公主：“这就是你每天飞过的地方吗？香料、水光和灯火，全都在脚下……”',
          '公主：“听说新月商港的灯塔每一夜都替水手许愿——我们在它上面绕一圈吧！”',
          '公主：“绿洲的水面把星星揉碎了，像撒了一地的金币。”',
          '公主：“回到王宫之前，再让我多看一眼这座城邦。”',
          '公主：“还记得我们从南庭起飞的那一晚吗？”'
        ];
        ctx.audio.playVoice(`princess_sky_${Math.min(3, Math.floor(i / 2) + 1)}`, lines[i]);
        notify(lines[i], 4600);
        if (dateRingsCleared.every(Boolean)) completeRoyalDate();
      }
    }
  }

  /** m7 heist trigger: returning to the bazaar after the royal date. */
  function checkHeistTrigger(): void {
    if (heistTriggered || storyStage < STAGE.DATE) return;
    if (!royalDateDone) return;
    if (aladdin.position.z > -20 && Math.hypot(aladdin.position.x, aladdin.position.z) < 70) {
      triggerLampHeist();
    }
  }

  /** Region streaming: load the four expansion zones as the player approaches. */
  function updateRegionStreaming(): void {
    const always = (window as unknown as { __aladdinAlwaysStream?: boolean }).__aladdinAlwaysStream;
    for (const id of expansionRegionIds) {
      if (loadedRegions.has(id)) continue;
      const { centerX, centerZ, activateRadius } = EXPANSION_REGIONS[id];
      const inRange = Math.hypot(aladdin.position.x - centerX, aladdin.position.z - centerZ) < activateRadius;
      const near = id === 'sky' ? aladdin.position.y > 14 || (hasCarpet && inRange) : inRange;
      if (always || near) ensureRegionLoaded(id);
    }
  }

  /** Sky loading path: islands only stream once the player actually takes off. */
  function updateSkyVisitFlag(): void {
    if (loadedRegions.has('sky') && !skyVisited && aladdin.position.y > 20) {
      skyVisited = true;
      unlockPostcard('p4_sky_date');
    }
  }
  let skyVisited = false;

  /** Sky race rings (支线 s10). */
  function updateSkyRace(): void {
    for (const item of skyRaceItems) {
      item.mesh.visible = flying && aladdin.position.y > 16 && !item.cleared;
      if (!item.mesh.visible) continue;
      item.mesh.rotation.z += 0.012;
      if (aladdin.position.distanceTo(item.pos) < 4.4) {
        item.cleared = true;
        skyRaceCleared += 1;
        (item.mesh.material as THREE.MeshStandardMaterial).color.setHex(0xffd75e);
        (item.mesh.material as THREE.MeshStandardMaterial).emissive.setHex(0xffa42b);
        ctx.audio.playChime(3.2 + skyRaceCleared * 0.3);
        skyAtmo.spawnDust(item.pos.x, item.pos.y, item.pos.z, 16, true);
        grantReward(35, 30);
        notify(`✦ 云海金环 (${skyRaceCleared}/${skyRaceItems.length})！+35金币 +30经验`, 2800);
        saveNow(true);
      }
    }
  }

  /** Finale 3D coda animation ticks. */
  function updateFinaleAnimation(dt: number): void {
    if (!finaleAnim) return;
    finaleAnim.t += dt;
    const t = finaleAnim.t;
    if (finaleAnim.kind === 'free_genie') {
      genie.visible = true;
      finaleAnim.burst += dt;
      if (finaleAnim.burst > 0.14) {
        finaleAnim.burst = 0;
        skyAtmo.spawnDust(-49 + (Math.random() - 0.5) * 3, 5 + Math.random() * 3, -15 + (Math.random() - 0.5) * 3, 3, true);
      }
      genie.position.y = 3.8 + Math.min(9, t * 1.6);
      genie.rotation.y += dt * 0.5;
      if (t > 8) genie.visible = false;
    } else if (finaleAnim.kind === 'bless_city') {
      if (Math.random() < dt * 5) {
        skyAtmo.spawnDust((Math.random() - 0.5) * 40, 6 + Math.random() * 8, -60 - Math.random() * 20, 4, true);
      }
    } else if (finaleAnim.kind === 'adventure') {
      if (princessTravelModel) {
        princessTravelModel.position.y = 2.95 + Math.min(14, t * 1.4);
        princessTravelModel.position.x = -2.2 - t * 0.6;
        princessTravelModel.rotation.y = Math.PI;
      }
    }
  }

  /** QA helper: clear transient combatants so story stepping is deterministic. */
  function dropAllEnemiesForDebug(): void {
    combat.clearBanditLeader();
    combat.clearColossusBoss();
    bossSummoned = false;
    // Regular wanderers respawn naturally; only scripted bosses need clearing.
  }

  /** 拨动星辰时钟（面板 / 快捷键 / 对外接口共用）。 */
  function setDayNightExternal(phase: 'day' | 'night'): void {
    applyDayNight(phase);
  }

  combat = new CombatSystem(scene, aladdin, body, {
    getWorldGroundY,
    canEnemyWalkAt: (x, z) => {
      const water = waterPhysics.sample(x, z);
      return water.mode !== 'swim' || getWorldGroundY(x, z) > water.surfaceY + 0.14;
    },
    physicsWorld,
    audio: ctx.audio,
    skyAtmo,
    showSubtitle: (text, ms) => ctx.ui.showSubtitle(text, ms),
    grantReward,
    onPlayerHurtUI: () => ctx.ui.flashDamage?.(),
    onPlayerDefeated: (cause) => {
      flying = false;
      aladdin.position.set(0, 0.15, 10);
      aladdin.rotation.set(0, Math.PI, 0);
      body.vx = body.vy = body.vz = 0;
      swimTilt = 0;
      body.stamina = 0.28;
      body.staminaRestDelay = 2.8;
      body.staminaExhausted = false;
      alignBehindPlayerCamera();
      syncPlayerEquipment();
      ctx.ui.showSubtitle(cause === 'drowning'
        ? '✦ 你在深水里失去了意识，醒来时已被救回集市。'
        : '✦ 生命耗尽，守护魔戒将你安全送回集市喷泉！', 3600);
    },
    onEnemyDefeated: (arch: EnemyArchetype) => {
      if (arch === 'bandit') {
        banditsDefeated += 1;
        notify(`✦ 击败沙盗！(${Math.min(3, banditsDefeated)}/3 · +25金币 +22 EXP)`, 2400);
      } else if (arch === 'sentinel') {
        sentinelsDefeated += 1;
        notify(`✦ 击破黑曜石守卫！(${Math.min(2, sentinelsDefeated)}/2 · +40金币 +35 EXP)`, 2400);
      } else if (arch === 'shadow_boss') {
        shadowBossDefeated = true;
        ctx.audio.playSummon();
        notify('✦ 正面击败魔导师暗影分身！+180 金币。', 3400);
      } else if (arch === 'bandit_leader') {
        if (!banditRoadCleared) {
          clearBanditRoad('combat');
          combat.clearBanditLeader();
        }
      } else if (arch === 'colossus_boss') {
        onColossusDefeated();
      }
      saveNow();
      updateUI(lastElapsed);
    }
  });
  combat.setShadowBossEnabledCheck(() =>
    storyStage >= STAGE.DAYNIGHT && !shadowBossDefeated && !magicianAsleep && !colossusDefeated
  );
  combat.setFirstBanditDone(banditsDefeated > 0);
  combat.spawnInitialEnemies();
  if (!banditRoadCleared && storyStage >= STAGE.ROAD_CLEAR) clearBanditRoad(roadClearedVia ?? 'combat');

  (window as unknown as { __aladdinDebug?: unknown }).__aladdinDebug = {
    getPlayerPos: () => ({ x: aladdin.position.x, y: aladdin.position.y, z: aladdin.position.z }),
    getBodyState: () => {
      const combatOverride = combat.getActiveAnimOverride();
      return {
        grounded: body.grounded,
        vy: body.vy,
        speed: body.speed,
        stamina: body.stamina,
        hp: combat.playerHp,
        combatMode: combat.mode,
        comboStep: combat.comboStep,
        animState: combatOverride?.state ?? (body.stopTimer > 0 ? 'stop' : body.pivotTimer > 0 ? 'pivot' : 'loco'),
        attackProgress: combatOverride?.progress ?? 0
      };
    },
    getEnemies: () => combat.getEnemySnapshots(),
    getCombatState: () => combat.getCombatDebugState(),
    getNpcAnimationCoverage: () => [bardNpc, merchantNpc, weaverNpc, ferrymanNpc, astronomerNpc, sailorNpc,
      guard1, guard2, magician, princess, genie, ...citizenClones].map((npc) => ({
        motion: Boolean(npc.userData.npcMotion),
        skinned: Boolean(npc.userData.rig),
        animatedArms: Array.from(['L_Upperarm', 'R_Upperarm'], (name) => npc.userData.rig?.bones[name]?.quaternion.toArray() ?? [])
      })),
    getNpcPositions: () => ({
      merchant: { x: merchantNpc.position.x, y: merchantNpc.position.y, z: merchantNpc.position.z },
      weaver: { x: weaverNpc.position.x, y: weaverNpc.position.y, z: weaverNpc.position.z },
      ferryman: { x: ferrymanNpc.position.x, y: ferrymanNpc.position.y, z: ferrymanNpc.position.z },
      bard: { x: bardNpc.position.x, y: bardNpc.position.y, z: bardNpc.position.z },
      astronomer: { x: astronomerNpc.position.x, y: astronomerNpc.position.y, z: astronomerNpc.position.z }
    }),
    collidersNear: (x: number, z: number, r = 12) =>
      colliders
        .filter((b) => x >= b.minX - r && x <= b.maxX + r && z >= b.minZ - r && z <= b.maxZ + r)
        .slice(0, 8)
        .map((b) => ({
          x: Number(((b.minX + b.maxX) / 2).toFixed(1)),
          z: Number(((b.minZ + b.maxZ) / 2).toFixed(1)),
          w: Number((b.maxX - b.minX).toFixed(1)),
          d: Number((b.maxZ - b.minZ).toFixed(1)),
          maxY: b.maxY !== undefined ? Number(b.maxY.toFixed(1)) : null
        })),
    collisionProbe: (x: number, z: number) => {
      const start = new THREE.Vector3(x, heightField.getY(x, z) + 0.4, z);
      const test = start.clone();
      resolveHorizontalCollisions(test, 0.48, physicsWorld);
      return {
        blocked: Math.hypot(test.x - start.x, test.z - start.z) > 0.01,
        pushedX: Number((test.x - start.x).toFixed(3)),
        pushedZ: Number((test.z - start.z).toFixed(3))
      };
    },
    probeGround: (x: number, z: number) => {
      const ray = new THREE.Raycaster(new THREE.Vector3(x, 80, z), new THREE.Vector3(0, -1, 0), 0, 200);
      const meshes: THREE.Object3D[] = [];
      scene.traverse((o) => {
        const mo = o as THREE.Mesh;
        if (mo.isMesh && mo.geometry && mo.visible) meshes.push(mo);
      });
      const hits = ray.intersectObjects(meshes, false);
      return hits.slice(0, 5).map((h) => {
        const mm = (h.object as THREE.Mesh).material as THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[];
        const m = Array.isArray(mm) ? mm[0] : mm;
        return {
          name: h.object.name || '(unnamed)',
          y: Number(h.point.y.toFixed(2)),
          hasMap: Boolean(m?.map),
          mapSrc: m?.map?.image?.src ? String(m.map.image.src).slice(-24) : null,
          repeat: m?.map?.repeat?.x ?? null,
          color: m?.color?.getHexString?.() ?? null
        };
      });
    },
    getGroundInfo: () => {
      const info: Array<Record<string, unknown>> = [];
      scene.traverse((o: unknown) => {
        const obj = o as { isMesh?: boolean; name?: string; visible?: boolean; position?: { y: number }; material?: { map?: { image?: { src?: string }; repeat?: { x: number } }; normalMap?: unknown; vertexColors?: boolean; color?: { getHexString(): string } } };
        if (!obj.isMesh) return;
        if (obj.name === 'fallbackTerrain' || /^terrain_/.test(obj.name ?? '') || /terrain_art/.test(obj.name ?? '')) {
          const m = obj.material ?? {};
          info.push({
            name: obj.name ?? '',
            visible: obj.visible !== false,
            y: obj.position?.y ?? 0,
            hasMap: Boolean(m.map),
            mapSrc: m.map?.image?.src ? String(m.map.image.src).slice(-26) : null,
            repeat: m.map?.repeat?.x ?? null,
            hasNormal: Boolean(m.normalMap),
            vc: m.vertexColors ?? false,
            color: m.color?.getHexString?.() ?? null
          });
        }
      });
      return info.slice(0, 8);
    },
    getCameraState: () => ({
      cameraYaw: ctx.input.yaw,
      cameraPitch: ctx.input.pitch,
      playerYaw: aladdin.rotation.y,
      manualOrbit: ctx.input.manualOrbit
    }),
    teleport: (x: number, y: number, z: number) => {
      aladdin.position.set(x, y, z);
      carpetLanding = false;
      body.vx = body.vy = body.vz = body.speed = 0;
      // Snap the carpet cruise height too, otherwise a teleport above ground
      // makes the player appear to "fall through" floating islands.
      carpetCruiseY = Math.max(y, 4);
      body.grounded = false;
      body.vy = 0;
    },
    // --- QA hooks for the m11 two-phase boss (verification only) ---
    forceThreeLampsReveal: () => revealThreeLamps('mirror'),
    forceStartColossus: () => startColossusFight(),
    damageColossusShieldForTest: (amount: number) => combat.damageColossusShield(amount),
    /** QA: stand right in front of the boss and swing (mirrors real melee reach). */
    hitColossusInMeleeForTest: () => {
      const e = combat.getEnemySnapshots().find((x) => x.archetype === 'colossus_boss' && !x.dead);
      if (!e) return { gone: true };
      aladdin.position.set(e.x + Math.sin(Math.PI) * 1.4, aladdin.position.y, e.z + Math.cos(Math.PI) * 1.4);
      aladdin.rotation.y = Math.atan2(e.x - aladdin.position.x, e.z - aladdin.position.z);
      body.vx = body.vz = 0;
      const attacked = combat.triggerAttack();
      return { attacked, hp: e.hp, mode: combat.mode, dist: Math.hypot(e.x - aladdin.position.x, e.z - aladdin.position.z) };
    },
    damageColossusForTest: () => {
      const before = combat.getEnemySnapshots().find((e) => e.archetype === 'colossus_boss' && !e.dead);
      const attacked = combat.triggerAttack();
      const after = combat.getEnemySnapshots().find((e) => e.archetype === 'colossus_boss' && !e.dead);
      return {
        attacked,
        mode: combat.mode,
        hpBefore: before ? before.hp : null,
        hpAfter: after ? after.hp : null,
        dead: Boolean(before && !after)
      };
    },
    getColossusEnemySnapshot: () => {
      const e = combat.getEnemySnapshots().find((x) => x.archetype === 'colossus_boss');
      if (!e) return null;
      const tele = combat.getCombatDebugState() as unknown as Record<string, number>;
      return { hp: e.hp, dead: e.dead, x: e.x, z: e.z, phase: tele.colossusPhase, shield: tele.colossusShieldHp, player: { x: aladdin.position.x, y: aladdin.position.y, z: aladdin.position.z } };
    },
    getColossusTestState: () => ({
      phase: combat.getColossusPhase(),
      boss: combat.getClosestActiveBoss()
    }),
    interactById: (id: string) => {
      const t = interactTargets.find((x) => x.id === id);
      if (!t) return 'missing';
      if (!t.enabled()) return 'disabled';
      t.onTrigger();
      return 'triggered';
    },
    teleportToSkyIsle: (idx = 1) => {
      const isle = SKY_ISLES[Math.max(0, Math.min(SKY_ISLES.length - 1, idx))];
      carpetLanding = false;
      aladdin.position.set(isle.x, isle.y + 1.2, isle.z);
      carpetCruiseY = isle.y + 1.2;
      flying = hasCarpet;
      body.vx = body.vy = body.vz = 0;
      alignBehindPlayerCamera(0.2);
      syncPlayerEquipment();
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
    getCollidersCount: () => ({ boxes: colliders.length, circles: circles.length, auto: { ...autoColliderBinder.stats } }),
    openSundialPanelForTest: () => openSundialPanel(),
    openFateTreeForTest: () => openFateTree(),
    openPostcardGalleryForTest: () => openPostcardGallery(),
    /** QA: what actually got mounted in the scene (GLB swap verification). */
    getSceneStats: () => {
      let meshes = 0;
      let tris = 0;
      const big: Array<{ name: string; tris: number; y: number }> = [];
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.geometry) return;
        meshes++;
        const t = m.geometry.index
          ? m.geometry.index.count / 3
          : (m.geometry.attributes.position?.count ?? 0) / 3;
        tris += t;
        if (t > 3000) big.push({ name: o.name || o.parent?.name || '(anon)', tris: Math.round(t), y: +o.getWorldPosition(new THREE.Vector3()).y.toFixed(1) });
      });
      const regions: Array<{ id: string; children: number; meshes: number; tris: number; names: string[] }> = [];
      for (const [id, g] of regionGroups) {
        let rm = 0, rt = 0;
        const names: string[] = [];
        g.traverse((o) => {
          const m2 = o as THREE.Mesh;
          if (!m2.isMesh || !m2.geometry) return;
          rm++;
          rt += m2.geometry.index ? m2.geometry.index.count / 3 : (m2.geometry.attributes.position?.count ?? 0) / 3;
          if (names.length < 6) names.push(o.name || '(anon)');
        });
        regions.push({ id, children: g.children.length, meshes: rm, tris: Math.round(rt), names });
      }
      return { meshes, tris: Math.round(tris), bigMeshes: big.sort((a, b) => b.tris - a.tris).slice(0, 12), regions };
    },
    getStoryDebug: () => ({
      storyStage,
      banditRoadCleared,
      royalDateDone,
      heistTriggered,
      heistClues: [...heistClues],
      dayPrepDone,
      nightPrepDone,
      palaceRoutes: [...palaceRoutes],
      princessRescued,
      princessCoopDone,
      threeLampsRevealed,
      threeLampsSolved,
      colossusDefeated,
      finaleChoice,
      unlockedPostcards: [...unlockedPostcards],
      regionsLoaded: [...loadedRegions],
      missingAssets: getMissingAssets()
    }),
    teleportToStoryStep: (step: number) => {
      const target = Math.max(0, Math.min(12, Math.round(step)));
      storyStage = Math.max(storyStage, target);
      dropAllEnemiesForDebug();
      if (target >= STAGE.ROAD_CLEAR) banditRoadCleared = true;
      if (target >= STAGE.LAMP) hasLamp = true;
      if (target >= STAGE.ESCAPED) {
        caveWindDone = caveWindDone || true;
        genieActivated = true;
      }
      if (target >= STAGE.TERRACE) {
        hasCarpet = true;
        hasCape = true;
        wishDoneCarpet = true;
        wishDoneCape = true;
        genie.visible = true;
        ctx.state.hasRoyalOutfit = true;
        magician.position.set(0, 2.8, -61);
      }
      if (target >= STAGE.DATE) royalDateDone = true;
      if (target >= STAGE.HEIST) {
        heistTriggered = true;
        heistSolved = true;
        heistClues.add('cart');
        heistClues.add('merchant');
      }
      if (target >= STAGE.DAYNIGHT) {
        dayPrepDone = true;
        nightPrepDone = true;
        hasRoyalBadge = true;
        ruinsSecretOpen = true;
      }
      if (target >= STAGE.BREACH) {
        hasLamp = false;
        palaceRoutes.add('tunnel');
        palaceGateBreached = true;
        princessRescued = true;
        cageGroup.visible = false;
      }
      if (target >= STAGE.COOP) {
        princessCoopDone = true;
        magicianAsleep = true;
      }
      if (target >= STAGE.LAMP_WON) {
        hasLamp = true;
        threeLampsSolved = true;
        palaceAltLamps.forEach((l) => {
          l.visible = false;
        });
        palaceTrueLampAura.intensity = 0;
      }
      placePrincessForStage();
      syncStoryVisuals();
      syncPlayerEquipment();
      updateUI(0);
      saveNow(true);
      return storyStage;
    },
    getGroundY: getWorldGroundY,
    groundSamplingReport: () => {
      let exact = 0;
      let total = 0;
      for (let x = -WORLD_BOUND; x <= WORLD_BOUND; x += 6) {
        for (let z = -WORLD_BOUND; z <= WORLD_BOUND; z += 6) {
          total += 1;
          if (Number.isFinite(heightField.getY(x, z))) exact += 1;
        }
      }
      return { resolved: exact, total };
    }
  };

  onProgress?.(92, '正在同步光影与任务指引');
  if (ctx.state.useSavedGame) {
    restoreFromSave();
  }
  // Let the first streaming batch (houses / palms / domes / lamps) land while the
  // loading screen is still up: its materials then compile once with the rest of
  // the scene instead of freezing the first seconds of play. Capped so a slow
  // network can never hang the start.
  await Promise.race([
    initialStreaming.catch(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, 2500))
  ]);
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
      updateNpcAccessory(group);
    } else if (dSq < 58 * 58 && (npcAnimFrame + slot) % 3 === 0) {
      animateCharacter(group, { ...opts, dt: (opts.dt ?? 0.016) * 3 });
      updateNpcAccessory(group);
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
      motion: playerWaterMode === 'swim' ? 'swim' : heroMotion?.activeState,
      motionSpeed: body.speed,
      waterMode: playerWaterMode,
      swimTilt,
      swimPropelling,
      swimSubmersion,
      stamina: body.stamina,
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
      inputLocked: ctx.input.isWorldInputLocked(),
      animFrame: npcAnimFrame,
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
    openSundialPanel,
    setDayNight: setDayNightExternal,
    openFateTree,
    openPostcardGallery,
    replayCheckpoint,
    getStoryStage: () => storyStage,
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
      if (comparisonMode) return;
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
      if (ctx.input.isWorldInputLocked() || ctx.ui.isCaveModalOpen?.() || rubModeActive) {
        ctx.ui.showSubtitle('请先结束当前对话或许愿，再操作飞毯。', 2600);
        return;
      }
      if (flying) {
        if (carpetLanding) return;
        if (dateFlightActive) endRoyalDate(true);
        carpetLanding = true;
        body.vx = body.vy = body.vz = 0;
        updateUI(lastElapsed);
        return;
      }
      if (caveChallengeActive && caveActiveWish === 'light') {
        ctx.audio.playChime(1.2);
        ctx.ui.showSubtitle('【借光】试炼中无法骑乘飞毯。转动青铜古镜，照亮密道。', 3500);
        return;
      }
      if (!hasCarpet && !(caveChallengeActive && caveActiveWish === 'wind')) {
        ctx.audio.playChime(1.1);
        ctx.ui.showSubtitle(
          hasLamp
            ? '飞毯尚未唤醒。前往【月光露台】，向灯神许愿。'
            : '飞毯尚未唤醒。先去【奇迹狮窟】取回神灯。',
          3500
        );
        return;
      }
      sittingOnBench = false;
      flying = true;
      carpetLanding = false;
      carpetCruiseY = Math.max(aladdin.position.y + 2.2, playerSupportY(aladdin.position.x, aladdin.position.z) + 2.4);
      body.vy = 0;
      ctx.audio.startAmbient('flight');
      syncPlayerEquipment();
      saveNow();
      updateUI(lastElapsed);
    },
    triggerAttack: () => {
      if (sittingOnBench || rubModeActive || flying || playerWaterMode === 'swim' || ctx.input.isWorldInputLocked() || ctx.ui.isCaveModalOpen?.()) return;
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
      waterPhysics.update(dt, camera);
      footprints.update(dt);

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
        const inCaveBand = px > 52 && px < 109 && Math.abs(pz + 16) < 17 && aladdin.position.y < 17;
        caveDome.visible = inCaveBand;
        caveGodRay.visible = inCaveBand && !caveChallengeActive;
        lampHaloRing.visible = inCaveBand && lampCaveModel.visible;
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
      if (storyStage >= STAGE.DAYNIGHT && !palaceGateBreached) {
        if (!palaceChoiceHintShown && aladdin.position.z < -41 && Math.abs(aladdin.position.x) < 25) {
          palaceChoiceHintShown = true;
          notify(PALACE_APPROACH_HINT, 5000);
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
      if (!flying) carpetLanding = false;
      if (!sittingOnBench && !rubModeActive && !modalLocked) {
        if (flying && carpetLanding) {
          const { x, z } = aladdin.position;
          const water = waterPhysics.sample(x, z);
          const floor = playerSupportY(x, z);
          const landingHeight = water.mode === 'dry' ? floor : Math.max(floor, water.surfaceY);
          aladdin.position.y = Math.max(landingHeight, aladdin.position.y - 12 * dt);
          resolveHorizontalCollisions(aladdin.position, body.radius, physicsWorld);
          if (aladdin.position.y <= landingHeight + 0.02) {
            flying = false;
            carpetLanding = false;
            body.grounded = landingHeight === floor;
            body.vy = 0;
            ctx.input.consumeJump();
            syncPlayerEquipment();
            ctx.audio.startAmbient(skyAtmo.getMood() === 'dawn' ? 'dawn' : 'warm');
            saveNow(true);
            updateUI(elapsed);
          }
        } else if (flying) {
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
          const minY = playerSupportY(aladdin.position.x, aladdin.position.z) + 0.65;
          const maxY = caveChallengeActive && caveActiveWish === 'wind' ? 12.8 : 52;
          carpetCruiseY = THREE.MathUtils.clamp(carpetCruiseY, minY, maxY);
          aladdin.position.y += (carpetCruiseY + Math.sin(elapsed * 2.5) * 0.14 - aladdin.position.y) * Math.min(1, dt * 10);
          horizSpeed = Math.hypot(body.vx, body.vz);
          animateMagicCarpet(playerCarpet, elapsed, 1 + horizSpeed * 0.08);
        } else {
          const water = waterPhysics.sample(aladdin.position.x, aladdin.position.z);
          const swimming = water.mode === 'swim' && aladdin.position.y <= water.surfaceY + 0.14;
          const wading = water.mode === 'wade' && aladdin.position.y <= water.surfaceY + 0.14;
          const speedScale = wading ? 0.8 : 1;
          horizSpeed = stepCharacterPhysics(aladdin, body, ctx.input, physicsWorld, dt, {
            walkSpeed: (heroMotion ? 2.05 : 3.4) * speedScale,
            jogSpeed: swimming ? 2.25 : (heroMotion ? 2.85 : 5.4) * speedScale,
            sprintSpeed: 9.4 * speedScale,
            swimming
          });
        }
      } else {
        body.vx = body.vz = 0;
        body.speed = 0;
      }

      // Deep water only supports active strokes. A pier remains walkable above it.
      let inWaterMode: WaterSample['mode'] = 'dry';
      let targetSwimTilt = 0;
      if (!flying) {
        const wet = waterPhysics.sample(aladdin.position.x, aladdin.position.z);
        if (aladdin.position.y <= wet.surfaceY + 0.14) inWaterMode = wet.mode;
        if (inWaterMode === 'swim') {
          if (!modalLocked) {
            swimPropelling = ctx.input.getDesiredSpeedMode().mag > 0.05 && horizSpeed > 0.45;
            swimIdleTime = swimPropelling ? 0 : swimIdleTime + dt;
            const sinking = swimIdleTime > 0.48;
            // In a shallower part of the basin the body settles diagonally on the bottom.
            targetSwimTilt = sinking
              ? Math.max(0.27, Math.acos(THREE.MathUtils.clamp((wet.depth - 0.23) / 1.54, 0, 1)))
              : 1.23;
            const bob = swimPropelling ? Math.sin(elapsed * 7.2) * 0.037 : 0;
            const targetY = wet.surfaceY + (sinking ? -1.86 : -0.25 + bob);
            const nextY = THREE.MathUtils.lerp(aladdin.position.y, targetY, 1 - Math.exp(-dt * (sinking ? 1.65 : 5.2)));
            aladdin.position.y = Math.max(wet.bedY + 0.015, nextY);
            const mouthY = aladdin.position.y + 1.29 * Math.cos(swimTilt) - 0.07 * Math.sin(swimTilt);
            swimSubmersion = THREE.MathUtils.clamp((wet.surfaceY + 0.025 - mouthY) / 0.38, 0, 1);
            if (sinking && !warnedAboutSinking) {
              warnedAboutSinking = true;
              notify('深水中需要持续划水，停下会下沉。', 2200);
            }
            if (swimSubmersion > 0.34) {
              drowningTick -= dt;
              if (drowningTick <= 0) {
                drowningTick = 1;
                if (combat.takeDrowningDamage()) inWaterMode = 'dry';
              }
            } else drowningTick = 0;
          } else targetSwimTilt = swimTilt;
          body.vy = 0;
          body.grounded = false;
          horizSpeed = Math.min(horizSpeed, 2.25);
        } else if (inWaterMode === 'wade') {
          body.vx *= Math.exp(-0.75 * dt);
          body.vz *= Math.exp(-0.75 * dt);
          horizSpeed *= 0.8;
        }
        if (inWaterMode === 'wade' && (horizSpeed > 0.6 || body.justLanded)) {
          waterAccum += dt;
          if (waterAccum >= 0.28) {
            waterAccum = 0;
            waterPhysics.splash(aladdin.position.x, aladdin.position.z, Math.min(1, 0.3 + horizSpeed * 0.1));
          }
        }
      }
      if (inWaterMode !== 'swim') {
        swimIdleTime = 0;
        swimPropelling = false;
        swimSubmersion = 0;
        drowningTick = 0;
        warnedAboutSinking = false;
      }
      if (inWaterMode !== 'wade') waterAccum = 0;
      if (playerWaterMode !== inWaterMode) {
        playerWaterMode = inWaterMode;
        syncPlayerCape();
      }
      aladdin.userData.swimming = inWaterMode === 'swim';
      swimTilt = THREE.MathUtils.lerp(swimTilt, targetSwimTilt, 1 - Math.exp(-dt * 5));
      const grassyGround = oasisGrassCoverage(aladdin.position.x, aladdin.position.z) > 0.55;

      // ---- Footprints: distance-driven so they land on every stride ----
      if (!flying && !grassyGround && body.grounded && inWaterMode === 'dry' && horizSpeed > 0.25) {
        printAccum += horizSpeed * dt;
        if (printAccum > 0.82) {
          printAccum = 0;
          printFlip = -printFlip;
          const yaw = aladdin.rotation.y;
          const side = printFlip * 0.15;
          footprints.step(
            aladdin.position.x + Math.cos(yaw) * side,
            aladdin.position.y,
            aladdin.position.z - Math.sin(yaw) * side,
            yaw,
            groundKindAt(aladdin.position.x, aladdin.position.z)
          );
        }
      } else if (!body.grounded || grassyGround || inWaterMode !== 'dry') {
        printAccum = 0;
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
        if (flying && !carpetLanding && aladdin.position.x > 67.2 && aladdin.position.y < 2.2) {
          aladdin.position.copy(windSafePos);
          carpetCruiseY = windSafePos.y;
          aladdin.rotation.y = windSafeYaw;
          body.vx = body.vz = 0;
          alignBehindPlayerCamera();
          skyAtmo.spawnDust(windSafePos.x, windSafePos.y, windSafePos.z, 12, true);
          ctx.ui.showSubtitle('✦ 上升气流将你稳稳托回最近安全点，继续飞向下一目标吧！', 2800);
        }
        if (flying && aladdin.position.x <= CAVE_WIND_WINDOW.x + 0.65 && fitsWindWindow(aladdin.position)) {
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
        if (Math.abs(aladdin.position.x - CAVE_LIGHT_EXIT.x) <= 0.65 &&
            Math.abs(aladdin.position.z - CAVE_LIGHT_EXIT.z) <= CAVE_LIGHT_EXIT.halfOpening - body.radius) {
          completeCaveEscape('light');
        }
      }

      // Footstep / Skid Pivot / Jump / Landing / Carpet Sparkle Trail
      if (!flying) {
        if (body.justPivoted) {
          skyAtmo.spawnDust(aladdin.position.x, aladdin.position.y, aladdin.position.z, 5, false);
        } else if (body.justLanded) {
          skyAtmo.spawnDust(aladdin.position.x, aladdin.position.y, aladdin.position.z, 4, false);
          footprints.burst(
            aladdin.position.x,
            aladdin.position.y,
            aladdin.position.z,
            groundKindAt(aladdin.position.x, aladdin.position.z),
            body.landImpact
          );
        } else if (body.justJumped) {
          skyAtmo.spawnDust(aladdin.position.x, aladdin.position.y, aladdin.position.z, 3, false);
          footprints.burst(
            aladdin.position.x,
            aladdin.position.y,
            aladdin.position.z,
            groundKindAt(aladdin.position.x, aladdin.position.z),
            0.5
          );
        }
      }
      if ((inWaterMode === 'dry' && !grassyGround && horizSpeed > 0.8) || flying) {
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
      const requestedAttack = ctx.input.consumeAttack();
      if (requestedAttack && !modalLocked && !sittingOnBench && !rubModeActive && !flying && inWaterMode !== 'swim') {
        combat.triggerAttack(requestedAttack);
      }
      const inDeepWater = inWaterMode === 'swim';
      const recovery = inDeepWater || modalLocked ? 'blocked' : Math.hypot(aladdin.position.x, aladdin.position.z) < 5.5 ? 'fountain' : 'normal';
      combat.update(dt, elapsed, sittingOnBench || rubModeActive || caveChallengeActive || modalLocked || inDeepWater || aladdin.position.y > 4.5, recovery);

      // Determine Aladdin's Zelda-style Multi-Phase Locomotion & Combat State
      if (interactAnimTimer > 0) interactAnimTimer -= dt;
      const combatAnim = combat.getActiveAnimOverride();
      const stopping = ctx.input.getDesiredSpeedMode().mode === 'idle';
      let aladdinState: AnimState = 'idle';
      if (sittingOnBench || flying) aladdinState = 'sit';
      else if (inWaterMode === 'swim') aladdinState = 'swim';
      else if (combatAnim) aladdinState = combatAnim.state;
      else if (interactAnimTimer > 0) aladdinState = 'interact';
      else if (!body.grounded) aladdinState = body.vy > 1.4 ? 'jump' : 'fall';
      else if (body.pivotTimer > 0) aladdinState = 'pivot';
      else if (body.stopTimer > 0 && horizSpeed < 3.6 && (!heroMotion || stopping)) aladdinState = 'stop';
      else if (horizSpeed > 6.8) aladdinState = 'run';
      else if (horizSpeed > 3.6) aladdinState = 'jog';
      else if (horizSpeed > 0.16) aladdinState = 'walk';

      aladdin.rotation.x = swimTilt;
      animateCharacter(aladdin, {
        state: aladdinState,
        speed: horizSpeed,
        stopping,
        vy: body.vy,
        turnRate: body.turnRate,
        turnInputDelta: body.turnInputDelta,
        pivotTimer: body.pivotTimer,
        pivotDir: body.pivotDir,
        landTimer: body.landTimer,
        landImpact: body.landImpact,
        attackProgress: combatAnim?.progress,
        attackKind: combatAnim?.attack,
        elapsed,
        dt,
        flying,
        swimPropelling,
        swimSubmersion,
        onSwimStroke: () => {
          if (swimSubmersion < 0.45) {
            waterPhysics.stroke(aladdin.position.x, aladdin.position.z, aladdin.rotation.y, 0.85);
          }
        },
        onFootstep: () => {
          if (!flying && !grassyGround && body.grounded && inWaterMode === 'dry' && horizSpeed > 3.4) {
            skyAtmo.spawnDust(aladdin.position.x, aladdin.position.y, aladdin.position.z, 1, false);
          }
          if (!flying && !grassyGround && body.grounded && inWaterMode === 'dry') {
            footprints.step(
              aladdin.position.x,
              aladdin.position.y,
              aladdin.position.z,
              aladdin.rotation.y,
              groundKindAt(aladdin.position.x, aladdin.position.z)
            );
          }
        }
      });

      // Animate Named & Strolling NPCs with randomized organic gestures & player-aware facing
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
      animateLivingNpc(sailorNpc, 0, 2, 2.2);
      if (princessTravelModel?.visible) {
        animateNpcWithLod(princessTravelModel, { state: 'sit', elapsed, dt }, 2);
      }
      if (rooftopCarpet.visible) animateMagicCarpet(rooftopCarpet, elapsed, 0.7);
      if (lampCaveModel.visible) lampCaveModel.rotation.y = elapsed * 0.7;

      // Sync Dynamic NPC Collision Bounds & Update Strolling Townspeople
      magicianCircle.x = magician.position.x;
      magicianCircle.z = magician.position.z;
      magicianCircle.maxY = magician.position.y + 3.0;
      syncPrincessCollider();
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
        s.mesh.position.y =
          (s.absoluteY ? s.yOffset : getWorldGroundY(s.x, s.z) + s.yOffset) + Math.sin(elapsed * 3.1 + s.x) * 0.22;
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
        ring.mesh.visible = flying && aladdin.position.y > 6 && !ring.cleared;
        if (!ring.mesh.visible) continue;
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

      /* ---------------- 12-STEP STORY RUNTIME ---------------- */
      storyZoneTimer += dt;
      if (storyZoneTimer >= 0.25) {
        storyZoneTimer = 0;
        updateRegionStreaming();
        updateSkyVisitFlag();
        checkHeistTrigger();
        if (gongDistractionTimer > 0) gongDistractionTimer = 0;
      }
      updateRoyalDateFlight(elapsed);
      updateSkyRace();
      updateFinaleAnimation(dt);
      const updateRuins = regionGroups.get('ruins')?.userData.update as
        ((time: number, delta: number, night: boolean, passageOpen: boolean) => void) | undefined;
      updateRuins?.(elapsed, dt, skyAtmo.getClockPhase() === 'night', isRuinsPassageOpen());

      // Heist atmosphere: pulsing purple storm column + slow smoke drift
      if (heistStorm.visible) {
        stormMat.opacity = 0.18 + Math.sin(elapsed * 2.1) * 0.1;
        heistStorm.rotation.y = elapsed * 0.25;
        for (let i = 0; i < trailPuffs.length; i++) {
          const puff = trailPuffs[i];
          if (!puff.visible) continue;
          puff.position.y = getWorldGroundY(puff.position.x, puff.position.z) + 0.12 + Math.sin(elapsed * 2 + i * 0.6) * 0.06;
        }
        if (gongDistractionTimer > 0) gongDistractionTimer -= dt;
      }

      // Cantina/taberna rotations for the story props that must feel alive
      cartCrystal.rotation.y = elapsed * 1.8;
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
      if (isInLionCaveArea(aladdin.position.x, aladdin.position.z) && aladdin.position.y < 14) {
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
      pointLights.update(aladdin.position);

      // Update Minimap & HUD telemetry ~12Hz to save mobile CPU
      uiRefreshAccum += dt;
      if (uiRefreshAccum >= 0.08) {
        uiRefreshAccum = 0;
        updateUI(elapsed);
      }
    },
    dispose: () => {
      worldDisposed = true;
      oasisVegetation.dispose();
      waterPhysics.dispose();
      heightField.dispose();
      if (activeHeightField === heightField) activeHeightField = null;
      restoreDistanceLod();
      disposeSceneResources(scene);
    }
  };
}
