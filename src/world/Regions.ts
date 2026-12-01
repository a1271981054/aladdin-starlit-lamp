import * as THREE from 'three';
import { pbr } from '../core/pbrMaterials';
import type { CircleCollider, ColliderBox } from '../core/physics';
import { loadEnvModel } from '../core/modelLoader';
import { createCarvedStonePBR } from '../core/textures';
import type { WindSwayTarget } from './SkyAndAtmosphere';
import type { GroundHeightField } from './GroundHeightField';
import { addHarborPier } from './PierDetails';
import { loadFittedScenePart } from './SceneModelFit';
import { sampleWalkableLandmarkFloor } from './WalkableLandmarkArt';
import { HARBOR_SEA, RUINS_COURT } from './WorldLayout';
import {
  CANYON_ANCHOR,
  CANYON_WALLS,
  HARBOR_ANCHOR,
  RUINS_ANCHOR,
  SKY_ISLES,
  analyticGroundY
} from './WorldTerrain';

/**
 * The four expansion regions of the 420m world.
 *
 * Every hero asset is requested GLB-first (`loadEnvModel`) and falls back to a
 * lightweight sculpted placeholder while `public/models/<name>.glb` is still in
 * production. Dropping the finished GLB into `public/models/` hot-swaps the
 * region without touching this file.
 */

export interface RegionDeps {
  heightField: GroundHeightField;
  colliders: ColliderBox[];
  circles: CircleCollider[];
  windTargets: WindSwayTarget[];
  /** Creates the animated oasis/sea water system at a given radius. */
  makeWater: (radius: number) => THREE.Group;
  /** Optional point-light registration for day/night lantern culling. */
  registerLantern?: (light: THREE.PointLight, baseIntensity: number) => void;
  registerIslandFloor: (id: string, sample: (x: number, z: number) => number) => void;
  makePointLight: (color: number, intensity: number, distance: number) => THREE.PointLight;
}

interface MatSet {
  sandstone: THREE.MeshStandardMaterial;
  redRock: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  marble: THREE.MeshStandardMaterial;
  sand: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  hide: THREE.MeshStandardMaterial;
  bone: THREE.MeshStandardMaterial;
  carved: THREE.MeshStandardMaterial;
}

let cachedMats: MatSet | null = null;
function mats(): MatSet {
  if (cachedMats) return cachedMats;
  const carved = createCarvedStonePBR(3, 2);
  cachedMats = {
    sandstone: pbr({ id: 'sandstone', repeat: 3, normalStrength: 1.1, roughness: 0.92 }, 0xcdb389),
    redRock: pbr({ id: 'redrock', repeat: 5, normalStrength: 1.0, roughness: 0.95 }, 0xa54f2e),
    wood: pbr({ id: 'mahogany', repeat: 2, normalStrength: 0.8, roughness: 0.76 }, 0x8a5a30),
    marble: pbr({ id: 'marble', repeat: 3, normalStrength: 0.5, roughness: 0.45, metalness: 0.04 }, 0xe8e4de),
    sand: pbr(
      { id: 'warmsand', repeat: 6, normalStrength: 0.7, roughness: 0.95, useRoughnessMap: false },
      0xe0bf8a,
      { base: './textures/pbr/sand_diff', repeat: 34, weight: 0.42 }
    ),
    gold: new THREE.MeshStandardMaterial({ color: 0xe9bd62, metalness: 0.8, roughness: 0.28 }),
    hide: new THREE.MeshStandardMaterial({ color: 0x7d6448, roughness: 0.9, side: THREE.DoubleSide }),
    bone: new THREE.MeshStandardMaterial({ color: 0xe6dcc0, roughness: 0.85 }),
    carved: new THREE.MeshStandardMaterial({ map: carved.map, bumpMap: carved.bumpMap, bumpScale: 0.05, roughness: 0.82 })
  };
  return cachedMats;
}

/** Installed by OpenWorld so art swapped in from GLB can register collision. */
let artColliderBinder: ((holder: THREE.Object3D) => void) | null = null;
export function setArtColliderBinder(fn: ((holder: THREE.Object3D) => void) | null): void {
  artColliderBinder = fn;
}

/** Adds a fallback now, then hot-swaps in the real GLB when it exists. */
function artInto(
  holder: THREE.Group,
  name: string,
  targetHeight: number,
  fallback: () => THREE.Group,
  options: { collide?: boolean; align?: (art: THREE.Group) => void } = {}
): void {
  if (!holder.name) holder.name = name;
  holder.userData.assetName = name;
  const bindCollision = options.collide === false ? null : artColliderBinder;
  holder.add(fallback());
  void loadEnvModel(name, targetHeight, () => new THREE.Group()).then((art) => {
    if (!art.userData.isCustomGlb) {
      bindCollision?.(holder);
      return;
    }
    options.align?.(art);
    for (const child of [...holder.children]) {
      child.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh && m.geometry) m.geometry.dispose();
      });
      holder.remove(child);
    }
    holder.add(art);
    bindCollision?.(holder);
  });
}

function mesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  ry = 0
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function groundAt(x: number, z: number): number {
  return analyticGroundY(x, z);
}

function pushBoxCollider(colliders: ColliderBox[], x: number, z: number, halfX: number, halfZ: number, maxY: number, minY?: number): ColliderBox {
  const collider = { minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ, maxY, minY };
  colliders.push(collider);
  return collider;
}

/* ====================================================================== *
 * 1. SOUTH · CRESCENT HARBOUR & SILK ROAD PIER
 * ====================================================================== */

type HullSection = readonly [startZ: number, endZ: number, halfWidth: number, bottomY: number, topY: number];

// Horizontal slices through the actual dhow GLB normalized to 12.8 m.
// Store only the solid hull below the rigging, with smaller sections at the bow and stern.
const DHOW_HULL: readonly HullSection[] = [
  [-6.28, -5.43, 0.72, 1.55, 4.15],
  [-5.43, -4.45, 1.30, 0.45, 4.10],
  [-4.45, -3.22, 1.79, 0.27, 3.96],
  [-3.22, -1.82, 2.14, 0.14, 3.78],
  [-1.82, 1.60, 2.47, 0.02, 3.70],
  [1.60, 3.08, 2.23, 0.25, 3.85],
  [3.08, 4.35, 1.97, 0.30, 3.92],
  [4.35, 5.30, 1.47, 0.82, 4.02],
  [5.30, 6.18, 0.92, 1.38, 4.16],
  [6.18, 6.76, 0.38, 2.26, 4.19]
];

