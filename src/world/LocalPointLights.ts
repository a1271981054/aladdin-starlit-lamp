import * as THREE from 'three';

const LOCAL_LIGHT_LIMIT = 3;
const SOURCE_LIGHT_LAYER = 1;

export class LocalPointLights {
  private readonly lights: THREE.PointLight[] = [];
  private readonly ranked: Array<{ source: THREE.PointLight; score: number; position: THREE.Vector3 }> = [];

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < LOCAL_LIGHT_LIMIT; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 1);
      this.lights.push(light);
      scene.add(light);
    }
  }

  create(color: number, intensity: number, distance: number): THREE.PointLight {
    const source = new THREE.PointLight(color, intensity, distance);
    source.layers.set(SOURCE_LIGHT_LAYER);
    this.ranked.push({ source, score: 0, position: new THREE.Vector3() });
    return source;
  }

  update(player: THREE.Vector3): void {
    for (const entry of this.ranked) {
      entry.score = 0;
      const { source, position } = entry;
      if (!source.visible || !source.parent || source.intensity <= 0) continue;
      source.getWorldPosition(position);
      const distance = position.distanceTo(player);
      const influence = Math.max(0, 1 - distance / (source.distance + 14));
      entry.score = source.intensity * influence * influence;
    }
    this.ranked.sort((a, b) => b.score - a.score);

    this.lights.forEach((light, i) => {
      const entry = this.ranked[i];
      if (!entry || entry.score <= 0) {
        light.intensity = 0;
        return;
      }
      const { source, position } = entry;
      light.position.copy(position);
      light.color.copy(source.color);
      light.distance = source.distance;
      light.decay = source.decay;
      light.intensity = source.intensity;
    });
  }
}
