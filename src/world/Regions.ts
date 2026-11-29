import * as THREE from 'three';
import type { CircleCollider, ColliderBox } from '../core/physics';
import { loadEnvModel } from '../core/modelLoader';
import { createCarvedStonePBR, createCarvedWoodPBR, createCobblestonePBR, createSandstoneWallPBR } from '../core/textures';
import type { WindSwayTarget } from './SkyAndAtmosphere';
import type { GroundHeightField } from './GroundHeightField';
import {
  CANYON_ANCHOR,
  HARBOR_ANCHOR,
  RUINS_ANCHOR,
  SKY_ISLES,
  SKY_SHRINE,
  WORLD_BOUND,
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
  const stone = createSandstoneWallPBR(3, 2);
  const carved = createCarvedStonePBR(3, 2);
  const wood = createCarvedWoodPBR(2, 2);
  const cobble = createCobblestonePBR(3, 3);
  cachedMats = {
    sandstone: new THREE.MeshStandardMaterial({ map: stone.map, bumpMap: stone.bumpMap, bumpScale: 0.06, roughness: 0.9 }),
    redRock: new THREE.MeshStandardMaterial({ color: 0xa54f2e, roughness: 0.95 }),
    wood: new THREE.MeshStandardMaterial({ map: wood.map, roughness: 0.78 }),
    marble: new THREE.MeshStandardMaterial({ map: cobble.map, color: 0xe8e4de, roughness: 0.5, metalness: 0.05 }),
    sand: new THREE.MeshStandardMaterial({ color: 0xe6c894, roughness: 0.95 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xe9bd62, metalness: 0.8, roughness: 0.28 }),
    hide: new THREE.MeshStandardMaterial({ color: 0x7d6448, roughness: 0.9, side: THREE.DoubleSide }),
    bone: new THREE.MeshStandardMaterial({ color: 0xe6dcc0, roughness: 0.85 }),
    carved: new THREE.MeshStandardMaterial({ map: carved.map, bumpMap: carved.bumpMap, bumpScale: 0.05, roughness: 0.82 })
  };
  return cachedMats;
}

/** Adds a fallback now, then hot-swaps in the real GLB when it exists. */
function artInto(
  holder: THREE.Group,
  name: string,
  targetHeight: number,
  fallback: () => THREE.Group,
  rotY = 0
): void {
  holder.add(fallback());
  void loadEnvModel(name, targetHeight, () => new THREE.Group(), rotY).then((art) => {
    if (!art.userData.isCustomGlb) return;
    for (const child of [...holder.children]) {
      child.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.isMesh && m.geometry) m.geometry.dispose();
      });
      holder.remove(child);
    }
    holder.add(art);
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

function pushBoxCollider(colliders: ColliderBox[], x: number, z: number, halfX: number, halfZ: number, maxY: number, minY?: number): void {
  colliders.push({ minX: x - halfX, maxX: x + halfX, minZ: z - halfZ, maxZ: z + halfZ, maxY, minY });
}

/* ====================================================================== *
 * 1. SOUTH · CRESCENT HARBOUR & SILK ROAD PIER
 * ====================================================================== */
