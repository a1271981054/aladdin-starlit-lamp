import * as THREE from 'three';
import { createVelvetCapePBR } from './textures';
import type { RigData } from './modelLoader';

const WIDTH_SEG = 24;
const HEIGHT_SEG = 28;
const COLS = WIDTH_SEG + 1;
const ROWS = HEIGHT_SEG + 1;
const CAPE_LENGTH = 0.91;
const GRID_STEP = 0.022;
const GRID_COLS = 51;
const GRID_ROWS = 58;
const GRID_LEFT = -(GRID_COLS - 1) * GRID_STEP / 2;
const GRID_BOTTOM = -1.07;
const SUPPORT_RADIUS = 0.039;
const SUPPORT_RADIUS_SQ = SUPPORT_RADIUS ** 2;

const point = new THREE.Vector3();
const deformed = new THREE.Vector3();
const meshToCape = new THREE.Matrix4();
const capeInverse = new THREE.Matrix4();

interface BodySample {
  position: THREE.Vector3;
  influences: { joint: number; weight: number }[];
}

class CapeSurface {
  private readonly depth = new Float32Array(GRID_COLS * GRID_ROWS);
  private readonly samples: BodySample[];
  private readonly triangles: number[];
  private readonly pose: Float32Array;
  private readonly palette: THREE.Matrix4[];

  constructor(private readonly mesh: THREE.SkinnedMesh, wearer: THREE.Group, maxY: number) {
    const positions = mesh.geometry.attributes.position;
    const indices = mesh.geometry.attributes.skinIndex;
    const weights = mesh.geometry.attributes.skinWeight;
    const triangleIndices = mesh.geometry.index;
    const voxels = new Map<string, number>();
    const sampleIndices: number[] = [];
    const vertexToSample = new Int32Array(positions.count).fill(-1);
    wearer.updateMatrixWorld(true);
    const meshToWearer = new THREE.Matrix4().copy(wearer.matrixWorld).invert().multiply(mesh.matrixWorld);
    for (let i = 0; i < positions.count; i++) {
      mesh.getVertexPosition(i, point).applyMatrix4(meshToWearer);
      if (point.y > maxY) continue;
      const key = [point.x, point.y, point.z].map((axis) => Math.floor(axis / 0.016)).join(',');
      let sample = voxels.get(key);
      if (sample === undefined) {
        sample = sampleIndices.length;
        sampleIndices.push(i);
        voxels.set(key, sample);
      }
      vertexToSample[i] = sample;
    }
    this.samples = sampleIndices.map((index) => {
      const position = new THREE.Vector3().fromBufferAttribute(positions, index).applyMatrix4(mesh.bindMatrix);
      const joints = [indices.getX(index), indices.getY(index), indices.getZ(index), indices.getW(index)];
      const blend = [weights.getX(index), weights.getY(index), weights.getZ(index), weights.getW(index)];
      const influences = joints.map((joint, i) => ({ joint, weight: blend[i] })).filter(({ weight }) => weight > 0);
      return { position, influences };
    });
    this.triangles = [];
    const seen = new Set<string>();
    const vertexCount = triangleIndices?.count ?? positions.count;
    for (let i = 0; i < vertexCount; i += 3) {
      const a = vertexToSample[triangleIndices?.getX(i) ?? i];
      const b = vertexToSample[triangleIndices?.getX(i + 1) ?? i + 1];
      const c = vertexToSample[triangleIndices?.getX(i + 2) ?? i + 2];
      if (a < 0 || b < 0 || c < 0 || a === b || a === c || b === c) continue;
      const key = [a, b, c].sort((x, y) => x - y).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      this.triangles.push(a * 3, b * 3, c * 3);
    }
    this.pose = new Float32Array(this.samples.length * 3);
    this.palette = mesh.skeleton.bones.map(() => new THREE.Matrix4());
  }

