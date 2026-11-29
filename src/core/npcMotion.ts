import * as THREE from 'three';
import data from './npc-motion.json';
import type { AnimState, AnimateOptions } from './animator';
import type { RigData } from './modelLoader';

type LibraryClip = keyof typeof data.clips;
const clips: Partial<Record<AnimState, LibraryClip>> = {
  idle: 'idle', walk: 'walk', jog: 'jog', run: 'jog', pivot: 'walk', stop: 'idle',
  sit: 'sit', talk: 'talk', look_around: 'idle', stretch: 'talk', salute: 'interact',
  interact: 'interact', wave: 'interact', cast: 'cast', sleep: 'sleep', hurt: 'hurt',
  attack_sword_1: 'sword', attack_sword_2: 'sword', attack_sword_3: 'sword',
  attack_unarmed_1: 'punch', attack_unarmed_2: 'punch', attack_unarmed_3: 'punch', attack_magic: 'cast'
};
const armChildren: Record<string, string> = {
  L_Upperarm: 'L_Forearm', L_Forearm: 'L_Hand', R_Upperarm: 'R_Forearm', R_Forearm: 'R_Hand'
};
const positions = new Map(data.names.map((name, index) => [name, new THREE.Vector3().fromArray(data.positions, index * 3)]));
const halfTurn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
const sample = new THREE.Quaternion();
const end = new THREE.Quaternion();
const worldBasis = new THREE.Quaternion();
const parentInverse = new THREE.Quaternion();
const currentFoot = new THREE.Vector3();
const width = data.names.length * 4;

interface MappedJoint {
  bone: THREE.Object3D;
  joint: number;
  offset: THREE.Quaternion;
}

export class NpcMotion {
  private state?: AnimState;
  private elapsed = 0;
  private readonly baseY: number;
  private readonly footLevel: number;
  private readonly feet: THREE.Object3D[];
  private readonly joints: MappedJoint[] = [];
  private readonly basis: THREE.Quaternion;

  constructor(private readonly inner: THREE.Object3D, rig: RigData) {
    this.baseY = inner.position.y;
    this.basis = inner.quaternion.clone().multiply(halfTurn);
    const inverseBasis = this.basis.clone().invert();
    const corrections = new Map<string, THREE.Quaternion>();
    for (const [name, childName] of Object.entries(armChildren)) {
      const bone = rig.bones[name];
      const child = rig.bones[childName];
      if (!bone || !child) continue;
      const axis = child.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
      const aligned = positions.get(childName)!.clone().sub(positions.get(name)!).normalize().applyQuaternion(this.basis);
      const correction = new THREE.Quaternion().setFromUnitVectors(axis, aligned);
      corrections.set(name, correction);
      if (name.endsWith('Forearm')) corrections.set(childName, correction);
    }

    for (let joint = 0; joint < data.names.length; joint++) {
      const name = data.names[joint];
      const bone = rig.bones[name];
      if (!bone?.parent) continue;
      const bind = bone.getWorldQuaternion(new THREE.Quaternion());
      const correction = corrections.get(name);
      if (correction) bind.premultiply(correction);
      const offset = new THREE.Quaternion().fromArray(data.rest, joint * 4).normalize().invert().multiply(inverseBasis).multiply(bind);
      this.joints.push({ bone, joint, offset });
    }
    this.feet = ['L_Foot', 'R_Foot', 'L_ToeBase', 'R_ToeBase'].map((name) => rig.bones[name]).filter(Boolean);
    this.footLevel = this.feet.length ? Math.min(...this.feet.map((foot) => foot.getWorldPosition(currentFoot).y)) : 0;
  }

  play(actor: THREE.Group, state: AnimState, dt: number, opts: AnimateOptions): boolean {
    const key = clips[state];
    if (!key) return false;
    const clip = data.clips[key];
    const changing = this.state !== state;
    if (changing) {
      this.state = state;
      this.elapsed = key === 'idle' || key === 'talk' ? (opts.elapsed * 0.49) % clip.duration : 0;
    }
    const gait = key === 'walk' || key === 'jog';
    const timedGesture = state.startsWith('attack_') || state === 'hurt';
    const cadence = gait ? THREE.MathUtils.clamp((opts.speed ?? 1.35) / 1.45, 0.56, 1.75) : 1;
    this.elapsed += dt * cadence;
    const phase = timedGesture ? THREE.MathUtils.clamp(opts.attackProgress ?? 0, 0, 1)
      : key === 'sleep' ? Math.min(1, this.elapsed / clip.duration) : (this.elapsed % clip.duration) / clip.duration;
    const frame = phase * (clip.frames - 1);
    const a = Math.floor(frame);
    const b = Math.min(a + 1, clip.frames - 1);

    const isStaticRig = !actor.userData.originalSkin;
    const slope = state === 'sit' ? -0.32 : state === 'sleep' ? -0.55 * phase : 0;
    this.inner.position.y = THREE.MathUtils.lerp(this.inner.position.y, this.baseY + slope, Math.min(1, dt * 13));
    actor.getWorldQuaternion(worldBasis).multiply(this.basis);
    const weight = Math.min(1, dt * (timedGesture ? 25 : isStaticRig ? 20 : 18));
    for (const { bone, joint, offset } of this.joints) {
      sample.fromArray(clip.poses, a * width + joint * 4).normalize()
        .slerp(end.fromArray(clip.poses, b * width + joint * 4).normalize(), frame - a)
        .premultiply(worldBasis).multiply(offset);
      parentInverse.copy(bone.parent!.getWorldQuaternion(parentInverse)).invert();
      bone.quaternion.slerp(sample.premultiply(parentInverse), weight);
      bone.updateWorldMatrix(false, false);
    }
    if (gait && this.feet.length) {
      const y = Math.min(...this.feet.map((foot) => foot.getWorldPosition(currentFoot).y));
      const grounded = this.baseY + THREE.MathUtils.clamp(actor.position.y + this.footLevel - y, -0.085, 0.085);
      this.inner.position.y = THREE.MathUtils.lerp(this.inner.position.y, grounded, Math.min(1, dt * 12));
    }
    return true;
  }
}