export function buildCrescentHarbor(deps: RegionDeps): THREE.Group {
  const m = mats();
  const group = new THREE.Group();
  group.name = 'region_harbor';
  group.userData.regionId = 'harbor';

  // Sea (animated water system, reuses the oasis shader)
  const sea = deps.makeWater(60);
  sea.position.set(0, -0.32, 158);
  group.add(sea);

  // Quay platform + shallow beach steps
  group.add(mesh(new THREE.BoxGeometry(68, 0.7, 20), m.marble, 0, 0.25, 104));
  for (let i = 0; i < 4; i++) {
    group.add(mesh(new THREE.BoxGeometry(68, 0.22, 1.6), m.sandstone, 0, 0.02 - i * 0.06, 114 + i * 1.6));
  }
  // Mooring blocks
  for (let i = -3; i <= 3; i++) {
    group.add(mesh(new THREE.CylinderGeometry(0.42, 0.52, 1.1, 8), m.sandstone, i * 9, 0.85, 112.5));
    pushBoxCollider(deps.colliders, i * 9, 112.5, 0.6, 0.6, 1.5);
  }

  // Wooden pier (GLB-first)
  const pierHolder = new THREE.Group();
  pierHolder.position.set(HARBOR_ANCHOR.pier.x, 0.1, HARBOR_ANCHOR.pier.z);
  group.add(pierHolder);
  artInto(pierHolder, 'harbor_wooden_pier', 2.2, () => {
    const fb = new THREE.Group();
    for (let i = 0; i < 18; i++) {
      fb.add(mesh(new THREE.BoxGeometry(4.6, 0.16, 1.95), m.wood, 0, 0.62, -18 + i * 2.0));
    }
    for (const side of [-2.1, 2.1]) {
      for (let i = 0; i < 9; i++) {
        fb.add(mesh(new THREE.CylinderGeometry(0.16, 0.2, 2.0, 6), m.wood, side, -0.3, -17 + i * 4.4));
      }
    }
    return fb;
  });

  // Two dhow trade ships
  for (const [idx, anchor] of [HARBOR_ANCHOR.shipA, HARBOR_ANCHOR.shipB].entries()) {
    const holder = new THREE.Group();
    holder.position.set(anchor.x, -0.2, anchor.z);
    holder.rotation.y = idx === 0 ? -0.35 : 0.5;
    group.add(holder);
    artInto(holder, 'harbor_dhow_ship', 16, () => {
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
    });
    deps.circles.push({ x: anchor.x, z: anchor.z, radius: 4.5, maxY: 3.2 });
  }

  // Lighthouse (GLB-first) + real light
  const lightHolder = new THREE.Group();
  lightHolder.position.set(HARBOR_ANCHOR.lighthouse.x, 0.1, HARBOR_ANCHOR.lighthouse.z);
  group.add(lightHolder);
  artInto(lightHolder, 'harbor_lighthouse', 18, () => {
    const fb = new THREE.Group();
    const body = mesh(new THREE.CylinderGeometry(2.1, 3.2, 15, 12), m.sandstone, 0, 7.5, 0);
    const band1 = mesh(new THREE.CylinderGeometry(2.35, 2.5, 1.4, 12), new THREE.MeshStandardMaterial({ color: 0x2a6f9e, roughness: 0.7 }), 0, 5.4, 0);
    const band2 = mesh(new THREE.CylinderGeometry(2.1, 2.2, 1.2, 12), new THREE.MeshStandardMaterial({ color: 0x2a6f9e, roughness: 0.7 }), 0, 9.6, 0);
    const lantern = mesh(new THREE.CylinderGeometry(1.5, 1.7, 2.2, 10), m.gold, 0, 16.1, 0);
    const cap = mesh(new THREE.ConeGeometry(1.9, 1.6, 10), m.gold, 0, 17.9, 0);
    fb.add(body, band1, band2, lantern, cap);
    return fb;
  });
  const beam = new THREE.PointLight(0xffd27a, 0, 46);
  beam.position.set(HARBOR_ANCHOR.lighthouse.x, 17, HARBOR_ANCHOR.lighthouse.z);
  group.add(beam);
  deps.registerLantern?.(beam, 26);
  pushBoxCollider(deps.colliders, HARBOR_ANCHOR.lighthouse.x, HARBOR_ANCHOR.lighthouse.z, 3.0, 3.0, 18);

  // Cargo crates / barrels along the quay
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x8a5a30, roughness: 0.85 });
  const crateSpots: Array<[number, number, number]> = [
    [22, 102, 0.3],
    [25, 100, -0.4],
    [-22, 103, 0.9],
    [-26, 101, 0.2],
    [14, 116, 0.6],
    [-16, 116, -0.3]
  ];
  for (const [cx, cz, ry] of crateSpots) {
    const size = 1.1 + ((cx * 13 + cz * 7) % 5) * 0.12;
    const c = mesh(new THREE.BoxGeometry(size, size, size), crateMat, cx, groundAt(cx, cz) + size * 0.5, cz, ry);
    group.add(c);
    pushBoxCollider(deps.colliders, cx, cz, size * 0.6, size * 0.6, groundAt(cx, cz) + size);
  }

  // Harbour market stalls + lanterns
  for (const [sx, sz, ry] of [[-14, 100, 0.5], [16, 99, -0.6]] as Array<[number, number, number]>) {
    const holder = new THREE.Group();
    holder.position.set(sx, groundAt(sx, sz), sz);
    holder.rotation.y = ry;
    group.add(holder);
    artInto(holder, 'bazaar_stall_spice', 3.4, () => {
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

  // Tall date palms lining the quay (tree_date_palm_tall, GLB-first)
  const harbourPalms: Array<[number, number, number]> = [
    [-30, 108, 9.2],
    [-14, 110, 8.4],
    [16, 109, 8.8],
    [31, 106, 8.0],
    [4, 118, 7.6]
  ];
  for (const [px, pz, ph] of harbourPalms) {
    const holder = new THREE.Group();
    holder.position.set(px, groundAt(px, pz), pz);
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
    });
    deps.circles.push({ x: px, z: pz, radius: 0.5, maxY: groundAt(px, pz) + ph });
  }

  // Cattail reeds at the water's edge (plant_oasis_reeds, GLB-first)
  const harbourReeds: Array<[number, number]> = [
    [-20, 114], [-6, 115], [12, 114], [26, 113], [-34, 112]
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
    });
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
  heightField.registerPlatform(-34, 34, 94, 115, 0.6);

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

  // Canyon floor
  const floor = mesh(new THREE.CylinderGeometry(46, 48, 0.5, 28), m.redRock, CANYON_ANCHOR.floor.x, -3.4, CANYON_ANCHOR.floor.z);
  floor.receiveShadow = true;
  floor.castShadow = false;
  group.add(floor);

  // Cliff walls: 9 modular sections wrapping the canyon
  const wallSpots: Array<[number, number, number, number, number]> = [
    [-62, 44, 26, 20, 0.1],
    [-84, 40, 24, 22, 0.35],
    [-110, 40, 26, 19, -0.2],
    [-136, 46, 25, 24, 0.5],
    [-142, 76, 22, 26, 1.2],
    [-140, 108, 26, 21, 2.0],
    [-112, 124, 26, 23, 2.6],
    [-82, 124, 24, 20, 2.1],
    [-58, 104, 22, 22, 1.4]
  ];
  for (const [wx, wz, ww, wh, ry] of wallSpots) {
    const holder = new THREE.Group();
    holder.position.set(wx, groundAt(wx, wz) + wh * 0.5 - 1, wz);
    holder.rotation.y = ry;
    group.add(holder);
    artInto(holder, 'terrain_canyon_cliff', wh, () => {
      const fb = new THREE.Group();
      const body = mesh(new THREE.BoxGeometry(ww, wh, 8), m.redRock, 0, 0, 0);
      fb.add(body);
      for (let i = 0; i < 3; i++) {
        const ledge = mesh(new THREE.BoxGeometry(ww * (0.4 + i * 0.18), 1.2, 9.2), m.redRock, (i % 2 ? -1 : 1) * 2, wh * (0.1 + i * 0.22), 0.4);
        fb.add(ledge);
      }
      return fb;
    });
    pushBoxCollider(deps.colliders, wx, wz, ww * 0.45, 4.4, groundAt(wx, wz) + wh, groundAt(wx, wz) - 1);
  }

  // Bandit camp: hide tents, watchtower, campfire, barricade
  const camp = new THREE.Group();
  camp.position.set(CANYON_ANCHOR.camp.x, -3.4, CANYON_ANCHOR.camp.z);
  group.add(camp);
  artInto(camp, 'canyon_bandit_camp', 8, () => {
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
  const fireLight = new THREE.PointLight(0xff8a3c, 18, 26);
  fireLight.position.set(CANYON_ANCHOR.camp.x - 1, -2.2, CANYON_ANCHOR.camp.z - 1);
  group.add(fireLight);
  pushBoxCollider(deps.colliders, CANYON_ANCHOR.camp.x - 8, CANYON_ANCHOR.camp.z - 6, 1.4, 1.4, 4);

  // Giant bones scattered on the canyon floor
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2 + 0.4;
    const bx = CANYON_ANCHOR.floor.x + Math.cos(ang) * (12 + (i % 3) * 5);
    const bz = CANYON_ANCHOR.floor.z + Math.sin(ang) * (10 + (i % 4) * 4);
    const rib = mesh(new THREE.TorusGeometry(1.5 + (i % 3) * 0.5, 0.16, 6, 10, Math.PI * 0.9), m.bone, bx, -2.4, bz, ang);
    rib.rotation.z = -0.4;
    group.add(rib);
  }

  // Acacia trees on the canyon rim
  for (const [tx, tz, th] of [[-70, 60, 6], [-128, 66, 5.6], [-86, 112, 6.4], [-124, 112, 5.2]] as Array<[number, number, number]>) {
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
    });
    deps.circles.push({ x: tx, z: tz, radius: 0.5, maxY: groundAt(tx, tz) + th });
  }

  // Weathered boulder groups along the canyon floor (rock_desert_cluster)
  for (const [bx, bz] of [[-72, 58], [-124, 66], [-84, 104], [-132, 100], [-104, 88]] as Array<[number, number]>) {
    const holder = new THREE.Group();
    holder.position.set(bx, groundAt(bx, bz), bz);
    holder.rotation.y = (bx * 3 + bz) * 0.05;
    group.add(holder);
    artInto(holder, 'rock_desert_cluster', 2.4, () => {
      const fb = new THREE.Group();
      for (const [ox, oz, r] of [[0, 0, 1.1], [1.6, 0.5, 0.75], [-1.3, 0.7, 0.65]] as Array<[number, number, number]>) {
        const rock = mesh(new THREE.DodecahedronGeometry(r, 0), m.redRock, ox, r * 0.55, oz);
        rock.scale.set(1.3, 0.75, 1.0);
        fb.add(rock);
      }
      return fb;
    });
  }

  deps.heightField.registerPlatform(-146, -54, 36, 128, -3.0);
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

  // Sand mound + temple platform
  group.add(mesh(new THREE.CylinderGeometry(30, 34, 1.6, 30), m.sand, RUINS_ANCHOR.temple.x, 0.6, RUINS_ANCHOR.temple.z));
  group.add(mesh(new THREE.BoxGeometry(28, 0.6, 22), m.sandstone, RUINS_ANCHOR.temple.x, 1.5, RUINS_ANCHOR.temple.z));

  // Temple: broken columns, lintels, leaning arch (GLB-first group)
  const temple = new THREE.Group();
  temple.position.set(RUINS_ANCHOR.temple.x, 1.2, RUINS_ANCHOR.temple.z);
  group.add(temple);
  artInto(temple, 'ruins_astro_temple', 12, () => {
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
  sundial.position.set(RUINS_ANCHOR.sundial.x, groundAt(RUINS_ANCHOR.sundial.x, RUINS_ANCHOR.sundial.z) + 0.05, RUINS_ANCHOR.sundial.z);
  group.add(sundial);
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
  });
  const dialGlow = new THREE.PointLight(0x8fb6ff, 10, 16);
  dialGlow.position.set(RUINS_ANCHOR.sundial.x, 3.4, RUINS_ANCHOR.sundial.z);
  group.add(dialGlow);
  pushBoxCollider(deps.colliders, RUINS_ANCHOR.sundial.x, RUINS_ANCHOR.sundial.z, 1.9, 1.9, 3.6);

  // Constellation floor: 12 star nodes + connecting lines, visible at night only
  const starGroup = new THREE.Group();
  starGroup.position.set(RUINS_ANCHOR.temple.x, 1.85, RUINS_ANCHOR.temple.z);
  group.add(starGroup);
  const starMat = new THREE.MeshBasicMaterial({ color: 0x8fd2ff, transparent: true, opacity: 0 });
  const starGeo = new THREE.SphereGeometry(0.14, 6, 5);
  const starPoints: THREE.Vector3[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.15;
    const r = 9.5 + (i % 3) * 1.4;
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
  hatch.position.set(RUINS_ANCHOR.hatch.x, groundAt(RUINS_ANCHOR.hatch.x, RUINS_ANCHOR.hatch.z) + 0.08, RUINS_ANCHOR.hatch.z);
  group.add(hatch);
  hatch.add(mesh(new THREE.CylinderGeometry(1.9, 2.0, 0.18, 12), new THREE.MeshStandardMaterial({ color: 0x24405e, roughness: 0.5, metalness: 0.4 }), 0, 0, 0));
  hatch.add(mesh(new THREE.TorusGeometry(1.75, 0.12, 6, 18), m.gold, 0, 0.12, 0));
  const hatchGlow = new THREE.Mesh(
    new THREE.CircleGeometry(1.7, 20),
    new THREE.MeshBasicMaterial({ color: 0x7fd0ff, transparent: true, opacity: 0, side: THREE.DoubleSide })
  );
  hatchGlow.rotation.x = -Math.PI / 2;
  hatchGlow.position.y = 0.12;
  hatch.add(hatchGlow);
  hatch.userData.glow = hatchGlow;

  // Courtyard olive trees
  for (const [tx, tz] of [[-124, -96], [-86, -98], [-128, -70], [-84, -68]] as Array<[number, number]>) {
    const holder = new THREE.Group();
    holder.position.set(tx, groundAt(tx, tz), tz);
    group.add(holder);
    artInto(holder, 'tree_olive_courtyard', 6.2, () => {
      const fb = new THREE.Group();
      fb.add(mesh(new THREE.CylinderGeometry(0.3, 0.5, 3, 6), m.wood, 0, 1.5, 0));
      const leaf = new THREE.MeshStandardMaterial({ color: 0x7d8f5e, roughness: 0.85 });
      for (const [cx, cy, cz, cr] of [[0, 3.9, 0, 2.2], [1.2, 3.2, 0.6, 1.5], [-1.1, 3.3, -0.5, 1.6]] as Array<[number, number, number, number]>) {
        fb.add(mesh(new THREE.SphereGeometry(cr, 7, 5), leaf, cx, cy, cz));
      }
      return fb;
    });
  }

  // Date palms and boulder groups framing the ruined temple (GLB-first)
  for (const [px, pz, ph] of [[-88, -70, 8.6], [-122, -100, 9.0], [-78, -104, 8.2], [-130, -62, 8.8]] as Array<[number, number, number]>) {
    const holder = new THREE.Group();
    holder.position.set(px, groundAt(px, pz), pz);
    group.add(holder);
    artInto(holder, 'tree_date_palm_tall', ph, () => {
      const fb = new THREE.Group();
      fb.add(mesh(new THREE.CylinderGeometry(0.22, 0.4, ph * 0.72, 7), m.wood, 0, ph * 0.36, 0));
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const frond = mesh(new THREE.ConeGeometry(0.6, 2.9, 4), new THREE.MeshStandardMaterial({ color: 0x3f7d3a, roughness: 0.85, side: THREE.DoubleSide }), Math.cos(a) * 1.05, ph * 0.72, Math.sin(a) * 1.05);
        frond.rotation.z = -1.1;
        frond.rotation.y = a;
        fb.add(frond);
      }
      return fb;
    });
  }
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

  deps.heightField.registerPlatform(-136, -74, -112, -54, 1.3);
  group.userData.nightOnly = nightOnly;
  group.userData.update = (elapsed: number, night: boolean) => {
    const target = night ? 1 : 0;
    const mat = starMat as THREE.MeshBasicMaterial;
    const lineMat = starLines.material as THREE.LineBasicMaterial;
    mat.opacity += (target * 0.95 - mat.opacity) * 0.06;
    lineMat.opacity += (target * 0.55 - lineMat.opacity) * 0.06;
    dialGlow.intensity = night ? 16 + Math.sin(elapsed * 1.6) * 5 : 4;
    const glowMat = (hatchGlow.material as THREE.MeshBasicMaterial);
    glowMat.opacity += (target * 0.5 - glowMat.opacity) * 0.05;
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
  const ISLE_HEIGHT = 14;
  const animated: Array<(elapsed: number) => void> = [];

  for (const isle of SKY_ISLES) {
    const holder = new THREE.Group();
    // GLB is bottom-anchored and normalized to ISLE_HEIGHT; place its top at isle.y.
    holder.position.set(isle.x, isle.y - ISLE_HEIGHT, isle.z);
    group.add(holder);
    artInto(holder, 'terrain_cloud_island', ISLE_HEIGHT, () => {
      const fb = new THREE.Group();
      const top = mesh(new THREE.CylinderGeometry(isle.radius, isle.radius * 0.86, 1.2, 16), m.sandstone, 0, ISLE_HEIGHT - 0.6, 0);
      fb.add(top);
      const rock = mesh(new THREE.ConeGeometry(isle.radius * 0.82, ISLE_HEIGHT - 2, 12), m.redRock, 0, (ISLE_HEIGHT - 1.2) * 0.5 - 0.6, 0);
      rock.rotation.x = Math.PI;
      fb.add(rock);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const spike = mesh(new THREE.ConeGeometry(1.1, 3 + (i % 3), 5), m.redRock, Math.cos(a) * isle.radius * 0.55, 2.2, Math.sin(a) * isle.radius * 0.55);
        spike.rotation.x = Math.PI;
        fb.add(spike);
      }
      // star carving ring on top
      const topRing = mesh(new THREE.TorusGeometry(isle.radius * 0.66, 0.09, 5, 28), m.gold, 0, ISLE_HEIGHT - 0.02, 0);
      topRing.rotation.x = Math.PI / 2;
      fb.add(topRing);
      return fb;
    });
    deps.heightField.registerPlatform(isle.x - isle.radius * 0.92, isle.x + isle.radius * 0.92, isle.z - isle.radius * 0.92, isle.z + isle.radius * 0.92, isle.y);

    // Sky garden pavilion on the shrine island, wind chimes on the others
    const pavilion = new THREE.Group();
    pavilion.position.set(isle.x, isle.y, isle.z);
    group.add(pavilion);
    if (isle.id === SKY_SHRINE.id) {
      artInto(pavilion, 'cloud_garden_pavilion', 9, () => {
        const fb = new THREE.Group();
        fb.add(mesh(new THREE.CylinderGeometry(4.6, 4.8, 0.4, 12), m.marble, 0, 0.2, 0));
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          fb.add(mesh(new THREE.CylinderGeometry(0.24, 0.28, 5.4, 8), m.marble, Math.cos(a) * 3.9, 3.1, Math.sin(a) * 3.9));
        }
        fb.add(mesh(new THREE.ConeGeometry(5.2, 2.6, 10), m.marble, 0, 7.0, 0));
        fb.add(mesh(new THREE.SphereGeometry(0.5, 8, 6), m.gold, 0, 8.6, 0));
        return fb;
      });
    } else {
      artInto(pavilion, 'golden_wind_chime', 1.6, () => {
        const fb = new THREE.Group();
        for (let i = 0; i < 3; i++) {
          const chime = new THREE.Group();
          chime.position.set((i - 1) * 1.4, 3.2, 0);
          chime.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 5), m.gold, 0, 1.3, 0));
          chime.add(mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.08, 8), m.gold, 0, 0.1, 0));
          fb.add(chime);
        }
        return fb;
      });
    }
    pushBoxCollider(deps.colliders, isle.x, isle.z, 4.2, 4.2, isle.y + 8, isle.y);

    // Railing stones around the rim
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      group.add(mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.8, 5), m.sandstone, isle.x + Math.cos(a) * isle.radius * 0.9, isle.y + 0.4, isle.z + Math.sin(a) * isle.radius * 0.9));
    }

    // Waterfall spilling off the edge, gently scrolling
    if (isle.id !== SKY_SHRINE.id) {
      const fallMat = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.35, side: THREE.DoubleSide });
      const fall = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 12), fallMat);
      fall.position.set(isle.x + isle.radius * 0.7, isle.y - 6, isle.z + isle.radius * 0.45);
      group.add(fall);
      animated.push((elapsed) => {
        fallMat.opacity = 0.28 + Math.sin(elapsed * 1.7) * 0.08;
      });
    }
  }

  // Night wind updraft columns (visual): from ground to island height
  for (const [ux, uz] of [[-24, 44], [8, 62]] as Array<[number, number]>) {
    const column = new THREE.Group();
    column.position.set(ux, 1, uz);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x7fe6ff, transparent: true, opacity: 0.18 });
    for (let i = 0; i < 8; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(2.2 + i * 0.22, 0.05, 6, 20), ringMat);
      r.rotation.x = Math.PI / 2;
      r.position.y = i * 3.4;
      column.add(r);
    }
    group.add(column);
    animated.push((elapsed) => {
      ringMat.opacity = 0.12 + Math.sin(elapsed * 1.2) * 0.06;
    });
  }

  group.userData.update = (elapsed: number) => {
    for (const fn of animated) fn(elapsed);
    void WORLD_BOUND;
  };
  return group;
}

/* ====================================================================== *
 * Region registry
 * ====================================================================== */
export type ExpansionRegionId = 'harbor' | 'canyon' | 'ruins' | 'sky';

export const EXPANSION_REGIONS: Record<ExpansionRegionId, { centerX: number; centerZ: number; activateRadius: number; build: (deps: RegionDeps) => THREE.Group }> = {
  harbor: { centerX: 0, centerZ: 104, activateRadius: 170, build: buildCrescentHarbor },
  canyon: { centerX: -100, centerZ: 82, activateRadius: 170, build: buildCrimsonCanyon },
  ruins: { centerX: -105, centerZ: -82, activateRadius: 170, build: buildStarlightRuins },
  sky: { centerX: -20, centerZ: 34, activateRadius: 150, build: buildSkyIslands }
};

export function buildExpansionRegion(id: ExpansionRegionId, deps: RegionDeps): THREE.Group {
  return EXPANSION_REGIONS[id].build(deps);
}

export { mats as regionMaterials };
