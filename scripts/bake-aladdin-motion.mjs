// node scripts/bake-aladdin-motion.mjs /path/to/UAL1_Standard_RM.glb
// Samples Quaternius Universal Animation Library Standard (CC0 1.0) onto Aladdin.
// https://quaternius.com/packs/universalanimationlibrary.html
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { loadSkeleton } from './motion-source.mjs';

const sourcePath = process.argv[2];
if (!sourcePath) throw new Error('Pass the Quaternius UAL1_Standard_RM.glb file.');

const heroPath = new URL('../public/models/aladdin.glb', import.meta.url);
const outPath = new URL('../src/core/aladdin-motion.json', import.meta.url);

const source = await loadSkeleton(sourcePath);
const hero = await loadSkeleton(heroPath, true);
const Q = () => new THREE.Quaternion();
const V = () => new THREE.Vector3();
const xyz = (scene, name) => scene.getObjectByName(name).getWorldPosition(V());
const basis = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
const inverseBasis = basis.clone().invert();
const sources = {
  Hip: 'pelvis', Pelvis: null, Waist: null, Spine01: 'spine_01', Spine02: 'spine_03', NeckTwist01: 'neck_01', Head: 'Head',
  L_Clavicle: 'clavicle_l', L_Upperarm: 'upperarm_l', L_Forearm: 'lowerarm_l', L_Hand: 'hand_l',
  R_Clavicle: 'clavicle_r', R_Upperarm: 'upperarm_r', R_Forearm: 'lowerarm_r', R_Hand: 'hand_r',
  L_Thigh: 'thigh_l', L_Calf: 'calf_l', L_Foot: 'foot_l', L_ToeBase: 'ball_l',
  R_Thigh: 'thigh_r', R_Calf: 'calf_r', R_Foot: 'foot_r', R_ToeBase: 'ball_r'
};

const alignedChildren = {
  L_Upperarm: 'L_Forearm', R_Upperarm: 'R_Forearm',
  L_Forearm: 'L_Hand', R_Forearm: 'R_Hand',
  L_Thigh: 'L_Calf', R_Thigh: 'R_Calf', L_Calf: 'L_Foot', R_Calf: 'R_Foot'
};
const alignment = {};
for (const [name, child] of Object.entries(alignedChildren)) {
  const sourceAxis = xyz(source.scene, sources[child]).sub(xyz(source.scene, sources[name])).normalize().applyQuaternion(basis);
  const heroAxis = xyz(hero.scene, child).sub(xyz(hero.scene, name)).normalize();
  alignment[name] = Q().setFromUnitVectors(heroAxis, sourceAxis);
}
alignment.L_Hand = alignment.L_Forearm;
alignment.R_Hand = alignment.R_Forearm;

const joints = Object.entries(sources).map(([target, sourceName]) => {
  const bone = hero.scene.getObjectByName(target);
  if (!bone) throw new Error(`Missing joint ${target}`);
  if (!sourceName) return { bone, rest: bone.quaternion.clone() };
  const sourceBone = source.scene.getObjectByName(sourceName);
  if (!sourceBone) throw new Error(`Missing joint ${sourceName}`);
  // Align the bind arm and leg axes before transferring source joint orientations.
  const alignedBind = bone.getWorldQuaternion(Q()).premultiply(alignment[target] ?? Q());
  return {
    bone,
    sourceBone,
    offset: sourceBone.getWorldQuaternion(Q()).invert().multiply(inverseBasis).multiply(alignedBind)
  };
});

const sourceFeet = ['foot_l', 'ball_l', 'foot_r', 'ball_r'];
const sourceFootHeight = () => Math.min(...sourceFeet.map((name) => xyz(source.scene, name).y));
const sourceFloor = sourceFootHeight();
const skin = hero.scene.getObjectByProperty('isSkinnedMesh', true);
hero.scene.updateMatrixWorld(true);
const vertex = V();
const worldVertex = (index) => skin.getVertexPosition(index, vertex).applyMatrix4(skin.matrixWorld);
const heroFloor = new THREE.Box3().setFromObject(hero.scene, true).min.y;
const shoeVertices = [];
for (let index = 0; index < skin.geometry.attributes.position.count; index++) {
  if (worldVertex(index).y < heroFloor + 0.13) shoeVertices.push(index);
}
function shoeFloor() {
  let min = Infinity;
  for (const index of shoeVertices) min = Math.min(min, worldVertex(index).y);
  return min;
}
const hipScale = (xyz(hero.scene, 'Hip').y - heroFloor) / (xyz(source.scene, 'pelvis').y - sourceFloor);

