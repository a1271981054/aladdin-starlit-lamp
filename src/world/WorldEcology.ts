import * as THREE from 'three';
import { loadPropMeshRaw } from '../core/modelLoader';
import { distanceToPath, OASIS_POOL, WALKABLE_BUILDINGS } from './WorldLayout';

const { smoothstep } = THREE.MathUtils;
const oasisOuterRadius = 25.7;

function distanceToDevelopment(x: number, z: number): number {
  let distance = Math.min(distanceToPath(x, z, true), distanceToPath(x, z, false));
  for (const building of WALKABLE_BUILDINGS) {
    if (Math.abs(x - building.x) > 14 || Math.abs(z - building.z) > 14) continue;
    const dx = x - building.x;
    const dz = z - building.z;
    const c = Math.cos(building.yaw);
    const s = Math.sin(building.yaw);
    const localX = c * dx - s * dz;
    const localZ = s * dx + c * dz;
    const clearance = Math.max(Math.abs(localX) - building.width / 2 - 0.8, Math.abs(localZ) - building.depth / 2 - 1.3);
    distance = Math.min(distance, clearance);
  }
  // Dry landing for the north shore jetty, its chest, and the ferryman.
  const dockClearance = Math.max(Math.abs(x - 40) - 4.2, Math.abs(z - 6.6) - 2.25);
  return Math.min(distance, dockClearance);
}

/** Turf starts above the beach, widens around the basin and grades into dry soil. */
export function oasisGrassCoverage(x: number, z: number): number {
  const dx = x - OASIS_POOL.x;
  const dz = z - OASIS_POOL.z;
  const valley = Math.hypot(dx, (dz - 2.5) * 0.76);
  if (valley > oasisOuterRadius + 3) return 0;

  const irregularEdge = 1.65 * Math.sin(dx * 0.19 + dz * 0.28) + 0.95 * Math.cos(dx * 0.29 - dz * 0.14);
  const moisture = 1 - smoothstep(valley + irregularEdge, 18.5, oasisOuterRadius);
  const shore = smoothstep(Math.hypot(dx, dz) - OASIS_POOL.radius, 0.15, 1.65);
  const protection = smoothstep(distanceToDevelopment(x, z), -0.25, 0.95);
  return moisture * shore * protection;
}

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

let turfTexture: THREE.CanvasTexture | undefined;
let gravelTexture: THREE.CanvasTexture | undefined;

