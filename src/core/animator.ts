import * as THREE from 'three';
import type { RigData } from './modelLoader';
import { animateClothCape } from './cape';

export type AnimState =
  | 'idle'
  | 'walk'
  | 'jog'
  | 'run'
  | 'pivot'
  | 'stop'
  | 'jump'
  | 'fall'
  | 'interact'
  | 'sit'
  | 'wave'
  | 'cast'
  | 'sleep'
  | 'look_around'
  | 'talk'
  | 'stretch'
  | 'salute'
  | 'attack_sword_1'
  | 'attack_sword_2'
  | 'attack_sword_3'
  | 'attack_unarmed_1'
  | 'attack_unarmed_2'
  | 'attack_unarmed_3'
  | 'attack_magic'
  | 'hurt';

export interface AnimateOptions {
  state?: AnimState;
  speed?: number;
  vy?: number;
  turnRate?: number;
  turnInputDelta?: number;
  pivotTimer?: number;
  pivotDir?: number;
  landTimer?: number;
  landImpact?: number;
  attackProgress?: number;
  elapsed: number;
  dt?: number;
  sitting?: boolean;
  flying?: boolean;
  onFootstep?: () => void;
}

interface AnimMemory {
  cyclePhase: number;
  gaitBlend: number;
  bank: number;
  lookYaw: number;
  lastSinSign: number;
  activeAction?: THREE.AnimationAction | null;
}

const CLIP_ALIASES: Record<AnimState, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  walk: ['walk', 'stroll'],
  jog: ['jog', 'run', 'trot'],
  run: ['sprint', 'run', 'dash', 'fast_run'],
  pivot: ['pivot', 'turn', 'skid', 'stop'],
  stop: ['stop', 'brake', 'idle'],
  jump: ['jump', 'leap', 'jump_up'],
  fall: ['fall', 'falling', 'air', 'jump'],
  interact: ['interact', 'use', 'pick', 'reach'],
  sit: ['sit', 'sitting', 'carpet'],
  wave: ['wave', 'greet', 'hello'],
  cast: ['cast', 'magic', 'spell'],
  sleep: ['sleep', 'slumber', 'nap'],
  look_around: ['idle', 'look'],
  talk: ['talk', 'greet', 'idle'],
  stretch: ['idle', 'stretch'],
  salute: ['salute', 'greet', 'idle'],
  attack_sword_1: ['attack', 'slash', 'sword'],
  attack_sword_2: ['attack', 'slash', 'sword'],
  attack_sword_3: ['spin', 'attack', 'slash'],
  attack_unarmed_1: ['punch', 'attack'],
  attack_unarmed_2: ['punch', 'attack'],
  attack_unarmed_3: ['kick', 'attack'],
  attack_magic: ['cast', 'magic', 'attack'],
  hurt: ['hurt', 'hit', 'idle']
};

function findMatchingClipAction(
  actions: Record<string, THREE.AnimationAction>,
  state: AnimState
): THREE.AnimationAction | null {
  const candidates = CLIP_ALIASES[state] ?? [state];
  for (const alias of candidates) {
    if (actions[alias]) return actions[alias];
    for (const [k, act] of Object.entries(actions)) {
      if (k === alias || k.endsWith(`|${alias}`) || k.includes(alias)) return act;
    }
  }
  return null;
}

const NEUTRAL_RESET_BONES = [
  'Hip',
  'Pelvis',
  'Waist',
  'Spine02',
  'NeckTwist01',
  'L_Clavicle',
  'R_Clavicle',
  'L_Hand',
  'R_Hand',
  'L_Foot',
  'R_Foot',
  'L_ToeBase',
  'R_ToeBase'
];

const _qParent = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qWrap = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();
const _axis = new THREE.Vector3();

function getAnimMemory(group: THREE.Group): AnimMemory {
  let mem = group.userData.animMem as AnimMemory | undefined;
  if (!mem) {
    mem = {
      cyclePhase: 0,
      gaitBlend: 0,
      bank: 0,
      lookYaw: 0,
      lastSinSign: 1
    };
    group.userData.animMem = mem;
  }
  return mem;
}

function setBonePose(
  wrapper: THREE.Group,
  rig: RigData,
  boneName: string,
  rotations: Array<{ axis: [number, number, number]; angle: number }>,
  blendAlpha: number
): void {
  const bone = rig.bones[boneName];
  const rest = rig.restQuats[boneName];
  if (!bone || !rest || !bone.parent) return;

  wrapper.getWorldQuaternion(_qWrap);
  bone.parent.getWorldQuaternion(_qParent);
  _qParentInv.copy(_qParent).invert();

  _qTarget.copy(rest);
  for (const r of rotations) {
    if (Math.abs(r.angle) < 1e-5) continue;
    _axis.set(r.axis[0], r.axis[1], r.axis[2]).applyQuaternion(_qWrap).applyQuaternion(_qParentInv).normalize();
    _qDelta.setFromAxisAngle(_axis, r.angle);
    _qTarget.premultiply(_qDelta);
  }
  if (blendAlpha < 0.999) {
    bone.quaternion.slerp(_qTarget, blendAlpha);
  } else {
    bone.quaternion.copy(_qTarget);
  }
}

