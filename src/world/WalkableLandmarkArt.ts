import * as THREE from 'three';
import { MeshBVH, type MeshBVHOptions } from 'three-mesh-bvh';

/** The caller bounds each query to the navigable lane before sampling its visible mesh. */
export function sampleWalkableLandmarkFloor(model: THREE.Group): (x: number, z: number) => number {
  model.updateMatrixWorld(true);
  const startY = new THREE.Box3().setFromObject(model).max.y + 0.1;
  const surfaces: Array<{ tree: MeshBVH; matrix: THREE.Matrix4; inverse: THREE.Matrix4; down: THREE.Vector3 }> = [];
  model.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.name = model.name;
    const matrix = node.matrixWorld.clone();
    const inverse = matrix.clone().invert();
    const down = new THREE.Vector3(0, -1, 0).transformDirection(inverse);
    const options: MeshBVHOptions & { indirect: true } = { indirect: true, setBoundingBox: false };
    const tree = new MeshBVH(node.geometry, options);
    surfaces.push({ tree, matrix, inverse, down });
  });

  const ray = new THREE.Ray();
  return (x, z) => {
    let y = -Infinity;
    for (const surface of surfaces) {
      ray.origin.set(x, startY, z).applyMatrix4(surface.inverse);
      ray.direction.copy(surface.down);
      const hit = surface.tree.raycastFirst(ray, THREE.FrontSide);
      if (hit) y = Math.max(y, hit.point.applyMatrix4(surface.matrix).y);
    }
    return y;
  };
}
