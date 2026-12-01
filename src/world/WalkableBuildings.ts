import * as THREE from 'three';
import { createHollowHorseshoeArch } from '../core/builders';
import { pbr } from '../core/pbrMaterials';
import type { ColliderBox } from '../core/physics';
import type { GroundHeightField } from './GroundHeightField';
import { WALKABLE_BUILDINGS, type BuildingPlan } from './WorldLayout';
import { installPalaceHallArch, installPalaceHallFloor, PALACE_ARCH_DEPTH } from './PalaceModelDetails';
import { loadFittedScenePart } from './SceneModelFit';
import { sampleWalkableLandmarkFloor } from './WalkableLandmarkArt';

interface BuildingMaterials {
  stone: THREE.MeshStandardMaterial;
  carved: THREE.MeshStandardMaterial;
  tile: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
}

const BUILDING_MODELS: Record<string, {
  name: string;
  floor: number;
  opening: number;
}> = {
  'carpet-house': { name: 'carpet_house_v30', floor: 0.025, opening: 0.30 },
  'oasis-rest': { name: 'oasis_tea_pavilion_v30', floor: 0.05, opening: 0.14 },
  'harbor-warehouse': { name: 'harbor_warehouse_v30', floor: 0.037, opening: 0.27 }
};

export function buildWalkableBuildings(
  scene: THREE.Scene,
  ground: GroundHeightField,
  colliders: ColliderBox[],
  carved: THREE.MeshStandardMaterial,
  tile: THREE.MeshStandardMaterial
): void {
  const materials: BuildingMaterials = {
    stone: pbr({ id: 'sandstone', repeat: 2, normalStrength: 0.65, roughness: 0.88 }, 0xbfa077),
    carved,
    tile,
    wood: pbr({ id: 'mahogany', repeat: 1.6, normalStrength: 0.65, roughness: 0.79 }, 0x715139),
    brass: new THREE.MeshStandardMaterial({ color: 0xd9a64f, metalness: 0.51, roughness: 0.34 })
  };
  for (const plan of WALKABLE_BUILDINGS) scene.add(buildBuilding(plan, materials, ground, colliders));
}

