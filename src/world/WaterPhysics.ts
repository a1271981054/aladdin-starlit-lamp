import * as THREE from 'three';

export interface WaterZone {
  id: string;
  /** World Y of the still water surface. */
  surfaceY: number;
  /** Height of the basin floor, or the surface height for dry ground. */
  bedY: (x: number, z: number) => number;
  contains: (x: number, z: number) => boolean;
}

export interface WaterSample {
  inWater: boolean;
  /** Positive metres between the basin floor and the surface. */
  depth: number;
  surfaceY: number;
  bedY: number;
  mode: 'dry' | 'wade' | 'swim';
}

export interface WaterPhysicsOptions {
  zones: WaterZone[];
  swimDepth?: number;
  wetDepth?: number;
}

export interface WaterPhysics {
  group: THREE.Group;
  sample(x: number, z: number): WaterSample;
  update(dt: number, camera: THREE.Camera): void;
  /** A compact circular impulse for footsteps and landings. */
  splash(x: number, z: number, strength: number): void;
  /** A pair of wakes left by the arms. Heading is measured from +Z. */
  stroke(x: number, z: number, heading: number, strength?: number): void;
  isCameraSubmerged(camera: THREE.Camera): boolean;
  dispose(): void;
}

const MAX_RINGS = 48;
const CULL_DISTANCE_SQUARED = 90 ** 2;
const SURFACE_OFFSET = 0.026;

interface RingSlot {
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  spread: number;
  strength: number;
  stroke: boolean;
}

