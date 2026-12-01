import * as THREE from 'three';
import { MeshBVH, type MeshBVHOptions } from 'three-mesh-bvh';
import type { ColliderBox } from '../core/physics';

export interface AutoColliderOptions {
  /** World Y of the ground the model sits on. Defaults to the model's own lowest point. */
  baseY?: number;
  /** Grid resolution in metres. Smaller = tighter shape, more colliders. */
  cell?: number;
  /** Anything shorter than this above baseY is walked over, not blocked. */
  minHeight?: number;
  /** Ignore the model entirely if its footprint exceeds this many cells. */
  maxGrid?: number;
  /** Hard cap on emitted boxes. */
  maxBoxes?: number;
}

const DEFAULTS = {
  cell: 0.75,
  minHeight: 0.62,
  maxGrid: 64,
  maxBoxes: 220
};

const colliderTrees = new WeakMap<THREE.BufferGeometry, MeshBVH>();

function getColliderTree(mesh: THREE.Mesh): MeshBVH | undefined {
  const geometry = mesh.geometry;
  if (!mesh.userData.sharedAsset || (mesh as THREE.SkinnedMesh).isSkinnedMesh ||
    (mesh as THREE.InstancedMesh).isInstancedMesh || Object.keys(geometry.morphAttributes).length ||
    !geometry.index || geometry.index.count < 6000 || Array.isArray(mesh.material)) return;
  const cached = colliderTrees.get(geometry);
  if (cached) return cached;
  // Shared by placed copies, with the authored index buffer left in its original order.
  const options: MeshBVHOptions & { indirect: true } = { indirect: true, setBoundingBox: false };
  const tree = new MeshBVH(geometry, options);
  colliderTrees.set(geometry, tree);
  return tree;
}

/**
 * Derives walk-blocking AABBs from a loaded model by raycasting a grid down onto it.
 *
 * This is what stops the player clipping through GLB architecture: the art never
 * carried collision data, and hand-authoring boxes for generated buildings is not
 * viable. Cells are marked solid when something rises more than `minHeight` above
 * the base, so doorways, arches and window openings stay walkable automatically.
 */
export function buildCollidersFromObject(
  root: THREE.Object3D,
  options: AutoColliderOptions
): ColliderBox[] {
  const cell = options.cell ?? DEFAULTS.cell;
  const minHeight = options.minHeight ?? DEFAULTS.minHeight;
  const maxGrid = options.maxGrid ?? DEFAULTS.maxGrid;
  const maxBoxes = options.maxBoxes ?? DEFAULTS.maxBoxes;

  root.updateMatrixWorld(true);

  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry && m.visible) meshes.push(m);
  });
  if (!meshes.length) return [];

  const bounds = new THREE.Box3().setFromObject(root);
  if (!Number.isFinite(bounds.min.x) || !Number.isFinite(bounds.max.x)) return [];
  const baseY = options.baseY ?? bounds.min.y;
  if (bounds.max.y - baseY < minHeight) return [];

  const sizeX = bounds.max.x - bounds.min.x;
  const sizeZ = bounds.max.z - bounds.min.z;
  if (sizeX <= 0 || sizeZ <= 0) return [];

  const cols = Math.min(maxGrid, Math.max(1, Math.ceil(sizeX / cell)));
  const rows = Math.min(maxGrid, Math.max(1, Math.ceil(sizeZ / cell)));
  const stepX = sizeX / cols;
  const stepZ = sizeZ / rows;

  const raycaster = new THREE.Raycaster();
  const origin = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0);
  const from = bounds.max.y + 0.6;
  const to = baseY + minHeight;
  const distance = from - to;
  const directMeshes: THREE.Mesh[] = [];
  const treeMeshes = meshes.flatMap((mesh) => {
    if (!mesh.layers.test(raycaster.layers)) return [];
    const tree = getColliderTree(mesh);
    if (!tree) {
      directMeshes.push(mesh);
      return [];
    }
    const inverse = mesh.matrixWorld.clone().invert();
    const localDirection = down.clone().applyMatrix3(new THREE.Matrix3().setFromMatrix4(inverse));
    const localFar = distance * localDirection.length();
    return [{ mesh, tree, inverse, localDirection: localDirection.normalize(), localFar }];
  });
  const localRay = new THREE.Ray();
  const directHits: THREE.Intersection[] = [];
  raycaster.far = distance;

  const solid: boolean[][] = [];
  for (let r = 0; r < rows; r++) {
    const rowSolid: boolean[] = new Array(cols).fill(false);
    solid.push(rowSolid);
  }

  for (let r = 0; r < rows; r++) {
    const z = bounds.min.z + (r + 0.5) * stepZ;
    for (let c = 0; c < cols; c++) {
      const x = bounds.min.x + (c + 0.5) * stepX;
      origin.set(x, from, z);
      const treeHit = treeMeshes.some(({ mesh, tree, inverse, localDirection, localFar }) => {
        localRay.origin.copy(origin).applyMatrix4(inverse);
        localRay.direction.copy(localDirection);
        const hit = tree.raycastFirst(localRay, mesh.material, 0, localFar);
        return hit && hit.point.applyMatrix4(mesh.matrixWorld).y > to;
      });
      if (treeHit) {
        solid[r][c] = true;
        continue;
      }
      if (!directMeshes.length) continue;
      raycaster.set(origin, down);
      directHits.length = 0;
      raycaster.intersectObjects(directMeshes, false, directHits);
      if (directHits[0]?.point.y > to) solid[r][c] = true;
    }
  }

  // Greedy rectangle merge: grow a run right, then down while rows match.
  const used: boolean[][] = solid.map((row) => row.map(() => false));
  const boxes: ColliderBox[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!solid[r][c] || used[r][c]) continue;

      let width = 0;
      while (c + width < cols && solid[r][c + width] && !used[r][c + width]) width++;
      let height = 1;
      outer: while (r + height < rows) {
        for (let k = 0; k < width; k++) {
          if (!solid[r + height][c + k] || used[r + height][c + k]) break outer;
        }
        height++;
      }

      for (let rr = 0; rr < height; rr++) {
        for (let k = 0; k < width; k++) used[r + rr][c + k] = true;
      }

      const x0 = bounds.min.x + c * stepX;
      const z0 = bounds.min.z + r * stepZ;
      boxes.push({
        minX: x0,
        maxX: x0 + width * stepX,
        minZ: z0,
        maxZ: z0 + height * stepZ,
        minY: baseY - 0.5,
        maxY: bounds.max.y + 0.2
      });

      if (boxes.length >= maxBoxes) return mergeSlim(boxes);
    }
  }

  return mergeSlim(boxes);
}

