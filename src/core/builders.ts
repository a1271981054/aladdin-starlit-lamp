import * as THREE from 'three';
import { animateCharacter } from './animator';
import type { PBRTextureSet } from './textures';

export interface CharacterLimbs {
  head?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  leftLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
  royalCape?: THREE.Object3D;
}

function mat(color: number, roughness = 0.72, metalness = 0.05, emissive = 0x000000, emissiveIntensity = 0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity
  });
}

export function createAladdinMesh(royalVariant = false): THREE.Group {
  const group = new THREE.Group();
  const skinMat = mat(0xd19366, 0.68);
  const hairMat = mat(0x452b1d, 0.78);
  const headbandMat = mat(0xefe7d6, 0.85);
  const tunicMat = mat(0xf2eadc, 0.82);
  const vestMat = mat(0xc76335, 0.75);
  const sashMat = mat(0x245363, 0.8);
  const pantsMat = mat(0xe3d6be, 0.84);
  const bootMat = mat(0x6d452c, 0.7);
  const goldMat = mat(0xe8b954, 0.35, 0.75);

  // Legs
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.14, 0.74, 0);
  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.14, 0.74, 0);

  for (const leg of [leftLeg, rightLeg]) {
    const harem = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 12), pantsMat);
    harem.scale.set(0.95, 1.85, 0.98);
    harem.position.y = -0.24;
    harem.castShadow = true;
    leg.add(harem);

    const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.24, 12), bootMat);
    boot.position.y = -0.58;
    boot.castShadow = true;
    leg.add(boot);

    const toe = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.16, 10), bootMat);
    toe.rotation.x = Math.PI * 0.42;
    toe.position.set(0, -0.66, 0.1);
    leg.add(toe);
  }
  group.add(leftLeg, rightLeg);

  // Torso & Vest
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.21, 0.5, 14), tunicMat);
  torso.position.y = 0.98;
  torso.castShadow = true;
  group.add(torso);

  const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.22, 0.36, 14, 1, false, 0.3, Math.PI * 1.82), vestMat);
  vest.rotation.y = Math.PI * 0.09;
  vest.position.y = 1.03;
  vest.castShadow = true;
  group.add(vest);

  // Waist sash & pouch
  const sash = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.055, 10, 20), sashMat);
  sash.rotation.x = Math.PI / 2;
  sash.position.y = 0.79;
  group.add(sash);

  const pouch = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), bootMat);
  pouch.scale.set(0.85, 1.15, 0.65);
  pouch.position.set(0.23, 0.72, 0.04);
  group.add(pouch);

  // Optional Royal Cape (unlocked by wish 1)
  const royalCape = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.46, 0.92, 16, 1, true, Math.PI * 0.65, Math.PI * 0.7),
    new THREE.MeshStandardMaterial({
      color: 0x263b6a,
      emissive: 0x101c42,
      emissiveIntensity: 0.3,
      roughness: 0.55,
      side: THREE.DoubleSide
    })
  );
  royalCape.position.set(0, 0.82, -0.04);
  const capeTrim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.025, 8, 20), goldMat);
  capeTrim.rotation.x = Math.PI / 2;
  capeTrim.position.y = 0.41;
  royalCape.add(capeTrim);
  royalCape.visible = royalVariant;
  group.add(royalCape);

  // Arms
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.25, 1.18, 0);
  const rightArm = new THREE.Group();
  rightArm.position.set(0.25, 1.18, 0);

  for (const [idx, arm] of [leftArm, rightArm].entries()) {
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.24, 12), tunicMat);
    sleeve.position.y = -0.12;
    sleeve.castShadow = true;
    arm.add(sleeve);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.045, 0.24, 12), skinMat);
    forearm.position.y = -0.32;
    forearm.castShadow = true;
    arm.add(forearm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), skinMat);
    hand.position.y = -0.45;
    arm.add(hand);

    arm.rotation.z = idx === 0 ? 0.14 : -0.14;
  }
  group.add(leftArm, rightArm);

  // Head & Stylized Hair (~4.5 head proportion)
  const head = new THREE.Group();
  head.position.y = 1.41;

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.21, 18, 16), skinMat);
  skull.scale.set(0.96, 1.04, 0.98);
  skull.castShadow = true;
  head.add(skull);

  const eyeMat = mat(0x201510, 0.25);
  for (const sx of [-0.075, 0.075]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 10), eyeMat);
    eye.position.set(sx, 0.02, 0.185);
    head.add(eye);
  }

  // Hair cluster
  const hairBase = new THREE.Mesh(new THREE.SphereGeometry(0.222, 16, 14), hairMat);
  hairBase.position.set(0, 0.06, -0.03);
  hairBase.scale.set(1.03, 0.98, 1.05);
  head.add(hairBase);

  const tuftOffsets: [number, number, number, number][] = [
    [0, 0.25, 0.04, 0.09],
    [-0.12, 0.22, 0.02, 0.075],
    [0.12, 0.22, 0.02, 0.075],
    [0, 0.18, -0.17, 0.085]
  ];
  for (const [hx, hy, hz, hr] of tuftOffsets) {
    const tuft = new THREE.Mesh(new THREE.SphereGeometry(hr, 10, 10), hairMat);
    tuft.position.set(hx, hy, hz);
    head.add(tuft);
  }

  // Cream linen headband
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.212, 0.036, 10, 22), headbandMat);
  band.rotation.x = Math.PI * 0.45;
  band.position.set(0, 0.09, -0.01);
  head.add(band);

  group.add(head);

  group.userData.limbs = { head, leftArm, rightArm, leftLeg, rightLeg, royalCape } as CharacterLimbs;
  return group;
}

