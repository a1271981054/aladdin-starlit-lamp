import * as THREE from 'three';
import { createVelvetCapePBR } from './textures';
import type { RigData } from './modelLoader';

const WIDTH_SEG = 14;
const HEIGHT_SEG = 18;
const CAPE_WIDTH = 0.64;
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
    const widthScale = 0.50 + 0.58 * Math.pow(t, 0.74);
    const sx = x * widthScale;
    const edgeRatio = Math.min(1, Math.abs(sx) / (CAPE_WIDTH * 0.30));
    const shoulderWrapZ = (1 - t) * Math.pow(edgeRatio, 2.2) * 0.028;
    const drapeZ = -0.022 - Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5) * 0.048 - t * 0.15 + shoulderWrapZ;
    const pleatZ = Math.sin((sx / CAPE_WIDTH) * Math.PI * 5) * (0.006 + t * 0.015);

    const safeZ = Math.min(drapeZ + pleatZ, -0.014);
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
    clasp.position.set(side * 0.145, 0.01, 0.042);
    capeGroup.add(clasp);
  }

  const collarCord = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.009, 6, 18, Math.PI), broochMat);
  collarCord.rotation.x = Math.PI * 0.54;
  collarCord.position.set(0, 0.008, 0.014);
  capeGroup.add(collarCord);

  capeGroup.position.set(0, 1.44, -0.11);
  capeGroup.rotation.order = 'YXZ';
  capeGroup.userData.baseY = 1.44;
  capeGroup.userData.clothMesh = clothMesh;
  capeGroup.userData.restPositions = restPositions;
  capeGroup.visible = false;
  return capeGroup;
}

const _lShoulderLocal = new THREE.Vector3();
const _rShoulderLocal = new THREE.Vector3();
const _neckLocal = new THREE.Vector3();
const _spine02Local = new THREE.Vector3();
const _spine01Local = new THREE.Vector3();
const _anchorLocal = new THREE.Vector3();
const _rightToLeft = new THREE.Vector3();
const _torsoUp = new THREE.Vector3();

const _colSpineTop = new THREE.Vector3();
const _colSpineBot = new THREE.Vector3();
const _colPelvis = new THREE.Vector3();
const _colLArmA = new THREE.Vector3();
const _colLArmB = new THREE.Vector3();
const _colRArmA = new THREE.Vector3();
const _colRArmB = new THREE.Vector3();
const _segDir = new THREE.Vector3();
const _ptVec = new THREE.Vector3();
const _tmpWorld = new THREE.Vector3();

function getBoneInSpace(
  bone: THREE.Object3D | undefined,
  targetSpace: THREE.Object3D,
  out: THREE.Vector3
): boolean {
  if (!bone) return false;
  bone.getWorldPosition(_tmpWorld);
  out.copy(_tmpWorld);
  targetSpace.worldToLocal(out);
  return true;
}

function pushOutCapsule(
  vx: number,
  vy: number,
  vz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radiusA: number,
  radiusB: number,
  outVec: THREE.Vector3
): void {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  let u = 0;
  if (abLenSq > 1e-6) {
    u = THREE.MathUtils.clamp(((vx - ax) * abx + (vy - ay) * aby + (vz - az) * abz) / abLenSq, 0, 1);
  }
  const cx = ax + abx * u;
  const cy = ay + aby * u;
  const cz = az + abz * u;
  const rad = radiusA + (radiusB - radiusA) * u;

  let dx = vx - cx;
  let dy = vy - cy;
  let dz = vz - cz;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq >= rad * rad) {
    outVec.set(vx, vy, vz);
    return;
  }

  // Bias cloth exit behind (-Z) and laterally away so fabric drapes over arms/back instead of front chest
  if (distSq < 1e-6 || dz > 0.012) {
    const horiz = Math.hypot(dx, Math.max(0.01, -dz));
    dz = -Math.max(0.06, rad * 0.84);
    const nx = dx / Math.max(0.04, horiz);
    dx = nx * rad * 0.48;
  }
  const dist = Math.hypot(dx, dy, dz) || 1e-5;
  const scale = rad / dist;
  outVec.set(cx + dx * scale, cy + dy * scale, Math.min(cz + dz * scale, cz - rad * 0.38));
}