// The existing hand has one bone. Author a small grip shape in palm space
// so the fingers can curl while leaving the wrist and open-hand poses intact.
function bakeGrip() {
  const hand = hero.scene.getObjectByName('R_Hand');
  const handIndex = skin.skeleton.bones.indexOf(hand);
  const { skinIndex, skinWeight } = skin.geometry.attributes;
  const grip = [];
  for (let index = 0; index < skinIndex.count; index++) {
    let weight = 0;
    for (let component = 0; component < 4; component++) {
      if (skinIndex.getComponent(index, component) === handIndex) weight += skinWeight.getComponent(index, component);
    }
    if (weight < 0.5) continue;
    const open = worldVertex(index).clone();
    const palm = hand.worldToLocal(open.clone());
    const bend = THREE.MathUtils.smoothstep(palm.y, 0.054, 0.098) *
      THREE.MathUtils.smoothstep(weight, 0.5, 0.9);
    if (bend < 0.01) continue;
    palm.x += bend * 0.020;
    palm.y -= bend * 0.018;
    const closed = hand.localToWorld(palm);
    const delta = skin.worldToLocal(closed).sub(skin.worldToLocal(open));
    grip.push(index, ...delta.toArray().map(round));
  }
  return grip;
}

const mixer = new THREE.AnimationMixer(source.scene);

const motionNames = {
  idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', run: 'Sprint_Loop', slash: 'Sword_Attack'
};
const round = (n) => Math.round(n * 10000) / 10000;
const result = { joints: Object.keys(sources), clips: {}, grip: bakeGrip() };
for (const [key, name] of Object.entries(motionNames)) {
  const clip = source.animations.find((a) => a.name === name);
  if (!clip) throw new Error(`Missing ${name}`);
  const action = mixer.clipAction(clip).reset().setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const count = Math.round(clip.duration * 30);
  const poses = [];
  const hips = [];
  const feet = [];
  for (let frame = 0; frame <= count; frame++) {
    mixer.setTime(frame * clip.duration / count);
    source.scene.updateMatrixWorld(true);
    hero.scene.updateMatrixWorld(true);

    const pose = [];
    for (const [index, { bone, sourceBone, offset, rest }] of joints.entries()) {
      if (rest) bone.quaternion.copy(rest);
      else {
        const desired = sourceBone.getWorldQuaternion(Q()).premultiply(basis).multiply(offset);
        bone.quaternion.copy(bone.parent.getWorldQuaternion(Q()).invert().multiply(desired)).normalize();
      }
      if (key === 'walk') {
        const idlePose = Q().fromArray(result.clips.idle.poses, index * 4).normalize();
        const upperLimb = /_(Clavicle|Upperarm|Forearm|Hand)$/.test(bone.name);
        const lowerLimb = /_(Thigh|Calf|Foot|ToeBase)$/.test(bone.name);
        const settle = upperLimb ? 0.38 : lowerLimb ? 0.09 : 0.23;
        bone.quaternion.slerp(idlePose, settle);
      }
      bone.updateWorldMatrix(false, true);
      pose.push(...bone.quaternion.toArray().map(round));
    }
    // Place the lowest skinned shoe vertex above the floor while preserving airborne strides.
    const clearance = key === 'idle' || key === 'slash' ? 0 :
      Math.max(0, sourceFootHeight() - sourceFloor - 0.018) * hipScale;
    hips.push(round(heroFloor - shoeFloor() + clearance + 0.004));
    poses.push(...pose);
    feet.push([xyz(hero.scene, 'L_ToeBase'), xyz(hero.scene, 'R_ToeBase')]);
  }
  const plantTravel = feet.slice(1).map((pair, i) => {
    const side = pair[0].y < pair[1].y ? 0 : 1;
    return (feet[i][side].x - pair[side].x) * count;
  }).filter((n) => n > 0).sort((a, b) => a - b);
  const stride = key === 'idle' || key === 'slash' ? 0 : round(plantTravel[Math.floor(plantTravel.length * 0.55)] ?? 0);
  const phase = !stride ? 0 : feet.slice(0, -1).reduce((best, pair, i) => pair[0].x > feet[best][0].x ? i : best, 0) / count;
  result.clips[key] = { frames: count + 1, stride, phase: round(phase), hips, poses };
  console.log(key, { duration: clip.duration, stride, phase, hipMin: Math.min(...hips), hipMax: Math.max(...hips) });
  action.stop();
}
writeFileSync(outPath, JSON.stringify(result) + '\n');