const DHOW_FALLBACK_HULL: readonly HullSection[] = [
  [-6.75, 6.75, 2.30, 0.10, 2.20],
  [6.75, 8.25, 1.9, -0.10, 3.74],
  [8.25, 9.90, 1.0, 0.80, 2.80]
];

function addShipHullColliders(holder: THREE.Group, worldColliders: ColliderBox[], sections: readonly HullSection[]): ColliderBox[] {
  const sin = Math.sin(holder.rotation.y);
  const cos = Math.cos(holder.rotation.y);
  return sections.map(([startZ, endZ, halfWidth, bottomY, topY]) => {
    const centerZ = (startZ + endZ) * 0.5;
    const halfLength = (endZ - startZ) * 0.5;
    const x = holder.position.x + sin * centerZ;
    const z = holder.position.z + cos * centerZ;
    const halfX = Math.abs(cos) * halfWidth + Math.abs(sin) * halfLength;
    const halfZ = Math.abs(sin) * halfWidth + Math.abs(cos) * halfLength;
    const section = {
      minX: x - halfX, maxX: x + halfX,
      minZ: z - halfZ, maxZ: z + halfZ,
      minY: holder.position.y + bottomY, maxY: holder.position.y + topY
    };
    worldColliders.push(section);
    return section;
  });
}

function addHarborQuayApproaches(group: THREE.Group, deps: RegionDeps, material: THREE.Material): void {
  const { quay } = HARBOR_ANCHOR;
  const quayEdgeZ = quay.z - quay.depth / 2;
  const approaches = [
    { x: 0.9, width: 8.4, length: 4.75 },
    { x: 17.5, width: 6.2, length: 4.2 }
  ];
  let curbStart = quay.x - quay.width / 2;
  function addCurb(end: number): void {
    pushBoxCollider(deps.colliders, (curbStart + end) * 0.5, quayEdgeZ,
      (end - curbStart) * 0.5, 0.055, quay.y, quay.y - 0.7);
  }

  for (const approach of approaches) {
    const startZ = quayEdgeZ - approach.length;
    const centerZ = (startZ + quayEdgeZ) * 0.5;
    const minX = approach.x - approach.width / 2;
    const maxX = approach.x + approach.width / 2;
    const top = (x: number, z: number): number => THREE.MathUtils.lerp(
      groundAt(x, startZ) + 0.012, quay.y, (z - startZ) / approach.length
    );
    const geometry = new THREE.BoxGeometry(approach.width, 1, approach.length, 8, 1, 1);
    const positions = geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const x = approach.x + positions.getX(i);
      const z = centerZ + positions.getZ(i);
      positions.setY(i, positions.getY(i) > 0 ? top(x, z) : groundAt(x, z) - 0.13);
    }
    geometry.computeVertexNormals();
    const ramp = mesh(geometry, material, approach.x, 0, centerZ);
    ramp.name = 'harbor-quay-access-ramp';
    group.add(ramp);
    deps.heightField.registerPlatform(minX, maxX, startZ, quayEdgeZ, top);
    // The ungraded edges retain the original raised stone face.
    addCurb(minX);
    curbStart = maxX;
  }
  addCurb(quay.x + quay.width / 2);
}