  update(cape: THREE.Group): void {
    const { mesh, palette } = this;
    this.depth.fill(Infinity);
    capeInverse.copy(cape.matrixWorld).invert();
    meshToCape.multiplyMatrices(capeInverse, mesh.matrixWorld).multiply(mesh.bindMatrixInverse);
    mesh.skeleton.bones.forEach((bone, i) =>
      palette[i].multiplyMatrices(bone.matrixWorld, mesh.skeleton.boneInverses[i]).premultiply(meshToCape)
    );

    for (let i = 0; i < this.samples.length; i++) {
      const sample = this.samples[i];
      deformed.set(0, 0, 0);
      for (const { joint, weight } of sample.influences) {
        deformed.addScaledVector(point.copy(sample.position).applyMatrix4(palette[joint]), weight);
      }
      deformed.toArray(this.pose, i * 3);
      this.rasterSample(deformed.x, deformed.y, deformed.z);
    }
    for (let i = 0; i < this.triangles.length; i += 3) {
      this.rasterTriangle(this.triangles[i], this.triangles[i + 1], this.triangles[i + 2]);
    }
  }

  private rasterTriangle(a: number, b: number, c: number): void {
    const p = this.pose;
    const ax = p[a], ay = p[a + 1], az = p[a + 2];
    const bx = p[b], by = p[b + 1], cx = p[c], cy = p[c + 1];
    const ux = bx - ax, uy = by - ay, vx = cx - ax, vy = cy - ay;
    const area = ux * vy - uy * vx;
    if (Math.abs(area) < 0.000018) return;
    const firstCol = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - GRID_LEFT) / GRID_STEP));
    const lastCol = Math.min(GRID_COLS - 1, Math.floor((Math.max(ax, bx, cx) - GRID_LEFT) / GRID_STEP));
    const firstRow = Math.max(0, Math.ceil((Math.min(ay, by, cy) - GRID_BOTTOM) / GRID_STEP));
    const lastRow = Math.min(GRID_ROWS - 1, Math.floor((Math.max(ay, by, cy) - GRID_BOTTOM) / GRID_STEP));
    for (let row = firstRow; row <= lastRow; row++) {
      const dy = GRID_BOTTOM + row * GRID_STEP - ay;
      for (let col = firstCol; col <= lastCol; col++) {
        const dx = GRID_LEFT + col * GRID_STEP - ax;
        const u = (dx * vy - dy * vx) / area;
        const v = (ux * dy - uy * dx) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = az + u * (p[b + 2] - az) + v * (p[c + 2] - az);
        const i = row * GRID_COLS + col;
        if (z < this.depth[i]) this.depth[i] = z;
      }
    }
  }

  private rasterSample(x: number, y: number, z: number): void {
    const firstCol = Math.max(0, Math.ceil((x - SUPPORT_RADIUS - GRID_LEFT) / GRID_STEP));
    const lastCol = Math.min(GRID_COLS - 1, Math.floor((x + SUPPORT_RADIUS - GRID_LEFT) / GRID_STEP));
    const firstRow = Math.max(0, Math.ceil((y - SUPPORT_RADIUS - GRID_BOTTOM) / GRID_STEP));
    const lastRow = Math.min(GRID_ROWS - 1, Math.floor((y + SUPPORT_RADIUS - GRID_BOTTOM) / GRID_STEP));
    for (let row = firstRow; row <= lastRow; row++) {
      const dy = GRID_BOTTOM + row * GRID_STEP - y;
      for (let col = firstCol; col <= lastCol; col++) {
        const dx = GRID_LEFT + col * GRID_STEP - x;
        const distanceSq = dx * dx + dy * dy;
        if (distanceSq > SUPPORT_RADIUS_SQ) continue;
        const index = row * GRID_COLS + col;
        const edge = z + distanceSq * (0.013 / SUPPORT_RADIUS_SQ);
        if (edge < this.depth[index]) this.depth[index] = edge;
      }
    }
  }

  rearAt(x: number, y: number): number {
    const u = (x - GRID_LEFT) / GRID_STEP;
    const v = (y - GRID_BOTTOM) / GRID_STEP;
    const col = Math.floor(u);
    const row = Math.floor(v);
    if (row < 0 || row + 1 >= GRID_ROWS || col < 0 || col + 1 >= GRID_COLS) return Infinity;
    const i = row * GRID_COLS + col;
    const dx = u - col;
    const dy = v - row;
    return Math.min(
      this.depth[i] + (dx + dy) * 0.008,
      this.depth[i + 1] + (1 - dx + dy) * 0.008,
      this.depth[i + GRID_COLS] + (dx + 1 - dy) * 0.008,
      this.depth[i + GRID_COLS + 1] + (2 - dx - dy) * 0.008
    );
  }
}