function buildBuilding(
  plan: BuildingPlan,
  materials: BuildingMaterials,
  ground: GroundHeightField,
  colliders: ColliderBox[]
): THREE.Group {
  const { width: w, depth: d, wallHeight: h } = plan;
  const palace = plan.style === 'palace';
  const lodge = plan.style === 'lodge';
  const floor = (plan.floorY ?? ground.getY(plan.x, plan.z)) + (palace ? 0.055 : 0.13);
  const group = new THREE.Group();
  group.name = plan.id;
  group.position.set(plan.x, floor, plan.z);
  group.rotation.y = plan.yaw;
  const cos = Math.round(Math.cos(plan.yaw));
  const sin = Math.round(Math.sin(plan.yaw));
  const accent = new THREE.MeshStandardMaterial({ color: plan.accent, roughness: 0.78 });
  const textile = fabricMaterial(plan.accent);
  const buildingColliders: ColliderBox[] = [];
  let hasModel = false;

  function footprint(x: number, z: number, width: number, depth: number): Pick<ColliderBox, 'minX' | 'maxX' | 'minZ' | 'maxZ'> {
    const wx = plan.x + x * cos + z * sin;
    const wz = plan.z - x * sin + z * cos;
    const rx = (Math.abs(cos) * width + Math.abs(sin) * depth) / 2;
    const rz = (Math.abs(sin) * width + Math.abs(cos) * depth) / 2;
    return { minX: wx - rx, maxX: wx + rx, minZ: wz - rz, maxZ: wz + rz };
  }

  function support(x: number, z: number, width: number, depth: number, y: number, overhead = false): void {
    const bounds = footprint(x, z, width, depth);
    ground.registerPlatform(bounds.minX, bounds.maxX, bounds.minZ, bounds.maxZ, floor + y, overhead);
  }

  function obstruct(x: number, z: number, width: number, depth: number, bottom: number, top: number): void {
    const collider = { ...footprint(x, z, width, depth), minY: floor + bottom, maxY: floor + top };
    colliders.push(collider);
    buildingColliders.push(collider);
  }

  function box(
    width: number, height: number, depth: number, x: number, y: number, z: number,
    mat: THREE.Material, solid = false
  ): THREE.Mesh {
    const part = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
    part.position.set(x, y, z);
    part.castShadow = true;
    part.receiveShadow = true;
    group.add(part);
    if (solid) obstruct(x, z, width, depth, y - height / 2, y + height / 2);
    return part;
  }

  const front = d / 2 - 0.21;
  const openRatio = palace ? 0.39 : 0.5;
  const openingHalfWidth = w * openRatio / 2;
  const masonry = materials.stone;
  const floorSlab = box(w + 0.12, 0.42, d + 0.12, 0, -0.21, 0, palace ? materials.tile : masonry);
  floorSlab.name = `${plan.id}-floor`;
  support(0, 0, w + 0.12, d + 0.12, 0);
  const pierWidth = w / 2 - openingHalfWidth;

  const archDepth = palace ? PALACE_ARCH_DEPTH : 0.44;
  const arch = createHollowHorseshoeArch(w, h, archDepth, masonry, openRatio, 0.85);
  arch.position.z = front;
  group.add(arch);
  const colliderDepth = archDepth + 0.04;
  for (const side of [-1, 1]) {
    obstruct(side * (openingHalfWidth + pierWidth / 2), front, pierWidth, colliderDepth, 0, h);
  }
  obstruct(0, front, openingHalfWidth * 2, colliderDepth, h * 0.72, h);
  if (palace) void installPalaceHallArch(group, arch, w, h, openingHalfWidth * 2, masonry);
  box(w, h, 0.42, 0, h / 2, -front, masonry, true).name = `${plan.id}-back-wall`;
  if (!palace) {
    for (const side of [-1, 1]) {
      box(0.2, h * 0.63, 0.21, side * (openingHalfWidth + 0.28), h * 0.32, front + 0.27, accent);
      box(0.33, 0.19, 0.31, side * (openingHalfWidth + 0.28), h * 0.64, front + 0.27, materials.brass);
    }
  }
  for (const side of [-1, 1]) {
    const x = side * (w / 2 - 0.22);
    if (lodge) {
      for (const z of [-d * 0.36, d * 0.33]) {
        box(0.58, h, 0.62, x, h / 2, z, masonry, true);
        box(0.86, 0.25, 0.9, x, h - 0.16, z, materials.carved);
      }
    } else {
      box(0.44, h, d - 0.22, x, h / 2, 0, masonry, true);
      box(0.47, 0.2, d, x, h - 0.42, 0, accent);
    }
  }

  box(w + 0.55, 0.34, d + 0.55, 0, h + 0.04, 0, masonry, true);
  const roof = footprint(0, 0, w + 0.55, d + 0.55);
  ground.registerPlatform(roof.minX, roof.maxX, roof.minZ, roof.maxZ,
    () => hasModel ? floor : floor + h + 0.21, true);
  box(w + 0.58, 0.15, 0.22, 0, h + 0.22, d / 2 + 0.31, materials.brass);

  if (palace) {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(w * 0.28, 32, 18, 0, 2 * Math.PI, 0, Math.PI / 2), materials.brass);
    dome.scale.y = 0.72;
    dome.position.set(0, h + 0.55, -0.55);
    dome.castShadow = true;
    group.add(dome);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.286, w * 0.286, 0.51, 32), accent);
    drum.position.set(0, h + 0.34, -0.55);
    group.add(drum);
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.91, 12), materials.brass);
    finial.position.set(0, h + 0.94 + w * 0.28 * 0.72, -0.55);
    group.add(finial);
    for (const x of [-w * 0.31, w * 0.31]) {
      box(1.9, 0.22, 2.0, x, 0.11, -d * 0.33, materials.carved, true);
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.46, h - 0.26, 12), materials.carved);
      pillar.position.set(x, h / 2, -d * 0.33);
      pillar.castShadow = true;
      group.add(pillar);
      obstruct(x, -d * 0.33, 0.85, 0.85, 0.22, h);
      box(0.94, 0.24, 0.96, x, h - 0.18, -d * 0.33, materials.brass);
    }
  } else {
    const awning = box(w * 0.85, 0.095, 1.72, 0, h * 0.84, d / 2 + 0.72, textile);
    awning.rotation.x = 0.18;
    for (const side of [-1, 1]) {
      box(0.12, h * 0.8, 0.12, side * w * 0.39, h * 0.4, d / 2 + 1.43, materials.wood, true);
      box(0.32, 0.25, 0.32, side * w * 0.39, 0.125, d / 2 + 1.43, materials.carved);
    }
    box(w * 0.35, 0.88, 0.87, -w * 0.23, 0.44, -d * 0.27, materials.wood, true);
    box(w * 0.37, 0.13, 0.95, -w * 0.23, 0.91, -d * 0.27, materials.carved);
    for (const [x, z, scale] of [[w * 0.31, -d * 0.27, 1], [w * 0.27, -d * 0.05, 0.78]]) {
      const ceramic = new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0.23, 0), new THREE.Vector2(0.35, 0.19), new THREE.Vector2(0.37, 0.43),
        new THREE.Vector2(0.26, 0.66), new THREE.Vector2(0.25, 0.76), new THREE.Vector2(0.19, 0.76)
      ], 12), accent);
      ceramic.position.set(x, 0, z);
      ceramic.scale.setScalar(scale);
      ceramic.castShadow = true;
      group.add(ceramic);
      obstruct(x, z, 0.67 * scale, 0.67 * scale, 0, 0.71 * scale);
    }
  }

  const runner = box(openingHalfWidth * 1.37, 0.025, d * 0.72, 0, 0.017, 0.13, textile);
  runner.castShadow = false;
  if (palace) void installPalaceHallFloor(group, floorSlab, runner, w + 0.12, d + 0.12);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w * 0.38, 3.35), 0.52), signMaterial(plan.label));
  sign.position.set(0, palace ? h + 0.21 : h * 0.963, palace ? d / 2 + 0.425 : front + 0.26);
  group.add(sign);
  const spec = BUILDING_MODELS[plan.id];
  if (spec) void loadFittedScenePart(spec.name, w, h, d, -Math.PI / 2).then((art) => {
    if (!art || !group.parent) return;
    art.position.y = -spec.floor * h;
    for (const child of [...group.children]) {
      if (child === floorSlab) continue;
      child.traverse((node) => {
        if (node instanceof THREE.Mesh) node.geometry.dispose();
      });
      group.remove(child);
    }
    floorSlab.position.y -= 0.055;
    group.add(art);
    group.updateMatrixWorld(true);
    hasModel = true;
    for (const collider of buildingColliders.splice(0)) {
      const index = colliders.indexOf(collider);
      if (index >= 0) colliders.splice(index, 1);
    }

    // Fit separate blockers to the authored sides and leave the measured entrance open.
    if (plan.id === 'oasis-rest') {
      for (const side of [-1, 1]) {
        obstruct(side * w * 0.2, d * 0.43, w * 0.1, d * 0.12, 0, h * 0.84);
        obstruct(side * w * 0.46, 0, w * 0.07, d * 0.12, 0, h * 0.84);
      }
    } else {
      const openHalf = w * spec.opening;
      for (const side of [-1, 1]) {
        const wing = w / 2 - openHalf;
        obstruct(side * (openHalf + wing / 2), d * 0.39, wing, d * 0.13, 0, h * 0.65);
        obstruct(side * w * 0.46, 0, w * 0.08, d * 0.81, 0, h * 0.65);
      }
      if (plan.id === 'carpet-house') obstruct(0, -d * 0.24, w * 0.60, d * 0.29, 0, 0.62);
    }
    obstruct(0, -d * 0.43, w, d * 0.13, 0, h * 0.8);
    const roofHeight = sampleWalkableLandmarkFloor(art);
    ground.registerPlatform(roof.minX, roof.maxX, roof.minZ, roof.maxZ, roofHeight, true);
  });
  return group;
}

function fabricMaterial(color: number): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, 192, 128);
  for (let x = 16; x < 192; x += 32) {
    ctx.fillStyle = '#eee2ba';
    ctx.fillRect(x, 0, 3, 128);
    ctx.fillStyle = 'rgba(255,235,197,0.68)';
    ctx.fillRect(x + 5, 0, 2, 128);
  }
  ctx.strokeStyle = 'rgba(29,20,24,0.31)';
  for (let y = 3; y < 128; y += 5) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(192, y);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.87 });
}

function signMaterial(label: string): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 94;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#293449';
  ctx.fillRect(0, 0, 384, 94);
  ctx.strokeStyle = '#d3a756';
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 7, 368, 80);
  ctx.font = 'bold 49px "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f6e5bf';
  ctx.fillText(label, 192, 47);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.76, emissive: 0x443864, emissiveIntensity: 0.25 });
}
