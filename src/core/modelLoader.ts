import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createClothCape } from './cape';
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

async function getCachedScene(modelName: string): Promise<CachedSceneEntry | null> {
  const hit = sceneCache.get(modelName);
  if (hit) return hit;

  const inflight = inflightCache.get(modelName);
  if (inflight) return inflight;

  const url = `./models/${modelName}.glb`;
  const skipShadow = NO_SHADOW_MODELS.has(modelName);
  const task = (async (): Promise<CachedSceneEntry | null> => {
    try {
      const gltf = await loadWithTimeout(loader.loadAsync(url), 12000);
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
          const vCount = mesh.geometry?.attributes?.position?.count ?? 0;
          totalVerts += vCount;
          mesh.castShadow = !skipShadow && vCount < 65000;
          mesh.receiveShadow = true;
          const mat = mesh.material;
          if (mat && !Array.isArray(mat) && 'roughness' in mat) {
            const std = mat as THREE.MeshStandardMaterial;
            std.roughness = Math.min(std.roughness, 0.82);
          }
        }
      });
      const entry: CachedSceneEntry = {
        scene: gltf.scene,
        hasSkinned,
        isHighPoly: !skipShadow && totalVerts >= 65000,
        animations: gltf.animations ?? []
      };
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
  const entry = await getCachedScene(modelName) ?? (substitute ? await getCachedScene(substitute) : null);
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
  return loadModelOrFallback(modelName, targetHeight, fallbackFactory, extraRotY);
}

/**
 * Loads a modular terrain tile (`terrain_*.glb`) while preserving the authored
 * ground pivot: the result is scaled so its XZ bounding box matches the target
 * footprint, horizontally centred on (0,0) and its lowest point sits at y = 0.
 * Terrain art is authored at 40m x 40m with the reference plane at Z=0, so once
 * the real GLB lands this is a 1:1 fit with no visible stretch.
 */
export async function loadTerrainTile(
  modelName: string,
  targetSizeX: number,
  targetSizeZ: number,
  fallbackFactory: () => THREE.Group
): Promise<{ root: THREE.Group; usedGlb: boolean }> {
  const entry = await getCachedScene(modelName);
  const wrapper = new THREE.Group();
  if (!entry) {
    wrapper.add(fallbackFactory());
    wrapper.userData.usedGlb = false;
    wrapper.userData.isTerrainTile = true;
    return { root: wrapper, usedGlb: false };
  }
  const root = (entry.hasSkinned ? SkeletonUtils.clone(entry.scene) : entry.scene.clone(true)) as THREE.Group;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const sx = size.x > 0.001 ? targetSizeX / size.x : 1;
  const sz = size.z > 0.001 ? targetSizeZ / size.z : 1;
  root.scale.set(sx, (sx + sz) * 0.5, sz);
  root.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(root);
  const center2 = box2.getCenter(new THREE.Vector3());
  root.position.x -= center2.x;
  root.position.z -= center2.z;
  root.position.y -= box2.min.y;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.receiveShadow = true;
      mesh.castShadow = false;
    }
  });
  wrapper.add(root);
  wrapper.userData.usedGlb = true;
  wrapper.userData.isTerrainTile = true;
  wrapper.userData.gameplayGround = true;
  return { root: wrapper, usedGlb: true };
}

/** Warms the shared cache for a batch of model names without cloning. */
export async function preloadModels(names: string[]): Promise<void> {
  await Promise.all(names.map((n) => getCachedScene(n)));
}

/** True when the GLB exists in the shared cache (loaded at least once). */
export function isAssetCached(modelName: string): boolean {
  return sceneCache.has(modelName);
}