export function buildCrescentHarbor(deps: RegionDeps): THREE.Group {
  const m = mats();
  const group = new THREE.Group();
  group.name = 'region_harbor';
  group.userData.regionId = 'harbor';

  // Sea (animated water system, reuses the oasis shader)
  const sea = deps.makeWater(HARBOR_SEA.radius);
  sea.position.set(HARBOR_SEA.x, HARBOR_SEA.surfaceY, HARBOR_SEA.z);
  group.add(sea);

  // Quay platform + shallow beach steps
  const quay = HARBOR_ANCHOR.quay;
  group.add(mesh(new THREE.BoxGeometry(quay.width, 0.7, quay.depth), m.marble, quay.x, quay.y - 0.35, quay.z));
  const quayTopY = quay.y;
  addHarborQuayApproaches(group, deps, m.sandstone);
  for (let i = 0; i < 4; i++) {
    const stepY = 0.02 - i * 0.06;
    const stepZ = 114 + i * 1.6;
    group.add(mesh(new THREE.BoxGeometry(68, 0.22, 1.6), m.sandstone, 0, stepY, stepZ));
    deps.heightField.registerPlatform(-34, 34, stepZ - 0.8, stepZ + 0.8, stepY + 0.11);
  }
  // Mooring blocks
  for (let i = -3; i <= 3; i++) {
    if (i === 0) continue;
    group.add(mesh(new THREE.CylinderGeometry(0.42, 0.52, 1.1, 8), m.sandstone, i * 9, 0.85, 112.5));
    pushBoxCollider(deps.colliders, i * 9, 112.5, 0.6, 0.6, 1.5);
  }

  addHarborPier(group, deps.heightField, deps.circles, analyticGroundY, m.wood, m.sandstone);

  // Two dhow trade ships
  for (const [idx, anchor] of [HARBOR_ANCHOR.shipA, HARBOR_ANCHOR.shipB].entries()) {
    const holder = new THREE.Group();
    holder.position.set(anchor.x, -1.65, anchor.z);
    holder.rotation.y = idx === 0 ? -0.12 : Math.PI + 0.12;
    group.add(holder);
    const fallbackHull = addShipHullColliders(holder, deps.colliders, DHOW_FALLBACK_HULL);
    artInto(holder, 'harbor_dhow_ship', 12.8, () => {
      const fb = new THREE.Group();
      const hull = mesh(new THREE.BoxGeometry(4.6, 2.1, 13.5), m.wood, 0, 1.15, 0);
      const prow = mesh(new THREE.ConeGeometry(2.3, 3.4, 6), m.wood, 0, 1.8, 8.2);
      prow.rotation.x = Math.PI * 0.5;
      fb.add(hull, prow);
      const mast1 = mesh(new THREE.CylinderGeometry(0.12, 0.16, 12, 6), m.wood, 0, 7, -2);
      const mast2 = mesh(new THREE.CylinderGeometry(0.1, 0.14, 9, 6), m.wood, 0, 5.6, 4.2);
      fb.add(mast1, mast2);
      const sailMat = new THREE.MeshStandardMaterial({ color: 0xf3e6cd, roughness: 0.9, side: THREE.DoubleSide });
      const sail1 = mesh(new THREE.PlaneGeometry(7.2, 9), sailMat, 0, 8.2, -2);
      sail1.rotation.y = Math.PI * 0.5;
      const sail2 = mesh(new THREE.PlaneGeometry(5.4, 6.6), sailMat, 0, 6.6, 4.2);
      sail2.rotation.y = Math.PI * 0.5;
      fb.add(sail1, sail2);
      return fb;
    }, {
      collide: false,
      align: () => {
        for (const section of fallbackHull) {
          const index = deps.colliders.indexOf(section);
          if (index >= 0) deps.colliders.splice(index, 1);
        }
        addShipHullColliders(holder, deps.colliders, DHOW_HULL);
      }
    });
  }

  // Lighthouse (GLB-first) + real light
  const lightHolder = new THREE.Group();
  lightHolder.position.set(HARBOR_ANCHOR.lighthouse.x, quayTopY - 0.04, HARBOR_ANCHOR.lighthouse.z);
  group.add(lightHolder);
  artInto(lightHolder, 'harbor_lighthouse', 12.6, () => {
    const fb = new THREE.Group();
    const body = mesh(new THREE.CylinderGeometry(2.1, 3.2, 15, 12), m.sandstone, 0, 7.5, 0);
    const band1 = mesh(new THREE.CylinderGeometry(2.35, 2.5, 1.4, 12), new THREE.MeshStandardMaterial({ color: 0x2a6f9e, roughness: 0.7 }), 0, 5.4, 0);
    const band2 = mesh(new THREE.CylinderGeometry(2.1, 2.2, 1.2, 12), new THREE.MeshStandardMaterial({ color: 0x2a6f9e, roughness: 0.7 }), 0, 9.6, 0);
    const lantern = mesh(new THREE.CylinderGeometry(1.5, 1.7, 2.2, 10), m.gold, 0, 16.1, 0);
    const cap = mesh(new THREE.ConeGeometry(1.9, 1.6, 10), m.gold, 0, 17.9, 0);
    fb.add(body, band1, band2, lantern, cap);
    fb.scale.setScalar(0.68);
    return fb;
  });
  const beam = deps.makePointLight(0xffd27a, 0, 46);
  beam.position.set(HARBOR_ANCHOR.lighthouse.x, quayTopY + 11.9, HARBOR_ANCHOR.lighthouse.z);
  group.add(beam);
  deps.registerLantern?.(beam, 26);
  pushBoxCollider(deps.colliders, HARBOR_ANCHOR.lighthouse.x, HARBOR_ANCHOR.lighthouse.z, 2.7, 2.7, quayTopY + 12.6);

  // Harbour market stalls + lanterns
  for (const [sx, sz, ry] of [[-12, 98.5, 0], [7.8, 102, Math.PI]] as Array<[number, number, number]>) {
    const holder = new THREE.Group();
    holder.position.set(sx, quayTopY, sz);
    holder.rotation.y = ry;
    group.add(holder);
    artInto(holder, 'bazaar_stall', 2.8, () => {
      const fb = new THREE.Group();
      fb.add(mesh(new THREE.BoxGeometry(3.4, 0.2, 2.4), m.wood, 0, 1.0, 0));
      for (const dx of [-1.5, 1.5]) for (const dz of [-1.0, 1.0]) fb.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.6, 6), m.wood, dx, 1.3, dz));
      const awning = mesh(new THREE.BoxGeometry(3.8, 0.12, 3.0), new THREE.MeshStandardMaterial({ color: 0xc25a3c, roughness: 0.9, side: THREE.DoubleSide }), 0, 2.75, 0);
      awning.rotation.z = 0.07;
      fb.add(awning);
      return fb;
    });
    pushBoxCollider(deps.colliders, sx, sz, 1.9, 1.4, 3.4);
  }

  const quayHouses = [
    { x: -29.1, z: 98, height: 5.2, yaw: 0 },
    { x: -23, z: 98, height: 5.3, yaw: 0 }
  ];
  for (const house of quayHouses) {
    const holder = new THREE.Group();
    holder.position.set(house.x, quayTopY, house.z);
    holder.rotation.y = house.yaw;
    group.add(holder);
    artInto(holder, 'arabian_house', house.height, () => new THREE.Group());
  }

  // Tall date palms lining the quay (tree_date_palm_tall, GLB-first)
  const harbourPalms: Array<[number, number, number]> = [
    [-29, 108.6, 6.8],
    [-12, 109, 6.0],
    [10, 110, 6.4],
    [30, 108, 6.6]
  ];
  for (const [px, pz, ph] of harbourPalms) {
    const holder = new THREE.Group();
    holder.position.set(px, quayTopY, pz);
    group.add(holder);
    artInto(holder, 'tree_date_palm_tall', ph, () => {
      const fb = new THREE.Group();
      fb.add(mesh(new THREE.CylinderGeometry(0.22, 0.42, ph * 0.72, 7), m.wood, 0, ph * 0.36, 0));
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const frond = mesh(new THREE.ConeGeometry(0.62, 3.0, 4), new THREE.MeshStandardMaterial({ color: 0x3f7d3a, roughness: 0.85, side: THREE.DoubleSide }), Math.cos(a) * 1.1, ph * 0.72, Math.sin(a) * 1.1);
        frond.rotation.z = -1.1;
        frond.rotation.y = a;
        fb.add(frond);
      }
      return fb;
    }, { collide: false });
    deps.circles.push({ x: px, z: pz, radius: 0.5, maxY: quayTopY + ph });
  }

  // Small salt-tolerant reed beds beyond the quay's stair edges.
  const harbourReeds: Array<[number, number]> = [
    [-37, 110], [38, 110]
  ];
  for (const [rx, rz] of harbourReeds) {
    const holder = new THREE.Group();
    holder.position.set(rx, groundAt(rx, rz) + 0.02, rz);
    holder.rotation.y = (rx * 7 + rz) % 3;
    group.add(holder);
    artInto(holder, 'plant_oasis_reeds', 1.6, () => {
      const fb = new THREE.Group();
      const reedMat = new THREE.MeshStandardMaterial({ color: 0x4c7c3e, roughness: 0.8, side: THREE.DoubleSide });
      for (let k = 0; k < 6; k++) {
        const blade = mesh(new THREE.ConeGeometry(0.05, 1.05 + (k % 3) * 0.22, 4), reedMat, (k - 2.5) * 0.13, 0.55, ((k * 5) % 3 - 1) * 0.1);
        blade.rotation.z = (k - 2.5) * 0.1;
        fb.add(blade);
      }
      return fb;
    }, { collide: false });
  }

  // Weathered boulder groups breaking up the quay edges (rock_desert_cluster)
  for (const [bx, bz] of [[-38, 100], [38, 99], [-43, 112], [43, 111]] as Array<[number, number]>) {
    const holder = new THREE.Group();
    holder.position.set(bx, groundAt(bx, bz), bz);
    holder.rotation.y = (bx + bz) * 0.07;
    group.add(holder);
    artInto(holder, 'rock_desert_cluster', 2.4, () => {
      const fb = new THREE.Group();
      for (const [ox, oz, r] of [[0, 0, 1.0], [1.5, 0.6, 0.7], [-1.2, 0.8, 0.6]] as Array<[number, number, number]>) {
        const rock = mesh(new THREE.DodecahedronGeometry(r, 0), m.redRock, ox, r * 0.55, oz);
        rock.scale.set(1.25, 0.8, 1.05);
        fb.add(rock);
      }
      return fb;
    });
  }

  const heightField = deps.heightField;
  heightField.registerPlatform(quay.x - quay.width / 2, quay.x + quay.width / 2,
    quay.z - quay.depth / 2, quay.z + quay.depth / 2, quayTopY);

  group.userData.update = (elapsed: number) => {
    beam.intensity = 6 + Math.sin(elapsed * 1.4) * 4;
    beam.visible = (Math.sin(elapsed * 0.8) + 1) * 0.5 > 0.2;
  };
  return group;
}

