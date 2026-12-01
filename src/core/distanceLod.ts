import * as THREE from 'three';

const geometryLods = new WeakMap<THREE.BufferGeometry, { geometry: THREE.BufferGeometry; error: number } | null>();
const pending = new Map<number, THREE.BufferGeometry>();
let worker: Worker | null | undefined;
let nextJobId = 0;

function startWorker(): Worker | null {
  try {
    const instance = new Worker(new URL('./meshLodWorker.ts', import.meta.url), { type: 'module' });
    instance.onmessage = (event: MessageEvent<{ id: number; indices: Uint16Array | Uint32Array | null; error: number }>) => {
      const { id, indices, error } = event.data;
      const source = pending.get(id);
      pending.delete(id);
      if (!source || !source.index || !indices?.length || !Number.isFinite(error) ||
        indices.length >= source.index.count * 0.8) return;

      // Both levels share the original vertex and material data. Only the index changes.
      const low = new THREE.BufferGeometry();
      for (const name of Object.keys(source.attributes)) {
        low.setAttribute(name, source.getAttribute(name));
      }
      low.setIndex(new THREE.BufferAttribute(indices, 1));
      if (!source.boundingSphere) source.computeBoundingSphere();
      low.boundingSphere = source.boundingSphere;
      low.boundingBox = source.boundingBox;
      geometryLods.set(source, { geometry: low, error });
    };
    instance.onerror = () => {
      pending.clear();
      instance.terminate();
      worker = null;
    };
    return instance;
  } catch {
    return null;
  }
}

export function prepareDistanceLod(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh || !mesh.userData.allowsDistanceLod) return;
    const geometry = mesh.geometry;
    const index = geometry.index;
    if (!index || index.count < 27000 || geometry.groups.length > 0 || Array.isArray(mesh.material) ||
      mesh.material.transparent || mesh.material.alphaTest > 0 || geometry.hasAttribute('color') ||
      Object.keys(geometry.morphAttributes).length || geometryLods.has(geometry)) return;
    geometryLods.set(geometry, null);

    // Repeated props enqueue one job per shared geometry. Give the browser the
    // current frame back before copying the buffers and doing the work off-thread.
    window.setTimeout(() => {
      if (worker === undefined) worker = startWorker();
      if (!worker) return;
      const position = geometry.getAttribute('position');
      const normal = geometry.getAttribute('normal');
      const uv = geometry.getAttribute('uv');
      if (!position || !normal || !uv) return;
      const positions = new Float32Array(position.count * 3);
      const attributes = new Float32Array(position.count * 5);
      for (let i = 0; i < position.count; i++) {
        positions[i * 3] = position.getX(i);
        positions[i * 3 + 1] = position.getY(i);
        positions[i * 3 + 2] = position.getZ(i);
        attributes[i * 5] = normal.getX(i);
        attributes[i * 5 + 1] = normal.getY(i);
        attributes[i * 5 + 2] = normal.getZ(i);
        attributes[i * 5 + 3] = uv.getX(i);
        attributes[i * 5 + 4] = uv.getY(i);
      }
      const indices = new Uint32Array(index.array);
      const id = ++nextJobId;
      pending.set(id, geometry);
      worker.postMessage({ id, indices, positions, attributes }, [indices.buffer, positions.buffer, attributes.buffer]);
    }, 0);
  });
}

/** Uses simplified indices only while the renderer owns the scene. Raycasts
 *  and ground/collision baking always see the full-resolution geometry. */
export function installDistanceLod(scene: THREE.Scene): () => void {
  const lastLevel = new WeakSet<THREE.Mesh>();
  const swapped = new Map<THREE.Mesh, THREE.BufferGeometry>();
  const center = new THREE.Vector3();

  const restore = () => {
    for (const [mesh, geometry] of swapped) mesh.geometry = geometry;
    swapped.clear();
  };

  scene.onBeforeRender = (renderer, _scene, camera) => {
    restore();
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const height = renderer.getRenderTarget()?.height ?? renderer.domElement.height;
    const focalPixels = height * 0.5 * camera.projectionMatrix.elements[5];
    scene.traverseVisible((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.layers.test(camera.layers)) return;
      const geometry = mesh.geometry;
      const low = geometryLods.get(geometry);
      const bounds = low?.geometry.boundingSphere;
      if (!low || !bounds) return;

      center.copy(bounds.center).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const scale = mesh.matrixWorld.getMaxScaleOnAxis();
      const radius = bounds.radius * scale;
      const nearestDepth = -center.z - radius;
      const pixelsPerMeter = focalPixels / Math.max(nearestDepth, 0.01);
      const hysteresis = lastLevel.has(mesh) ? 1.12 : 1;
      if (nearestDepth <= 0 || radius * 2 * pixelsPerMeter > 144 * hysteresis ||
        low.error * scale * pixelsPerMeter > 0.7 * hysteresis) {
        lastLevel.delete(mesh);
        return;
      }
      lastLevel.add(mesh);
      swapped.set(mesh, geometry);
      mesh.geometry = low.geometry;
    });
  };
  scene.onAfterRender = restore;
  return restore;
}
