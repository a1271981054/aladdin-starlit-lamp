import * as THREE from 'three';

/**
 * Height sampling for the 420m × 420m art-driven world.
 *
 * Once sculpted `.glb` terrain / architecture replaces the mathematical dunes,
 * `getWorldGroundY()` can no longer be a sine formula. This class bakes a
 * layered height grid from the *actual* ground meshes with a downward
 * `THREE.Raycaster` sweep (chunked across frames so mobile never stalls), then
 * answers every runtime query with O(1) bilinear interpolation.
 *
 * Several layers per cell are kept so the cloud-island layer (y = 24..42) can
 * coexist with the desert floor underneath: `getY(x, z, hintY)` returns the
 * highest walkable surface at or below the caller's current height.
 */

export interface HeightFieldOptions {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Grid resolution in metres (1 = design spec) */
  cellSize?: number;
  /** Analytic terrain used where no baked sample exists */
  analytic: (x: number, z: number) => number;
  /** How many stacked surfaces to keep per cell (ground / terrace / sky island) */
  maxLayers?: number;
  /** Ray origin height (must be above the tallest geometry) */
  sampleTopY?: number;
}

interface GroundBox {
  mesh: THREE.Mesh;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

export interface BakeProgress {
  done: number;
  total: number;
}

export class GroundHeightField {
  readonly cellSize: number;
  readonly cols: number;
  readonly rows: number;
  readonly maxLayers: number;
  private readonly minX: number;
  private readonly minZ: number;
  private readonly analytic: (x: number, z: number) => number;
  private readonly sampleTopY: number;
  private readonly heights: Float32Array;
  private readonly counts: Uint8Array;
  private boxes: GroundBox[] = [];
  private ray = new THREE.Raycaster();
  private rayDir = new THREE.Vector3(0, -1, 0);
  private rayOrigin = new THREE.Vector3();
  private bakedCells = 0;
  private baking = false;
  private disposed = false;

  constructor(opts: HeightFieldOptions) {
    this.cellSize = Math.max(0.5, opts.cellSize ?? 1);
    this.minX = opts.minX;
    this.minZ = opts.minZ;
    this.maxLayers = Math.max(1, opts.maxLayers ?? 3);
    this.analytic = opts.analytic;
    this.sampleTopY = opts.sampleTopY ?? 140;
    this.cols = Math.ceil((opts.maxX - opts.minX) / this.cellSize) + 1;
    this.rows = Math.ceil((opts.maxZ - this.minZ) / this.cellSize) + 1;
    this.heights = new Float32Array(this.cols * this.rows * this.maxLayers).fill(Number.NaN);
    this.counts = new Uint8Array(this.cols * this.rows);
    this.ray.far = 320;
    this.ray.near = 0.05;
  }

  /** Registers a static ground/mesh root; only real Mesh children are sampled. */
  addGroundRoot(root: THREE.Object3D): void {
    if (!root) return;
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || (mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
      if (!mesh.geometry) return;
      const box = new THREE.Box3().setFromObject(mesh);
      if (box.isEmpty()) return;
      this.boxes.push({
        mesh,
        minX: box.min.x,
        maxX: box.max.x,
        minZ: box.min.z,
        maxZ: box.max.z,
        minY: box.min.y,
        maxY: box.max.y
      });
    });
  }

