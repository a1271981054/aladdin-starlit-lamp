import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createClothCape } from './cape';
import { prepareDistanceLod } from './distanceLod';
import { ALL_MODEL_NAMES } from './modelManifest';
import { bindStaticNpc } from './npcSkin';

export interface RigData {
  bones: Record<string, THREE.Object3D>;
  restQuats: Record<string, THREE.Quaternion>;
}

const NAMED_RIG_JOINTS = new Set([
  'Root',
  'Hip',
  'Pelvis',
  'Waist',
  'Spine01',
  'Spine02',
  'NeckTwist01',
  'Head',
  'L_Clavicle',
  'R_Clavicle',
  'L_Upperarm',
  'R_Upperarm',
  'L_Forearm',
  'R_Forearm',
  'L_Hand',
  'R_Hand',
  'L_Thigh',
  'R_Thigh',
  'L_Calf',
  'R_Calf',
  'L_Foot',
  'R_Foot',
  'L_ToeBase',
  'R_ToeBase'
]);

interface CachedSceneEntry {
  scene: THREE.Group;
  hasSkinned: boolean;
  isHighPoly: boolean;
  animations: THREE.AnimationClip[];
}

const NO_SHADOW_MODELS = new Set([
  'lantern',
  'treasure_chest',
  'lamp',
  'marble_bench',
  'palace_dome',
  'cave_tiger_gate',
  'genie'
]);

const npcModels = new Set(['genie', 'magician', 'princess', 'princess_travel', 'npc_elder', 'npc_sailor',
  'npc_astronomer', 'npc_guard', 'npc_merchant']);
const substituteNpc: Record<string, string> = { npc_sailor: 'npc_elder', princess_travel: 'princess' };

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const sceneCache = new Map<string, CachedSceneEntry>();
const inflightCache = new Map<string, Promise<CachedSceneEntry | null>>();

/**
 * Missing-GLB telemetry. New art assets are registered in code before the
 * `.glb` files land in `public/models/`, so we collect every miss once and let
 * the debug HUD / console print the exact production backlog.
 */
const missingAssets = new Set<string>();
const missingListeners = new Set<(name: string) => void>();

export function getMissingAssets(): string[] {
  return [...missingAssets].sort();
}

export function onAssetMissing(listener: (name: string) => void): () => void {
  missingListeners.add(listener);
  return () => missingListeners.delete(listener);
}

function reportMissingAsset(modelName: string): void {
  if (missingAssets.has(modelName)) return;
  missingAssets.add(modelName);
  if (typeof console !== 'undefined') {
    console.info(`[asset-missing] ./models/${modelName}.glb 尚未就位，已使用轻量占位资产（可直接热替换）。`);
  }
  for (const fn of missingListeners) {
    try {
      fn(modelName);
    } catch {
      // listener errors must never break world loading
    }
  }
}

function loadWithTimeout<T>(promise: Promise<T>, timeoutMs = 12000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`GLB load timeout after ${timeoutMs}ms`)), timeoutMs);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Post-processes a parsed GLB into the shared cache entry used at runtime
 * (shadow flags, static-NPC skinning fallback, rigidity / high-poly detection).
 * Both the runtime loader and the boot preloader go through here, so a scene
 * parsed by the preloader behaves exactly like one loaded lazily.
 */
function buildSceneEntry(
  modelName: string,
  gltf: Pick<GLTF, 'scene' | 'animations' | 'asset'>
): CachedSceneEntry {
  const skipShadow = NO_SHADOW_MODELS.has(modelName);
  const allowsDistanceLod = gltf.asset.generator !== 'aladdin-voxel-decimator';
  const hadSkin = Boolean(gltf.scene.getObjectByProperty('isSkinnedMesh', true));
  if (!hadSkin && npcModels.has(modelName)) bindStaticNpc(gltf.scene, modelName);
  gltf.scene.userData.originalSkin = hadSkin;
  let hasSkinned = false;
  let totalVerts = 0;
  gltf.scene.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      hasSkinned = true;
    }
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.userData.sharedAsset = true;
      mesh.userData.allowsDistanceLod = allowsDistanceLod;
      const vCount = mesh.geometry?.attributes?.position?.count ?? 0;
      totalVerts += vCount;
      mesh.castShadow = !skipShadow && vCount < 65000;
      mesh.receiveShadow = true;
    }
  });
  return {
    scene: gltf.scene,
    hasSkinned,
    isHighPoly: !skipShadow && totalVerts >= 65000,
    animations: gltf.animations ?? []
  };
}

async function getCachedScene(modelName: string): Promise<CachedSceneEntry | null> {
  const hit = sceneCache.get(modelName);
  if (hit) return hit;

  const inflight = inflightCache.get(modelName);
  if (inflight) return inflight;

  const url = `./models/${modelName}.glb`;
  const task = (async (): Promise<CachedSceneEntry | null> => {
    try {
      // 30s: low-end phones can starve the main thread while building the world,
      // and a too-short timeout silently swaps the art for a placeholder.
      const gltf = await loadWithTimeout(loader.loadAsync(url), 30000);
      const entry = buildSceneEntry(modelName, gltf);
      sceneCache.set(modelName, entry);
      return entry;
    } catch {
      reportMissingAsset(modelName);
      return null;
    } finally {
      inflightCache.delete(modelName);
    }
  })();

  inflightCache.set(modelName, task);
  return task;
}

