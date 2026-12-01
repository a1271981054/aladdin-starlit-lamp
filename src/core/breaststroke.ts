import * as THREE from 'three';
import type { RigData } from './modelLoader';

type Direction = readonly [out: number, up: number, forward: number];

interface SwimPose {
  upperArm: Direction;
  forearm: Direction;
  thigh: Direction;
  shin: Direction;
  foot: Direction;
  chestPitch: number;
  headPitch: number;
}

interface SwimPoseSample {
  from: SwimPose;
  to: SwimPose;
  mix: number;
}

const glide: SwimPose = {
  upperArm: [0.11, 0.97, 0.22], forearm: [-0.26, 0.96, 0.12],
  thigh: [0.02, -1, 0.02], shin: [-0.04, -1, 0], foot: [-0.03, -0.99, 0.14],
  chestPitch: 0.03, headPitch: -0.16
};

// Arm sweep raises the head before the heels draw up. The whip kick lands
// during forward hand recovery, followed by a sustained streamlined glide.
const stroke: ReadonlyArray<readonly [phase: number, pose: SwimPose]> = [
  [0, glide],
  [0.17, glide],
  [0.33, {
    upperArm: [0.71, 0.66, 0.24], forearm: [0.79, 0.52, 0.30],
    thigh: [0.03, -1, 0.01], shin: [-0.06, -1, 0.02], foot: [0.03, -0.95, 0.32],
    chestPitch: -0.14, headPitch: -0.31
  }],
  [0.47, {
    upperArm: [0.84, -0.11, 0.53], forearm: [-0.70, 0.66, 0.27],
    thigh: [0.12, -0.96, 0.25], shin: [0, -0.63, -0.78], foot: [0.11, 0.41, 0.91],
    chestPitch: -0.24, headPitch: -0.47
  }],
  [0.60, {
    upperArm: [0.10, 0.11, 0.99], forearm: [-0.60, 0.80, -0.04],
    thigh: [0.26, -0.86, 0.43], shin: [0.29, 0.44, -0.85], foot: [0.71, -0.56, 0.43],
    chestPitch: -0.13, headPitch: -0.34
  }],
  [0.72, {
    upperArm: [0.12, 0.93, 0.35], forearm: [-0.24, 0.96, 0.16],
    thigh: [0.50, -0.86, 0.08], shin: [0.60, -0.78, 0.18], foot: [0.78, -0.57, 0.26],
    chestPitch: -0.01, headPitch: -0.20
  }],
  [0.88, glide],
  [1, glide]
];

const stopped: SwimPose = {
  upperArm: [0.58, -0.68, 0.45], forearm: [-0.18, -0.31, 0.93],
  thigh: [0.16, -0.99, 0.04], shin: [0.04, -0.97, -0.24], foot: [0.06, -0.64, 0.76],
  chestPitch: -0.04, headPitch: -0.24
};

const submerged: SwimPose = {
  upperArm: [0.27, -0.95, 0.13], forearm: [-0.14, -0.85, 0.51],
  thigh: [0.09, -0.98, 0.16], shin: [-0.03, -0.99, -0.08], foot: [0.08, -0.76, 0.65],
  chestPitch: 0.13, headPitch: 0.16
};

const down = new THREE.Vector3(0, -1, 0);
const restDirection = new THREE.Vector3();
const aimDirection = new THREE.Vector3();
const wrapperRotation = new THREE.Quaternion();
const parentInverse = new THREE.Quaternion();
const rotation = new THREE.Quaternion();

export function sampleBreaststroke(phase: number, propelling: boolean, submersion: number): SwimPoseSample {
  if (!propelling) return { from: stopped, to: submerged, mix: THREE.MathUtils.smoothstep(submersion, 0, 1) };
  for (let i = 1; i < stroke.length; i++) {
    const [end, to] = stroke[i];
    if (phase <= end) {
      const [start, from] = stroke[i - 1];
      return { from, to, mix: THREE.MathUtils.smoothstep(phase, start, end) };
    }
  }
  return { from: glide, to: glide, mix: 0 };
}

function setAim(from: Direction, to: Direction, mix: number, side: number): THREE.Vector3 {
  return aimDirection.set(
    side * THREE.MathUtils.lerp(from[0], to[0], mix),
    THREE.MathUtils.lerp(from[1], to[1], mix),
    THREE.MathUtils.lerp(from[2], to[2], mix)
  ).normalize();
}

export function poseBreaststrokeRig(wrapper: THREE.Group, rig: RigData, sample: SwimPoseSample, blend: number): void {
  const { from, to, mix } = sample;
  wrapper.getWorldQuaternion(wrapperRotation);
  const aimJoint = (name: string, childName: string, a: Direction, b: Direction, side: number) => {
    const bone = rig.bones[name];
    const child = rig.bones[childName];
    const rest = rig.restQuats[name];
    if (!bone?.parent || child?.parent !== bone || !rest) return;
    bone.parent.getWorldQuaternion(parentInverse).invert();
    setAim(a, b, mix, side).applyQuaternion(wrapperRotation).applyQuaternion(parentInverse);
    restDirection.copy(child.position).normalize().applyQuaternion(rest);
    rotation.setFromUnitVectors(restDirection, aimDirection).multiply(rest);
    bone.quaternion.slerp(rotation, blend);
  };

  // The GLB faces +Z after model normalization, with the character's left at +X.
  for (const [name, side] of [['L', 1], ['R', -1]] as const) {
    aimJoint(`${name}_Upperarm`, `${name}_Forearm`, from.upperArm, to.upperArm, side);
    aimJoint(`${name}_Forearm`, `${name}_Hand`, from.forearm, to.forearm, side);
    aimJoint(`${name}_Thigh`, `${name}_Calf`, from.thigh, to.thigh, side);
    aimJoint(`${name}_Calf`, `${name}_Foot`, from.shin, to.shin, side);
    aimJoint(`${name}_Foot`, `${name}_ToeBase`, from.foot, to.foot, side);
  }
}

export function poseBreaststrokeFallback(
  limbs: Record<string, THREE.Object3D | undefined>,
  { from, to, mix }: SwimPoseSample,
  blend: number
): void {
  for (const [name, side] of [['left', -1], ['right', 1]] as const) {
    const arm = limbs[`${name}Arm`];
    const leg = limbs[`${name}Leg`];
    arm?.quaternion.slerp(rotation.setFromUnitVectors(down, setAim(from.upperArm, to.upperArm, mix, side)), blend);
    leg?.quaternion.slerp(rotation.setFromUnitVectors(down, setAim(from.thigh, to.thigh, mix, side)), blend);
  }
}