/* ====================================================================== *
 * 2. SOUTH-WEST · CRIMSON CANYON & BANDIT CAMP
 * ====================================================================== */
export function buildCrimsonCanyon(deps: RegionDeps): THREE.Group {
  const m = mats();
  const group = new THREE.Group();
  group.name = 'region_canyon';
  group.userData.regionId = 'canyon';

  // The short stair joins the low end of the canyon approach; the wall holds the slope beside it.
  const approach = { minX: -68.45, maxX: -65.95, z: 60.6, width: 4.65 };
  const lower = deps.heightField.getY(approach.minX, approach.z);
  const upper = deps.heightField.getY(approach.maxX, approach.z);
  const rise = (upper - lower + 0.025) / (0.935 - 0.26);
  if (rise > 0.05) {
    const stairRun = approach.maxX - approach.minX;
    const y = lower - rise * 0.26 + 0.025;
    void loadFittedScenePart('desert_short_stairs_v30', stairRun, rise, approach.width, Math.PI).then((art) => {
      if (!art || !group.parent) return;
      art.position.set((approach.minX + approach.maxX) / 2, y, approach.z);
      group.add(art);
      group.updateMatrixWorld(true);
      deps.heightField.registerPlatform(approach.minX, approach.maxX, approach.z - 2.1, approach.z + 2.1,
        sampleWalkableLandmarkFloor(art));
    });
  }
  const wall = new THREE.Group();
  wall.position.set(-64.8, groundAt(-65.5, 66.1) - 0.18, 66.1);
  group.add(wall);
  artInto(wall, 'canyon_retaining_wall_v30', 1.78, () => new THREE.Group());

  for (const [wx, wz, wh, ry] of CANYON_WALLS) {
    const holder = new THREE.Group();
    const dx = Math.cos(ry) * wh * 0.56;
    const dz = -Math.sin(ry) * wh * 0.56;
    const base = Math.min(groundAt(wx, wz), groundAt(wx + dx, wz + dz), groundAt(wx - dx, wz - dz)) - 0.65;
    holder.position.set(wx, base, wz);
    holder.rotation.y = ry;
    group.add(holder);
    artInto(holder, 'terrain_canyon_cliff', wh, () => {
      const fb = new THREE.Group();
      const body = mesh(new THREE.BoxGeometry(wh * 1.18, wh, wh * 0.4), m.redRock, 0, wh * 0.5, 0);
      fb.add(body);
      for (let i = 0; i < 3; i++) {
        const ledge = mesh(new THREE.BoxGeometry(wh * (0.75 + i * 0.08), 0.9, wh * 0.46), m.redRock, 0, wh * (0.1 + i * 0.22), 0);
        fb.add(ledge);
      }
      return fb;
    });
  }

  // Bandit camp: hide tents, watchtower, campfire, barricade
  const camp = new THREE.Group();
  camp.position.set(CANYON_ANCHOR.camp.x, groundAt(CANYON_ANCHOR.camp.x, CANYON_ANCHOR.camp.z) - 0.15, CANYON_ANCHOR.camp.z);
  group.add(camp);
  artInto(camp, 'canyon_bandit_camp', 6, () => {
    const fb = new THREE.Group();
    for (const [tx, tz, r] of [[-5, 2, 1.0], [3, -3, 0.8], [6, 4, 0.9]] as Array<[number, number, number]>) {
      const tent = mesh(new THREE.ConeGeometry(2.6 * r, 3.4 * r, 7), m.hide, tx, 1.7 * r, tz);
      fb.add(tent);
      fb.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.4, 5), m.wood, tx, 3.4 * r, tz));
    }
    // watchtower
    for (const [lx, lz] of [[-8, -6], [-6.6, -6], [-8, -4.6], [-6.6, -4.6]] as Array<[number, number]>) {
      fb.add(mesh(new THREE.CylinderGeometry(0.12, 0.14, 7, 6), m.wood, lx, 3.5, lz));
    }
    fb.add(mesh(new THREE.BoxGeometry(2.4, 0.2, 2.4), m.wood, -7.3, 7, -5.3));
    fb.add(mesh(new THREE.ConeGeometry(1.9, 1.2, 5), m.hide, -7.3, 7.8, -5.3));
    // fire pit
    fb.add(mesh(new THREE.CylinderGeometry(0.9, 1.0, 0.25, 10), m.redRock, -1, 0.12, -1));
    for (let i = 0; i < 5; i++) {
      const log = mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.1, 5), m.wood, -1 + Math.cos(i) * 0.3, 0.35, -1 + Math.sin(i) * 0.3);
      log.rotation.z = Math.PI * 0.5;
      log.rotation.y = i * 1.2;
      fb.add(log);
    }
    return fb;
  });
  const fireLight = deps.makePointLight(0xff8a3c, 18, 26);
  const fireX = CANYON_ANCHOR.camp.x - 1;
  const fireZ = CANYON_ANCHOR.camp.z - 1;
  fireLight.position.set(fireX, deps.heightField.getY(fireX, fireZ) + 0.9, fireZ);
  group.add(fireLight);

  // A weathered rib cage lies beside the trail instead of crossing the route into camp.
  const weatheredBone = m.bone.clone();
  weatheredBone.color.setHex(0xbea688);
  for (const [bx, bz, radius, ang] of [
    [-89.0, 84.4, 1.55, 0.42], [-88.45, 85.62, 2.08, 0.42], [-87.9, 86.84, 2.4, 0.42],
    [-87.35, 88.06, 1.94, 0.42], [-114.7, 73.6, 1.5, 1.9]
  ] as const) {
    const endAngle = Math.PI * 0.05;
    const endX = Math.cos(ang) * Math.cos(endAngle) * radius;
    const endZ = -Math.sin(ang) * Math.cos(endAngle) * radius;
    const rootY = Math.min(deps.heightField.getY(bx + endX, bz + endZ), deps.heightField.getY(bx - endX, bz - endZ));
    const thickness = 0.16;
    const ribY = rootY - Math.sin(endAngle) * radius;
    const rib = mesh(new THREE.TorusGeometry(radius, thickness, 8, 18, Math.PI * 0.9), weatheredBone,
      bx, ribY, bz, ang);
    rib.name = 'canyon-fossil-rib';
    rib.rotation.z = endAngle;
    group.add(rib);
    const crossX = Math.cos(ang);
    const crossZ = -Math.sin(ang);
    let previousSpan = Math.cos(endAngle) * radius;
    let previousY = rootY;
    for (let section = 1; section <= 12; section++) {
      const angle = endAngle + Math.PI * 0.9 * section / 12;
      const span = Math.cos(angle) * radius;
      const y = ribY + Math.sin(angle) * radius;
      const centerSpan = (span + previousSpan) / 2;
      const halfSpan = Math.abs(span - previousSpan) / 2;
      pushBoxCollider(deps.colliders, bx + centerSpan * crossX, bz + centerSpan * crossZ,
        Math.abs(crossX) * halfSpan + thickness, Math.abs(crossZ) * halfSpan + thickness,
        Math.max(y, previousY) + thickness, Math.min(y, previousY) - thickness);
      previousSpan = span;
      previousY = y;
    }
  }

  // Two isolated acacias in sheltered canyon gullies.
  for (const [tx, tz, th] of [[-128, 66, 5.6], [-124, 112, 5.2]] as const) {
    const holder = new THREE.Group();
    holder.position.set(tx, groundAt(tx, tz), tz);
    group.add(holder);
    artInto(holder, 'tree_acacia_desert', th, () => {
      const fb = new THREE.Group();
      fb.add(mesh(new THREE.CylinderGeometry(0.22, 0.4, 3.2, 6), m.wood, 0, 1.6, 0));
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0x6f7c3a, roughness: 0.9, side: THREE.DoubleSide });
      for (const [cx, cz, cr] of [[0, 0, 2.8], [1.4, 0.6, 2.0], [-1.2, -0.7, 2.1]] as Array<[number, number, number]>) {
        const pad = mesh(new THREE.CylinderGeometry(cr, cr * 0.8, 0.3, 9), canopyMat, cx, 3.4 + cr * 0.1, cz);
        fb.add(pad);
      }
      return fb;
    }, { collide: false });
    deps.circles.push({ x: tx, z: tz, radius: 0.5, maxY: groundAt(tx, tz) + th });
  }

  // Weathered boulder groups along the canyon floor (rock_desert_cluster)
  for (const [bx, bz, height] of [
    [-75.2, 55.6, 1.65], [-124, 66, 2.15], [-84, 104, 2.4], [-132, 100, 2.4], [-115.2, 89.5, 1.75]
  ] as const) {
    const holder = new THREE.Group();
    holder.position.set(bx, deps.heightField.getY(bx, bz) - 0.13, bz);
    holder.rotation.y = (bx * 3 + bz) * 0.05;
    group.add(holder);
    artInto(holder, 'rock_desert_cluster', height, () => {
      const fb = new THREE.Group();
      for (const [ox, oz, r] of [[0, 0, 1.1], [1.6, 0.5, 0.75], [-1.3, 0.7, 0.65]] as Array<[number, number, number]>) {
        const rock = mesh(new THREE.DodecahedronGeometry(r, 0), m.redRock, ox, r * 0.55, oz);
        rock.scale.set(1.3, 0.75, 1.0);
        fb.add(rock);
      }
      return fb;
    });
  }

  group.userData.update = (elapsed: number) => {
    fireLight.intensity = 14 + Math.sin(elapsed * 7.2) * 5 + Math.sin(elapsed * 3.1) * 3;
  };
  return group;
}

