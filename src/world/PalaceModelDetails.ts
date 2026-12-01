import * as THREE from 'three';
import { loadFittedScenePart } from './SceneModelFit';

export const PALACE_ARCH_DEPTH = 0.92;

/** The exported opening is 62% of the full bay at the foot of the columns. */
const OPEN_BAY_RATIO = 0.62;

export async function installPalaceHallArch(
  hall: THREE.Group,
  fallback: THREE.Group,
  hallWidth: number,
  height: number,
  clearWidth: number,
  material: THREE.Material
): Promise<void> {
  const width = clearWidth / OPEN_BAY_RATIO;
  const arch = await loadFittedScenePart('palace_open_colonnade_bay', width, height, PALACE_ARCH_DEPTH, Math.PI / 2);
  if (!arch) return;

  const z = fallback.position.z;
  arch.position.z = z;
  // The modular arch replaces the broad placeholder face; masonry closes only the outer bays.
  const wingWidth = (hallWidth - width) / 2;
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(wingWidth + 0.04, height, 0.44), material);
    wing.position.set(side * (width + wingWidth) / 2, height / 2, z);
    wing.castShadow = true;
    wing.receiveShadow = true;
    hall.add(wing);
  }
  hall.add(arch);
  fallback.visible = false;
}

export async function installPalaceHallFloor(
  hall: THREE.Group,
  floor: THREE.Mesh,
  runner: THREE.Mesh,
  width: number,
  depth: number
): Promise<void> {
  const surface = await loadFittedScenePart('palace_flat_interior_floor_bay', width, 0.055, depth);
  if (!surface) return;

  // Keep the registered floor flat, with its solid underlay just below the inlaid surface.
  surface.position.y = -0.047;
  floor.position.y -= 0.036;
  runner.visible = false;
  hall.add(surface);
}
