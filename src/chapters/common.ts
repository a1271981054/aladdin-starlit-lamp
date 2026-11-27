import * as THREE from 'three';
import type { InputController } from '../core/input';
import { createContactShadowTexture } from '../core/textures';

export * from '../core/physics';

export interface CameraBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export function updateThirdPersonCamera(
  camera: THREE.PerspectiveCamera,
  target: THREE.Object3D,
  input: InputController,
  dt: number,
  distance = 4.6,
  heightOffset = 1.65,
  shakeAmount = 0,
  camBounds?: CameraBounds
): void {
  const horiz = Math.cos(input.pitch) * distance;
  const vert = Math.sin(input.pitch) * distance + heightOffset;
  const desired = new THREE.Vector3(
    target.position.x + Math.sin(input.yaw) * horiz,
    target.position.y + vert,
    target.position.z + Math.cos(input.yaw) * horiz
  );
  if (shakeAmount > 0) {
    desired.x += (Math.random() - 0.5) * shakeAmount;
    desired.y += (Math.random() - 0.5) * shakeAmount;
  }
  if (camBounds) {
    desired.x = THREE.MathUtils.clamp(desired.x, camBounds.minX, camBounds.maxX);
    desired.y = THREE.MathUtils.clamp(desired.y, camBounds.minY, camBounds.maxY);
    desired.z = THREE.MathUtils.clamp(desired.z, camBounds.minZ, camBounds.maxZ);
  }
  camera.position.lerp(desired, Math.min(1, dt * 8.5));
  camera.lookAt(target.position.x, target.position.y + 1.25, target.position.z);
}

export function createContactShadow(radius = 0.65): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.015;
  return mesh;
}

export function disposeSceneResources(scene: THREE.Scene): void {
  scene.traverse((obj) => {
    if (obj.userData?.sharedAsset) return;
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat) {
      mat.dispose();
    }
  });
}