export interface CitizenPalette {
  tunic: number;
  vest: number;
  sash: number;
  pants: number;
  turban: number;
  skin?: number;
  guardSpear?: boolean;
}

/**
 * Builds distinct Arabian townsperson / merchant / palace guard NPCs compatible with animateCharacter.
 */
export function createCitizenMesh(p: CitizenPalette): THREE.Group {
  const g = new THREE.Group();
  const skinMat = mat(p.skin ?? 0xc68658, 0.68);
  const tunicMat = mat(p.tunic, 0.8);
  const vestMat = mat(p.vest, 0.72);
  const sashMat = mat(p.sash, 0.75);
  const pantsMat = mat(p.pants, 0.84);
  const turbanMat = mat(p.turban, 0.78);
  const bootMat = mat(0x523420, 0.7);
  const goldMat = mat(0xe8b954, 0.3, 0.8);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.13, 0.72, 0);
  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.13, 0.72, 0);
  for (const leg of [leftLeg, rightLeg]) {
    const pMesh = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 10), pantsMat);
    pMesh.scale.set(0.92, 1.85, 0.95);
    pMesh.position.y = -0.24;
    pMesh.castShadow = true;
    const boot = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.24, 10), bootMat);
    boot.position.y = -0.57;
    boot.castShadow = true;
    leg.add(pMesh, boot);
  }
  g.add(leftLeg, rightLeg);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.21, 0.52, 12), tunicMat);
  torso.position.y = 0.96;
  torso.castShadow = true;
  const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.38, 12), vestMat);
  vest.position.y = 1.01;
  vest.castShadow = true;
  const sash = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.05, 8, 18), sashMat);
  sash.rotation.x = Math.PI / 2;
  sash.position.y = 0.79;
  g.add(torso, vest, sash);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.24, 1.18, 0);
  const rightArm = new THREE.Group();
  rightArm.position.set(0.24, 1.18, 0);
  for (const [idx, arm] of [leftArm, rightArm].entries()) {
    const sl = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.055, 0.36, 10), tunicMat);
    sl.position.y = -0.18;
    sl.castShadow = true;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 8), skinMat);
    hand.position.y = -0.4;
    arm.rotation.z = idx === 0 ? 0.14 : -0.14;
    arm.add(sl, hand);
  }
  if (p.guardSpear) {
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 1.85, 8), mat(0x6b4426, 0.6));
    staff.position.set(0, -0.1, 0.12);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.22, 6), goldMat);
    tip.position.y = 0.96;
    staff.add(tip);
    rightArm.add(staff);
  }
  g.add(leftArm, rightArm);

  const head = new THREE.Group();
  head.position.y = 1.38;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 14), skinMat);
  skull.castShadow = true;
  const turban = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.08, 10, 18), turbanMat);
  turban.rotation.x = Math.PI * 0.45;
  turban.position.y = 0.12;
  const turbanCap = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), turbanMat);
  turbanCap.position.y = 0.15;
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), goldMat);
  gem.position.set(0, 0.14, 0.21);
  head.add(skull, turban, turbanCap, gem);
  g.add(head);

  g.userData.limbs = { head, leftArm, rightArm, leftLeg, rightLeg } as CharacterLimbs;
  return g;
}