/** Irregular weathered chips over compact soil, without architectural joints. */
export function getDesertGravelTexture(): THREE.Texture {
  if (gravelTexture) return gravelTexture;
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const random = seededRandom(27894);
  const pixels = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = (y * size + x) * 4;
      const fine = ((x + 2 * y) / size) * Math.PI * 2;
      const coarse = ((2 * x - y) / size) * Math.PI * 2;
      const tone = (random() - 0.5) * 33 + 8 * Math.sin(fine) + 6 * Math.cos(coarse);
      pixels.data.set([147 + tone, 123 + tone, 98 + tone, 255], index);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const colors = ['#b89a75', '#a7937e', '#c3ab88', '#806e5f', '#9c8068', '#74685c'];
  for (let i = 0; i < 1030; i++) {
    const x = random() * size;
    const y = random() * size;
    const radius = 0.65 + random() ** 2 * 4.8;
    const spin = random() * Math.PI * 2;
    // Most grain is small enough for a 1px shadow in this texture.
    ctx.fillStyle = colors[i % colors.length];
    ctx.beginPath();
    for (const ox of x < radius ? [0, size] : x + radius > size ? [0, -size] : [0]) {
      for (const oy of y < radius ? [0, size] : y + radius > size ? [0, -size] : [0]) {
        for (let j = 0; j < 5; j++) {
          const angle = spin + j * Math.PI * 0.4;
          const px = x + ox + Math.cos(angle) * radius * (j === 1 ? 1 : 0.76);
          const py = y + oy + Math.sin(angle) * radius * 0.82;
          if (!j) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      }
    }
    ctx.fill();
  }
  gravelTexture = new THREE.CanvasTexture(canvas);
  gravelTexture.colorSpace = THREE.SRGBColorSpace;
  gravelTexture.wrapS = gravelTexture.wrapT = THREE.RepeatWrapping;
  gravelTexture.anisotropy = 4;
  return gravelTexture;
}

/** Small repeating diffuse tile. Modelled blades supply the silhouette at walking height. */
export function getOasisTurfTexture(): THREE.Texture {
  if (turfTexture) return turfTexture;
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const random = seededRandom(9871235);
  ctx.fillStyle = '#718248';
  ctx.fillRect(0, 0, size, size);
  const colors = ['#47552b', '#526135', '#657b3b', '#80974b', '#8e9d52', '#a6a762'];
  for (let i = 0; i < 8900; i++) {
    const x = random() * size;
    const y = random() * size;
    const length = 1 + random() * 4.6;
    const angle = random() * Math.PI * 2;
    const dx = Math.cos(angle) * length;
    const dy = Math.sin(angle) * length;
    ctx.strokeStyle = colors[i % colors.length];
    ctx.globalAlpha = 0.52 + random() * 0.38;
    ctx.lineWidth = 0.7 + random() * 1.15;
    ctx.beginPath();
    const wrappedX = x + dx < 0 ? size : x + dx > size ? -size : 0;
    const wrappedY = y + dy < 0 ? size : y + dy > size ? -size : 0;
    for (const ox of wrappedX ? [0, wrappedX] : [0]) {
      for (const oy of wrappedY ? [0, wrappedY] : [0]) {
        ctx.moveTo(x + ox, y + oy);
        ctx.lineTo(x + dx + ox, y + dy + oy);
      }
    }
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  turfTexture = texture;
  return texture;
}

type GroundSampler = (x: number, z: number) => number;

interface Plants {
  x: number;
  y: number;
  z: number;
  scale: number;
}

function tuftGeometry(heights: readonly number[], width: number, spread: number, curl: number): THREE.BufferGeometry {
  const xyz: number[] = [];
  const rgb: number[] = [];
  const rootColor = new THREE.Color('#76814e');
  const middleColor = new THREE.Color('#b1c372');
  const tipColor = new THREE.Color('#d0d994');
  const random = seededRandom(146127);
  function vertex(x: number, y: number, z: number, color: THREE.Color): void {
    xyz.push(x, y, z);
    rgb.push(color.r, color.g, color.b);
  }
  heights.forEach((height, index) => {
    const angle = index * 2.399963 + random() * 0.36;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const offset = spread * (0.36 + random() * 0.64);
    const rootX = dirX * offset;
    const rootZ = dirZ * offset;
    const sideX = -dirZ * width * (0.75 + random() * 0.26);
    const sideZ = dirX * width;
    const bend = height * curl * (0.6 + random() * 0.4);
    const midX = rootX + dirX * bend * 0.35;
    const midZ = rootZ + dirZ * bend * 0.35;
    const middle = height * 0.57;
    vertex(rootX - sideX, 0, rootZ - sideZ, rootColor);
    vertex(rootX + sideX, 0, rootZ + sideZ, rootColor);
    vertex(midX - sideX * 0.65, middle, midZ - sideZ * 0.65, middleColor);
    vertex(midX - sideX * 0.65, middle, midZ - sideZ * 0.65, middleColor);
    vertex(rootX + sideX, 0, rootZ + sideZ, rootColor);
    vertex(midX + sideX * 0.65, middle, midZ + sideZ * 0.65, middleColor);
    vertex(midX - sideX * 0.65, middle, midZ - sideZ * 0.65, middleColor);
    vertex(midX + sideX * 0.65, middle, midZ + sideZ * 0.65, middleColor);
    vertex(rootX + dirX * bend, height, rootZ + dirZ * bend, tipColor);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Layer of low grass over continuous shaded turf and taller sedges on the water's edge. */
export function createOasisVegetation(getY: GroundSampler): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  group.name = 'oasis-vegetation';
  const relativeTime = { value: 0 };
  const material = new THREE.MeshStandardMaterial({
    color: '#f5f1cd', roughness: 0.91, vertexColors: true, side: THREE.DoubleSide
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOasisWindTime = relativeTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uOasisWindTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 rootXZ = instanceMatrix[3].xz;
        float wave = sin(dot(rootXZ, vec2(0.91, 0.63)) + uOasisWindTime * 1.45);
        transformed.xz += vec2(wave, wave * 0.3) * position.y * position.y * 0.26;
      `);
  };
  material.customProgramCacheKey = () => 'oasis-plant-wind';

  const random = seededRandom(535802);
  const grass: Plants[] = [];
  const step = 0.55;
  for (let dx = -oasisOuterRadius; dx <= oasisOuterRadius; dx += step) {
    for (let dz = -31; dz <= 36; dz += step) {
      const x = OASIS_POOL.x + dx + (random() - 0.5) * step;
      const z = OASIS_POOL.z + dz + (random() - 0.5) * step;
      const coverage = oasisGrassCoverage(x, z);
      if (coverage < 0.1 || random() > coverage ** 1.2) continue;
      const y = getY(x, z);
      if (y < OASIS_POOL.surfaceY + 0.035 && Math.hypot(x - OASIS_POOL.x, z - OASIS_POOL.z) < OASIS_POOL.radius + 2) continue;
      grass.push({ x, y, z, scale: 0.68 + coverage * 0.2 + random() * 0.39 });
    }
  }

  const sedges: Plants[] = [];
  const rushBeds = [0.27, 1.22, 1.95, 2.33, 3.7, 5.72];
  for (const bedAngle of rushBeds) {
    for (let i = 0; i < 18; i++) {
      const angle = bedAngle + (random() - 0.5) * 0.45;
      const radius = OASIS_POOL.radius + random() * 1.15 + 0.2;
      const x = OASIS_POOL.x + Math.cos(angle) * radius;
      const z = OASIS_POOL.z + Math.sin(angle) * radius;
      if (distanceToDevelopment(x, z) < 0.35) continue;
      const y = getY(x, z);
      if (y < OASIS_POOL.surfaceY - 0.025) continue;
      sedges.push({ x, y, z, scale: 0.7 + random() * 0.4 });
    }
  }

  const dummy = new THREE.Object3D();
  const baseColor = new THREE.Color('#fff9dc');
  const shade = new THREE.Color('#b5c379');
  const color = new THREE.Color();
  const startedAt = performance.now();
  const batches = [
    { name: 'oasis-turf-blades', plants: grass, geo: tuftGeometry([0.15, 0.25, 0.31, 0.29, 0.37], 0.023, 0.135, 0.54) },
    { name: 'oasis-shore-sedges', plants: sedges, geo: tuftGeometry([0.44, 0.64, 0.83, 0.73, 0.57, 0.95], 0.032, 0.145, 0.52) }
  ].map(({ name, plants, geo }) => {
    const mesh = new THREE.InstancedMesh(geo, material, plants.length);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.onBeforeRender = () => { relativeTime.value = (performance.now() - startedAt) * 0.001; };
    plants.forEach(({ x, y, z, scale }, index) => {
      dummy.position.set(x, y - 0.035, z);
      dummy.rotation.y = random() * Math.PI * 2;
      dummy.scale.set(0.76 + random() * 0.34, scale, 0.76 + random() * 0.34);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      mesh.setColorAt(index, color.copy(shade).lerp(baseColor, random()));
    });
    mesh.computeBoundingSphere();
    group.add(mesh);
    return mesh;
  });
  const modelBatches: THREE.InstancedMesh[] = [];
  let disposed = false;

  async function addPlantModel(
    name: string, plants: Plants[], height: number, replaced?: THREE.InstancedMesh
  ): Promise<void> {
    if (!plants.length) return;
    const model = await loadPropMeshRaw(name);
    if (!model || disposed) return;
    const bounds = new THREE.Box3().setFromObject(model, true);
    const sourceHeight = bounds.max.y - bounds.min.y;
    if (sourceHeight < 0.001) return;
    const center = bounds.getCenter(new THREE.Vector3());
    const scaleFactor = height / sourceHeight;
    const localRandom = seededRandom(782039);
    const matrices = plants.map(({ x, y, z, scale }) => {
      dummy.position.set(x, y - 0.028, z);
      dummy.rotation.y = localRandom() * Math.PI * 2;
      dummy.scale.setScalar(scale * scaleFactor);
      dummy.updateMatrix();
      return dummy.matrix.clone();
    });
    const toFoot = new THREE.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z);
    const placement = new THREE.Matrix4();
    model.traverse((part) => {
      if (!(part instanceof THREE.Mesh)) return;
      const local = toFoot.clone().multiply(part.matrixWorld);
      const instances = new THREE.InstancedMesh(part.geometry, part.material, plants.length);
      instances.name = name;
      instances.receiveShadow = true;
      matrices.forEach((matrix, index) => instances.setMatrixAt(index, placement.multiplyMatrices(matrix, local)));
      instances.computeBoundingSphere();
      group.add(instances);
      modelBatches.push(instances);
    });
    if (replaced && modelBatches.some((batch) => batch.name === name)) replaced.visible = false;
  }

  void addPlantModel('oasis_groundcover_v30', grass.filter((_, index) => index % 25 === 0), 0.32);
  void addPlantModel('oasis_sedge_v30', sedges.filter((_, index) => index % 3 === 0), 0.82, batches[1]);

  return {
    group,
    dispose() {
      disposed = true;
      group.removeFromParent();
      for (const batch of batches) {
        batch.geometry.dispose();
        batch.dispose();
      }
      for (const batch of modelBatches) batch.dispose();
      material.dispose();
    }
  };
}