/**
 * Loads a character or hero prop .glb from /models/<name>.glb using SkeletonUtils.clone
 * for rigged SkinnedMeshes, extracts all bones + bind-pose quaternions for real skeletal
 * animation, normalizes scale/grounding/facing, attaches invisible shadow proxy for ultra-high-poly
 * props, and falls back gracefully if missing.
 */
export async function loadModelOrFallback(
  modelName: string,
  targetHeight: number,
  fallbackFactory: () => THREE.Group,
  extraRotY = -Math.PI / 2
): Promise<THREE.Group> {
  const substitute = substituteNpc[modelName];
  const canLoadPrimary = !substitute || ALL_MODEL_NAMES.includes(modelName);
  if (!canLoadPrimary) reportMissingAsset(modelName);
  const primary = canLoadPrimary ? await getCachedScene(modelName) : null;
  const entry = primary ?? (substitute ? await getCachedScene(substitute) : null);
  if (!entry) return fallbackFactory();

  const root = (entry.hasSkinned ? SkeletonUtils.clone(entry.scene) : entry.scene.clone(true)) as THREE.Group;
  root.rotation.y = extraRotY;
  root.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(root);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  if (rawSize.y > 0.001) {
    const scale = targetHeight / rawSize.y;
    root.scale.setScalar(scale);
  }
  root.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(root);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  scaledBox.getCenter(center);
  scaledBox.getSize(size);
  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= scaledBox.min.y;
  root.userData.baseY = root.position.y;

  const wrapper = new THREE.Group();
  wrapper.add(root);
  wrapper.userData.isCustomGlb = true;
  wrapper.userData.innerModel = root;

  // Lightweight invisible shadow-caster proxy for >150k-vert Tripo environment meshes
  if (entry.isHighPoly && modelName !== 'lamp' && modelName !== 'genie') {
    const proxy = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.25, size.x * 0.78), Math.max(0.25, size.y * 0.88), Math.max(0.25, size.z * 0.78)),
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
    );
    proxy.position.y = size.y * 0.44;
    proxy.castShadow = true;
    wrapper.add(proxy);
  }

  if (entry.hasSkinned) {
    const bones: Record<string, THREE.Object3D> = {};
    const restQuats: Record<string, THREE.Quaternion> = {};
    root.traverse((obj) => {
      if ((obj as THREE.Bone).isBone || NAMED_RIG_JOINTS.has(obj.name)) {
        bones[obj.name] = obj;
        restQuats[obj.name] = obj.quaternion.clone();
      }
    });
    wrapper.userData.isRigged = true;
    const rig: RigData = { bones, restQuats };
    wrapper.userData.rig = rig;
    wrapper.userData.originalSkin = entry.scene.userData.originalSkin;
    if (npcModels.has(modelName)) {
      const { NpcMotion } = await import('./npcMotion');
      wrapper.userData.npcMotion = new NpcMotion(root, rig);
    }
  }

  if (entry.animations.length > 0) {
    const mixer = new THREE.AnimationMixer(root);
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const clip of entry.animations) {
      actions[clip.name.toLowerCase()] = mixer.clipAction(clip);
    }
    wrapper.userData.mixer = mixer;
    wrapper.userData.actions = actions;
  }

  if (modelName === 'aladdin') {
    const clothCape = createClothCape(wrapper);
    wrapper.add(clothCape);
    wrapper.userData.clothCape = clothCape;
    wrapper.userData.limbs = { royalCape: clothCape };
  }

  return wrapper;
}

/**
 * Loads a raw Tripo weapon/prop GLB at its baked authoring pivot (without bottom-recentering).
 * Returns null cleanly if loading fails so callers keep their procedural fallback.
 */
export async function loadPropMeshRaw(modelName: string): Promise<THREE.Group | null> {
  const entry = await getCachedScene(modelName);
  if (!entry) return null;
  const clone = SkeletonUtils.clone(entry.scene) as THREE.Group;
  clone.userData.isTripoProp = true;
  return clone;
}

/**
 * Loads a modular 3D environment/architecture asset and normalizes height + orientation.
 */
export async function loadEnvModel(
  modelName: string,
  targetHeight: number,
  fallbackFactory: () => THREE.Group,
  extraRotY = 0
): Promise<THREE.Group> {
  const model = await loadModelOrFallback(modelName, targetHeight, fallbackFactory, extraRotY);
  if (model.userData.isCustomGlb) prepareDistanceLod(model);
  return model;
}

/** Warms the shared cache for a batch of model names without cloning. */
export async function preloadModels(names: string[]): Promise<void> {
  await Promise.all(names.map((n) => getCachedScene(n)));
}

/** True when the GLB exists in the shared cache (loaded at least once). */
export function isAssetCached(modelName: string): boolean {
  return sceneCache.has(modelName);
}

/**
 * Seeds the shared scene cache with a GLB that `src/core/preloader.ts` already
 * fetched and parsed during the boot loading screen, so world construction can
 * clone it without a second network round-trip or a second parse.
 */
export function seedSceneCache(
  modelName: string,
  gltf: Pick<GLTF, 'scene' | 'animations' | 'asset'>
): void {
  if (sceneCache.has(modelName) || inflightCache.has(modelName)) return;
  sceneCache.set(modelName, buildSceneEntry(modelName, gltf));
}