export function animateCharacterWalk(group: THREE.Group, speed: number, elapsed: number, sitting = false): void {
  animateCharacter(group, { speed, elapsed, sitting });
}

export function createGenieMesh(): THREE.Group {
  const group = new THREE.Group();
  const skinMat = mat(0x254fa8, 0.48, 0.1, 0x164199, 0.35);
  const goldMat = mat(0xd9a441, 0.28, 0.82, 0x6b450b, 0.25);
  const smokeMat = new THREE.MeshStandardMaterial({
    color: 0x28a5ad,
    emissive: 0x2ce6e0,
    emissiveIntensity: 0.65,
    roughness: 0.35,
    transparent: true,
    opacity: 0.86
  });

  // Swirling smoke lower tail (no legs!)
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.35, 20), smokeMat);
  tail.rotation.x = Math.PI;
  tail.position.y = 0.68;
  group.add(tail);

  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.055, 10, 22), goldMat);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 1.25;
  group.add(belt);

  // Broad majestic chest
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.28, 0.72, 16), skinMat);
  chest.position.y = 1.62;
  chest.castShadow = true;
  group.add(chest);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.055, 10, 20), goldMat);
  collar.rotation.x = Math.PI * 0.54;
  collar.position.set(0, 1.97, 0.02);
  group.add(collar);

  // Arms + gold cuffs
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(sx * 0.52, 1.88, 0);
    arm.rotation.z = sx * -0.45;
    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.48, 12), skinMat);
    upper.position.y = -0.22;
    arm.add(upper);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.14, 12), goldMat);
    cuff.position.y = -0.44;
    arm.add(cuff);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 10), skinMat);
    hand.position.y = -0.56;
    arm.add(hand);
    group.add(arm);
  }

  // Head + Topknot + Glowing Golden Eyes
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 18, 16), skinMat);
  head.position.y = 2.24;
  group.add(head);

  const hairMat = mat(0x16213e, 0.65);
  const topknot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), hairMat);
  topknot.position.set(0, 2.53, -0.02);
  group.add(topknot);

  const glowEyeMat = mat(0xffd966, 0.2, 0.1, 0xffd966, 1.5);
  for (const sx of [-0.085, 0.085]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), glowEyeMat);
    eye.position.set(sx, 2.26, 0.22);
    group.add(eye);
  }

  group.userData.tail = tail;
  return group;
}

