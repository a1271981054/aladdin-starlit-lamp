import * as THREE from 'three';
import { createVelvetCapePBR } from './textures';
import type { RigData } from './modelLoader';

const WIDTH_SEG = 14;
const HEIGHT_SEG = 18;
const CAPE_WIDTH = 0.68;
const CAPE_LENGTH = 0.96;

/**
 * Builds a realistic shoulder-mounted animated silk-velvet cape with dual gold brooches
 * and curved shoulder collar cord so it sits cleanly over the shoulders without vest clipping.
 */
export function createClothCape(): THREE.Group {
  const capeGroup = new THREE.Group();
  capeGroup.name = 'ClothCapeAnchor';

  const geo = new THREE.PlaneGeometry(CAPE_WIDTH, CAPE_LENGTH, WIDTH_SEG, HEIGHT_SEG);
  geo.translate(0, -CAPE_LENGTH * 0.5, 0);

  const pos = geo.attributes.position;
  const restPositions = new Float32Array(pos.array.length);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = Math.min(1, Math.max(0, -y / CAPE_LENGTH));
    const widthScale = 0.58 + 0.52 * Math.pow(t, 0.72);
    const sx = x * widthScale;
    const edgeRatio = Math.min(1, Math.abs(sx) / (CAPE_WIDTH * 0.34));
    // Gentle wrap only along outer shoulder edges; center stays safely negative (-Z) behind back
    const shoulderWrapZ = (1 - t) * Math.pow(edgeRatio, 2.4) * 0.032;
    const drapeZ = -0.02 - Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5) * 0.05 - t * 0.16 + shoulderWrapZ;
    const pleatZ = Math.sin((sx / CAPE_WIDTH) * Math.PI * 5) * (0.006 + t * 0.015);

    const safeZ = Math.min(drapeZ + pleatZ, -0.012);
    pos.setXYZ(i, sx, y, safeZ);
    restPositions[i * 3] = sx;
    restPositions[i * 3 + 1] = y;
    restPositions[i * 3 + 2] = safeZ;
  }
  geo.computeVertexNormals();

  const pbr = createVelvetCapePBR();
  const clothMat = new THREE.MeshPhysicalMaterial({
    map: pbr.map,
    bumpMap: pbr.bumpMap,
    bumpScale: 0.012,
    roughnessMap: pbr.roughnessMap,
    roughness: 0.72,
    metalness: 0.05,
    sheen: 0.9,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(0x8fa8ff),
    side: THREE.DoubleSide
  });

  const clothMesh = new THREE.Mesh(geo, clothMat);
  clothMesh.castShadow = true;
  clothMesh.receiveShadow = true;
  capeGroup.add(clothMesh);

  const broochMat = new THREE.MeshStandardMaterial({
    color: 0xf4c556,
    roughness: 0.25,
    metalness: 0.85,
    emissive: 0x452d05,
    emissiveIntensity: 0.25
  });
  const gemMat = new THREE.MeshStandardMaterial({
    color: 0x22c7c2,
    roughness: 0.15,
    metalness: 0.2,
    emissive: 0x0b7b78,
    emissiveIntensity: 0.45
  });
  for (const side of [-1, 1]) {
    const clasp = new THREE.Group();
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.014, 14), broochMat);
    rim.rotation.x = Math.PI * 0.45;
    clasp.add(rim);
    const gem = new THREE.Mesh(new THREE.SphereGeometry(0.017, 10, 8), gemMat);
    gem.position.z = -0.006;
    clasp.add(gem);
    clasp.position.set(side * 0.17, 0.005, 0.04);
    capeGroup.add(clasp);
  }

  const collarCord = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.009, 6, 18, Math.PI), broochMat);
  collarCord.rotation.x = Math.PI * 0.56;
  collarCord.position.set(0, 0.004, 0.018);
  capeGroup.add(collarCord);

  capeGroup.position.set(0, 1.44, -0.14);
  capeGroup.userData.baseY = 1.44;
  capeGroup.userData.clothMesh = clothMesh;
  capeGroup.userData.restPositions = restPositions;
  capeGroup.visible = false;
  return capeGroup;
}

const _shoulderMid = new THREE.Vector3();
const _shoulderR = new THREE.Vector3();
const _shoulderLocal = new THREE.Vector3();
const _neckWorld = new THREE.Vector3();

