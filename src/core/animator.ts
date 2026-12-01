import type { NpcMotion } from './npcMotion';
import type { CombatAttack } from './combatSkills';
import * as THREE from 'three';
import type { RigData } from './modelLoader';
import { animateClothCape } from './cape';
import type { AladdinMotion } from './aladdinMotion';

export type AnimState =
  | 'idle'
  | 'walk'
  | 'jog'
  | 'run'
  | 'swim'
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
  stopping?: boolean;
  vy?: number;
  turnRate?: number;
  turnInputDelta?: number;
  pivotTimer?: number;
  pivotDir?: number;
  landTimer?: number;
  landImpact?: number;
  attackProgress?: number;
  attackKind?: CombatAttack;
  elapsed: number;
  dt?: number;
  sitting?: boolean;
  flying?: boolean;
  onFootstep?: () => void;
}

interface AnimMemory {
  cyclePhase: number;
  gaitBlend: number;
  locoAmp: number;
  bank: number;
  lookYaw: number;
  lastSinSign: number;
  lastState: AnimState;
  stopLeadSide: number;
  activeAction?: THREE.AnimationAction | null;
}

const CLIP_ALIASES: Record<AnimState, string[]> = {
  idle: ['idle', 'stand', 'breath'],
  walk: ['walk', 'stroll'],
  jog: ['jog', 'run', 'trot'],
  run: ['sprint', 'run', 'dash', 'fast_run'],
  swim: ['swim', 'breaststroke'],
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
      locoAmp: 0,
      bank: 0,
      lookYaw: 0,
      lastSinSign: 1,
      lastState: 'idle',
      stopLeadSide: 1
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

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Splits a normalized [0, 1] combat swing progress into distinct biomechanics:
 * - windup: anticipation coil [0..0.24]
 * - strike: explosive snap & extension [0.24..0.54] (peak contact at ~0.44)
 * - recovery: follow-through return [0.54..1.0]
 */
function sampleCombatEnvelope(p: number): { wind: number; strike: number; reach: number; sweep01: number } {
  const clamped = Math.max(0, Math.min(1, p));
  const windUp = clamped <= 0.24 ? smoothstep01(clamped / 0.24) : 1 - smoothstep01((clamped - 0.24) / 0.14);
  const strike =
    clamped < 0.22
      ? 0
      : clamped <= 0.44
      ? smoothstep01((clamped - 0.22) / 0.22)
      : clamped <= 0.56
      ? 1
      : 1 - smoothstep01((clamped - 0.56) / 0.44);
  const sweep01 =
    clamped <= 0.24
      ? 0
      : clamped <= 0.54
      ? smoothstep01((clamped - 0.24) / 0.30)
      : 1 - smoothstep01((clamped - 0.54) / 0.46) * 0.25;
  const reach = clamped <= 0.54 ? smoothstep01(clamped / 0.44) : 1 - smoothstep01((clamped - 0.54) / 0.46);
  return { wind: windUp, strike, reach, sweep01 };
}

/**
 * Computes piecewise continuous parameters across Walk (0) -> Jog (1) -> Zelda Sprint (2).
 */
function sampleGaitParams(gait: number) {
  if (gait <= 1) {
    const t = Math.max(0, Math.min(1, gait));
    return {
      strideLength: lerp(1.92, 2.92, t),
      legFwd: lerp(0.42, 0.68, t),
      legBack: lerp(0.32, 0.54, t),
      kneePeak: lerp(0.58, 1.02, t),
      kneeBase: lerp(0.05, 0.12, t),
      armFwd: lerp(0.34, 0.72, t),
      armBack: lerp(0.26, 0.58, t),
      armTuck: lerp(0.38, 0.36, t),
      elbowBend: lerp(-0.22, -0.98, t),
      elbowSwing: lerp(0.14, 0.40, t),
      waistLean: lerp(0.025, 0.085, t),
      chestLean: lerp(0.025, 0.085, t),
      hipTwist: lerp(0.065, 0.115, t),
      chestTwist: lerp(0.095, 0.175, t),
      clavicleDrive: lerp(0.035, 0.085, t),
      footPitchAmp: lerp(0.20, 0.32, t),
      toeAmp: lerp(0.20, 0.30, t),
      hipSway: lerp(0.028, 0.018, t)
    };
  }
  const t = Math.max(0, Math.min(1, gait - 1));
  return {
    strideLength: lerp(2.92, 3.72, t),
    legFwd: lerp(0.68, 0.94, t),
    legBack: lerp(0.54, 0.74, t),
    kneePeak: lerp(1.02, 1.38, t),
    kneeBase: lerp(0.12, 0.20, t),
    armFwd: lerp(0.72, 0.98, t),
    armBack: lerp(0.58, 0.80, t),
    armTuck: lerp(0.36, 0.32, t),
    elbowBend: lerp(-0.98, -1.36, t),
    elbowSwing: lerp(0.40, 0.58, t),
    waistLean: lerp(0.085, 0.16, t),
    chestLean: lerp(0.085, 0.18, t),
    hipTwist: lerp(0.115, 0.16, t),
    chestTwist: lerp(0.175, 0.24, t),
    clavicleDrive: lerp(0.085, 0.14, t),
    footPitchAmp: lerp(0.32, 0.44, t),
    toeAmp: lerp(0.30, 0.38, t),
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
  if (state === 'swim') {
    if (mem.lastState !== 'swim') mem.cyclePhase = 0;
    const cadence = THREE.MathUtils.lerp(2.7, 5.2, Math.min(1, speed / 2.1));
    mem.cyclePhase = (mem.cyclePhase + dt * cadence) % (Math.PI * 2);
  }
  const stroke = state === 'swim' ? Math.sin(mem.cyclePhase) : 0;
  if (state === 'stop' && mem.lastState !== 'stop') {
    mem.stopLeadSide = Math.sin(mem.cyclePhase) >= 0 ? 1 : -1;
  }
  if (state !== 'walk' && state !== 'jog' && state !== 'run') {
    mem.locoAmp = lerp(mem.locoAmp, state === 'stop' ? 0.45 : 0, Math.min(1, dt * 10));
    mem.gaitBlend = lerp(mem.gaitBlend, 0, Math.min(1, dt * 6));
  }
  mem.lastState = state;

  const npcMotion = group.userData.npcMotion as NpcMotion | undefined;
  if (npcMotion?.play(group, state, dt, opts)) return;

  const heroMotion = group.userData.heroMotion as AladdinMotion | undefined;
  if (heroMotion?.play(state, speed, dt, opts)) {
    const cape = group.userData.clothCape as THREE.Group | undefined;
    if (cape) animateClothCape(cape, group, speed, elapsed, flying, vy, turnRate);
    return;
  }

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

    if (state === 'swim') {
      const moving = speed > 0.25;
      const sweep = (stroke + 1) * 0.5;
      const kick = (1 + Math.cos(mem.cyclePhase)) * 0.5;
      const shoulderPitch = moving ? -0.85 - sweep * 1.35 : -0.92 - sweep * 0.45;
      const shoulderSpread = moving ? 0.3 + (1 - sweep) * 0.9 : 0.7 + sweep * 0.24;
      inner.position.y = baseY;
      inner.rotation.x = 0;
      inner.rotation.z = 0;
      setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: -0.13 - stroke * 0.05 }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: -0.27 - stroke * 0.06 }], blend);
      for (const [side, sign] of [['L', -1], ['R', 1]] as const) {
        setBonePose(group, rig, `${side}_Upperarm`, [
          { axis: [1, 0, 0], angle: shoulderPitch },
          { axis: [0, 0, 1], angle: sign * shoulderSpread }
        ], blend);
        setBonePose(group, rig, `${side}_Forearm`, [{ axis: [1, 0, 0], angle: -0.24 - (1 - sweep) * 0.88 }], blend);
        setBonePose(group, rig, `${side}_Thigh`, [
          { axis: [1, 0, 0], angle: -0.08 - kick * 0.42 },
          { axis: [0, 0, 1], angle: sign * (0.08 + kick * 0.28) }
        ], blend);
        setBonePose(group, rig, `${side}_Calf`, [{ axis: [1, 0, 0], angle: 0.1 + kick * 0.94 }], blend);
        setBonePose(group, rig, `${side}_Foot`, [{ axis: [1, 0, 0], angle: -0.22 - kick * 0.12 }], blend);
      }
    } else if (state === 'sit') {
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
      // Abrupt stop braking settle: preserves leading leg from prior stride & absorbs weight cleanly
      const lead = mem.stopLeadSide || 1;
      const damp = Math.max(0.25, Math.min(1, speed / 3.2 + 0.35));
      inner.position.y = baseY - 0.065 * damp - landSquash * 0.1;
      setBonePose(group, rig, 'Hip', [{ axis: [0, 0, 1], angle: mem.bank * 0.4 }], blend);
      setBonePose(group, rig, 'Pelvis', [{ axis: [0, 1, 0], angle: lead * 0.12 * damp }], blend);
      setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: (lead > 0 ? -0.44 : 0.24) * damp }], blend);
      setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: (lead > 0 ? 0.24 : -0.44) * damp }], blend);
      setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: (lead > 0 ? 0.42 : 0.30) * damp }], blend);
      setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: (lead > 0 ? 0.30 : 0.42) * damp }], blend);
      setBonePose(
        group,
        rig,
        'L_Upperarm',
        [
          { axis: [0, 0, 1], angle: -0.44 },
          { axis: [1, 0, 0], angle: (lead > 0 ? 0.26 : -0.32) * damp }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'R_Upperarm',
        [
          { axis: [0, 0, 1], angle: 0.44 },
          { axis: [1, 0, 0], angle: (lead > 0 ? -0.32 : 0.26) * damp }
        ],
        blend
      );
      setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.58 }], blend);
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.58 }], blend);
      setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: -0.05 * damp }, { axis: [0, 1, 0], angle: -lead * 0.14 * damp }], blend);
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
      const env = sampleCombatEnvelope(p);
      const isCombo2 = state === 'attack_sword_2';
      const isCombo3 = state === 'attack_sword_3';
      const strikeBlend = Math.min(1, blend * 1.75);

      if (isCombo3) {
        // Combo 3: Balanced crouching 360-degree spinning horizontal finisher
        const spinT = smoothstep01((p - 0.14) / 0.72);
        const dip = Math.sin(Math.min(1, p * 1.15) * Math.PI);
        inner.position.y = baseY - 0.11 * dip;
        setBonePose(
          group,
          rig,
          'Hip',
          [
            { axis: [0, 1, 0], angle: -env.wind * 0.48 + spinT * Math.PI * 2 },
            { axis: [1, 0, 0], angle: 0.22 * dip }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'Spine01',
          [
            { axis: [1, 0, 0], angle: 0.24 * dip },
            { axis: [0, 1, 0], angle: env.strike * 0.42 }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'R_Upperarm',
          [
            { axis: [0, 0, 1], angle: 1.48 },
            { axis: [1, 0, 0], angle: -0.32 - env.wind * 0.3 }
          ],
          strikeBlend
        );
        setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.18 }], strikeBlend);
        setBonePose(
          group,
          rig,
          'R_Hand',
          [
            { axis: [0, 1, 0], angle: -0.75 },
            { axis: [0, 0, 1], angle: 0.36 }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'L_Upperarm',
          [
            { axis: [0, 0, 1], angle: -1.12 },
            { axis: [1, 0, 0], angle: 0.22 }
          ],
          blend
        );
        setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.72 }], blend);
        setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: -0.42 * dip }], blend);
        setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: 0.28 * dip }], blend);
        setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.65 * dip }], blend);
        setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.45 * dip }], blend);
        setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: -0.14 * dip }], blend);
      } else if (isCombo2) {
        // Combo 2: Rising Backhand Slash (coil low left -> whip across chest open right)
        const swing = lerp(-1.05, 1.05, env.sweep01);
        inner.position.y = baseY - 0.08 * (1 - env.strike * 0.45);
        setBonePose(
          group,
          rig,
          'Hip',
          [
            { axis: [0, 1, 0], angle: 0.42 - env.sweep01 * 0.96 },
            { axis: [1, 0, 0], angle: 0.14 * env.reach }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'Spine01',
          [
            { axis: [1, 0, 0], angle: 0.26 * env.wind + 0.08 * env.strike },
            { axis: [0, 1, 0], angle: -swing * 0.56 }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'R_Upperarm',
          [
            { axis: [0, 0, 1], angle: lerp(0.32, 1.38, env.sweep01) },
            { axis: [1, 0, 0], angle: lerp(-0.98, -1.48, env.sweep01) },
            { axis: [0, 1, 0], angle: lerp(1.08, -0.78, env.sweep01) }
          ],
          strikeBlend
        );
        setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.28 - env.wind * 0.45 }], strikeBlend);
        setBonePose(group, rig, 'R_Hand', [{ axis: [0, 0, 1], angle: 0.55 }, { axis: [1, 0, 0], angle: -0.45 }], strikeBlend);
        setBonePose(
          group,
          rig,
          'L_Upperarm',
          [
            { axis: [0, 0, 1], angle: -0.78 },
            { axis: [1, 0, 0], angle: 0.28 + env.sweep01 * 0.22 }
          ],
          blend
        );
        setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.65 }], blend);
        setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: 0.34 * env.reach }], blend);
        setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: -0.52 * env.reach }], blend);
        setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.34 * env.reach }], blend);
        setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.58 * env.reach }], blend);
        setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: -0.1 * env.reach }], blend);
      } else {
        // Combo 1: Forehand Diagonal Slash (draw blade back-right -> whip across front left at shoulder/waist)
        inner.position.y = baseY - 0.09 * env.reach;
        setBonePose(
          group,
          rig,
          'Hip',
          [
            { axis: [0, 1, 0], angle: -0.48 + env.sweep01 * 1.02 },
            { axis: [1, 0, 0], angle: 0.16 * env.reach }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'Spine01',
          [
            { axis: [1, 0, 0], angle: 0.24 * env.reach },
            { axis: [0, 1, 0], angle: lerp(-0.52, 0.68, env.sweep01) }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'R_Upperarm',
          [
            { axis: [0, 0, 1], angle: lerp(1.45, 1.12, env.sweep01) },
            { axis: [1, 0, 0], angle: lerp(0.18, -1.36, env.sweep01) },
            { axis: [0, 1, 0], angle: lerp(-0.75, 0.96, env.sweep01) }
          ],
          strikeBlend
        );
        setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: lerp(-0.68, -0.22, env.sweep01) }], strikeBlend);
        setBonePose(
          group,
          rig,
          'R_Hand',
          [
            { axis: [0, 0, 1], angle: 0.42 },
            { axis: [1, 0, 0], angle: -0.35 },
            { axis: [0, 1, 0], angle: -0.32 }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'L_Upperarm',
          [
            { axis: [0, 0, 1], angle: -0.72 },
            { axis: [1, 0, 0], angle: 0.26 + env.sweep01 * 0.22 }
          ],
          blend
        );
        setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.68 }], blend);
        setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: -0.54 * env.reach }], blend);
        setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: 0.42 * env.reach }], blend);
        setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.62 * env.reach }], blend);
        setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.30 * env.reach }], blend);
        setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: -0.1 * env.reach }], blend);
      }
    } else if (state === 'attack_unarmed_1' || state === 'attack_unarmed_2' || state === 'attack_unarmed_3') {
      const p = THREE.MathUtils.clamp(opts.attackProgress ?? 0.5, 0, 1);
      const env = sampleCombatEnvelope(p);
      const isHook = state === 'attack_unarmed_2';
      const isKick = state === 'attack_unarmed_3';
      const strikeBlend = Math.min(1, blend * 1.8);

      if (isKick) {
        // Combo 3: Grounded Martial Roundhouse Kick (left leg planted solid on ground, torso braced sideways, right leg snaps out wide & high)
        inner.position.y = baseY - 0.045 * env.reach;
        setBonePose(
          group,
          rig,
          'Hip',
          [
            { axis: [0, 1, 0], angle: 0.92 * env.reach },
            { axis: [0, 0, 1], angle: 0.42 * env.reach }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'Spine01',
          [
            { axis: [0, 0, 1], angle: 0.22 * env.reach },
            { axis: [0, 1, 0], angle: -0.36 * env.reach }
          ],
          strikeBlend
        );
        // Planted support leg (Left): straight & grounded to offset hip tilt
        setBonePose(
          group,
          rig,
          'L_Thigh',
          [
            { axis: [1, 0, 0], angle: 0.08 },
            { axis: [0, 0, 1], angle: -0.34 * env.reach }
          ],
          strikeBlend
        );
        setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.12 }], strikeBlend);
        setBonePose(group, rig, 'L_Foot', [{ axis: [1, 0, 0], angle: -0.14 }], strikeBlend);
        // Kicking leg (Right): chamber knee on windup -> whip full high roundhouse kick wide & forward-right at strike!
        setBonePose(
          group,
          rig,
          'R_Thigh',
          [
            { axis: [1, 0, 0], angle: -0.75 * env.wind - 1.32 * env.strike },
            { axis: [0, 0, 1], angle: -0.72 * env.reach }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'R_Calf',
          [{ axis: [1, 0, 0], angle: 1.05 * env.wind + 0.06 * env.strike }],
          strikeBlend
        );
        setBonePose(group, rig, 'R_Foot', [{ axis: [1, 0, 0], angle: 0.35 * env.strike }], strikeBlend);
        setBonePose(group, rig, 'L_Upperarm', [{ axis: [0, 0, 1], angle: -0.92 }, { axis: [1, 0, 0], angle: -0.52 }], blend);
        setBonePose(group, rig, 'R_Upperarm', [{ axis: [0, 0, 1], angle: 0.92 }, { axis: [1, 0, 0], angle: -0.35 }], blend);
        setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -1.15 }], blend);
        setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -1.05 }], blend);
      } else if (isHook) {
        // Combo 2: Left Power Hook (coil left shoulder back -> whip bent left arm wide across target)
        inner.position.y = baseY - 0.095 * env.reach;
        setBonePose(
          group,
          rig,
          'Hip',
          [{ axis: [0, 1, 0], angle: 0.42 - env.sweep01 * 0.98 }],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'Spine01',
          [
            { axis: [1, 0, 0], angle: 0.24 * env.reach },
            { axis: [0, 1, 0], angle: 0.45 - env.sweep01 * 1.15 }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'L_Upperarm',
          [
            { axis: [0, 0, 1], angle: -1.42 },
            { axis: [1, 0, 0], angle: -0.78 - 0.55 * env.sweep01 },
            { axis: [0, 1, 0], angle: lerp(0.85, -1.05, env.sweep01) }
          ],
          strikeBlend
        );
        setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -1.32 }], strikeBlend);
        setBonePose(group, rig, 'R_Upperarm', [{ axis: [1, 0, 0], angle: -0.72 }, { axis: [0, 0, 1], angle: 0.42 }], blend);
        setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -1.42 }], blend);
        setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: 0.36 * env.reach }], blend);
        setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: -0.54 * env.reach }], blend);
        setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.36 * env.reach }], blend);
        setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.56 * env.reach }], blend);
      } else {
        // Combo 1: Right Straight Punch / Cross (coil right shoulder back -> snap straight forward with chin guard)
        inner.position.y = baseY - 0.08 * env.reach;
        setBonePose(
          group,
          rig,
          'Hip',
          [{ axis: [0, 1, 0], angle: -0.34 + env.sweep01 * 0.82 }],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'Spine01',
          [
            { axis: [1, 0, 0], angle: 0.25 * env.reach },
            { axis: [0, 1, 0], angle: -0.45 + env.sweep01 * 1.12 }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'R_Upperarm',
          [
            { axis: [0, 0, 1], angle: lerp(0.45, 0.14, env.sweep01) },
            { axis: [1, 0, 0], angle: lerp(0.48, -1.58, env.sweep01) }
          ],
          strikeBlend
        );
        setBonePose(
          group,
          rig,
          'R_Forearm',
          [{ axis: [1, 0, 0], angle: lerp(-1.55, -0.08, env.sweep01) }],
          strikeBlend
        );
        setBonePose(group, rig, 'L_Upperarm', [{ axis: [1, 0, 0], angle: -0.78 }, { axis: [0, 0, 1], angle: -0.46 }], blend);
        setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -1.48 }], blend);
        setBonePose(group, rig, 'L_Thigh', [{ axis: [1, 0, 0], angle: -0.52 * env.reach }], blend);
        setBonePose(group, rig, 'R_Thigh', [{ axis: [1, 0, 0], angle: 0.42 * env.reach }], blend);
        setBonePose(group, rig, 'L_Calf', [{ axis: [1, 0, 0], angle: 0.56 * env.reach }], blend);
        setBonePose(group, rig, 'R_Calf', [{ axis: [1, 0, 0], angle: 0.28 * env.reach }], blend);
      }
    } else if (state === 'attack_magic') {
      const p = THREE.MathUtils.clamp(opts.attackProgress ?? 0.5, 0, 1);
      const heavy = opts.attackKind === 'heavy';
      const twoHands = heavy || opts.attackKind === 'quick' || opts.attackKind === undefined;
      const charge = heavy ? Math.sin(Math.PI * THREE.MathUtils.clamp(p / 0.52, 0, 1)) : 0;
      const pulse = Math.sin(p * Math.PI);
      const armBlend = Math.min(1, blend * 1.45);
      inner.position.y = baseY - 0.035 * charge;
      setBonePose(group, rig, 'Spine01', [{ axis: [1, 0, 0], angle: 0.16 * pulse - 0.24 * charge }], armBlend);
      setBonePose(group, rig, 'R_Upperarm', [
        { axis: [0, 0, 1], angle: 0.35 + 0.44 * charge },
        { axis: [1, 0, 0], angle: -1.38 * pulse - 0.22 }
      ], armBlend);
      setBonePose(group, rig, 'L_Upperarm', [
        { axis: [0, 0, 1], angle: -0.30 - 0.55 * charge },
        { axis: [1, 0, 0], angle: twoHands ? -1.27 * pulse - 0.21 : -0.20 }
      ], armBlend);
      setBonePose(group, rig, 'L_Forearm', [{ axis: [1, 0, 0], angle: -0.2 - 0.35 * charge }], blend);
      setBonePose(group, rig, 'R_Forearm', [{ axis: [1, 0, 0], angle: -0.17 - 0.50 * charge }], blend);
      setBonePose(group, rig, 'Head', [{ axis: [1, 0, 0], angle: -0.12 * pulse }], blend);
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

      // Speed-synchronized stride frequency (prevents ice-skating on acceleration/turns)
      const ampTarget = THREE.MathUtils.clamp(speed / 1.85, 0.32, 1);
      mem.locoAmp = lerp(mem.locoAmp, ampTarget, Math.min(1, dt * 12));
      const amp = mem.locoAmp;
      const phaseRate = THREE.MathUtils.clamp((speed / Math.max(0.9, p.strideLength)) * Math.PI * 2, 2.4, 16.5);
      mem.cyclePhase = (mem.cyclePhase + dt * phaseRate) % (Math.PI * 2);
      const ph = mem.cyclePhase;
      const s = Math.sin(ph);

      // Fire footstep SFX/dust event cleanly at zero-crossings
      const curSign = s >= 0 ? 1 : -1;
      if (curSign !== mem.lastSinSign) {
        mem.lastSinSign = curSign;
        opts.onFootstep?.();
      }

      // Asymmetric thigh swing (forward drive reaches further than rear push-off), scaled by locoAmp
      const lSin = Math.sin(ph);
      const rSin = Math.sin(ph + Math.PI);
      const lThigh = (lSin > 0 ? lSin * p.legBack : lSin * p.legFwd) * amp;
      const rThigh = (rSin > 0 ? rSin * p.legBack : rSin * p.legFwd) * amp;

      // Knee flexion folds heel sharply during recovery swing, holds solid stance leg
      const lKneeSwing = Math.max(0, Math.sin(ph + 0.55)) * p.kneePeak * amp;
      const lKneeStance = Math.max(0, -Math.sin(ph - 0.15)) * 0.14 * Math.min(1, g);
      const rKneeSwing = Math.max(0, Math.sin(ph + Math.PI + 0.55)) * p.kneePeak * amp;
      const rKneeStance = Math.max(0, -Math.sin(ph + Math.PI - 0.15)) * 0.14 * Math.min(1, g);

      const lKnee = p.kneeBase + lKneeSwing + lKneeStance + landSquash * 0.62;
      const rKnee = p.kneeBase + rKneeSwing + rKneeStance + landSquash * 0.62;

      // Grounded heel-strike & flat-stance foot pitch + toe-off flex
      const lFootStanceFlat = lSin < 0 ? -lThigh * 0.58 : 0;
      const rFootStanceFlat = rSin < 0 ? -rThigh * 0.58 : 0;
      const lFoot = (lFootStanceFlat + Math.sin(ph + 0.35) * p.footPitchAmp * 0.65) * amp;
      const rFoot = (rFootStanceFlat + Math.sin(ph + Math.PI + 0.35) * p.footPitchAmp * 0.65) * amp;
      const lToe = Math.max(0, Math.sin(ph - 0.25)) * p.toeAmp * amp;
      const rToe = Math.max(0, Math.sin(ph + Math.PI - 0.25)) * p.toeAmp * amp;

      // Walk vaults slightly high mid-stance, Jog/Sprint absorbs low on stance & pops upward in flight
      const walkBounce = Math.abs(Math.cos(ph)) * 0.028 * amp;
      const runBounce = (-Math.abs(Math.sin(ph)) * 0.05 + 0.045) * amp;
      const bounceY = lerp(walkBounce, runBounce, Math.min(1, g * 1.15));
      inner.position.y = baseY + bounceY - landSquash * 0.16;

      // CONTRALATERAL ARM DRIVE: lSin > 0 -> Left leg BACK (+X rot) -> Left arm FORWARD (-X rot)!
      const lArmPitch = (lSin > 0 ? -lSin * p.armFwd : -lSin * p.armBack) * amp;
      const rArmPitch = (rSin > 0 ? -rSin * p.armFwd : -rSin * p.armBack) * amp;
      const lForearm = p.elbowBend - Math.max(0, lSin) * p.elbowSwing * amp;
      const rForearm = p.elbowBend - Math.max(0, rSin) * p.elbowSwing * amp;

      // Lateral turn flare + landing squash arm balance flare
      const flare = landSquash * 0.28 + Math.abs(mem.bank) * 0.35;

      // Curve banking & hip lateral weight shift
      setBonePose(
        group,
        rig,
        'Hip',
        [
          { axis: [0, 0, 1], angle: mem.bank + lSin * p.hipSway * amp },
          { axis: [1, 0, 0], angle: landSquash * 0.12 }
        ],
        blend
      );
      // Pelvis counter-twist with advancing leg (+X left hip moves forward -> -Y yaw)
      setBonePose(group, rig, 'Pelvis', [{ axis: [0, 1, 0], angle: lSin * p.hipTwist * amp }], blend);

      // Lower & upper torso lean forward on Jog/Sprint + counter-twist shoulders toward swinging arm
      setBonePose(
        group,
        rig,
        'Waist',
        [
          { axis: [1, 0, 0], angle: p.waistLean * amp + landSquash * 0.18 },
          { axis: [0, 0, 1], angle: mem.bank * 0.35 }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'Spine01',
        [
          { axis: [1, 0, 0], angle: p.chestLean * 0.55 * amp },
          { axis: [0, 1, 0], angle: -lSin * p.chestTwist * amp }
        ],
        blend
      );
      setBonePose(
        group,
        rig,
        'Spine02',
        [
          { axis: [1, 0, 0], angle: p.chestLean * 0.45 * amp },
          { axis: [0, 1, 0], angle: -lSin * (p.chestTwist * 0.5) * amp + mem.lookYaw * 0.25 }
        ],
        blend
      );

      // Clavicle & shoulder athletic drive
      setBonePose(group, rig, 'L_Clavicle', [{ axis: [0, 1, 0], angle: -lSin * p.clavicleDrive * amp }], blend);
      setBonePose(group, rig, 'R_Clavicle', [{ axis: [0, 1, 0], angle: lSin * p.clavicleDrive * amp }], blend);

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

  if (state === 'swim') {
    if (limbs.leftLeg) limbs.leftLeg.rotation.x = -0.25 + stroke * 0.19;
    if (limbs.rightLeg) limbs.rightLeg.rotation.x = -0.25 + stroke * 0.19;
    if (limbs.leftArm) limbs.leftArm.rotation.x = -1.35 - stroke * 0.63;
    if (limbs.rightArm) limbs.rightArm.rotation.x = -1.35 - stroke * 0.63;
    return;
  }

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