export function createPrincessMesh(): THREE.Group {
  const group = new THREE.Group();
  const skinMat = mat(0xd39569, 0.68);
  const ivoryMat = mat(0xf2ece4, 0.78);
  const navyMat = mat(0x263b6a, 0.7);
  const roseGoldMat = mat(0xc98a7c, 0.42, 0.45);
  const hairMat = mat(0x23273b, 0.75);
  const goldMat = mat(0xe8b954, 0.32, 0.8);

  // Structured A-line gown
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.46, 0.92, 18), ivoryMat);
  skirt.position.y = 0.46;
  skirt.castShadow = true;
  group.add(skirt);

  const hemTrim = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.024, 8, 24), roseGoldMat);
  hemTrim.rotation.x = Math.PI / 2;
  hemTrim.position.y = 0.04;
  group.add(hemTrim);

  const waist = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.042, 10, 20), navyMat);
  waist.rotation.x = Math.PI / 2;
  waist.position.y = 0.91;
  group.add(waist);

  const bodice = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.36, 14), ivoryMat);
  bodice.position.y = 1.09;
  group.add(bodice);

  // Sleeves
  for (const sx of [-1, 1]) {
    const sleeve = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.42, 10), ivoryMat);
    sleeve.position.set(sx * 0.24, 1.02, 0);
    sleeve.rotation.z = sx * 0.24;
    group.add(sleeve);
  }

  // Head & Braid & Crescent hairpin
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.195, 16, 16), skinMat);
  head.position.y = 1.44;
  group.add(head);

  const hairCrown = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 14), hairMat);
  hairCrown.position.set(0, 1.48, -0.025);
  group.add(hairCrown);

  const braid = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.56, 6, 10), hairMat);
  braid.position.set(0, 1.12, -0.2);
  braid.rotation.x = 0.15;
  group.add(braid);

  const crescent = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.015, 8, 14, Math.PI * 1.25), goldMat);
  crescent.position.set(0.16, 1.56, 0.05);
  crescent.rotation.z = 0.6;
  group.add(crescent);

  return group;
}

export function createMagicianMesh(): THREE.Group {
  const group = new THREE.Group();
  const robeMat = mat(0x312533, 0.82);
  const trimMat = mat(0x9e824c, 0.42, 0.55);
  const skinMat = mat(0xc7926f, 0.72);
  const beardMat = mat(0x1e1822, 0.8);
  const sapphireMat = mat(0x1f4ad8, 0.2, 0.3, 0x3b7bff, 1.2);

  // Tall gaunt cloak (~1.88m)
  const cloak = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.42, 1.42, 16), robeMat);
  cloak.position.y = 0.72;
  cloak.castShadow = true;
  group.add(cloak);

  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.024, 8, 22), trimMat);
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.05;
  group.add(trim);

  // Arms + Ring hand
  for (const sx of [-1, 1]) {
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.11, 0.52, 12), robeMat);
    sleeve.position.set(sx * 0.28, 1.12, 0.05);
    sleeve.rotation.z = sx * 0.28;
    group.add(sleeve);
  }
  const ringGem = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), sapphireMat);
  ringGem.position.set(0.36, 0.88, 0.14);
  group.add(ringGem);

  // Head + Hood + Pointed Beard
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.175, 16, 14), skinMat);
  head.position.y = 1.59;
  group.add(head);

  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.225, 16, 14, 0, Math.PI * 2, 0, Math.PI * 0.78), robeMat);
  hood.position.set(0, 1.61, -0.03);
  hood.rotation.x = -0.2;
  group.add(hood);

  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 10), beardMat);
  beard.rotation.x = Math.PI;
  beard.position.set(0, 1.41, 0.14);
  group.add(beard);

  return group;
}

export function createOilLampMesh(polished = false): THREE.Group {
  const group = new THREE.Group();
  const metalColor = polished ? 0xf5c85c : 0x9b723f;
  const patinaColor = polished ? 0xffdf8a : 0x3b7a6b;
  const bodyMat = mat(metalColor, polished ? 0.25 : 0.58, polished ? 0.85 : 0.55, polished ? 0xaa6f1a : 0x000000, polished ? 0.35 : 0);

  // Base
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 0.1, 16), bodyMat);
  foot.position.y = 0.05;
  group.add(foot);

  // Belly
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 14), bodyMat);
  belly.scale.set(1.35, 0.72, 0.92);
  belly.position.y = 0.17;
  belly.castShadow = true;
  group.add(belly);

  // Spout
  const spout = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.28, 12), bodyMat);
  spout.rotation.z = Math.PI * 0.42;
  spout.position.set(-0.26, 0.23, 0);
  group.add(spout);

  // Lid + knob
  const lid = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.12, 14), mat(patinaColor, 0.45, 0.6));
  lid.position.y = 0.31;
  group.add(lid);

  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 10), bodyMat);
  knob.position.y = 0.38;
  group.add(knob);

  // Handle
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.024, 8, 16, Math.PI * 1.35), bodyMat);
  handle.rotation.z = -Math.PI * 0.65;
  handle.position.set(0.22, 0.23, 0);
  group.add(handle);

  return group;
}