/**
 * Updates shoulder anchor & real-time wind, sprint trail, centrifugal turn sweep, and vertical fall billow.
 */
export function animateClothCape(
  capeGroup: THREE.Group,
  character: THREE.Group,
  speed: number,
  elapsed: number,
  flying = false,
  verticalVel = 0,
  turnRate = 0
): void {
  if (!capeGroup.visible) return;

  const rig = character.userData.rig as RigData | undefined;
  const lArm = rig?.bones['L_Upperarm'];
  const rArm = rig?.bones['R_Upperarm'];
  const neck = rig?.bones['NeckTwist01'];
  const spine = rig?.bones['Spine02'] ?? rig?.bones['Spine01'];
  const moveFactor = Math.min(1.85, speed / 6.0 + (flying ? 0.65 : 0));

  if (lArm && rArm) {
    lArm.getWorldPosition(_shoulderMid);
    rArm.getWorldPosition(_shoulderR);
    _shoulderMid.lerp(_shoulderR, 0.5);
    if (neck) {
      neck.getWorldPosition(_neckWorld);
      _shoulderMid.y = _shoulderMid.y + (_neckWorld.y - _shoulderMid.y) * 0.55;
      _shoulderMid.z = _shoulderMid.z + (_neckWorld.z - _shoulderMid.z) * 0.35;
    }
    _shoulderLocal.copy(_shoulderMid);
    character.worldToLocal(_shoulderLocal);
    capeGroup.position.set(_shoulderLocal.x, _shoulderLocal.y + 0.03, _shoulderLocal.z - 0.145);
    capeGroup.rotation.x = moveFactor * 0.08;
  } else if (neck || spine) {
    (neck ?? spine)!.getWorldPosition(_shoulderMid);
    _shoulderLocal.copy(_shoulderMid);
    character.worldToLocal(_shoulderLocal);
    capeGroup.position.set(_shoulderLocal.x, _shoulderLocal.y + (neck ? -0.02 : 0.14), _shoulderLocal.z - 0.145);
    capeGroup.rotation.x = moveFactor * 0.08;
  } else {
    const baseY = typeof capeGroup.userData.baseY === 'number' ? capeGroup.userData.baseY : 1.44;
    capeGroup.position.set(0, baseY + Math.sin(elapsed * 2.2) * 0.01, -0.14);
    capeGroup.rotation.x = moveFactor * 0.08;
  }

  const clothMesh = capeGroup.userData.clothMesh as THREE.Mesh | undefined;
  const rest = capeGroup.userData.restPositions as Float32Array | undefined;
  if (!clothMesh || !rest) return;

  const pos = clothMesh.geometry.attributes.position;
  const waveSpeed = 4.2 + moveFactor * 4.8;
  const fallBillow = verticalVel < -0.5 ? Math.min(0.65, -verticalVel * 0.08) : 0;
  const turnSweep = THREE.MathUtils.clamp(-turnRate * 0.08, -0.22, 0.22);

  for (let i = 0; i < pos.count; i++) {
    const rx = rest[i * 3];
    const ry = rest[i * 3 + 1];
    const rz = rest[i * 3 + 2];
    const t = Math.min(1, Math.max(0, -ry / CAPE_LENGTH));
    if (t < 0.04) {
      pos.setXYZ(i, rx, ry, rz);
      continue;
    }

    const trailLag = (moveFactor * 0.36 + fallBillow * 0.35) * t * t;
    let liftY = (moveFactor * 0.14 + fallBillow) * t * t;
    const rawY = ry + liftY;
    if (flying && rawY < -0.44) {
      liftY += -0.44 - rawY;
    }
    const wave1 = Math.sin(t * 5.2 - elapsed * waveSpeed + rx * 4.2) * (0.026 + moveFactor * 0.055) * t;
    const wave2 = Math.cos(t * 7.8 - elapsed * (waveSpeed * 0.8) - rx * 6.0) * (0.014 + moveFactor * 0.028) * t;
    const swayX = Math.sin(elapsed * 2.7 + t * 3.1) * (0.015 + moveFactor * 0.03) * t + turnSweep * t * t;
    const finalZ = Math.min(rz - trailLag + wave1 + wave2, -0.018 - t * 0.12);

    pos.setXYZ(i, rx + swayX, ry + liftY, finalZ);
  }
  pos.needsUpdate = true;
  clothMesh.geometry.computeVertexNormals();
}