/* ====================================================================== *
 * 3. NORTH-WEST · SUNKEN STARLIGHT RUINS
 * ====================================================================== */
export function buildStarlightRuins(deps: RegionDeps): THREE.Group {
  const m = mats();
  const group = new THREE.Group();
  group.name = 'region_ruins';
  group.userData.regionId = 'ruins';
  const nightOnly: THREE.Object3D[] = [];

  // A single court connects the sundial at the front to the ruined temple at the back.
  const court = RUINS_COURT;
  const courtY = court.y;
  const courtFoot = Math.min(...[-1, 0, 1].flatMap((u) => [-1, 0, 1].map((v) =>
    groundAt(court.x + u * court.width / 2, court.z + v * court.depth / 2)))) - 0.18;
  group.add(mesh(new THREE.BoxGeometry(court.width, courtY - courtFoot, court.depth), m.sandstone,
    court.x, (courtY + courtFoot) / 2, court.z));
  deps.heightField.registerPlatform(court.x - court.width / 2, court.x + court.width / 2,
    court.z - court.depth / 2, court.z + court.depth / 2, courtY);

  // Temple: broken columns, lintels, leaning arch (GLB-first group)
  const temple = new THREE.Group();
  temple.position.set(RUINS_ANCHOR.temple.x, courtY - 0.05, RUINS_ANCHOR.temple.z);
  group.add(temple);
  artInto(temple, 'ruins_astro_temple', 8.0, () => {
    const fb = new THREE.Group();
    const colPositions: Array<[number, number, number]> = [
      [-11, 0, -8, ], [-4, 0, -9], [3, 0, -9], [10, 0, -8],
      [-11, 0, 6], [-4, 0, 7], [3, 0, 7], [10, 0, 6],
      [-12.5, 0, -1], [12, 0, -1]
    ] as unknown as Array<[number, number, number]>;
    colPositions.forEach(([cx, , cz], i) => {
      const h = 5 + ((i * 7) % 4) * 1.1;
      const col = mesh(new THREE.CylinderGeometry(0.85, 1.05, h, 10), m.carved, cx, h * 0.5, cz);
      col.rotation.z = i % 3 === 0 ? 0.11 : i % 4 === 1 ? -0.07 : 0;
      fb.add(col);
      fb.add(mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.3, 10), m.sandstone, cx, h, cz));
    });
    fb.add(mesh(new THREE.BoxGeometry(15, 0.7, 1.4), m.sandstone, -3.5, 9.6, -8.6));
    fb.add(mesh(new THREE.BoxGeometry(8, 0.7, 1.4), m.sandstone, 8.5, 8.9, 6.4));
    // leaning arch
    const arch = mesh(new THREE.TorusGeometry(3.6, 0.55, 8, 16, Math.PI * 1.1), m.sandstone, 2, 4.2, 12);
    arch.rotation.y = 0.4;
    arch.rotation.z = -0.22;
    fb.add(arch);
    return fb;
  });

  // Sundial pedestal (m8 day/night 机关)
  const sundial = new THREE.Group();
  sundial.name = 'ruins-sundial';
  sundial.position.set(RUINS_ANCHOR.sundial.x, courtY, RUINS_ANCHOR.sundial.z);
  group.add(sundial);
  const dialCollider = pushBoxCollider(deps.colliders, RUINS_ANCHOR.sundial.x, RUINS_ANCHOR.sundial.z, 1.9, 1.9, courtY + 2.2);
  artInto(sundial, 'sundial_pedestal', 2.2, () => {
    const fb = new THREE.Group();
    fb.add(mesh(new THREE.CylinderGeometry(1.5, 1.9, 1.5, 12), m.sandstone, 0, 0.75, 0));
    fb.add(mesh(new THREE.CylinderGeometry(1.85, 1.85, 0.16, 12), new THREE.MeshStandardMaterial({ color: 0x6f8f7a, metalness: 0.6, roughness: 0.4 }), 0, 1.56, 0));
    const gnomon = mesh(new THREE.ConeGeometry(0.18, 1.5, 4), m.gold, 0, 2.3, 0);
    gnomon.rotation.x = 0.4;
    fb.add(gnomon);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      fb.add(mesh(new THREE.BoxGeometry(0.1, 0.03, 0.28), m.gold, Math.cos(a) * 1.35, 1.66, Math.sin(a) * 1.35, a));
    }
    return fb;
  }, {
    collide: false,
    align: (art) => {
      const bounds = new THREE.Box3().setFromObject(art.userData.innerModel ?? art, true);
      Object.assign(dialCollider, {
        minX: sundial.position.x + bounds.min.x, maxX: sundial.position.x + bounds.max.x,
        minZ: sundial.position.z + bounds.min.z, maxZ: sundial.position.z + bounds.max.z,
        maxY: courtY + bounds.max.y
      });
    }
  });
  const dialGlow = deps.makePointLight(0x8fb6ff, 10, 16);
  dialGlow.position.set(RUINS_ANCHOR.sundial.x, 3.4, RUINS_ANCHOR.sundial.z);
  group.add(dialGlow);

  // Constellation floor: 12 star nodes + connecting lines, visible at night only
  const starGroup = new THREE.Group();
  starGroup.position.set(RUINS_ANCHOR.temple.x, courtY + 0.033, -82.0);
  group.add(starGroup);
  const starMat = new THREE.MeshBasicMaterial({ color: 0x8fd2ff, transparent: true, opacity: 0 });
  const starGeo = new THREE.SphereGeometry(0.14, 6, 5);
  const starPoints: THREE.Vector3[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.15;
    const r = 3.5 + (i % 3) * 0.65;
    const p = new THREE.Vector3(Math.cos(a) * r, 0.06, Math.sin(a) * r * 0.8);
    starPoints.push(p);
    const s = new THREE.Mesh(starGeo, starMat);
    s.position.copy(p);
    starGroup.add(s);
  }
  const lineGeo = new THREE.BufferGeometry();
  const linePos: number[] = [];
  for (let i = 0; i < starPoints.length; i++) {
    const a = starPoints[i];
    const b = starPoints[(i + 5) % starPoints.length];
    linePos.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
  const starLines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x6fb6ff, transparent: true, opacity: 0 }));
  starGroup.add(starLines);
  nightOnly.push(starGroup);

  // Secret hatch to the palace undercroft (opens at night after solving m8)
  const hatch = new THREE.Group();
  hatch.name = 'ruins-hatch';
  hatch.position.set(RUINS_ANCHOR.hatch.x, groundAt(RUINS_ANCHOR.hatch.x, RUINS_ANCHOR.hatch.z) + 0.08, RUINS_ANCHOR.hatch.z);
  group.add(hatch);
  hatch.add(mesh(new THREE.CylinderGeometry(2.05, 2.15, 0.45, 12), m.carved, 0, -0.19, 0));
  const hatchHinge = new THREE.Group();
  hatchHinge.position.set(0, 0.005, -1.82);
  hatchHinge.add(mesh(new THREE.CylinderGeometry(1.9, 2.0, 0.18, 12),
    new THREE.MeshStandardMaterial({ color: 0x24405e, roughness: 0.5, metalness: 0.4 }), 0, 0, 1.82));
  hatch.add(hatchHinge);
  deps.heightField.registerDisc(hatch.position.x, hatch.position.z, 1.9, hatch.position.y + 0.09, 12);
  const hatchRim = mesh(new THREE.TorusGeometry(1.75, 0.12, 6, 18), m.gold, 0, 0.12, 0);
  hatchRim.rotation.x = -Math.PI / 2;
  hatch.add(hatchRim);
  const hatchGlow = new THREE.Mesh(
    new THREE.CircleGeometry(1.7, 20),
    new THREE.MeshBasicMaterial({ color: 0x7fd0ff, transparent: true, opacity: 0, side: THREE.DoubleSide })
  );
  hatchGlow.rotation.x = -Math.PI / 2;
  hatchGlow.position.y = 0.12;
  hatch.add(hatchGlow);
  hatch.userData.glow = hatchGlow;

  // An old olive in the sheltered lee of the ruin wall.
  const olive = new THREE.Group();
  const oliveX = -127;
  const oliveZ = -96;
  const oliveFoot = Math.min(...[-1.1, 0, 1.1].flatMap((x) => [-1.1, 0, 1.1].map((z) => groundAt(oliveX + x, oliveZ + z)))) - 0.025;
  olive.position.set(oliveX, oliveFoot, oliveZ);
  group.add(olive);
  artInto(olive, 'tree_olive_courtyard', 5.2, () => {
    const fb = new THREE.Group();
    fb.add(mesh(new THREE.CylinderGeometry(0.3, 0.5, 3, 6), m.wood, 0, 1.5, 0));
    const leaf = new THREE.MeshStandardMaterial({ color: 0x7d8f5e, roughness: 0.85 });
    for (const [cx, cy, cz, cr] of [[0, 3.9, 0, 2.2], [1.2, 3.2, 0.6, 1.5], [-1.1, 3.3, -0.5, 1.6]] as const) {
      fb.add(mesh(new THREE.SphereGeometry(cr, 7, 5), leaf, cx, cy, cz));
    }
    return fb;
  }, { collide: false, align: () => { pushBoxCollider(deps.colliders, oliveX, oliveZ, 1.37, 1.35, oliveFoot + 1.42); } });
  deps.circles.push({ x: oliveX, z: oliveZ, radius: 0.55, maxY: olive.position.y + 5.2 });

  // Boulder groups framing the ruined temple (GLB-first).
  for (const [bx, bz] of [[-134, -88], [-76, -92], [-116, -108]] as Array<[number, number]>) {
    const holder = new THREE.Group();
    holder.position.set(bx, groundAt(bx, bz), bz);
    holder.rotation.y = (bx * 2 + bz) * 0.04;
    group.add(holder);
    artInto(holder, 'rock_desert_cluster', 2.2, () => {
      const fb = new THREE.Group();
      for (const [ox, oz, r] of [[0, 0, 1.0], [1.4, 0.5, 0.7]] as Array<[number, number, number]>) {
        const rock = mesh(new THREE.DodecahedronGeometry(r, 0), m.sandstone, ox, r * 0.55, oz);
        rock.scale.set(1.25, 0.8, 1.05);
        fb.add(rock);
      }
      return fb;
    });
  }

  group.userData.nightOnly = nightOnly;
  group.userData.update = (elapsed: number, dt: number, night: boolean, passageOpen: boolean) => {
    const target = night ? 1 : 0;
    const mat = starMat as THREE.MeshBasicMaterial;
    const lineMat = starLines.material as THREE.LineBasicMaterial;
    const blend = 1 - Math.exp(-dt * 4);
    mat.opacity += (target * 0.95 - mat.opacity) * blend;
    lineMat.opacity += (target * 0.55 - lineMat.opacity) * blend;
    dialGlow.intensity = night ? 16 + Math.sin(elapsed * 1.6) * 5 : 4;
    const glowMat = (hatchGlow.material as THREE.MeshBasicMaterial);
    glowMat.opacity += ((passageOpen ? 0.6 : 0) - glowMat.opacity) * blend;
    hatchHinge.rotation.x += ((passageOpen ? -1.22 : 0) - hatchHinge.rotation.x) * blend;
  };
  return group;
}