interface CapeData {
  cloth: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshPhysicalMaterial>;
  clasps: THREE.Group[];
  surface?: CapeSurface;
}

export function createClothCape(wearer: THREE.Group): THREE.Group {
  const cape = new THREE.Group();
  cape.name = 'ClothCapeAnchor';
  const geometry = new THREE.PlaneGeometry(0.6, CAPE_LENGTH, WIDTH_SEG, HEIGHT_SEG);
  (geometry.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  const texture = createVelvetCapePBR();
  const cloth = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({
    map: texture.map,
    bumpMap: texture.bumpMap,
    bumpScale: 0.008,
    roughnessMap: texture.roughnessMap,
    roughness: 0.72,
    sheen: 0.9,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(0x8fa8ff),
    side: THREE.DoubleSide
  }));
  cloth.name = 'RoyalCapeCloth';
  cloth.castShadow = true;
  cloth.receiveShadow = true;
  cloth.frustumCulled = false;
  cape.add(cloth);

  const gold = new THREE.MeshStandardMaterial({ color: 0xf4c556, metalness: 0.8, roughness: 0.27 });
  const emerald = new THREE.MeshStandardMaterial({ color: 0x30e3d2, roughness: 0.23, emissive: 0x09534e, emissiveIntensity: 0.4 });
  const rim = new THREE.CylinderGeometry(0.024, 0.024, 0.01, 14).rotateX(Math.PI / 2);
  const gem = new THREE.SphereGeometry(0.014, 12, 8).translate(0, 0, -0.009);
  const clasps = [-1, 1].map((side) => {
    const clasp = new THREE.Group();
    clasp.name = side < 0 ? 'CapeClaspR' : 'CapeClaspL';
    clasp.add(new THREE.Mesh(rim, gold), new THREE.Mesh(gem, emerald));
    cape.add(clasp);
    return clasp;
  });

  const rig = wearer.userData.rig as RigData | undefined;
  const shoulder = rig?.bones.L_Upperarm;
  const mesh = wearer.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh | undefined;
  const surface = shoulder && mesh
    ? new CapeSurface(mesh, wearer, wearer.worldToLocal(shoulder.getWorldPosition(point)).y + 0.115)
    : undefined;
  const data: CapeData = { cloth, clasps, surface };
  cape.userData.data = data;
  cape.visible = false;
  return cape;
}

const left = new THREE.Vector3();
const right = new THREE.Vector3();
const lowerSpine = new THREE.Vector3();
const shoulderCenter = new THREE.Vector3();
const across = new THREE.Vector3();
const up = new THREE.Vector3();
const forward = new THREE.Vector3();
const frame = new THREE.Matrix4();
const inverseWearer = new THREE.Matrix4();
const seamDepths = new Float32Array(COLS);

function jointPosition(joint: THREE.Object3D, target: THREE.Vector3): THREE.Vector3 {
  return target.setFromMatrixPosition(joint.matrixWorld).applyMatrix4(inverseWearer);
}

