import * as THREE from 'three';

/**
 * Reusable water physics for the open world.
 *
 * The module owns no water art: callers register one {@link WaterZone} per lake /
 * sea / canal (alongside the basin mesh they already build) and then query:
 *   - `sample(x, z)` for wading / swimming rules and foot placement,
 *   - `splash(x, z, strength)` for footsteps, jumps, oars and creature wakes,
 *   - `isCameraSubmerged(camera)` for underwater tint / audio,
 *   - `update(dt, camera)` once per frame to advance the ripple rings.
 *
 * Ripples are a single pooled {@link THREE.InstancedMesh}, so the entire effect
 * costs one draw call no matter how many rings are alive (soft cap ~48). Rings
 * expand from a small ring to ~1.6 m over ~0.9 s while fading, and are placed
 * flat on the zone's water surface.
 *
 * Add `group` to the scene without a transform (rings are authored in world
 * space) and call `dispose()` when tearing the world down.
 */

export interface WaterZone {
  id: string;
  /** world Y of the flat water surface */
  surfaceY: number;
  /** how deep the floor is under (x,z); return surfaceY for dry land */
  bedY: (x: number, z: number) => number;
  /** fast rejection test in world XZ */
  contains: (x: number, z: number) => boolean;
}

export interface WaterSample {
  inWater: boolean;
  /** 0 when dry; positive metres of water under the feet */
  depth: number;
  surfaceY: number;
  bedY: number;
  /** 'dry' | 'wade' (knee-deep) | 'swim' (feet off the floor) */
  mode: 'dry' | 'wade' | 'swim';
}

export interface WaterPhysicsOptions {
  zones: WaterZone[];
  /** depth above which the character swims instead of wading (default 1.15) */
  swimDepth?: number;
  /** depth below which nothing is drawn (default 0.06) */
  wetDepth?: number;
  /** ripple rings spawned per second while moving in water */
  rippleRate?: number;
}

export interface WaterPhysics {
  group: THREE.Group;
  sample(x: number, z: number): WaterSample;
  /** call every frame; drives ripple animation + lifetime */
  update(dt: number, camera: THREE.Camera): void;
  /** spawn a splash ring at a world position (wading footsteps, jumps into water) */
  splash(x: number, z: number, strength: number): void;
  /** true when the camera is below any water surface at its XZ (for underwater tint) */
  isCameraSubmerged(camera: THREE.Camera): boolean;
  dispose(): void;
}

const DEFAULT_SWIM_DEPTH = 1.15;
const DEFAULT_WET_DEPTH = 0.06;
const DEFAULT_RIPPLE_RATE = 4;

/** Ring pool size. One InstancedMesh keeps this at a single draw call. */
const MAX_RINGS = 48;
const RING_LIFE = 0.9;
const RING_START_RADIUS = 0.1;
const RING_END_RADIUS = 1.6;
const RING_BASE_OPACITY = 0.55;
/** Rings float this far above the zone surface so they never z-fight the water. */
const RING_Y_LIFT = 0.02;
/** Auto-wake ripples keep trickling for this long after the last `splash()`. */
const WAKE_MEMORY = 0.5;
/** Rings farther than this from the camera are skipped (cheap LOD). */
const CULL_DISTANCE = 90;
/** Auto-wake only emits when the splash source is this close to the camera. */
const WAKE_EMIT_DISTANCE = 60;

interface RingSlot {
  alive: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  startRadius: number;
  endRadius: number;
  baseFade: number;
}

/**
 * Vertex shader for the instanced ring pool. `instanceMatrix` is declared by
 * three.js itself for InstancedMesh (`USE_INSTANCING`), so we only add the
 * per-instance fade attribute. `modelMatrix` is the (identity) group matrix.
 */
const RING_VERTEX_SHADER = /* glsl */ `
  attribute float aFade;
  varying float vFade;
  void main() {
    vFade = aFade;
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/**
 * Fragment shader: a soft additive foam/ripple ring. The per-instance `aFade`
 * already carries strength * lifetime, so a strength-1 ring peaks at 0.55.
 */
const RING_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  varying float vFade;
  void main() {
    if (vFade <= 0.002) discard;
    gl_FragColor = vec4(uColor, vFade);
  }
`;

class WaterPhysicsSystem implements WaterPhysics {
  readonly group = new THREE.Group();

  private readonly zones: WaterZone[];
  private readonly swimDepth: number;
  private readonly wetDepth: number;
  private readonly rippleRate: number;