/* ====================================================================== *
 * 4. HIGH SKY · CLOUD ISLANDS & SKY GARDEN
 * ====================================================================== */
export function buildSkyIslands(deps: RegionDeps): THREE.Group {
  const m = mats();
  const group = new THREE.Group();
  group.name = 'region_sky';
  group.userData.regionId = 'sky';
  const fallbackHeight = 16;
  const deckRay = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));

  for (const isle of SKY_ISLES) {
    const holder = new THREE.Group();
    holder.position.set(isle.x, isle.y - fallbackHeight, isle.z);
    group.add(holder);
    artInto(holder, 'terrain_cloud_island_clean', fallbackHeight, () => {
      const backing = new THREE.Group();
      backing.add(mesh(new THREE.CylinderGeometry(isle.radius, isle.radius * 0.86, 1.2, 20),
        m.sandstone, 0, fallbackHeight - 0.6, 0));
      const rock = mesh(new THREE.ConeGeometry(isle.radius * 0.86, fallbackHeight - 1.2, 12),
        m.redRock, 0, (fallbackHeight - 1.2) * 0.5, 0);
      rock.rotation.x = Math.PI;
      backing.add(rock);
      const ring = mesh(new THREE.TorusGeometry(isle.radius * 0.58, 0.075, 5, 28),
        m.gold, 0, fallbackHeight + 0.03, 0);
      ring.rotation.x = Math.PI / 2;
      backing.add(ring);
      return backing;
    }, {
      collide: false,
      align: (art) => {
        const inner = art.userData.innerModel as THREE.Object3D;
        const bounds = new THREE.Box3().setFromObject(inner);
        const size = bounds.getSize(new THREE.Vector3());
        const scale = (isle.radius * 2) / Math.max(size.x, size.z);
        art.scale.setScalar(scale);
        art.updateMatrixWorld(true);
        deckRay.ray.origin.set(0, bounds.max.y * scale + 1, 0);
        const deck = deckRay.intersectObject(inner, true)[0]?.point.y ?? fallbackHeight * scale * 0.78;
        art.position.y = fallbackHeight - deck;
        const sample = sampleWalkableLandmarkFloor(art);
        const floorAt = (x: number, z: number) => holder.position.y + sample(x - isle.x, z - isle.z);
        deps.registerIslandFloor(isle.id, (x, z) => {
          const y = floorAt(x, z);
          return y >= isle.y - 0.4 && y <= isle.y + 0.32 ? y : isle.y;
        });

        // The authored parapet sits close to 85% of the radius on all three islands.
        const rim = isle.radius * 0.85;
        for (let i = 0; i < 40; i++) {
          const angle = i * Math.PI * 2 / 40;
          const x = isle.x + Math.cos(angle) * rim;
          const z = isle.z + Math.sin(angle) * rim;
          const top = floorAt(x, z);
          if (top < isle.y + 0.55) continue;
          deps.circles.push({ x, z, radius: 0.34, minY: isle.y - 0.42, maxY: Math.min(top, isle.y + 2.6) });
        }
      }
    });
  }

  return group;
}

