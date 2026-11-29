import * as THREE from 'three';
import type { AnimState, AnimateOptions } from './animator';
import data from './aladdin-motion.json';
import type { RigData } from './modelLoader';

type Gait = 'walk' | 'jog' | 'run';
type MotionState = 'idle' | 'gait' | 'stop' | 'attack_sword_1';

interface Clip {
  frames: number;
  stride: number;
  phase: number;
  hips: number[];
  poses: number[];
}

const { clips, joints } = data;
const smoother = THREE.MathUtils.smoothstep;
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const q3 = new THREE.Quaternion();
const q4 = new THREE.Quaternion();
const clipWidth = joints.length * 4;
const SWORD_CONTACT = 0.44;
const SWORD_CLIP_CONTACT_FRAME = 12;

// The stop borrows the current gait's leg pose, then settles into the idle clip.
export class AladdinMotion {
  static create(group: THREE.Group): AladdinMotion | undefined {
    const rig = group.userData.rig as RigData | undefined;
    const bones = joints.map((name) => rig?.bones[name]);
    const inner = group.userData.innerModel as THREE.Object3D | undefined;
    if (!inner || !bones.every((bone) => bone !== undefined)) return;
    return new AladdinMotion(bones, inner);
  }

  private state?: MotionState;
  private age = 0;
  private phase = 0;
  private gait = 0;
  private stopSpeed = 0;
  private previousSpeed = 0;
  private readonly fromPose: THREE.Quaternion[];
  private fromY = 0;
  private readonly baseY: number;
  private readonly scale: number;
  private gripMesh?: THREE.SkinnedMesh;
  private gripIndex = 0;

  private constructor(private readonly bones: THREE.Object3D[], private readonly inner: THREE.Object3D) {
    this.fromPose = bones.map(() => new THREE.Quaternion());
    this.baseY = inner.position.y;
    this.scale = inner.scale.x;
    const mesh = inner.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh | undefined;
    if (!mesh) return;
    const offsets = new Float32Array(mesh.geometry.attributes.position.count * 3);
    for (let i = 0; i < data.grip.length; i += 4) {
      const offset = data.grip[i] * 3;
      offsets[offset] = data.grip[i + 1];
      offsets[offset + 1] = data.grip[i + 2];
      offsets[offset + 2] = data.grip[i + 3];
    }
    mesh.geometry = mesh.geometry.clone();
    const grips = mesh.geometry.morphAttributes.position ?? [];
    this.gripIndex = grips.length;
    const grip = new THREE.BufferAttribute(offsets, 3);
    grip.name = 'scimitarGrip';
    mesh.geometry.morphAttributes.position = [...grips, grip];
    mesh.geometry.morphTargetsRelative = true;
    mesh.updateMorphTargets();
    this.gripMesh = mesh;
  }

  setGripping(gripping: boolean): void {
    const weights = this.gripMesh?.morphTargetInfluences;
    if (weights) weights[this.gripIndex] = gripping ? 1 : 0;
  }

  get activeState(): MotionState | undefined {
    return this.state;
  }