const RING_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aRipple;
  varying vec3 vRipple;
  varying vec2 vRing;

  void main() {
    vRipple = aRipple;
    vRing = position.xz;
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const RING_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  varying vec3 vRipple;
  varying vec2 vRing;

  void main() {
    if (vRipple.x < 0.003) discard;
    float distance = length(vRing);
    float wobble = sin(dot(vRing, vec2(14.5, 9.3)) + vRipple.z) * 0.02;
    float width = clamp(fwidth(distance) + 0.024, 0.025, 0.085);
    float crest = 1.0 - smoothstep(0.0, width, abs(distance + wobble - 0.86));
    float trail = 1.0 - smoothstep(0.0, width, abs(distance - wobble - 0.69));
    float trough = 1.0 - smoothstep(0.0, width * 1.7, abs(distance + wobble - 0.78));
    float grain = 0.55 + 0.45 * smoothstep(-0.74, 0.75, sin(dot(vRing, vec2(-12.0, 23.0)) - vRipple.z));
    float wakeArc = 1.0 - smoothstep(0.02, 0.82, vRing.y);
    float direction = mix(1.0, wakeArc, vRipple.y);
    float alpha = (crest * 0.82 + trail * 0.38 + trough * 0.18) * direction * grain * vRipple.x;
    if (alpha < 0.003) discard;
    vec3 color = mix(vec3(0.03, 0.21, 0.24), uColor, clamp(crest + trail * 0.72, 0.0, 1.0));
    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

class WaterPhysicsSystem implements WaterPhysics {
  readonly group = new THREE.Group();

  private readonly zones: WaterZone[];
  private readonly swimDepth: number;
  private readonly wetDepth: number;
  private readonly ringGeometry: THREE.RingGeometry;
  private readonly ringMaterial: THREE.ShaderMaterial;
  private readonly ringMesh: THREE.InstancedMesh;
  private readonly ringAttributes: THREE.InstancedBufferAttribute;
  private readonly slots: Array<RingSlot | null> = Array(MAX_RINGS).fill(null);
  private readonly dummy = new THREE.Object3D();
  private cursor = 0;
  private disposed = false;

  constructor(options: WaterPhysicsOptions) {
    this.zones = options.zones;
    this.swimDepth = options.swimDepth ?? 1.15;
    this.wetDepth = options.wetDepth ?? 0.06;
    this.group.name = 'water-physics';

    // Each instance draws the front, trough and trailing crest in one soft shader.
    this.ringGeometry = new THREE.RingGeometry(0.54, 1.0, 32, 1);
    this.ringGeometry.rotateX(-Math.PI / 2);
    this.ringAttributes = new THREE.InstancedBufferAttribute(new Float32Array(MAX_RINGS * 3), 3);
    this.ringAttributes.setUsage(THREE.DynamicDrawUsage);
    this.ringGeometry.setAttribute('aRipple', this.ringAttributes);

    this.ringMaterial = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(0xb6ebdf) } },
      vertexShader: RING_VERTEX_SHADER,
      fragmentShader: RING_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      forceSinglePass: true,
      side: THREE.DoubleSide
    });

    this.ringMesh = new THREE.InstancedMesh(this.ringGeometry, this.ringMaterial, MAX_RINGS);
    this.ringMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ringMesh.frustumCulled = false;
    this.ringMesh.renderOrder = 4;
    this.ringMesh.name = 'water-ripples';
    this.ringMesh.visible = false;
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < MAX_RINGS; i++) this.ringMesh.setMatrixAt(i, this.dummy.matrix);
    this.ringMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.ringMesh);
  }

  sample(x: number, z: number): WaterSample {
    for (const zone of this.zones) {
      if (!zone.contains(x, z)) continue;
      const bedY = zone.bedY(x, z);
      const depth = Math.max(0, zone.surfaceY - bedY);
      const inWater = depth > 0 && depth >= this.wetDepth;
      const mode = !inWater ? 'dry' : depth > this.swimDepth ? 'swim' : 'wade';
      return { inWater, depth, surfaceY: zone.surfaceY, bedY, mode };
    }
    return { inWater: false, depth: 0, surfaceY: 0, bedY: 0, mode: 'dry' };
  }

  update(dt: number, camera: THREE.Camera): void {
    if (this.disposed || !this.ringMesh.visible) return;
    const step = Math.min(Math.max(0, dt), 0.1);
    const { x: cameraX, z: cameraZ } = camera.position;
    let remaining = 0;

    for (let i = 0; i < MAX_RINGS; i++) {
      const ring = this.slots[i];
      if (!ring) continue;
      ring.age += step;
      const elapsed = ring.age / ring.life;
      if (elapsed >= 1) {
        this.slots[i] = null;
        this.ringAttributes.setX(i, 0);
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.ringMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      remaining++;
      const fadeOut = 1 - elapsed;
      const radius = THREE.MathUtils.lerp(0.12, ring.spread, 1 - fadeOut * fadeOut);
      const dx = ring.x - cameraX;
      const dz = ring.z - cameraZ;
      const nearby = dx * dx + dz * dz <= CULL_DISTANCE_SQUARED;
      const opacity = nearby ? ring.strength * fadeOut ** 1.5 * 0.48 : 0;
      this.writeRing(i, ring, radius, opacity);
    }

    this.ringMesh.visible = remaining > 0;
    this.ringMesh.instanceMatrix.needsUpdate = true;
    this.ringAttributes.needsUpdate = true;
  }

  splash(x: number, z: number, strength: number): void {
    this.emitRing(x, z, 0, strength, false);
  }

  stroke(x: number, z: number, heading: number, strength = 0.8): void {
    const forwardX = Math.sin(heading);
    const forwardZ = Math.cos(heading);
    const handX = x + forwardX * 0.24;
    const handZ = z + forwardZ * 0.24;
    this.emitRing(handX - forwardZ * 0.31, handZ + forwardX * 0.31, heading - 0.29, strength, true);
    this.emitRing(handX + forwardZ * 0.31, handZ - forwardX * 0.31, heading + 0.29, strength, true);
  }

  isCameraSubmerged(camera: THREE.Camera): boolean {
    const { x, y, z } = camera.position;
    const water = this.sample(x, z);
    return water.inWater && y < water.surfaceY && y > water.bedY;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.slots.fill(null);
    this.group.remove(this.ringMesh);
    this.ringMesh.dispose();
    this.ringGeometry.dispose();
    this.ringMaterial.dispose();
  }

  private emitRing(x: number, z: number, heading: number, strength: number, stroke: boolean): void {
    if (this.disposed) return;
    const water = this.sample(x, z);
    if (!water.inWater) return;

    const normalizedStrength = THREE.MathUtils.clamp(strength, 0.05, 1);
    const index = this.cursor;
    const ring: RingSlot = {
      age: 0,
      life: stroke ? 1.3 : 0.86,
      x,
      y: water.surfaceY + SURFACE_OFFSET,
      z,
      heading,
      spread: (stroke ? 1.8 : 1.24) * (0.68 + 0.32 * normalizedStrength),
      strength: normalizedStrength,
      stroke
    };
    this.slots[index] = ring;
    this.cursor = (index + 1) % MAX_RINGS;
    this.writeRing(index, ring, 0.12, 0);
    this.ringMesh.visible = true;
    this.ringMesh.instanceMatrix.needsUpdate = true;
    this.ringAttributes.needsUpdate = true;
  }

  private writeRing(index: number, ring: RingSlot, radius: number, opacity: number): void {
    this.dummy.position.set(ring.x, ring.y, ring.z);
    this.dummy.rotation.y = ring.heading;
    this.dummy.scale.set(radius, 1.0, ring.stroke ? radius * 1.34 : radius);
    this.dummy.updateMatrix();
    this.ringMesh.setMatrixAt(index, this.dummy.matrix);
    this.ringAttributes.setXYZ(index, opacity, Number(ring.stroke), index * 0.73);
  }
}

export function createWaterPhysics(options: WaterPhysicsOptions): WaterPhysics {
  return new WaterPhysicsSystem(options);
}
