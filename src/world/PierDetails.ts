import * as THREE from 'three';
import { loadPropMeshRaw } from '../core/modelLoader';
import type { CircleCollider } from '../core/physics';
import type { GroundHeightField } from './GroundHeightField';
import { HARBOR_ANCHOR } from './WorldTerrain';

type TerrainHeight = (x: number, z: number) => number;

const OASIS_JETTY = { x: 41.4, halfWidth: 1.8, minZ: 5.1075, maxZ: 9.8325, deckY: 0.2 };
const HARBOR_MODULES = 8;
const HARBOR_EXIT_X = [-5.5, 5.5];
const HARBOR_EXIT_WIDTH = 2.4;
const HARBOR_TREADS = [
  { minZ: 119.6, maxZ: 120.7, topY: -0.34 },
  { minZ: 120.7, maxZ: 121.8, topY: -0.64 },
  { minZ: 121.8, maxZ: 122.95, topY: -0.94 }
];

/** Uses the submerged treads as the water bed where swimmers approach shore. */
export function harborPierExitFloorY(x: number, z: number): number {
  if (!HARBOR_EXIT_X.some((center) => Math.abs(x - center) <= HARBOR_EXIT_WIDTH * 0.5)) return -Infinity;
  if (z >= 113.2 && z <= 119.6) return -0.05;
  return HARBOR_TREADS.find((step) => z >= step.minZ && z <= step.maxZ)?.topY ?? -Infinity;
}

interface PierArt {
  model: string;
  x: number;
  firstZ: number;
  length: number;
  width: number;
  deckY: number;
  /** The central tread median from downward ray casts against the actual GLB. */
  authoredDeckY: number;
  scaleY: number;
  count: number;
}

function loadPierArt(holder: THREE.Group, fallback: THREE.Mesh, spec: PierArt, onLoad: () => void): void {
  let disposed = false;
  fallback.geometry.addEventListener('dispose', () => { disposed = true; });
  void loadPropMeshRaw(spec.model).then((source) => {
    if (!source || disposed) return;
    const bounds = new THREE.Box3().setFromObject(source, true);
    const size = bounds.getSize(new THREE.Vector3());
    if (size.x <= 0 || size.z <= 0) return;
    const center = bounds.getCenter(new THREE.Vector3());
    const origin = new THREE.Matrix4().makeTranslation(-center.x, -spec.authoredDeckY, -center.z);
    const rotate = new THREE.Matrix4().makeRotationY(-Math.PI / 2);
    const fit = new THREE.Matrix4().makeScale(spec.width / size.z, spec.scaleY, spec.length / size.x);
    fit.multiply(rotate).multiply(origin);
    const art = new THREE.Group();
    art.name = `${spec.model}-art`;
    const pose = new THREE.Matrix4();
    source.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const sections = new THREE.InstancedMesh(mesh.geometry, mesh.material, spec.count);
      sections.name = `${spec.model}-deck`;
      sections.userData.sharedAsset = true;
      sections.castShadow = true;
      sections.receiveShadow = true;
      for (let i = 0; i < spec.count; i++) {
        pose.makeTranslation(spec.x, spec.deckY, spec.firstZ + spec.length * (i + 0.5));
        pose.multiply(fit).multiply(mesh.matrixWorld);
        sections.setMatrixAt(i, pose);
      }
      sections.computeBoundingSphere();
      art.add(sections);
      fallback.geometry.addEventListener('dispose', () => sections.dispose());
    });
    if (art.children.length === 0) return;
    holder.add(art);
    fallback.visible = false;
    holder.userData.isCustomGlb = true;
    onLoad();
  });
}

function addPile(
  holder: THREE.Group,
  geometry: THREE.CylinderGeometry,
  material: THREE.Material,
  circles: CircleCollider[],
  terrainY: TerrainHeight,
  x: number,
  z: number,
  deckY: number,
  postTopY: number,
  radius: number
): CircleCollider {
  const bedY = terrainY(x, z) - 0.08;
  if (bedY < deckY) {
    const pile = new THREE.Mesh(geometry, material);
    pile.scale.y = deckY - bedY;
    pile.position.set(x, (deckY + bedY) * 0.5, z);
    pile.castShadow = true;
    holder.add(pile);
  }
  const collider = { x, z, radius, minY: bedY, maxY: postTopY };
  circles.push(collider);
  return collider;
}