/** Drops slivers that only exist because a diagonal edge grazed a cell. */
function mergeSlim(boxes: ColliderBox[]): ColliderBox[] {
  return boxes.filter((b) => b.maxX - b.minX > 0.2 && b.maxZ - b.minZ > 0.2);
}

/**
 * Rebuilds collision for a container whose child art can be swapped in later
 * (the GLB hot-swap path). Debounces repeated rebuilds for the same holder.
 */
export class AutoColliderBinder {
  private readonly pending = new WeakMap<THREE.Object3D, number>();

  constructor(
    private readonly colliders: ColliderBox[],
    private readonly extra?: (boxes: ColliderBox[]) => void
  ) {}

  private readonly owned = new WeakMap<THREE.Object3D, ColliderBox[]>();
  readonly stats = { attempted: 0, produced: 0, empty: 0, errors: 0, lastError: '' };

  /** Registers colliders for `holder` once its art settles. */
  bind(holder: THREE.Object3D, baseY?: number, delayMs = 0): void {
    const token = (this.pending.get(holder) ?? 0) + 1;
    this.pending.set(holder, token);
    const run = (): void => {
      if (this.pending.get(holder) !== token) return;
      this.refresh(holder, baseY);
    };
    if (delayMs > 0) window.setTimeout(run, delayMs);
    else run();
  }

  refresh(holder: THREE.Object3D, baseY?: number): void {
    this.stats.attempted += 1;
    this.release(holder);
    let boxes: ColliderBox[] = [];
    try {
      boxes = buildCollidersFromObject(holder, { baseY });
    } catch (err) {
      this.stats.errors += 1;
      this.stats.lastError = String(err).slice(0, 120);
      console.warn('[collision] auto-bake failed', err);
      return;
    }
    if (!boxes.length) {
      this.stats.empty += 1;
      return;
    }
    this.stats.produced += boxes.length;
    for (const b of boxes) this.colliders.push(b);
    this.owned.set(holder, boxes);
    this.extra?.(boxes);
  }

  release(holder: THREE.Object3D): void {
    const owned = this.owned.get(holder);
    if (!owned) return;
    for (const box of owned) {
      const i = this.colliders.indexOf(box);
      if (i >= 0) this.colliders.splice(i, 1);
    }
    this.owned.delete(holder);
  }
}
