import * as THREE from 'three';

interface Profile {
  hip: number;
  chest: number;
  neck: number;
  shoulder: number;
  elbow: number;
  wrist: number;
  shoulderWidth: number;
  elbowWidth: number;
  wristWidth: number;
  legWidth: number;
  tail?: boolean;
}

const human: Profile = {
  hip: 0.46, chest: 0.65, neck: 0.76,
  shoulder: 0.71, elbow: 0.58, wrist: 0.49,
  shoulderWidth: 0.123, elbowWidth: 0.235, wristWidth: 0.321,
  legWidth: 0.082
};

const profiles: Record<string, Profile> = {
  npc_elder: human,
  npc_sailor: human,
  npc_astronomer: {
    ...human, hip: 0.48, chest: 0.68, neck: 0.774,
    shoulder: 0.728, elbow: 0.645, wrist: 0.554, shoulderWidth: 0.116, elbowWidth: 0.229, wristWidth: 0.319,
    legWidth: 0.052
  },
  genie: {
    ...human, hip: 0.43, chest: 0.62, neck: 0.779,
    shoulder: 0.706, elbow: 0.53, wrist: 0.411, shoulderWidth: 0.162, elbowWidth: 0.263, wristWidth: 0.298,
    tail: true
  }
};

export function bindStaticNpc(scene: THREE.Group, name: string): boolean {
  const profile = profiles[name];
  if (!profile) return false;
  const original = scene.getObjectByProperty('isMesh', true) as THREE.Mesh | undefined;
  const vertices = original?.geometry.attributes.position;
  const parent = original?.parent;
  if (!original || !vertices || !parent) return false;

  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(original, true);
  const middle = box.getCenter(new THREE.Vector3());
  const height = box.getSize(new THREE.Vector3()).y;
  if (!(height > 0)) return false;
  const bones: THREE.Bone[] = [];
  const anchors: THREE.Vector3[] = [];
  const create = (name: string, y: number, lateral: number, depth: number, parentIndex?: number): number => {
    const bone = new THREE.Bone();
    bone.name = name;
    const site = original.worldToLocal(new THREE.Vector3(
      middle.x + depth * height, box.min.y + y * height, middle.z + lateral * height
    ));
    bone.position.copy(site);
    const index = bones.length;
    if (parentIndex !== undefined) {
      bone.position.sub(anchors[parentIndex]);
      bones[parentIndex].add(bone);
    }
    bones.push(bone);
    anchors.push(site);
    return index;
  };
  const hip = create('Hip', profile.hip, 0, 0);
  const waist = create('Spine01', (profile.hip + profile.chest) / 2, 0, -0.01, hip);
  const chest = create('Spine02', profile.chest, 0, -0.015, waist);
  const neck = create('NeckTwist01', profile.neck, 0, 0.008, chest);
  const head = create('Head', profile.neck + 0.035, 0, 0.016, neck);
  const limbs = [-1, 1].map((side) => {
    const tag = side < 0 ? 'L' : 'R';
    const collar = create(`${tag}_Clavicle`, profile.shoulder + 0.008, side * profile.shoulderWidth * 0.48, -0.013, chest);
    const arm = create(`${tag}_Upperarm`, profile.shoulder, side * profile.shoulderWidth, 0, collar);
    const elbow = create(`${tag}_Forearm`, profile.elbow, side * profile.elbowWidth, 0.012, arm);
    const hand = create(`${tag}_Hand`, profile.wrist, side * profile.wristWidth, 0.024, elbow);
    const leg = profile.tail ? hip : create(`${tag}_Thigh`, profile.hip - 0.045, side * profile.legWidth, 0, hip);
    const knee = profile.tail ? hip : create(`${tag}_Calf`, 0.244, side * profile.legWidth, 0.013, leg);
    const foot = profile.tail ? hip : create(`${tag}_Foot`, 0.053, side * profile.legWidth, 0.02, knee);
    if (!profile.tail) create(`${tag}_ToeBase`, 0.019, side * profile.legWidth, 0.079, foot);
    return { arm, elbow, hand, leg, knee, foot };
  });
  const skinIndices = new Uint16Array(vertices.count * 4);
  const skinWeights = new Float32Array(vertices.count * 4);
  const p = new THREE.Vector3();
  const smooth = THREE.MathUtils.smoothstep;
  for (let v = 0; v < vertices.count; v++) {
    p.fromBufferAttribute(vertices, v).applyMatrix4(original.matrixWorld);
    const y = (p.y - box.min.y) / height;
    const lateral = (p.z - middle.z) / height;
    const x = Math.abs(lateral);
    const depth = (p.x - middle.x) / height;
    const limb = limbs[lateral < 0 ? 0 : 1];

    let first = hip;
    let second = waist;
    let blend = smooth(y, profile.hip, profile.chest - 0.055);
    if (y >= profile.chest - 0.055) {
      first = waist;
      second = chest;
      blend = smooth(y, profile.chest - 0.055, profile.chest + 0.024);
    }
    if (y >= profile.neck - 0.025) {
      first = neck;
      second = head;
      blend = smooth(y, profile.neck - 0.015, profile.neck + 0.13);
    }

    let outer = 0;
    let outerA = limb.arm;
    let outerB = limb.elbow;
    let outerBlend = smooth(y, profile.elbow, profile.shoulder);
    if (y < profile.elbow) {
      outerA = limb.hand;
      outerB = limb.elbow;
      outerBlend = smooth(y, profile.wrist - 0.035, profile.elbow);
    } else {
      outerA = limb.elbow;
      outerB = limb.arm;
    }
    if (y > profile.wrist - 0.065 && y < profile.shoulder + 0.028) {
      const outward = profile.shoulderWidth * 0.88 + Math.max(0, profile.shoulder - y) * 0.45;
      // Keep the lower corners of the astronomer's cloak on the torso and hips.
      const cuff = name === 'npc_astronomer' ? smooth(y, 0.465, 0.53) * smooth(depth, -0.085, -0.028) : 1;
      outer = smooth(x, outward, outward + 0.071) * cuff;
    } else if (!profile.tail && y <= profile.hip) {
      outer = (1 - smooth(y, profile.hip - 0.13, profile.hip)) * smooth(x, 0.008, profile.legWidth * 0.72);
      outerA = y < 0.185 ? limb.foot : limb.knee;
      outerB = y < 0.185 ? limb.knee : limb.leg;
      outerBlend = y < 0.185 ? smooth(y, 0.045, 0.185) : smooth(y, 0.185, profile.hip);
    }

    const i = v * 4;
    skinIndices.set([first, second, outerA, outerB], i);
    skinWeights.set([(1 - outer) * (1 - blend), (1 - outer) * blend, outer * (1 - outerBlend), outer * outerBlend], i);
  }
  const geometry = original.geometry.clone();
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  const mesh = new THREE.SkinnedMesh(geometry, original.material);
  mesh.name = original.name;
  mesh.position.copy(original.position);
  mesh.quaternion.copy(original.quaternion);
  mesh.scale.copy(original.scale);
  mesh.add(bones[0]);
  parent.add(mesh);
  original.removeFromParent();
  mesh.updateWorldMatrix(true, true);
  mesh.bind(new THREE.Skeleton(bones));
  return true;
}