  private readonly ringGeometry: THREE.RingGeometry;
  private readonly ringMaterial: THREE.ShaderMaterial;
  private readonly ringMesh: THREE.InstancedMesh;
  private readonly ringFades: Float32Array;
  private readonly fadeAttribute: THREE.InstancedBufferAttribute;
  private readonly slots: RingSlot[] = [];
  private cursor = 0;

  /** Reused scratch object for composing instance matrices (no per-frame allocs). */
  private readonly dummy = new THREE.Object3D();

  // Last position handed to splash(): the source of the automatic wading wake.
  private wakeX = 0;
  private wakeY = 0;
  private wakeZ = 0;
  private wakeStrength = 0;
  private wakeAge = Number.POSITIVE_INFINITY;
  private wakeAccumulator = 0;

  private disposed = false;

  constructor(opts: WaterPhysicsOptions) {
    this.zones = opts.zones;
    this.swimDepth = opts.swimDepth ?? DEFAULT_SWIM_DEPTH;
    this.wetDepth = opts.wetDepth ?? DEFAULT_WET_DEPTH;
    this.rippleRate = Math.max(0, opts.rippleRate ?? DEFAULT_RIPPLE_RATE);

    this.group.name = 'water-physics';

    // One shared unit ring lying in XZ; slots scale it from 0.1 m to ~1.6 m.
    this.ringGeometry = new THREE.RingGeometry(0.72, 1.0, 28, 1);
    this.ringGeometry.rotateX(-Math.PI / 2);

    this.ringFades = new Float32Array(MAX_RINGS);
    this.fadeAttribute = new THREE.InstancedBufferAttribute(this.ringFades, 1);
    this.fadeAttribute.setUsage(THREE.DynamicDrawUsage);
    this.ringGeometry.setAttribute('aFade', this.fadeAttribute);

    this.ringMaterial = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(0xc8f4ff) } },
      vertexShader: RING_VERTEX_SHADER,
      fragmentShader: RING_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });

    this.ringMesh = new THREE.InstancedMesh(this.ringGeometry, this.ringMaterial, MAX_RINGS);
    this.ringMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ringMesh.frustumCulled = false;
    this.ringMesh.renderOrder = 4;
    this.ringMesh.name = 'water-ripples';

    this.dummy.quaternion.identity();
    this.dummy.position.set(0, 0, 0);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < MAX_RINGS; i++) {
      this.slots.push({
        alive: false,
        age: 0,
        life: RING_LIFE,
        x: 0,
        y: 0,
        z: 0,
        startRadius: RING_START_RADIUS,
        endRadius: RING_END_RADIUS,
        baseFade: 0
      });
      this.ringMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.ringMesh.instanceMatrix.needsUpdate = true;
    this.fadeAttribute.needsUpdate = true;

    this.group.add(this.ringMesh);
  }

  sample(x: number, z: number): WaterSample {
    const zone = this.findZone(x, z);
    if (!zone) {
      return { inWater: false, depth: 0, surfaceY: 0, bedY: 0, mode: 'dry' };
    }
    const bedY = zone.bedY(x, z);
    const depth = Math.max(0, zone.surfaceY - bedY);
    let mode: WaterSample['mode'] = 'dry';
    if (depth > 0) mode = depth > this.swimDepth ? 'swim' : 'wade';
    return { inWater: depth > 0, depth, surfaceY: zone.surfaceY, bedY, mode };
  }

  update(dt: number, camera: THREE.Camera): void {
    if (this.disposed) return;

    // Clamp pathological frame stalls so rings cannot jump or outlive their pool.
    const step = Math.min(Math.max(dt, 0), 0.1);
    const camX = camera.position.x;
    const camZ = camera.position.z;
    const cullSq = CULL_DISTANCE * CULL_DISTANCE;
    let instanceDirty = false;

    for (let i = 0; i < this.slots.length; i++) {
      const ring = this.slots[i];
      if (!ring.alive) continue;

      ring.age += step;
      const t = ring.age / ring.life;
      if (t >= 1) {
        this.retireRing(i);
        instanceDirty = true;
        continue;
      }

      const dx = ring.x - camX;
      const dz = ring.z - camZ;
      const visible = dx * dx + dz * dz <= cullSq;
      const fadeOut = 1 - t;
      // Ease-out expansion, quadratic fade: fast break, slow last ripple.
      const radius = ring.startRadius + (ring.endRadius - ring.startRadius) * (1 - fadeOut * fadeOut);
      const fade = visible ? ring.baseFade * fadeOut * fadeOut : 0;
      this.writeInstance(i, ring.x, ring.y, ring.z, radius, fade);
      instanceDirty = true;
    }

    // Wading wake: after a splash, keep trickling faint rings at `rippleRate`
    // per second while the source stays fresh and near the camera.
    if (this.rippleRate > 0 && this.wakeAge < WAKE_MEMORY) {
      this.wakeAge += step;
      const dx = this.wakeX - camX;
      const dz = this.wakeZ - camZ;
      if (dx * dx + dz * dz <= WAKE_EMIT_DISTANCE * WAKE_EMIT_DISTANCE) {
        this.wakeAccumulator += step * this.rippleRate;
        while (this.wakeAccumulator >= 1) {
          this.wakeAccumulator -= 1;
          const jitterX = (Math.random() - 0.5) * 0.34;
          const jitterZ = (Math.random() - 0.5) * 0.34;
          this.spawnRing(
            this.wakeX + jitterX,
            this.wakeY,
            this.wakeZ + jitterZ,
            this.wakeStrength * 0.55
          );
          instanceDirty = true;
        }
      } else {
        this.wakeAccumulator = 0;
      }
    }

    if (instanceDirty) {
      this.ringMesh.instanceMatrix.needsUpdate = true;
      this.fadeAttribute.needsUpdate = true;
    }
  }

  splash(x: number, z: number, strength: number): void {
    if (this.disposed) return;
    const zone = this.findZone(x, z);
    if (!zone) return;
    // Nothing is drawn below wetDepth: damp sand does not ripple.
    if (zone.surfaceY - zone.bedY(x, z) < this.wetDepth) return;

    const surfaceY = zone.surfaceY + RING_Y_LIFT;
    this.spawnRing(x, surfaceY, z, strength);

    // Remember the source so update() can keep a subtle wading wake going.
    this.wakeX = x;
    this.wakeY = surfaceY;
    this.wakeZ = z;
    this.wakeStrength = THREE.MathUtils.clamp(strength, 0.05, 1);
    this.wakeAge = 0;
    this.wakeAccumulator = 0;
  }

  isCameraSubmerged(camera: THREE.Camera): boolean {
    const { x, y, z } = camera.position;
    for (const zone of this.zones) {
      if (!zone.contains(x, z)) continue;
      return y < zone.surfaceY;
    }
    return false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const ring of this.slots) ring.alive = false;
    this.wakeAge = Number.POSITIVE_INFINITY;
    this.group.remove(this.ringMesh);
    this.ringMesh.dispose();
    this.ringGeometry.dispose();
    this.ringMaterial.dispose();
    this.group.clear();
  }

  /** First zone that claims the point wins, in registration order. */
  private findZone(x: number, z: number): WaterZone | null {
    for (const zone of this.zones) {
      if (zone.contains(x, z)) return zone;
    }
    return null;
  }

  private spawnRing(x: number, y: number, z: number, strength: number): void {
    if (this.disposed || this.slots.length === 0) return;
    const s = THREE.MathUtils.clamp(strength, 0.05, 1);

    // Ring buffer: when the pool is full the oldest ring is recycled.
    const index = this.cursor;
    this.cursor = (this.cursor + 1) % this.slots.length;
    const ring = this.slots[index];

    ring.alive = true;
    ring.age = 0;
    ring.life = RING_LIFE;
    ring.x = x;
    ring.y = y;
    ring.z = z;
    ring.startRadius = RING_START_RADIUS;
    ring.endRadius = RING_END_RADIUS * (0.72 + 0.28 * s);
    ring.baseFade = RING_BASE_OPACITY * (0.28 + 0.72 * s);

    this.writeInstance(index, x, y, z, RING_START_RADIUS, ring.baseFade);
    this.ringMesh.instanceMatrix.needsUpdate = true;
    this.fadeAttribute.needsUpdate = true;
  }

  private retireRing(index: number): void {
    const ring = this.slots[index];
    ring.alive = false;
    this.writeInstance(index, 0, 0, 0, 0, 0);
  }

  private writeInstance(
    index: number,
    x: number,
    y: number,
    z: number,
    radius: number,
    fade: number
  ): void {
    this.dummy.position.set(x, y, z);
    this.dummy.quaternion.identity();
    this.dummy.scale.setScalar(radius);
    this.dummy.updateMatrix();
    this.ringMesh.setMatrixAt(index, this.dummy.matrix);
    this.ringFades[index] = fade;
  }
}

export function createWaterPhysics(opts: WaterPhysicsOptions): WaterPhysics {
  return new WaterPhysicsSystem(opts);
}
