// node scripts/bake-npc-motion.mjs /path/to/UAL1_Standard_RM.glb
// Quaternius Universal Animation Library Standard (CC0 1.0).
// https://quaternius.com/packs/universalanimationlibrary.html
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { loadSkeleton } from './motion-source.mjs';

if (!process.argv[2]) throw new Error('Pass the Quaternius UAL1_Standard_RM.glb file.');
const model = await loadSkeleton(process.argv[2]);
const mapping = {
  Hip: 'pelvis', Spine01: 'spine_01', Spine02: 'spine_03', NeckTwist01: 'neck_01', Head: 'Head',
  L_Clavicle: 'clavicle_l', L_Upperarm: 'upperarm_l', L_Forearm: 'lowerarm_l', L_Hand: 'hand_l',
  R_Clavicle: 'clavicle_r', R_Upperarm: 'upperarm_r', R_Forearm: 'lowerarm_r', R_Hand: 'hand_r',
  L_Thigh: 'thigh_l', L_Calf: 'calf_l', L_Foot: 'foot_l', L_ToeBase: 'ball_l',
  R_Thigh: 'thigh_r', R_Calf: 'calf_r', R_Foot: 'foot_r', R_ToeBase: 'ball_r'
};

const round = (v) => Math.round(v * 10000) / 10000;
const nodes = Object.values(mapping).map((name) => {
  const bone = model.scene.getObjectByName(name);
  if (!bone) throw new Error(`Missing ${name}`);
  return bone;
});
const names = Object.keys(mapping);
const rest = nodes.flatMap((n) => n.getWorldQuaternion(new THREE.Quaternion()).toArray().map(round));
const positions = nodes.flatMap((n) => n.getWorldPosition(new THREE.Vector3()).toArray().map(round));
const clips = {};
const definitions = {
  idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', talk: 'Idle_Talking_Loop',
  interact: 'Interact', sit: 'Sitting_Idle_Loop', sleep: 'Death01', cast: 'Spell_Simple_Shoot',
  sword: 'Sword_Attack', punch: 'Punch_Jab', hurt: 'Hit_Chest'
};
const mixer = new THREE.AnimationMixer(model.scene);
const q = new THREE.Quaternion();
for (const [id, name] of Object.entries(definitions)) {
  const source = model.animations.find((clip) => clip.name === name);
  if (!source) throw new Error(`Missing ${name}`);
  const action = mixer.clipAction(source).reset().setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const frames = Math.max(2, Math.round(source.duration * 20) + 1);
  const poses = [];
  for (let i = 0; i < frames; i++) {
    mixer.setTime(source.duration * i / (frames - 1));
    model.scene.updateMatrixWorld(true);
    for (const node of nodes) poses.push(...node.getWorldQuaternion(q).toArray().map(round));
  }
  clips[id] = { duration: round(source.duration), frames, poses };
  action.stop();
}
writeFileSync(new URL('../src/core/npc-motion.json', import.meta.url), JSON.stringify({ names, rest, positions, clips }) + '\n');
