import * as THREE from 'three';
import type { CombatAttack } from '../core/combatSkills';
import type { CombatMode } from '../core/types';

interface WavePalette {
  edge: number;
  core: number;
}

type Curve = (t: number, point: THREE.Vector3) => void;

const VERTEX = /* glsl */ `
  varying vec2 ribbon;
  void main() {
    ribbon = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 edgeColor;
  uniform vec3 coreColor;
  uniform float strength;
  uniform float time;
  uniform bool glow;
  varying vec2 ribbon;
  void main() {
    float band = max(0.0, 1.0 - abs(ribbon.y * 2.0 - 1.0));
    float ribbonEnds = smoothstep(0.0, 0.15, ribbon.x) * (1.0 - smoothstep(0.84, 1.0, ribbon.x));
    float detail = 0.8 + 0.2 * sin(ribbon.x * 47.0 - time * 21.0);
    float mask = (glow ? pow(band, 1.8) * 0.38 : pow(band, 0.7)) * ribbonEnds * strength;
    vec3 color = mix(edgeColor, coreColor, pow(band, 2.5));
    gl_FragColor = vec4(color * detail, mask);
    #include <colorspace_fragment>
  }
`;

function ribbon(curve: Curve, width: number, palette: WavePalette, plane: 'level' | 'raised', glow = false): THREE.Mesh {
  const segments = 48;
  const positions: number[] = [];
  const coordinates: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve(t, p);
    curve(Math.max(0, t - 0.01), a);
    curve(Math.min(1, t + 0.01), b);
    if (plane === 'level') side.set(b.z - a.z, 0, a.x - b.x).normalize();
    else side.set(0, 1, 0);
    side.multiplyScalar(width * (0.18 + 0.82 * Math.sin(t * Math.PI)));
    positions.push(p.x + side.x, p.y + side.y, p.z + side.z, p.x - side.x, p.y - side.y, p.z - side.z);
    coordinates.push(t, 0, t, 1);
    if (i < segments) {
      const vertex = i * 2;
      indices.push(vertex, vertex + 1, vertex + 2, vertex + 1, vertex + 3, vertex + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(coordinates, 2));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      edgeColor: { value: new THREE.Color(palette.edge) },
      coreColor: { value: new THREE.Color(palette.core) },
      strength: { value: 1 },
      time: { value: 0 },
      glow: { value: glow }
    },
    blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false
  });
  return new THREE.Mesh(geometry, material);
}

function addRibbon(group: THREE.Group, curve: Curve, width: number, palette: WavePalette, plane: 'level' | 'raised'): void {
  group.add(ribbon(curve, width * 2.9, palette, plane, true), ribbon(curve, width, palette, plane));
}

function crescent(width: number, depth: number, y: number, offsetZ = 0): Curve {
  return (t, p) => {
    const x = (t * 2 - 1) * width;
    const arc = Math.sin(t * Math.PI);
    p.set(x, y + arc * 0.11, offsetZ + arc * depth);
  };
}

function addStreaks(group: THREE.Group, count: number, span: number, forward: number, palette: WavePalette): void {
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count;
    const x = (u - 0.5) * span;
    const y = Math.sin(u * Math.PI * 5.0) * 0.22;
    const length = 0.18 + 0.30 * Math.sin((i + 1) * 2.41) ** 2;
    const curve: Curve = (t, p) => p.set(x * (0.94 + t * 0.14), y + 0.13 * t, forward - (1 - t) * length);
    group.add(ribbon(curve, 0.025, palette, 'raised'));
  }
}

export function createMagicWave(attack: CombatAttack): THREE.Group {
  const wave = new THREE.Group();
  wave.name = `magic-wave-${attack}`;
  const cyan = { edge: 0x24bfe7, core: 0xf0ffff };
  const violet = { edge: 0xa663ff, core: 0xf8e0ff };
  const gold = { edge: 0xffa94e, core: 0xfff6c9 };
  if (attack === 'normal') {
    for (const side of [-1, 1]) {
      const spear: Curve = (t, p) => p.set(
        side * 0.24 * Math.sin(t * Math.PI), Math.sin(t * Math.PI * 2) * 0.065 * side, -1.35 + t * 1.65
      );
      addRibbon(wave, spear, 0.064, cyan, 'raised');
      addRibbon(wave, spear, 0.052, cyan, 'level');
    }
    addStreaks(wave, 4, 0.53, -0.37, cyan);
  } else if (attack === 'quick') {
    addRibbon(wave, crescent(1.8, 0.63, 0.04), 0.14, cyan, 'raised');
    addRibbon(wave, crescent(1.43, 0.48, -0.12, -0.37), 0.075, cyan, 'level');
    addStreaks(wave, 8, 2.6, -0.12, cyan);
  } else {
    addRibbon(wave, crescent(3.15, 0.96, 0.18), 0.31, violet, 'raised');
    addRibbon(wave, crescent(2.78, 0.84, -0.10, 0.04), 0.11, gold, 'level');
    addRibbon(wave, crescent(2.56, 0.60, 0.40, -0.32), 0.11, violet, 'raised');
    addRibbon(wave, crescent(2.23, 0.53, -0.21, -0.52), 0.08, gold, 'raised');
    addStreaks(wave, 13, 5.7, 0.35, gold);
  }
  return wave;
}

export function createMeleeWave(mode: Exclude<CombatMode, 'magic'>, slot: CombatAttack): THREE.Group {
  const wave = new THREE.Group();
  wave.name = `${mode}-wave-${slot}`;
  const sword = mode === 'scimitar';
  const palette = sword ? { edge: 0xffa548, core: 0xffffd9 } : { edge: 0xf5834b, core: 0xffe8c7 };
  if (slot === 'normal') {
    addRibbon(wave, crescent(sword ? 0.71 : 0.3, sword ? 0.22 : 0.10, 0, 1.03),
      sword ? 0.065 : 0.048, palette, 'raised');
    addStreaks(wave, 3, sword ? 0.74 : 0.42, 1.35, palette);
  } else if (slot === 'quick') {
    addRibbon(wave, crescent(sword ? 1.65 : 0.86, sword ? 0.52 : 0.38, 0.06, 1.12), 0.15, palette, 'raised');
    addRibbon(wave, crescent(sword ? 1.36 : 0.62, 0.34, -0.09, 1.24), 0.075, palette, 'level');
    addStreaks(wave, 7, sword ? 2.2 : 1.16, 1.49, palette);
  } else {
    for (const [radius, height, offset] of [[1.28, 0.0, 0], [1.08, 0.13, 1], [0.75, 0.23, 2]]) {
      addRibbon(wave, (t, p) => {
        const theta = (t - 0.5) * Math.PI * 2 + offset;
        p.set(Math.sin(theta) * radius, height + (sword ? 0.24 * Math.sin(theta) : 0), Math.cos(theta) * radius);
      }, sword ? 0.16 : 0.18, palette, 'level');
    }
    addStreaks(wave, 11, 2.7, 1.37, palette);
  }
  return wave;
}

export function updateCombatWave(wave: THREE.Group, age: number, strength: number): void {
  for (const child of wave.children) {
    const material = (child as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material;
    material.uniforms.time.value = age;
    material.uniforms.strength.value = strength;
  }
}

export function disposeCombatWave(wave: THREE.Group): void {
  wave.removeFromParent();
  for (const child of wave.children) {
    const mesh = child as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
}
