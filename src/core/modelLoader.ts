import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createClothCape } from './cape';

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

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const sceneCache = new Map<string, CachedSceneEntry>();
const inflightCache = new Map<string, Promise<CachedSceneEntry | null>>();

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
  const entry = await getCachedScene(modelName);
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
    wrapper.userData.rig = { bones, restQuats } as RigData;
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
    const clothCape = createClothCape();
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
