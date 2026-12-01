import * as THREE from 'three';
import { prepareDistanceLod } from '../core/distanceLod';
import { loadPropMeshRaw } from '../core/modelLoader';

/** Fits an architectural part to its measured axes and puts its pivot on the floor. */
export async function loadFittedScenePart(
  name: string,
  width: number,
  height: number,
  depth: number,
  yaw = 0
): Promise<THREE.Group | null> {
  const model = await loadPropMeshRaw(name);
  if (!model) return null;

  const oriented = new THREE.Group();
  oriented.rotation.y = yaw;
  oriented.add(model);
  const bounds = new THREE.Box3().setFromObject(oriented, true);
  const size = bounds.getSize(new THREE.Vector3());
  if (size.x <= 0 || size.y <= 0 || size.z <= 0) return null;

  const center = bounds.getCenter(new THREE.Vector3());
  oriented.position.set(-center.x, -bounds.min.y, -center.z);
  const part = new THREE.Group();
  part.name = `${name}-art`;
  part.scale.set(width / size.x, height / size.y, depth / size.z);
  part.add(oriented);
  prepareDistanceLod(part);
  return part;
}