function resetNeutralBones(rig: RigData, alpha: number): void {
  for (const name of NEUTRAL_RESET_BONES) {
    const bone = rig.bones[name];
    const rest = rig.restQuats[name];
    if (bone && rest) {
      if (alpha < 0.999) bone.quaternion.slerp(rest, alpha);
      else bone.quaternion.copy(rest);
    }
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Computes piecewise continuous parameters across Walk (0) -> Jog (1) -> Zelda Sprint (2).
 */
function sampleGaitParams(gait: number) {
  if (gait <= 1) {
    const t = Math.max(0, Math.min(1, gait));
    return {
      strideFreq: lerp(6.4, 9.8, t),
      legFwd: lerp(0.46, 0.72, t),
      legBack: lerp(0.36, 0.56, t),
      kneePeak: lerp(0.62, 1.05, t),
      kneeBase: lerp(0.06, 0.14, t),
      armFwd: lerp(0.38, 0.76, t),
      armBack: lerp(0.32, 0.68, t),
      armTuck: lerp(0.38, 0.36, t),
      elbowBend: lerp(-0.24, -1.04, t),
      elbowSwing: lerp(0.14, 0.42, t),
      waistLean: lerp(0.03, 0.09, t),
      chestLean: lerp(0.03, 0.09, t),
      hipTwist: lerp(0.05, 0.1, t),
      chestTwist: lerp(0.08, 0.16, t),
      clavicleDrive: lerp(0.03, 0.08, t),
      footPitchAmp: lerp(0.22, 0.34, t),
      toeAmp: lerp(0.18, 0.28, t),
      hipSway: lerp(0.025, 0.018, t)
    };
  }
  const t = Math.max(0, Math.min(1, gait - 1));
  return {
    strideFreq: lerp(9.8, 13.6, t),
    legFwd: lerp(0.72, 0.98, t),
    legBack: lerp(0.56, 0.78, t),
    kneePeak: lerp(1.05, 1.44, t),
    kneeBase: lerp(0.14, 0.22, t),
    armFwd: lerp(0.76, 1.04, t),
    armBack: lerp(0.68, 0.92, t),
    armTuck: lerp(0.36, 0.32, t),
    elbowBend: lerp(-1.04, -1.42, t),
    elbowSwing: lerp(0.42, 0.62, t),
    waistLean: lerp(0.09, 0.18, t),
    chestLean: lerp(0.09, 0.2, t),
    hipTwist: lerp(0.1, 0.15, t),
    chestTwist: lerp(0.16, 0.24, t),
    clavicleDrive: lerp(0.08, 0.14, t),
    footPitchAmp: lerp(0.34, 0.46, t),
    toeAmp: lerp(0.28, 0.38, t),
    hipSway: lerp(0.018, 0.012, t)
  };
}

/**
 * Full Zelda-inspired biomechanical character & NPC skeletal animation engine.
 * Features phase-integrated Walk -> Jog -> Sprint blend-space, contralateral arm-leg coordination,
 * curve banking, look-ahead head rotation, 180° pivot skid-turns, stop deceleration,
 * multi-phase jump/fall + landing squash, and dynamic cloth cape coupling.
 */
export function animateCharacter(group: THREE.Group, opts: AnimateOptions): void {
  const elapsed = opts.elapsed;
  const speed = opts.speed ?? 0;
  const vy = opts.vy ?? 0;
  const turnRate = opts.turnRate ?? 0;
  const turnInputDelta = opts.turnInputDelta ?? 0;
  const pivotTimer = opts.pivotTimer ?? 0;
  const pivotDir = opts.pivotDir ?? 1;
  const landTimer = opts.landTimer ?? 0;
  const landImpact = opts.landImpact ?? 0;
  const flying = Boolean(opts.flying);
  const dt = Math.min(0.05, Math.max(0.001, opts.dt ?? 0.033));
  const blend = Math.min(1, Math.max(0.24, 1 - Math.exp(-16 * dt)));

  const state: AnimState =
    opts.state ??
    (opts.sitting
      ? 'sit'
      : pivotTimer > 0
      ? 'pivot'
      : speed > 6.8
      ? 'run'
      : speed > 3.6
      ? 'jog'
      : speed > 0.16
      ? 'walk'
      : 'idle');

  const mem = getAnimMemory(group);

  // Automatic drop-in Auto-Rig Pro / Blender .glb embedded AnimationClip playback via THREE.AnimationMixer
  const mixer = group.userData.mixer as THREE.AnimationMixer | undefined;
  const actions = group.userData.actions as Record<string, THREE.AnimationAction> | undefined;
  if (mixer && actions) {
    const matched = findMatchingClipAction(actions, state);
    if (matched) {
      if (mem.activeAction && mem.activeAction !== matched) {
        matched.reset().play();
        mem.activeAction.crossFadeTo(matched, 0.18, false);
      } else if (!mem.activeAction) {
        matched.reset().play();
      }
      mem.activeAction = matched;
      mixer.update(dt);
      const cape = group.userData.clothCape as THREE.Group | undefined;
      if (cape) animateClothCape(cape, group, speed, elapsed, flying, vy, turnRate);
      return;
    }
  }

  // Additive landing squash envelope
  const landSquash = landTimer > 0 ? Math.sin((landTimer / 0.24) * Math.PI) * landImpact : 0;

  // Smooth curve bank & head look-ahead
  const targetBank =
    state === 'walk' || state === 'jog' || state === 'run'
      ? THREE.MathUtils.clamp(-turnRate * (0.04 + Math.min(0.06, speed * 0.007)), -0.34, 0.34)
      : state === 'pivot'
      ? -pivotDir * 0.28
      : 0;
  mem.bank = lerp(mem.bank, targetBank, Math.min(1, dt * 11));

  const targetLook =
    state === 'idle'
      ? Math.sin(elapsed * 0.9) * 0.1 + THREE.MathUtils.clamp(turnInputDelta * 0.45, -0.35, 0.35)
      : THREE.MathUtils.clamp(turnInputDelta * 0.55, -0.45, 0.45);
  mem.lookYaw = lerp(mem.lookYaw, targetLook, Math.min(1, dt * 12));

  if (group.userData.isRigged && group.userData.rig && group.userData.innerModel) {
    group.updateMatrixWorld(true);
    const rig = group.userData.rig as RigData;
    const inner = group.userData.innerModel as THREE.Object3D;
    const baseY = typeof inner.userData.baseY === 'number' ? inner.userData.baseY : 0;

    resetNeutralBones(rig, blend);

    if (state === 'sit') {
      const breath = Math.sin(elapsed * 2.0) * 0.025;
      if (flying) {
        inner.position.y = baseY - 0.52;
        const flyBank = THREE.MathUtils.clamp(-turnRate * 0.05, -0.22, 0.22);
        setBonePose(group, rig, 'Hip', [{ axis: [0, 0, 1], angle: flyBank }], blend);
        // Authentic cross-legged lotus sit firmly resting on the flying carpet weave
        setBonePose(
          group,
          rig,
          'L_Thigh',
          [
            { axis: [1, 0, 0], angle: -1.36 },
            { axis: [0, 1, 0], angle: 0.52 },
            { axis: [0, 0, 1], angle: 0.34 }
          ],
          blend
        );
        setBonePose(
          group,
          rig,
          'R_Thigh',
          [
            { axis: [1, 0, 0], angle: -1.36 },
            { axis: [0, 1, 0], angle: -0.52 },
            { axis: [0, 0, 1], angle: -0.34 }
          ],
          blend
        );
        setBonePose(
          group,
          rig,
          'L_Calf',
          [
            { axis: [1, 0, 0], angle: 1.72 },
            { axis: [0, 1, 0], angle: -0.42 }
          ],
          blend
        );
        setBonePose(
          group,
          rig,
          'R_Calf',
          [
            { axis: [1, 0, 0], angle: 1.72 },
            { axis: [0, 1, 0], angle: 0.42 }
          ],
          blend
        );
        setBonePose(
          group,
          rig,
          'L_Upperarm',
          [
            { axis: [0, 0, 1], angle: -0.38 },
            { axis: [1, 0, 0], angle: -0.68 }
          ],
          blend
        );
        setBonePose(
          group,
          rig,
          'R_Upperarm',
          [
            { axis: [0, 0, 1], angle: 0.38 },
            { axis: [1, 0, 0], angle: -0.68 }
          ],
          blend
        );
        setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.36 }], blend);
        setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.36 }], blend);
        setBonePose(group, rig, 'Waist', [{ axis: [1, 0, 0], angle: 0.12 }], blend);
        setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: 0.12 + breath }], blend);
        setBonePose(group, rig, 'NeckTwist01', [{ axis: [1, 0, 0], angle: -0.08 }], blend);
        setBonePose(
          group,
          rig,
          'Head',
          [
            { axis: [1, 0, 0], angle: -0.08 },
            { axis: [0, 1, 0], angle: Math.sin(elapsed * 0.85) * 0.08 }
          ],
          blend
        );
      } else {
        inner.position.y = baseY - 0.34;
        setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: -1.32 }], blend);
        setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: -1.32 }], blend);
        setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 1.28 }], blend);
        setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 1.28 }], blend);
        setBonePose(
          group,
          rig,
          'L_Upperarm',
          [
            { axis: [0, 0, 1], angle: -0.34 },
            { axis: [1, 0, 0], angle: -0.35 }
          ],
          blend
        );
        setBonePose(
          group,
          rig,
          'R_Upperarm',
          [
            { axis: [0, 0, 1], angle: 0.42 },
            { axis: [1, 0, 0], angle: -0.35 }
          ],
          blend
        );
        setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.5 }], blend);
        setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.5 }], blend);
        setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: 0.04 + breath }], blend);
        setBonePose(group, rig, 'Head', [{ axis: [0, 1, 0], angle: Math.sin(elapsed * 0.85) * 0.08 }], blend);
      }
    } else if (state === 'jump' || state === 'fall') {
      const isRising = state === 'jump';
      inner.position.y = baseY + (isRising ? 0.02 : -0.02);
      const liftT = THREE.MathUtils.clamp(vy / 7.4, -1, 1);

      setBonePose(group, rig, 'Hip', [{ axis: [0, 0, 1], angle: mem.bank * 0.5 }], blend);
      if (isRising) {
        // Zelda upward spring leap: one high driven knee, trailing extended push leg, opposite arm reaching up
        setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: -0.92 }], blend);
        setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 1.24 }], blend);
        setBonePose(group, rig, 'L_Foot', [{ axis: [1, 0, 0], angle: 0.28 }], blend);
        setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: 0.34 }], blend);
        setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.42 }], blend);
        setBonePose(group, rig, 'R_Foot', [{ axis: [1, 0, 0], angle: 0.35 }], blend);
        setBonePose(
          group,
          rig,
          'R_Upperarm',
          [
            { axis: [0, 0, 1], angle: -0.25 },
            { axis: [1, 0, 0], angle: -1.15 }
          ],
          blend
        );
        setBonePose(
          group,
          rig,
          'L_Upperarm',
          [
            { axis: [0, 0, 1], angle: -0.32 },
            { axis: [1, 0, 0], angle: 0.48 }
          ],
          blend
        );
        setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.75 }], blend);
        setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.45 }], blend);
        setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: 0.14 }], blend);
        setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: -0.14 }], blend);
      } else {
        // Descending fall pose: knees braced for landing, arms flared outward for air balance
        const flutter = Math.sin(elapsed * 12) * 0.08;
        setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: -0.52 }], blend);
        setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: -0.34 }], blend);
        setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.78 }], blend);
        setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.62 }], blend);
        setBonePose(
          group,
          rig,
          'L_Upperarm',
          [
            { axis: [0, 0, 1], angle: -0.22 + flutter },
            { axis: [1, 0, 0], angle: -0.42 }
          ],
          blend
        );
        setBonePose(
          group,
          rig,
          'R_Upperarm',
          [
            { axis: [0, 0, 1], angle: 0.22 - flutter },
            { axis: [1, 0, 0], angle: -0.38 }
          ],
          blend
        );
        setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.55 }], blend);
        setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.55 }], blend);
        setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: 0.2 - liftT * 0.05 }], blend);
        setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: 0.08 }], blend);
      }
    } else if (state === 'pivot') {
      // Sharp 180-degree Zelda Skid-Turn: low stance, braking lead leg, wide flung arms
      inner.position.y = baseY - 0.14 - landSquash * 0.08;
      const d = pivotDir;
      setBonePose(
        group,
        rig,
        'Hip',
        [
          { axis: [0, 0, 1], angle: -d * 0.28 },
          { axis: [0, 1, 0], angle: -d * 0.24 }
        ],
        blend
      );
      setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: d > 0 ? -0.78 : 0.34 }], blend);
      setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: d > 0 ? 0.34 : -0.78 }], blend);
      setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: d > 0 ? 0.52 : 0.88 }], blend);
      setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: d > 0 ? 0.88 : 0.52 }], blend);
      setBonePose(
        group,
        rig,
        'L_Upperarm',
        [
          { axis: [0, 0, 1], angle: -0.18 },
          { axis: [1, 0, 0], angle: d > 0 ? 0.45 : -0.68 }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'R_Upperarm',
        [
          { axis: [0, 0, 1], angle: 0.18 },
          { axis: [1, 0, 0], angle: d > 0 ? -0.68 : 0.45 }
        ],
        blend
      );
      setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.6 }], blend);
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.6 }], blend);
      setBonePose(
        group,
        rig,
        'Spine01',
        [
          { axis: [1, 0, 0], angle: 0.22 },
          { axis: [0, 1, 0], angle: d * 0.36 }
        ],
        blend
      );
      setBonePose(group, rig, 'NeckTwist01', [{ axis: [0, 1, 0], angle: d * 0.22 }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: -0.14 }], blend);
    } else if (state === 'stop') {
      // Abrupt stop braking settle: staggered stance + subtle backward momentum absorb
      inner.position.y = baseY - 0.06 - landSquash * 0.1;
      setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: -0.44 }], blend);
      setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: 0.26 }], blend);
      setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.42 }], blend);
      setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.34 }], blend);
      setBonePose(
        group,
        rig,
        'L_Upperarm',
        [
          { axis: [0, 0, 1], angle: -0.42 },
          { axis: [1, 0, 0], angle: 0.25 }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'R_Upperarm',
        [
          { axis: [0, 0, 1], angle: 0.42 },
          { axis: [1, 0, 0], angle: -0.32 }
        ],
        blend
      );
      setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.58 }], blend);
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.58 }], blend);
      setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: -0.06 }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: 0.05 }], blend);
    } else if (state === 'interact') {
      inner.position.y = baseY + Math.sin(elapsed * 2.2) * 0.01;
      const reach = Math.sin(elapsed * 4.5) * 0.12;
      setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: 0.08 }], blend);
      setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: -0.14 }], blend);
      setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.08 }], blend);
      setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.14 }], blend);
      setBonePose(
        group,
        rig,
        'R_Upperarm',
        [
          { axis: [0, 0, 1], angle: 0.36 },
          { axis: [1, 0, 0], angle: -0.92 + reach }
        ],
        blend
      );
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.42 }], blend);
      setBonePose(
        group,
        rig,
        'L_Upperarm',
        [
          { axis: [0, 0, 1], angle: -0.58 },
          { axis: [1, 0, 0], angle: 0.18 }
        ],
        blend
      );
      setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.25 }], blend);
      setBonePose(
        group,
        rig,
        'Spine01',
        [
          { axis: [1, 0, 0], angle: 0.16 },
          { axis: [0, 1, 0], angle: -0.16 }
        ],
        blend
      );
      setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: 0.06 }], blend);
    } else if (state === 'wave') {
      inner.position.y = baseY + Math.sin(elapsed * 2.2) * 0.012;
      const waveOsc = Math.sin(elapsed * 5.8) * 0.34;
      setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: 0.03 }], blend);
      setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: -0.03 }], blend);
      setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.05 }], blend);
      setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.05 }], blend);
      setBonePose(
        group,
        rig,
        'L_Upperarm',
        [
          { axis: [0, 0, 1], angle: -0.58 },
          { axis: [1, 0, 0], angle: Math.sin(elapsed * 1.9) * 0.04 }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'R_Upperarm',
        [
          { axis: [0, 0, 1], angle: -1.68 },
          { axis: [1, 0, 0], angle: -0.45 + waveOsc * 0.12 }
        ],
        blend
      );
      setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.22 }], blend);
      setBonePose(
        group,
        rig,
        'R_Forearm',
        [
          { axis: [1, 0, 0], angle: -0.72 },
          { axis: [0, 0, 1], angle: waveOsc * 0.65 }
        ],
        blend
      );
      setBonePose(group, rig, 'Spine01', [{ axis: [0, 0, 1], angle: Math.sin(elapsed * 1.9) * 0.04 }], blend);
      setBonePose(
        group,
        rig,
        'Head',
        [
          { axis: [0, 1, 0], angle: Math.sin(elapsed * 1.2) * 0.12 },
          { axis: [0, 0, 1], angle: 0.07 }
        ],
        blend
      );
    } else if (state === 'cast') {
      inner.position.y = baseY + Math.sin(elapsed * 1.8) * 0.014;
      const chant = Math.sin(elapsed * 3.2);
      setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: 0.05 }], blend);
      setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: -0.05 }], blend);
      setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.08 }], blend);
      setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.08 }], blend);
      setBonePose(
        group,
        rig,
        'L_Upperarm',
        [
          { axis: [0, 0, 1], angle: -0.22 },
          { axis: [1, 0, 0], angle: -0.95 + chant * 0.22 }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'R_Upperarm',
        [
          { axis: [0, 0, 1], angle: 0.22 },
          { axis: [1, 0, 0], angle: -1.1 - chant * 0.22 }
        ],
        blend
      );
      setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.48 }], blend);
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.52 }], blend);
      setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: 0.06 + chant * 0.05 }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [0, 1, 0], angle: Math.sin(elapsed * 0.9) * 0.14 }], blend);
    } else if (state === 'sleep') {
      inner.position.y = baseY;
      const nod = Math.sin(elapsed * 1.1) * 0.06;
      setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: 0 }], blend);
      setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: 0 }], blend);
      setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.06 }], blend);
      setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.06 }], blend);
      setBonePose(group, rig, 'L_Upperarm', [{ axis: [0, 0, 1], angle: -0.62 }], blend);
      setBonePose(group, rig, 'R_Upperarm', [{ axis: [0, 0, 1], angle: 0.62 }], blend);
      setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.35 }], blend);
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.35 }], blend);
      setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: 0.16 + nod * 0.3 }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: 0.28 + nod }], blend);
    } else if (state === 'look_around') {
      const scan = Math.sin(elapsed * 1.45);
      inner.position.y = baseY + Math.sin(elapsed * 2.0) * 0.01;
      setBonePose(group, rig, 'Spine01', [{ axis: [0, 1, 0], angle: scan * 0.22 }], blend);
      setBonePose(group, rig, 'NeckTwist01', [{ axis: [0, 1, 0], angle: scan * 0.34 }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [0, 1, 0], angle: scan * 0.45 }, { axis: [1, 0, 0], angle: -0.06 }], blend);
      setBonePose(group, rig, 'L_Upperarm', [{ axis: [0, 0, 1], angle: -0.35 }], blend);
      setBonePose(group, rig, 'R_Upperarm', [{ axis: [0, 0, 1], angle: 0.38 }, { axis: [1, 0, 0], angle: -0.45 }], blend);
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.82 }], blend);
    } else if (state === 'talk') {
      const g1 = Math.sin(elapsed * 4.4);
      const g2 = Math.cos(elapsed * 3.1);
      inner.position.y = baseY + Math.abs(g1) * 0.012;
      setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: 0.06 }, { axis: [0, 1, 0], angle: g2 * 0.12 }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: g1 * 0.1 }, { axis: [0, 1, 0], angle: g2 * 0.18 }], blend);
      setBonePose(group, rig, 'L_Upperarm', [{ axis: [0, 0, 1], angle: -0.38 }, { axis: [1, 0, 0], angle: -0.52 + g1 * 0.24 }], blend);
      setBonePose(group, rig, 'R_Upperarm', [{ axis: [0, 0, 1], angle: 0.38 }, { axis: [1, 0, 0], angle: -0.58 - g2 * 0.26 }], blend);
      setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.76 + g2 * 0.22 }], blend);
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.78 + g1 * 0.22 }], blend);
    } else if (state === 'stretch') {
      const st = Math.sin(elapsed * 2.2) * 0.5 + 0.5;
      inner.position.y = baseY + st * 0.025;
      setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: -0.14 * st }], blend);
      setBonePose(group, rig, 'L_Upperarm', [{ axis: [0, 0, 1], angle: -0.3 - st * 1.1 }, { axis: [1, 0, 0], angle: -1.4 * st }], blend);
      setBonePose(group, rig, 'R_Upperarm', [{ axis: [0, 0, 1], angle: 0.3 + st * 1.1 }, { axis: [1, 0, 0], angle: -1.4 * st }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: -0.18 * st }], blend);
    } else if (state === 'salute') {
      const nod = Math.sin(elapsed * 2.6) * 0.05;
      inner.position.y = baseY;
      setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: -0.05 }], blend);
      setBonePose(group, rig, 'R_Upperarm', [{ axis: [0, 0, 1], angle: 0.15 }, { axis: [1, 0, 0], angle: -1.15 }], blend);
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.35 }], blend);
      setBonePose(group, rig, 'L_Upperarm', [{ axis: [0, 0, 1], angle: -0.28 }, { axis: [1, 0, 0], angle: 0.12 }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: nod }], blend);
    } else if (state === 'attack_sword_1' || state === 'attack_sword_2' || state === 'attack_sword_3') {
      const p = THREE.MathUtils.clamp(opts.attackProgress ?? 0.5, 0, 1);
      const ease = Math.sin(p * Math.PI);
      const isCombo2 = state === 'attack_sword_2';
      const isCombo3 = state === 'attack_sword_3';
      const sweep = isCombo2 ? 1.5 - p * 3.0 : -1.5 + p * 3.0;
      inner.position.y = baseY - (isCombo3 ? 0.12 * (1 - ease) : 0.08 * ease);
      setBonePose(
        group,
        rig,
        'Hip',
        [
          { axis: [0, 1, 0], angle: isCombo3 ? p * Math.PI * 2 : sweep * 0.38 },
          { axis: [1, 0, 0], angle: 0.18 * ease }
        ],
        Math.min(1, blend * 1.4)
      );
      setBonePose(
        group,
        rig,
        'Spine01',
        [
          { axis: [1, 0, 0], angle: 0.28 * ease },
          { axis: [0, 1, 0], angle: isCombo3 ? 0.45 : sweep * 0.52 }
        ],
        Math.min(1, blend * 1.4)
      );
      setBonePose(
        group,
        rig,
        'R_Upperarm',
        [
          { axis: [1, 0, 0], angle: isCombo3 ? -1.3 : -1.18 + Math.abs(sweep) * 0.25 },
          { axis: [0, 1, 0], angle: sweep * 0.72 },
          { axis: [0, 0, 1], angle: isCombo3 ? 1.35 : 0.75 }
        ],
        Math.min(1, blend * 1.5)
      );
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.35 }], Math.min(1, blend * 1.5));
      setBonePose(
        group,
        rig,
        'L_Upperarm',
        [
          { axis: [0, 0, 1], angle: -0.68 },
          { axis: [1, 0, 0], angle: 0.35 - sweep * 0.25 }
        ],
        blend
      );
      setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: -0.58 * ease }], blend);
      setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: 0.45 * ease }], blend);
      setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.65 * ease }], blend);
      setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.32 * ease }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: -0.1 * ease }], blend);
    } else if (state === 'attack_unarmed_1' || state === 'attack_unarmed_2' || state === 'attack_unarmed_3') {
      const p = THREE.MathUtils.clamp(opts.attackProgress ?? 0.5, 0, 1);
      const thrust = Math.sin(p * Math.PI);
      const isLeft = state === 'attack_unarmed_2';
      const isKick = state === 'attack_unarmed_3';
      inner.position.y = baseY + (isKick ? thrust * 0.28 : -thrust * 0.08);
      if (isKick) {
        setBonePose(group, rig, 'Hip', [{ axis: [0, 1, 0], angle: -0.65 * thrust }, { axis: [0, 0, 1], angle: -0.25 * thrust }], Math.min(1, blend * 1.5));
        setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: -1.48 * thrust }], Math.min(1, blend * 1.5));
        setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.18 }], Math.min(1, blend * 1.5));
        setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: 0.24 * thrust }], blend);
        setBonePose(group, rig, 'L_Upperarm', [{ axis: [0, 0, 1], angle: -0.82 }, { axis: [1, 0, 0], angle: -0.45 }], blend);
        setBonePose(group, rig, 'R_Upperarm', [{ axis: [0, 0, 1], angle: 0.82 }, { axis: [1, 0, 0], angle: 0.45 }], blend);
      } else {
        const sign = isLeft ? -1 : 1;
        setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: 0.24 * thrust }, { axis: [0, 1, 0], angle: -sign * 0.62 * thrust }], Math.min(1, blend * 1.5));
        setBonePose(group, rig, isLeft ? 'L_Upperarm' : 'R_Upperarm', [{ axis: [1, 0, 0], angle: -1.52 * thrust }, { axis: [0, 0, 1], angle: sign * 0.12 }], Math.min(1, blend * 1.5));
        setBonePose(group, rig, isLeft ? 'L_Forearm' : 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.1 }], Math.min(1, blend * 1.5));
        setBonePose(group, rig, isLeft ? 'R_Upperarm' : 'L_Upperarm', [{ axis: [1, 0, 0], angle: 0.35 }, { axis: [0, 0, 1], angle: -sign * 0.4 }], blend);
        setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: -0.52 * thrust }], blend);
        setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: 0.44 * thrust }], blend);
      }
    } else if (state === 'attack_magic') {
      const p = THREE.MathUtils.clamp(opts.attackProgress ?? 0.5, 0, 1);
      const pulse = Math.sin(p * Math.PI);
      inner.position.y = baseY + pulse * 0.12;
      setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: -0.14 * pulse }], Math.min(1, blend * 1.4));
      setBonePose(group, rig, 'L_Upperarm', [{ axis: [0, 0, 1], angle: -0.45 }, { axis: [1, 0, 0], angle: -1.35 * pulse - 0.3 }], Math.min(1, blend * 1.4));
      setBonePose(group, rig, 'R_Upperarm', [{ axis: [0, 0, 1], angle: 0.45 }, { axis: [1, 0, 0], angle: -1.35 * pulse - 0.3 }], Math.min(1, blend * 1.4));
      setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.25 }], blend);
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.25 }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: -0.16 * pulse }], blend);
    } else if (state === 'hurt') {
      inner.position.y = baseY - 0.08;
      setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: -0.34 }], Math.min(1, blend * 1.5));
      setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: -0.28 }], Math.min(1, blend * 1.5));
      setBonePose(group, rig, 'L_Upperarm', [{ axis: [0, 0, 1], angle: -0.78 }, { axis: [1, 0, 0], angle: 0.32 }], blend);
      setBonePose(group, rig, 'R_Upperarm', [{ axis: [0, 0, 1], angle: 0.78 }, { axis: [1, 0, 0], angle: 0.32 }], blend);
    } else if (state === 'walk' || state === 'jog' || state === 'run') {
      // 1D Continuous Gait Blend-Space: 0 = Walk (<=2.6), 1 = Jog (~5.4), 2 = Zelda Sprint (>=8.6)
      const targetGait =
        speed <= 2.6
          ? 0
          : speed <= 5.4
          ? (speed - 2.6) / 2.8
          : 1 + Math.min(1, (speed - 5.4) / 3.2);
      mem.gaitBlend = lerp(mem.gaitBlend, targetGait, Math.min(1, dt * 9));
      const g = mem.gaitBlend;
      const p = sampleGaitParams(g);

      mem.cyclePhase = (mem.cyclePhase + dt * p.strideFreq) % (Math.PI * 2);
      const ph = mem.cyclePhase;
      const s = Math.sin(ph);

      // Fire footstep SFX/dust event cleanly at zero-crossings
      const curSign = s >= 0 ? 1 : -1;
      if (curSign !== mem.lastSinSign) {
        mem.lastSinSign = curSign;
        opts.onFootstep?.();
      }

      // Asymmetric thigh swing (forward drive reaches further than rear push-off)
      const lSin = Math.sin(ph);
      const rSin = Math.sin(ph + Math.PI);
      const lThigh = lSin > 0 ? lSin * p.legBack : lSin * p.legFwd;
      const rThigh = rSin > 0 ? rSin * p.legBack : rSin * p.legFwd;

      // Knee flexion folds heel sharply during recovery swing, cushions slightly on stance contact
      const lKneeSwing = Math.max(0, Math.sin(ph + 0.55)) * p.kneePeak;
      const lKneeStance = Math.max(0, -Math.sin(ph - 0.15)) * 0.18 * Math.min(1, g);
      const rKneeSwing = Math.max(0, Math.sin(ph + Math.PI + 0.55)) * p.kneePeak;
      const rKneeStance = Math.max(0, -Math.sin(ph + Math.PI - 0.15)) * 0.18 * Math.min(1, g);

      const lKnee = p.kneeBase + lKneeSwing + lKneeStance + landSquash * 0.62;
      const rKnee = p.kneeBase + rKneeSwing + rKneeStance + landSquash * 0.62;

      // Ankle dorsiflexion & toe push-off
      const lFoot = Math.sin(ph + 0.35) * p.footPitchAmp;
      const rFoot = Math.sin(ph + Math.PI + 0.35) * p.footPitchAmp;
      const lToe = Math.max(0, Math.sin(ph - 0.25)) * p.toeAmp;
      const rToe = Math.max(0, Math.sin(ph + Math.PI - 0.25)) * p.toeAmp;

      // Walk vaults slightly high mid-stance, Jog/Sprint absorbs low on stance & pops upward in flight
      const walkBounce = Math.abs(Math.cos(ph)) * 0.032;
      const runBounce = -Math.abs(Math.sin(ph)) * 0.055 + 0.05;
      const bounceY = lerp(walkBounce, runBounce, Math.min(1, g * 1.15));
      inner.position.y = baseY + bounceY - landSquash * 0.16;

      // CONTRALATERAL ARM DRIVE: lSin > 0 -> Left leg BACK (+X rot) -> Left arm FORWARD (-X rot)!
      const lArmPitch = lSin > 0 ? -lSin * p.armFwd : -lSin * p.armBack;
      const rArmPitch = rSin > 0 ? -rSin * p.armFwd : -rSin * p.armBack;
      const lForearm = p.elbowBend - Math.max(0, lSin) * p.elbowSwing;
      const rForearm = p.elbowBend - Math.max(0, rSin) * p.elbowSwing;

      // Lateral turn flare + landing squash arm balance flare
      const flare = landSquash * 0.28 + Math.abs(mem.bank) * 0.35;

      // Curve banking & hip lateral weight shift
      setBonePose(
        group,
        rig,
        'Hip',
        [
          { axis: [0, 0, 1], angle: mem.bank + lSin * p.hipSway },
          { axis: [1, 0, 0], angle: landSquash * 0.12 }
        ],
        blend
      );
      // Pelvis counter-twist with advancing leg (+X left hip moves forward -> -Y yaw)
      setBonePose(group, rig, 'Pelvis', [{ axis: [0, 1, 0], angle: lSin * p.hipTwist }], blend);

      // Lower & upper torso lean forward on Jog/Sprint + counter-twist shoulders toward swinging arm
      setBonePose(
        group,
        rig,
        'Waist',
        [
          { axis: [1, 0, 0], angle: p.waistLean + landSquash * 0.18 },
          { axis: [0, 0, 1], angle: mem.bank * 0.35 }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'Spine01',
        [
          { axis: [1, 0, 0], angle: p.chestLean * 0.55 },
          { axis: [0, 1, 0], angle: -lSin * p.chestTwist }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'Spine02',
        [
          { axis: [1, 0, 0], angle: p.chestLean * 0.45 },
          { axis: [0, 1, 0], angle: -lSin * (p.chestTwist * 0.5) + mem.lookYaw * 0.25 }
        ],
        blend
      );

      // Clavicle & shoulder athletic drive
      setBonePose(group, rig, 'L_Clavicle', [{ axis: [0, 1, 0], angle: -lSin * p.clavicleDrive }], blend);
      setBonePose(group, rig, 'R_Clavicle', [{ axis: [0, 1, 0], angle: lSin * p.clavicleDrive }], blend);

      // Counter-pitch neck & head so eyes stay level & scan ahead into turns
      const totalForwardPitch = p.waistLean + p.chestLean;
      setBonePose(
        group,
        rig,
        'NeckTwist01',
        [
          { axis: [1, 0, 0], angle: -totalForwardPitch * 0.42 },
          { axis: [0, 1, 0], angle: mem.lookYaw * 0.45 }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'Head',
        [
          { axis: [1, 0, 0], angle: -totalForwardPitch * 0.46 },
          { axis: [0, 1, 0], angle: mem.lookYaw * 0.55 + lSin * 0.04 },
          { axis: [0, 0, 1], angle: -mem.bank * 0.4 }
        ],
        blend
      );

      // Arms (with outward pouch clearance on left hip & subtle cross-chest swing at Sprint)
      const chestCross = g > 0.6 ? Math.min(0.06, (g - 0.6) * 0.045) : 0;
      const pouchClearance = Math.max(0, 1 - Math.abs(lSin) * 1.6) * 0.1;
      setBonePose(
        group,
        rig,
        'L_Upperarm',
        [
          { axis: [0, 0, 1], angle: -p.armTuck + flare + pouchClearance - Math.max(0, lSin) * chestCross },
          { axis: [1, 0, 0], angle: lArmPitch }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'R_Upperarm',
        [
          { axis: [0, 0, 1], angle: p.armTuck - flare + Math.max(0, rSin) * chestCross },
          { axis: [1, 0, 0], angle: rArmPitch }
        ],
        blend
      );
      setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: lForearm }], blend);
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: rForearm }], blend);
      setBonePose(group, rig, 'L_Hand', [{ axis: [1, 0, 0], angle: g > 1.1 ? -0.15 : 0 }], blend);
      setBonePose(group, rig, 'R_Hand', [{ axis: [1, 0, 0], angle: g > 1.1 ? -0.15 : 0 }], blend);

      // Legs + Feet + Toes
      setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: lThigh - landSquash * 0.25 }], blend);
      setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: rThigh - landSquash * 0.25 }], blend);
      setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: lKnee }], blend);
      setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: rKnee }], blend);
      setBonePose(group, rig, 'L_Foot', [{ axis: [1, 0, 0], angle: lFoot }], blend);
      setBonePose(group, rig, 'R_Foot', [{ axis: [1, 0, 0], angle: rFoot }], blend);
      setBonePose(group, rig, 'L_ToeBase', [{ axis: [1, 0, 0], angle: lToe }], blend);
      setBonePose(group, rig, 'R_ToeBase', [{ axis: [1, 0, 0], angle: rToe }], blend);
    } else {
      // Natural 'idle' breathing + idle turn-in-place stepping + landing settle
      const breath = Math.sin(elapsed * 2.1);
      const sway = Math.sin(elapsed * 1.1) * 0.03;
      const idleTurnMag = Math.min(1, Math.abs(turnRate) / 4.5);
      const turnStep = idleTurnMag > 0.14 ? Math.sin(elapsed * 11.5) * 0.24 * idleTurnMag : 0;

      inner.position.y = baseY + breath * 0.01 - landSquash * 0.16;
      setBonePose(group, rig, 'Hip', [{ axis: [0, 0, 1], angle: turnStep * 0.08 }], blend);
      setBonePose(
        group,
        rig,
        'L_Upperarm',
        [
          { axis: [0, 0, 1], angle: -0.32 + landSquash * 0.25 },
          { axis: [1, 0, 0], angle: breath * 0.035 - turnStep * 0.5 }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'R_Upperarm',
        [
          { axis: [0, 0, 1], angle: 0.42 - landSquash * 0.25 },
          { axis: [1, 0, 0], angle: -breath * 0.035 + turnStep * 0.5 }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'L_Forearm',
        [
          { axis: [0, 0, 1], angle: 0.12 },
          { axis: [1, 0, 0], angle: -0.22 - landSquash * 0.35 }
        ],
        blend
      );
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.22 - landSquash * 0.35 }], blend);
      setBonePose(
        group,
        rig,
        'L_Thigh',
        [{ axis: [1, 0, 0], angle: sway + Math.min(0, turnStep) - landSquash * 0.35 }],
        blend
      );
      setBonePose(
        group,
        rig,
        'R_Thigh',
        [{ axis: [1, 0, 0], angle: -sway - Math.max(0, turnStep) - landSquash * 0.35 }],
        blend
      );
      setBonePose(
        group,
        rig,
        'L_Calf',
        [{ axis: [1, 0, 0], angle: 0.05 + Math.max(0, -turnStep) * 1.2 + landSquash * 0.65 }],
        blend
      );
      setBonePose(
        group,
        rig,
        'R_Calf',
        [{ axis: [1, 0, 0], angle: 0.05 + Math.max(0, turnStep) * 1.2 + landSquash * 0.65 }],
        blend
      );
      setBonePose(
        group,
        rig,
        'Spine01',
        [
          { axis: [1, 0, 0], angle: breath * 0.025 + landSquash * 0.22 },
          { axis: [0, 1, 0], angle: mem.lookYaw * 0.2 }
        ],
        blend
      );
      setBonePose(group, rig, 'NeckTwist01', [{ axis: [0, 1, 0], angle: mem.lookYaw * 0.35 }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [0, 1, 0], angle: mem.lookYaw * 0.45 }], blend);
    }

    const cape = group.userData.clothCape as THREE.Group | undefined;
    if (cape) {
      animateClothCape(cape, group, speed, elapsed, flying, vy, turnRate);
    }
    return;
  }

  // Custom static GLB (e.g., Genie or procedural fallback)
  if (group.userData.isCustomGlb && group.userData.innerModel) {
    const inner = group.userData.innerModel as THREE.Object3D;
    const baseY = typeof inner.userData.baseY === 'number' ? inner.userData.baseY : 0;
    if (state === 'sit') {
      inner.position.y = baseY - 0.18;
      inner.rotation.z = Math.sin(elapsed * 0.9) * 0.025;
      inner.rotation.x = 0.06;
    } else if (state === 'walk' || state === 'jog' || state === 'run') {
      const bobFreq = state === 'walk' ? 6.5 : 10;
      const bobAmp = state === 'walk' ? 0.04 : 0.08;
      inner.rotation.x = state === 'run' ? 0.16 : 0.05;
      inner.position.y = baseY + Math.abs(Math.sin(elapsed * bobFreq)) * bobAmp;
      inner.rotation.z = Math.sin(elapsed * bobFreq) * (state === 'walk' ? 0.03 : 0.06) + mem.bank * 0.4;
    } else if (state === 'wave' || state === 'cast') {
      inner.rotation.x = 0;
      inner.position.y = baseY + Math.sin(elapsed * 2.6) * 0.08;
      inner.rotation.y = Math.sin(elapsed * 1.4) * 0.12;
      inner.rotation.z = Math.sin(elapsed * 2.2) * 0.04;
    } else if (state === 'talk' || state === 'salute') {
      inner.rotation.x = state === 'salute' ? 0.07 : Math.sin(elapsed * 3.8) * 0.05;
      inner.position.y = baseY + Math.abs(Math.sin(elapsed * 3.6)) * 0.035;
      inner.rotation.y = Math.sin(elapsed * 2.4) * 0.16;
      inner.rotation.z = Math.cos(elapsed * 2.9) * 0.045;
    } else if (state === 'look_around' || state === 'stretch') {
      inner.rotation.x = state === 'stretch' ? -0.06 * (Math.sin(elapsed * 1.9) * 0.5 + 0.5) : 0;
      inner.position.y = baseY + Math.sin(elapsed * 2.0) * 0.03;
      inner.rotation.y = Math.sin(elapsed * 1.35) * 0.24;
      inner.rotation.z = Math.sin(elapsed * 1.6) * 0.035;
    } else {
      inner.rotation.x = 0;
      inner.position.y = baseY + Math.sin(elapsed * 2.2) * 0.025;
      inner.rotation.y = Math.sin(elapsed * 0.9) * 0.06;
      inner.rotation.z = 0;
    }
    const cape = group.userData.clothCape as THREE.Group | undefined;
    if (cape) animateClothCape(cape, group, speed, elapsed, flying, vy, turnRate);
    return;
  }

  const limbs = group.userData.limbs as Record<string, THREE.Object3D | undefined> | undefined;
  if (!limbs) return;

  if (state === 'sit') {
    if (limbs.leftLeg) limbs.leftLeg.rotation.x = -Math.PI * 0.42;
    if (limbs.rightLeg) limbs.rightLeg.rotation.x = -Math.PI * 0.42;
    if (limbs.leftArm) limbs.leftArm.rotation.x = -0.28;
    if (limbs.rightArm) limbs.rightArm.rotation.x = -0.28;
    return;
  }

  const moving = state === 'walk' || state === 'jog' || state === 'run';
  const freq = state === 'run' ? 12.6 : state === 'jog' ? 9.8 : 6.6;
  const swing = moving ? Math.sin(elapsed * freq) * 0.58 : Math.sin(elapsed * 2.1) * 0.04;
  if (limbs.leftLeg) limbs.leftLeg.rotation.x = swing;
  if (limbs.rightLeg) limbs.rightLeg.rotation.x = -swing;
  if (limbs.leftArm) limbs.leftArm.rotation.x = -swing * 0.85;
  if (limbs.rightArm) limbs.rightArm.rotation.x = swing * 0.85;
}