  /**
   * Explicit flat platform (procedural fallback islands, balcony decks, dais
   * tops). Guarantees walkable height even before the matching GLB streams in.
   */
  registerPlatform(minX: number, maxX: number, minZ: number, maxZ: number, topY: number): void {
    const c0 = Math.max(0, Math.floor((minX - this.minX) / this.cellSize));
    const c1 = Math.min(this.cols - 1, Math.ceil((maxX - this.minX) / this.cellSize));
    const r0 = Math.max(0, Math.floor((minZ - this.minZ) / this.cellSize));
    const r1 = Math.min(this.rows - 1, Math.ceil((maxZ - this.minZ) / this.cellSize));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        this.insertSample(r * this.cols + c, topY);
      }
    }
  }

  private insertSample(cell: number, y: number): void {
    const base = cell * this.maxLayers;
    const count = this.counts[cell];
    // Skip near-duplicates
    for (let i = 0; i < count; i++) {
      if (Math.abs(this.heights[base + i] - y) < 0.3) return;
    }
    // Insert sorted descending (highest surface first)
    let slot = count;
    for (let i = 0; i < count; i++) {
      if (y > this.heights[base + i]) {
        slot = i;
        break;
      }
    }
    if (slot >= this.maxLayers) return;
    const last = Math.min(count, this.maxLayers - 1);
    for (let i = last; i > slot; i--) {
      this.heights[base + i] = this.heights[base + i - 1];
    }
    this.heights[base + slot] = y;
    if (count < this.maxLayers) this.counts[cell] = count + 1;
  }

  /**
   * Chunked bake: sweeps every grid cell covered by a registered ground mesh
   * with a downward ray, storing up to `maxLayers` stacked hits. Yields to the
   * browser every `budgetMs` so the first playable frame is never blocked.
   */
  async bakeAsync(onProgress?: (p: BakeProgress) => void, budgetMs = 7): Promise<void> {
    if (this.baking || this.disposed || this.boxes.length === 0) return;
    this.baking = true;
    const total = this.cols * this.rows;
    let done = 0;
    let sliceStart = performance.now();
    for (let r = 0; r < this.rows; r++) {
      const z = this.minZ + r * this.cellSize;
      for (let c = 0; c < this.cols; c++) {
        const x = this.minX + c * this.cellSize;
        let candidates: GroundBox[] | null = null;
        for (const b of this.boxes) {
          if (x >= b.minX - 0.5 && x <= b.maxX + 0.5 && z >= b.minZ - 0.5 && z <= b.maxZ + 0.5) {
            if (!candidates) candidates = [];
            candidates.push(b);
          }
        }
        if (candidates) {
          this.rayOrigin.set(x, Math.max(this.sampleTopY, ...candidates.map((b) => b.maxY + 2)), z);
          this.ray.set(this.rayOrigin, this.rayDir);
          const hits = this.ray.intersectObjects(
            candidates.map((b) => b.mesh),
            false
          );
          if (hits.length > 0) {
            const cell = r * this.cols + c;
            for (const hit of hits) {
              if (hit.point.y < -30) continue;
              this.insertSample(cell, hit.point.y);
            }
          }
        }
        done++;
        if (performance.now() - sliceStart > budgetMs) {
          onProgress?.({ done, total });
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
          sliceStart = performance.now();
          if (this.disposed) {
            this.baking = false;
            return;
          }
        }
      }
      if (r % 24 === 0) onProgress?.({ done, total });
    }
    this.bakedCells = this.counts.reduce((acc, n) => acc + (n > 0 ? 1 : 0), 0);
    this.baking = false;
    onProgress?.({ done: total, total });
  }

  /** Highest baked surface at or below `hintY + stepUp`, else null. */
  private layerAt(x: number, z: number, hintY: number, stepUp: number): number | null {
    if (x < this.minX || z < this.minZ) return null;
    const c = Math.round((x - this.minX) / this.cellSize);
    const r = Math.round((z - this.minZ) / this.cellSize);
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return null;
    const cell = r * this.cols + c;
    const count = this.counts[cell];
    if (count === 0) return null;
    const base = cell * this.maxLayers;
    const limit = hintY + stepUp;
    for (let i = 0; i < count; i++) {
      const h = this.heights[base + i];
      if (h <= limit) return h;
    }
    return null;
  }

  /** Bilinear-interpolated walkable height. */
  getY(x: number, z: number, hintY?: number): number {
    const analyticY = this.analytic(x, z);
    if (this.bakedCells === 0 && !this.baking) return analyticY;
    // Default hint = "up to 6m above the analytic ground" so terraces/walkways
    // are picked up while a floating sky island 24m overhead is ignored.
    const hint = hintY === undefined ? analyticY + 6 : hintY;
    if (!Number.isFinite(hint)) return analyticY;
    const gx = (x - this.minX) / this.cellSize;
    const gz = (z - this.minZ) / this.cellSize;
    const c0 = Math.floor(gx);
    const r0 = Math.floor(gz);
    if (c0 < 0 || r0 < 0 || c0 >= this.cols - 1 || r0 >= this.rows - 1) {
      return analyticY;
    }
    const tx = gx - c0;
    const tz = gz - r0;
    const xs = [this.minX + c0 * this.cellSize, this.minX + (c0 + 1) * this.cellSize];
    const zs = [this.minZ + r0 * this.cellSize, this.minZ + (r0 + 1) * this.cellSize];
    let sum = 0;
    let wsum = 0;
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const w = (i === 0 ? 1 - tx : tx) * (j === 0 ? 1 - tz : tz);
        const h = this.layerAt(xs[i], zs[j], hint, 0.85);
        const v = h === null ? this.analytic(xs[i], zs[j]) : h;
        sum += v * w;
        wsum += w;
      }
    }
    return wsum > 0 ? sum / wsum : analyticY;
  }

  getCoverage(): { cells: number; total: number } {
    if (this.bakedCells === 0) {
      let cells = 0;
      for (let i = 0; i < this.counts.length; i++) if (this.counts[i] > 0) cells++;
      this.bakedCells = cells;
    }
    return { cells: this.bakedCells, total: this.cols * this.rows };
  }

  clear(): void {
    this.heights.fill(Number.NaN);
    this.counts.fill(0);
    this.boxes = [];
    this.bakedCells = 0;
  }

  dispose(): void {
    this.disposed = true;
    this.clear();
  }
}