export function createMagicRingMesh(): THREE.Group {
  const group = new THREE.Group();
  const goldMat = mat(0xf3c356, 0.28, 0.88, 0x8a5810, 0.25);
  const gemMat = mat(0x2d6bff, 0.15, 0.2, 0x2c7bff, 1.5);

  const band = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.032, 12, 24), goldMat);
  group.add(band);

  const gem = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 12), gemMat);
  gem.scale.set(1.1, 0.85, 0.75);
  gem.position.y = 0.16;
  group.add(gem);

  return group;
}

export function createMagicCarpetMesh(texture: THREE.Texture | null): THREE.Group {
  const group = new THREE.Group();
  const geo = new THREE.PlaneGeometry(2.3, 3.45, 18, 26);
  geo.rotateX(-Math.PI / 2);

  // Save base Y positions for ripple shader-style CPU animation
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const basePos = new Float32Array(posAttr.array.length);
  basePos.set(posAttr.array);

  const carpetMat = new THREE.MeshStandardMaterial({
    map: texture ?? null,
    color: texture ? 0xffffff : 0x9c2838,
    roughness: 0.75,
    metalness: 0.08,
    side: THREE.DoubleSide
  });

  const mesh = new THREE.Mesh(geo, carpetMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  const tasselMat = mat(0xe6b44c, 0.45, 0.45);
  const corners: [number, number][] = [
    [-1.12, -1.7],
    [1.12, -1.7],
    [-1.12, 1.7],
    [1.12, 1.7]
  ];
  for (const [cx, cz] of corners) {
    const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.24, 8), tasselMat);
    tassel.rotation.x = Math.PI * 0.35;
    tassel.position.set(cx, -0.02, cz + Math.sign(cz) * 0.12);
    group.add(tassel);
  }

  group.userData.carpetGeo = geo;
  group.userData.basePos = basePos;
  return group;
}

export function animateMagicCarpet(carpet: THREE.Group, elapsed: number, intensity = 1): void {
  const geo = carpet.userData.carpetGeo as THREE.BufferGeometry | undefined;
  const basePos = carpet.userData.basePos as Float32Array | undefined;
  if (!geo || !basePos) return;

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const bx = basePos[i * 3];
    const by = basePos[i * 3 + 1];
    const bz = basePos[i * 3 + 2];
    const wave =
      Math.sin(bz * 2.1 - elapsed * 4.2) * 0.08 * intensity +
      Math.cos(bx * 2.4 + elapsed * 3.0) * 0.03 * intensity;
    pos.setY(i, by + wave);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

export function createArabianDomeBuilding(
  width: number,
  height: number,
  wallColor = 0xd9a87c,
  domeColor = 0xe8b954,
  glowWindows = true
): THREE.Group {
  const g = new THREE.Group();
  const wallMat = mat(wallColor, 0.85);
  const domeMat = mat(domeColor, 0.42, 0.45);

  const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, width), wallMat);
  body.position.y = height / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const drum = new THREE.Mesh(new THREE.CylinderGeometry(width * 0.34, width * 0.36, height * 0.22, 16), wallMat);
  drum.position.y = height + height * 0.11;
  g.add(drum);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(width * 0.36, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), domeMat);
  dome.position.y = height + height * 0.2;
  g.add(dome);

  const spire = new THREE.Mesh(new THREE.ConeGeometry(width * 0.04, height * 0.24, 8), domeMat);
  spire.position.y = height + height * 0.6;
  g.add(spire);

  if (glowWindows) {
    const winMat = mat(0xffc65c, 0.3, 0.1, 0xffb347, 1.35);
    for (let i = 0; i < 4; i++) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(width * 0.16, height * 0.22, 0.06), winMat);
      const angle = (i * Math.PI) / 2;
      win.position.set(Math.sin(angle) * (width * 0.51), height * 0.58, Math.cos(angle) * (width * 0.51));
      win.rotation.y = angle;
      g.add(win);
    }
  }
  return g;
}