/* ====================================================================== *
 * District-specific props
 * ====================================================================== */
export function buildPremiumDecor(zone: Exclude<ExpansionRegionId, 'sky'>): THREE.Group {
  const m = mats();
  const group = new THREE.Group();
  group.name = `decor_${zone}`;

  const place = (name: string, height: number, x: number, z: number, ry: number,
    fallback: () => THREE.Group, y = groundAt(x, z)) => {
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    holder.rotation.y = ry;
    group.add(holder);
    artInto(holder, name, height, fallback);
  };
  const simpleBox = (w: number, h: number, d: number, mat: THREE.Material) => () => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(w, h, d), mat, 0, h / 2, 0));
    return g;
  };

  if (zone === 'harbor') {
    /* ---- harbour: street lanterns and a carpet bazaar stall ---- */
    const quayY = HARBOR_ANCHOR.quay.y;
    for (const [lx, lz] of [[-18.4, 97.7], [24.8, 96.4], [32.4, 105], [-23, 112.5]] as Array<[number, number]>) {
      place('street_lantern', 2.6, lx, lz, 0, () => {
        const g = new THREE.Group();
        g.add(mesh(new THREE.CylinderGeometry(0.09, 0.12, 2.4, 6), m.wood, 0, 1.2, 0));
        g.add(mesh(new THREE.SphereGeometry(0.26, 8, 6), m.gold, 0, 2.5, 0));
        return g;
      }, quayY);
    }
    place('bazaar_stall_carpet', 3.1, -14.6, 105.6, 0, () => {
      const g = new THREE.Group();
      g.add(mesh(new THREE.BoxGeometry(3.6, 0.18, 2.6), m.wood, 0, 1.0, 0));
      for (const dx of [-1.6, 1.6]) for (const dz of [-1.1, 1.1]) g.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.6, 6), m.wood, dx, 1.3, dz));
      g.add(mesh(new THREE.BoxGeometry(4.0, 0.12, 3.0), new THREE.MeshStandardMaterial({ color: 0x9b4a2c, roughness: 0.9, side: THREE.DoubleSide }), 0, 2.75, 0));
      return g;
    }, quayY);

  } else if (zone === 'canyon') {
    /* ---- canyon: second barricade near the ambush ---- */
    place('bandit_barricade_b', 2.1, -98, 96, 0, simpleBox(4.6, 2.1, 1.6, m.wood));

  } else {
    /* ---- ruins: an exposed magic pillar at the mound edge ---- */
    place('magic_barrier_pillar_b', 4.0, -122, -96, 0.4, simpleBox(1.2, 3.6, 1.2, m.sandstone));
  }

  return group;
}

/* ====================================================================== *
 * Region registry
 * ====================================================================== */
export type ExpansionRegionId = 'harbor' | 'canyon' | 'ruins' | 'sky';

export const EXPANSION_REGIONS: Record<ExpansionRegionId, { centerX: number; centerZ: number; activateRadius: number; build: (deps: RegionDeps) => THREE.Group }> = {
  harbor: { centerX: 0, centerZ: 104, activateRadius: 90, build: buildCrescentHarbor },
  canyon: { centerX: -100, centerZ: 82, activateRadius: 90, build: buildCrimsonCanyon },
  ruins: { centerX: -105, centerZ: -82, activateRadius: 90, build: buildStarlightRuins },
  sky: { centerX: -20, centerZ: 34, activateRadius: 110, build: buildSkyIslands }
};

export function buildExpansionRegion(id: ExpansionRegionId, deps: RegionDeps): THREE.Group {
  return EXPANSION_REGIONS[id].build(deps);
}

export { mats as regionMaterials };