/**
 * Updates shoulder-aligned anchor orientation + dynamic wave/trail + live torso & upper-arm capsule push-out.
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
  const lForearm = rig?.bones['L_Forearm'];
  const rForearm = rig?.bones['R_Forearm'];
  const neck = rig?.bones['NeckTwist01'];
  const spine02 = rig?.bones['Spine02'];
  const spine01 = rig?.bones['Spine01'];
  const pelvis = rig?.bones['Pelvis'];
  const moveFactor = Math.min(1.85, speed / 6.0 + (flying ? 0.65 : 0));
  let hasRigAnchor = false;

  if (lArm && rArm) {
    getBoneInSpace(lArm, character, _lShoulderLocal);
    getBoneInSpace(rArm, character, _rShoulderLocal);
    _anchorLocal.lerpVectors(_rShoulderLocal, _lShoulderLocal, 0.5);
    _rightToLeft.subVectors(_lShoulderLocal, _rShoulderLocal);

    const shoulderSpan = Math.hypot(_rightToLeft.x, _rightToLeft.z);
    const hasNeck = getBoneInSpace(neck, character, _neckLocal);
    const hasSpine02 = getBoneInSpace(spine02, character, _spine02Local);
    const hasSpine01 = getBoneInSpace(spine01, character, _spine01Local);

    if (hasNeck) {
      _anchorLocal.y = _anchorLocal.y + (_neckLocal.y - _anchorLocal.y) * 0.45 + 0.015;
      _anchorLocal.z = _anchorLocal.z + (_neckLocal.z - _anchorLocal.z) * 0.32;
    } else if (hasSpine02) {
      _anchorLocal.y = _spine02Local.y + 0.08;
      _anchorLocal.z = _spine02Local.z;
    }

    let yaw = 0;
    let roll = 0;
    let torsoPitch = 0;
    if (shoulderSpan > 0.08) {
      yaw = THREE.MathUtils.clamp(Math.atan2(-_rightToLeft.z, _rightToLeft.x), -1.45, 1.45);
      roll = THREE.MathUtils.clamp(Math.atan2(_rightToLeft.y, shoulderSpan) * 0.82, -0.45, 0.45);
    }
    if (hasNeck && hasSpine01) {
      _torsoUp.subVectors(_neckLocal, _spine01Local);
      if (_torsoUp.y > 0.04) {
        torsoPitch = THREE.MathUtils.clamp(Math.atan2(_torsoUp.z, _torsoUp.y) * 0.85, -0.35, 0.58);
      }
    }

    capeGroup.rotation.order = 'YXZ';
    capeGroup.rotation.set(torsoPitch + moveFactor * 0.05, yaw, roll);
    const backOffset = 0.095;
    capeGroup.position.set(
      _anchorLocal.x - Math.sin(yaw) * backOffset,
      _anchorLocal.y + 0.018,
      _anchorLocal.z - Math.cos(yaw) * backOffset
    );
    capeGroup.updateMatrixWorld(true);
    hasRigAnchor = true;
  } else if (neck || spine02 || spine01) {
    (neck ?? spine02 ?? spine01)!.getWorldPosition(_tmpWorld);
    _anchorLocal.copy(_tmpWorld);
    character.worldToLocal(_anchorLocal);
    capeGroup.position.set(_anchorLocal.x, _anchorLocal.y + (neck ? -0.02 : 0.14), _anchorLocal.z - 0.125);
    capeGroup.rotation.set(moveFactor * 0.08, 0, 0);
  } else {
    const baseY = typeof capeGroup.userData.baseY === 'number' ? capeGroup.userData.baseY : 1.44;
    capeGroup.position.set(0, baseY + Math.sin(elapsed * 2.2) * 0.01, -0.14);
    capeGroup.rotation.set(moveFactor * 0.08, 0, 0);
  }

  const clothMesh = capeGroup.userData.clothMesh as THREE.Mesh | undefined;
  const rest = capeGroup.userData.restPositions as Float32Array | undefined;
  if (!clothMesh || !rest) return;

  const hasTorsoCol =
    hasRigAnchor &&
    getBoneInSpace(neck ?? spine02, capeGroup, _colSpineTop) &&
    getBoneInSpace(spine01 ?? pelvis, capeGroup, _colSpineBot);
  const hasPelvisCol = hasRigAnchor && getBoneInSpace(pelvis ?? spine01, capeGroup, _colPelvis);
  const hasLArmCol =
    hasRigAnchor && getBoneInSpace(lArm, capeGroup, _colLArmA) && getBoneInSpace(lForearm, capeGroup, _colLArmB);
  const hasRArmCol =
    hasRigAnchor && getBoneInSpace(rArm, capeGroup, _colRArmA) && getBoneInSpace(rForearm, capeGroup, _colRArmB);

  if (hasTorsoCol) {
    _colSpineTop.z += 0.015;
    _colSpineBot.z += 0.015;
    _colSpineBot.y -= 0.08;
  }
  if (hasPelvisCol) {
    _colPelvis.z += 0.01;
  }
  if (hasLArmCol) {
    _segDir.subVectors(_colLArmB, _colLArmA);
    _colLArmB.addScaledVector(_segDir, 0.25);
  }
  if (hasRArmCol) {
    _segDir.subVectors(_colRArmB, _colRArmA);
    _colRArmB.addScaledVector(_segDir, 0.25);
  }

  const pos = clothMesh.geometry.attributes.position as THREE.BufferAttribute;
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
    let vx = rx + swayX;
    let vy = ry + liftY;
    let vz = Math.min(rz - trailLag + wave1 + wave2, -0.02 - t * 0.10);

    if (hasTorsoCol) {
      pushOutCapsule(
        vx,
        vy,
        vz,
        _colSpineTop.x,
        _colSpineTop.y,
        _colSpineTop.z,
        _colSpineBot.x,
        _colSpineBot.y,
        _colSpineBot.z,
        0.15,
        0.17,
        _ptVec
      );
      vx = _ptVec.x;
      vy = _ptVec.y;
      vz = _ptVec.z;
    }
    if (hasPelvisCol && !flying) {
      pushOutCapsule(
        vx,
        vy,
        vz,
        _colPelvis.x,
        _colPelvis.y + 0.04,
        _colPelvis.z,
        _colPelvis.x,
        _colPelvis.y - 0.14,
        _colPelvis.z,
        0.172,
        0.155,
        _ptVec
      );
      vx = _ptVec.x;
      vy = _ptVec.y;
      vz = _ptVec.z;
    }
    if (hasLArmCol && !flying) {
      pushOutCapsule(
        vx,
        vy,
        vz,
        _colLArmA.x,
        _colLArmA.y,
        _colLArmA.z,
        _colLArmB.x,
        _colLArmB.y,
        _colLArmB.z,
        0.09,
        0.08,
        _ptVec
      );
      vx = _ptVec.x;
      vy = _ptVec.y;
      vz = _ptVec.z;
    }
    if (hasRArmCol && !flying) {
      pushOutCapsule(
        vx,
        vy,
        vz,
        _colRArmA.x,
        _colRArmA.y,
        _colRArmA.z,
        _colRArmB.x,
        _colRArmB.y,
        _colRArmB.z,
        0.09,
        0.08,
        _ptVec
      );
      vx = _ptVec.x;
      vy = _ptVec.y;
      vz = _ptVec.z;
    }

    pos.setXYZ(i, vx, vy, Math.min(vz, -0.018));
  }

  // Smooth neighbor transition so arm/torso push-out forms organic cloth folds
  const cols = WIDTH_SEG + 1;
  const rows = HEIGHT_SEG + 1;
  const arr = pos.array as Float32Array;
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      const idx = (r * cols + c) * 3;
      const up = ((r - 1) * cols + c) * 3;
      const dn = ((r + 1) * cols + c) * 3;
      const lf = (r * cols + c - 1) * 3;
      const rt = (r * cols + c + 1) * 3;
      const avgZ = (arr[up + 2] + arr[dn + 2] + arr[lf + 2] + arr[rt + 2]) * 0.25;
      if (avgZ < arr[idx + 2]) {
        arr[idx + 2] = arr[idx + 2] * 0.55 + avgZ * 0.45;
      } else {
        arr[idx + 2] = arr[idx + 2] * 0.82 + avgZ * 0.18;
      }
    }
  }

  pos.needsUpdate = true;
  clothMesh.geometry.computeVertexNormals();
}