  play(state: AnimState, speed: number, dt: number, opts: AnimateOptions): boolean {
    const isMoving = state === 'walk' || state === 'jog' || state === 'run';
    const canStop = this.state === 'gait' || this.state === 'stop';
    let next: MotionState;
    if (state === 'attack_sword_1') next = state;
    else if ((state === 'stop' || (opts.stopping && isMoving)) && canStop) next = 'stop';
    else if (isMoving) next = 'gait';
    else if (state === 'idle' || state === 'stop') next = 'idle';
    else {
      this.state = undefined;
      return false;
    }

    if (next !== this.state) {
      this.fromPose.forEach((pose, i) => pose.copy(this.bones[i].quaternion));
      this.fromY = this.inner.position.y;
      if (next === 'stop') this.stopSpeed = Math.max(this.previousSpeed, speed);
      if (next === 'gait' && this.state !== 'stop') {
        this.phase = 0;
        this.gait = 0;
      }
      this.age = 0;
      this.state = next;
    }
    this.age += dt;
    this.previousSpeed = speed;

    let a: Clip = clips.idle;
    let b: Clip = clips.idle;
    let phaseA = this.age / 2.5 % 1;
    let phaseB = phaseA;
    let mix = 0;
    if (next === 'gait' || next === 'stop') {
      if (next === 'gait') {
        const target = smoother(speed, 3.15, 5.4) + smoother(speed, 5.4, 8.8);
        this.gait = THREE.MathUtils.lerp(this.gait, target, 1 - Math.exp(-dt * 13));
      }
      const gaitA: Gait = this.gait < 1 ? 'walk' : 'jog';
      const gaitB: Gait = this.gait < 1 ? 'jog' : 'run';
      mix = this.gait - (gaitA === 'jog' ? 1 : 0);
      a = clips[gaitA];
      b = clips[gaitB];
      const stride = THREE.MathUtils.lerp(a.stride, b.stride, mix) * this.scale;
      const previousPhase = this.phase;
      const maxCadence = THREE.MathUtils.lerp(1.62, 2.65, Math.min(1, this.gait));
      this.phase += Math.min(maxCadence, speed / Math.max(0.01, stride)) * dt;
      if (speed > 3.4 && Math.floor(previousPhase * 2) !== Math.floor(this.phase * 2)) opts.onFootstep?.();
      phaseA = (this.phase + a.phase) % 1;
      phaseB = (this.phase + b.phase) % 1;
    } else if (next === 'attack_sword_1') {
      const progress = THREE.MathUtils.clamp(opts.attackProgress ?? 0, 0, 1);
      const finish = clips.slash.frames - 6;
      const frame = progress <= SWORD_CONTACT
        ? THREE.MathUtils.lerp(1, SWORD_CLIP_CONTACT_FRAME, progress / SWORD_CONTACT)
        : THREE.MathUtils.lerp(SWORD_CLIP_CONTACT_FRAME, finish, (progress - SWORD_CONTACT) / (1 - SWORD_CONTACT));
      a = b = clips.slash;
      phaseA = phaseB = frame / (a.frames - 1);
    }

    const blend = smoother(this.age, 0, next === 'attack_sword_1' ? 0.07 : 0.14);
    const settle = next === 'stop' ? smoother(this.age, 0.04, Math.min(0.23, 0.12 + this.stopSpeed * 0.014)) : 0;
    for (let i = 0; i < this.bones.length; i++) {
      this.sample(a, phaseA, i, q1);
      if (mix > 0) q1.slerp(this.sample(b, phaseB, i, q2), mix);
      if (settle > 0) q1.slerp(this.sample(clips.idle, 0, i, q3), settle);
      this.bones[i].quaternion.copy(this.fromPose[i]).slerp(q1, blend);
    }
    let height = THREE.MathUtils.lerp(this.height(a, phaseA), this.height(b, phaseB), mix);
    height = THREE.MathUtils.lerp(height, clips.idle.hips[0], settle);
    this.inner.position.y = THREE.MathUtils.lerp(this.fromY, this.baseY + height * this.scale, blend);
    return true;
  }

  private sample(clip: Clip, phase: number, index: number, out: THREE.Quaternion): THREE.Quaternion {
    const frame = phase * (clip.frames - 1);
    const i = Math.floor(frame);
    const j = Math.min(i + 1, clip.frames - 1);
    return out.fromArray(clip.poses, i * clipWidth + index * 4).normalize()
      .slerp(q4.fromArray(clip.poses, j * clipWidth + index * 4).normalize(), frame - i);
  }

  private height(clip: Clip, phase: number): number {
    const frame = phase * (clip.frames - 1);
    const i = Math.floor(frame);
    return THREE.MathUtils.lerp(clip.hips[i], clip.hips[Math.min(i + 1, clip.frames - 1)], frame - i);
  }
}