export function animateClothCape(
  cape: THREE.Group,
  wearer: THREE.Group,
  speed: number,
  elapsed: number,
  flying = false,
  verticalVel = 0,
  turnRate = 0
): void {
  if (!cape.visible) return;
  const { cloth, clasps, surface } = cape.userData.data as CapeData;
  const bones = (wearer.userData.rig as RigData | undefined)?.bones;
  let shoulderWidth = 0.148;
  wearer.updateMatrixWorld(true);
  if (bones?.L_Upperarm && bones.R_Upperarm && bones.Spine01) {
    inverseWearer.copy(wearer.matrixWorld).invert();
    jointPosition(bones.L_Upperarm, left);
    jointPosition(bones.R_Upperarm, right);
    jointPosition(bones.Spine01, lowerSpine);
    shoulderCenter.lerpVectors(left, right, 0.5);
    across.subVectors(left, right);
    shoulderWidth = THREE.MathUtils.clamp(across.length() * 0.57, 0.098, 0.19);
    across.normalize();
    if (across.x < 0) across.negate();
    up.subVectors(shoulderCenter, lowerSpine).normalize();
    forward.crossVectors(across, up).normalize();
    up.crossVectors(forward, across);
    frame.makeBasis(across, up, forward);
    cape.quaternion.setFromRotationMatrix(frame);
    cape.position.copy(shoulderCenter).addScaledVector(up, 0.016);
  } else {
    cape.position.set(0, 1.19, 0.035);
    cape.quaternion.identity();
  }
  cape.updateMatrixWorld(true);
  surface?.update(cape);

  // The sewn upper edge is cut to the skin silhouette. The hanging fabric gets
  // clearance only below the seam, so shoulder motion cannot pull the clasps away.
  for (let col = 0; col < COLS; col++) {
    const side = col / WIDTH_SEG * 2 - 1;
    const y = 0.013 * (1 - side * side);
    const depth = surface?.rearAt(side * shoulderWidth, y) ?? Infinity;
    seamDepths[col] = Number.isFinite(depth) ? depth - 0.007 : -0.077;
  }
  // The top row is broad enough for the shoulder seam, including its fasteners.
  const motion = Math.min(1.55, speed / 5.5 + (flying ? 0.54 : 0));
  const fall = THREE.MathUtils.clamp(-verticalVel * 0.055, 0, 0.31);
  const sweep = THREE.MathUtils.clamp(-turnRate * 0.052, -0.17, 0.17);
  const position = cloth.geometry.attributes.position;
  for (let row = 0; row < ROWS; row++) {
    const t = row / HEIGHT_SEG;
    const skirt = t * t;
    const hanging = THREE.MathUtils.smoothstep(t, 0, 0.45);
    for (let col = 0; col < COLS; col++) {
      const side = col / WIDTH_SEG * 2 - 1;
      const pleat = Math.sin(side * Math.PI * 3.5 - t) * 0.013 * hanging;
      const flutter = Math.sin(elapsed * (3 + motion * 3) - t * 5.6 + side * 1.5) * (0.014 + motion * 0.038) * skirt;
      const x = side * (shoulderWidth + 0.145 * Math.pow(t, 0.82)) + sweep * skirt;
      const looseY = t * CAPE_LENGTH - (motion * 0.10 + fall) * skirt;
      const y = 0.013 * (1 - side * side) * (1 - hanging) - (flying ? Math.min(looseY, 0.43 + 0.06 * t) : looseY);
      const drape = seamDepths[col] - hanging * 0.037 - (0.103 + motion * 0.35 + fall * 0.22) * skirt + pleat + flutter;
      const clearance = row === 0 ? 0.007 : 0.039;
      const rearLimit = (surface?.rearAt(x, y) ?? Infinity) - clearance;
      position.setXYZ(row * COLS + col, x, y, Math.min(drape, rearLimit));
    }
  }

  // Feather out contact creases with a rearward-only pass that preserves clearance.
  for (let row = 1; row < ROWS - 1; row++) {
    for (let col = 1; col < COLS - 1; col++) {
      const id = row * COLS + col;
      const z = position.getZ(id);
      const adjacent = (position.getZ(id - 1) + position.getZ(id + 1) +
        position.getZ(id - COLS) + position.getZ(id + COLS)) * 0.25;
      position.setZ(id, z - Math.max(0, z - adjacent) * 0.48);
    }
  }

  for (let i = 0; i < clasps.length; i++) {
    const at = i === 0 ? 1 : COLS - 2;
    clasps[i].position.fromBufferAttribute(position, at);
    clasps[i].position.z -= 0.003;
  }
  position.needsUpdate = true;
  cloth.geometry.computeVertexNormals();
}