export function addOasisJetty(
  parent: THREE.Object3D,
  heightField: GroundHeightField,
  circles: CircleCollider[],
  terrainY: TerrainHeight
): void {
  const jetty = OASIS_JETTY;
  const holder = new THREE.Group();
  holder.name = 'oasis-north-jetty';
  parent.add(holder);
  const wood = new THREE.MeshStandardMaterial({ color: 0x815833, roughness: 0.88 });
  const fallback = new THREE.InstancedMesh(new THREE.BoxGeometry(3.6, 0.14, 0.425), wood, 11);
  fallback.castShadow = true;
  fallback.receiveShadow = true;
  const pose = new THREE.Matrix4();
  const color = new THREE.Color();
  for (let plank = 0; plank < fallback.count; plank++) {
    fallback.setMatrixAt(plank, pose.makeTranslation(jetty.x, jetty.deckY - 0.07, 5.32 + plank * 0.43));
    fallback.setColorAt(plank, color.setScalar(0.82 + (plank % 5) * 0.042));
  }
  holder.add(fallback);
  heightField.registerPlatform(jetty.x - jetty.halfWidth, jetty.x + jetty.halfWidth, jetty.minZ, jetty.maxZ, jetty.deckY);

  const pile = new THREE.CylinderGeometry(0.15, 0.19, 1, 7);
  const posts: CircleCollider[] = [];
  for (const x of [jetty.x - 1.82, jetty.x + 1.82]) {
    for (const z of [jetty.minZ + 0.23, jetty.maxZ - 0.23]) {
      posts.push(addPile(holder, pile, wood, circles, terrainY, x, z, jetty.deckY - 0.08, jetty.deckY, 0.24));
    }
  }

  loadPierArt(holder, fallback, {
    model: 'oasis_north_jetty', x: jetty.x, firstZ: jetty.minZ,
    width: 4.18, length: jetty.maxZ - jetty.minZ, deckY: jetty.deckY,
    authoredDeckY: 0.15994, scaleY: 4.65, count: 1
  }, () => posts.forEach((post) => { post.maxY = 0.60; }));
}

export function addHarborPier(
  parent: THREE.Group,
  heightField: GroundHeightField,
  circles: CircleCollider[],
  terrainY: TerrainHeight,
  wood: THREE.Material,
  stone: THREE.Material
): void {
  const { pier, quay } = HARBOR_ANCHOR;
  const deckY = quay.y;
  const holder = new THREE.Group();
  holder.name = 'harbor_boardwalk';
  parent.add(holder);
  const fallback = new THREE.Mesh(new THREE.BoxGeometry(pier.halfWidth * 2, 0.26, pier.maxZ - pier.minZ), wood);
  fallback.position.set(pier.x, deckY - 0.13, (pier.minZ + pier.maxZ) * 0.5);
  fallback.receiveShadow = true;
  holder.add(fallback);
  heightField.registerPlatform(pier.x - pier.halfWidth, pier.x + pier.halfWidth, pier.minZ, pier.maxZ, deckY);

  // Fit all eight sections between the quay edge and the old pier tip.
  const firstZ = quay.z + quay.depth * 0.5 - 0.02;
  const length = (pier.maxZ - firstZ) / HARBOR_MODULES;
  const join = new THREE.InstancedMesh(new THREE.BoxGeometry(5.3, 0.12, 0.14), wood, HARBOR_MODULES);
  const pose = new THREE.Matrix4();
  const pile = new THREE.CylinderGeometry(0.18, 0.23, 1, 7);
  const posts: CircleCollider[] = [];
  for (let i = 0; i < HARBOR_MODULES; i++) {
    const z = firstZ + i * length;
    join.setMatrixAt(i, pose.makeTranslation(pier.x, deckY - 0.085, z));
    for (const x of [pier.x - 2.58, pier.x + 2.58]) {
      posts.push(addPile(holder, pile, wood, circles, terrainY, x, z + length * 0.77, deckY - 0.16, deckY, 0.27));
    }
  }
  join.receiveShadow = true;
  holder.add(join);
  loadPierArt(holder, fallback, {
    model: 'harbor_pier_module', x: pier.x, firstZ, length, width: 5.8, deckY,
    authoredDeckY: 0.19401, scaleY: 5.4, count: HARBOR_MODULES
  }, () => posts.forEach((post) => { post.maxY = 1.65; }));

  // Continue the quay stairs below the surface to meet approaching swimmers.
  for (const x of HARBOR_EXIT_X) {
    for (const { minZ, maxZ, topY } of HARBOR_TREADS) {
      const z = (minZ + maxZ) * 0.5;
      const bedY = terrainY(x, z) - 0.08;
      const tread = new THREE.Mesh(new THREE.BoxGeometry(HARBOR_EXIT_WIDTH, topY - bedY, maxZ - minZ), stone);
      tread.name = 'harbor-swim-exit-step';
      tread.position.set(x, (topY + bedY) * 0.5, z);
      tread.receiveShadow = true;
      holder.add(tread);
      heightField.registerPlatform(x - HARBOR_EXIT_WIDTH * 0.5, x + HARBOR_EXIT_WIDTH * 0.5, minZ, maxZ, topY);
    }
  }
}