export function createBrassLantern(glowColor = 0xffa63b): THREE.Group {
  const g = new THREE.Group();
  const brass = mat(0xb8863b, 0.38, 0.72);
  const glass = mat(glowColor, 0.2, 0.1, glowColor, 1.8);

  const top = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.18, 8), brass);
  top.position.y = 0.24;
  g.add(top);

  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.24, 8), glass);
  core.position.y = 0.04;
  g.add(core);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.06, 8), brass);
  base.position.y = -0.1;
  g.add(base);

  return g;
}

export function createSoftCloudCluster(color = 0x524e8a, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const cloudMat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.22,
    roughness: 0.95,
    transparent: true,
    opacity: 0.88
  });

  const puffs: [number, number, number, number][] = [
    [0, 0, 0, 2.2],
    [-1.7, -0.3, 0.4, 1.6],
    [1.8, -0.25, -0.3, 1.7],
    [0.5, 0.5, 0.8, 1.4],
    [-0.7, 0.4, -0.7, 1.5]
  ];
  for (const [x, y, z, r] of puffs) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), cloudMat);
    puff.scale.set(1.3, 0.72, 1.1);
    puff.position.set(x, y, z);
    g.add(puff);
  }
  g.scale.setScalar(scale);
  return g;
}

export function createStarfield(count = 450, radius = 140, color = 0xfff3cf): THREE.Points {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(Math.random() * 0.88 + 0.12);
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi);
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const pMat = new THREE.PointsMaterial({ color, size: 0.95, transparent: true, opacity: 0.9 });
  return new THREE.Points(geo, pMat);
}

export function createGodRayCone(height = 14, radius = 3.6, color = 0xffd27d): THREE.Mesh {
  const geo = new THREE.ConeGeometry(radius, height, 24, 1, true);
  const m = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });
  return new THREE.Mesh(geo, m);
}

/**
 * Builds a true hollow sculpted Arabian Horseshoe Archway (opening is genuinely see-through
 * and lets directional sunlight / moonlight cast arch-shaped shadows onto the ground).
 */
export function createHollowHorseshoeArch(
  width: number,
  height: number,
  depth: number,
  pbr: PBRTextureSet | THREE.MeshStandardMaterial,
  openingWidthRatio = 0.56,
  openingHeightRatio = 0.72
): THREE.Group {
  const g = new THREE.Group();
  const hw = width / 2;
  const ow = (width * openingWidthRatio) / 2;
  const archR = ow * 1.12;
  const springY = height * openingHeightRatio - archR;

  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(hw, height);
  shape.lineTo(-hw, height);
  shape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(-ow, 0);
  hole.lineTo(-ow, springY);
  // Horseshoe curve from left spring to right spring
  hole.absarc(0, springY + archR * 0.18, archR, Math.PI + 0.16, -0.16, true);
  hole.lineTo(ow, 0);
  hole.closePath();
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 2,
    curveSegments: 24
  });
  geo.translate(0, 0, -depth / 2);

  // Normalize UV scale for crisp stone relief
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * 0.18, uv.getY(i) * 0.18);
  }

  // Callers may pass a shared CC0 PBR material (textures stream in) or a procedural set.
  const stoneMat =
    pbr instanceof THREE.Material
      ? pbr
      : new THREE.MeshStandardMaterial({
          map: pbr.map,
          bumpMap: pbr.bumpMap,
          bumpScale: 0.05,
          roughnessMap: pbr.roughnessMap,
          roughness: 0.88
        });

  const archMesh = new THREE.Mesh(geo, stoneMat);
  archMesh.castShadow = true;
  archMesh.receiveShadow = true;
  g.add(archMesh);

  // Decorative cornice cap
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, 0.35, depth + 0.3), stoneMat);
  cornice.position.y = height + 0.15;
  cornice.castShadow = true;
  cornice.receiveShadow = true;
  g.add(cornice);

  return g;
}
