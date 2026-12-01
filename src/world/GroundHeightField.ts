interface GroundSurface {
  contains: (x: number, z: number) => boolean;
  top: number | ((x: number, z: number) => number);
  overhead: boolean;
}

/** Supports are sampled in world space at the same edges as their visible surfaces. */
export class GroundHeightField {
  private surfaces: GroundSurface[] = [];

  constructor(private readonly terrainY: (x: number, z: number) => number) {}

  registerPlatform(
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    top: GroundSurface['top'],
    overhead = false
  ): void {
    this.surfaces.push({ contains: (x, z) => x >= minX && x <= maxX && z >= minZ && z <= maxZ, top, overhead });
  }

  registerDisc(x: number, z: number, radius: number, top: number, sides: number): void {
    const angle = 2 * Math.PI / sides;
    const apothem = radius * Math.cos(angle / 2);
    const contains = (px: number, pz: number): boolean => {
      const dx = px - x;
      const dz = pz - z;
      if (Math.abs(dx) > radius || Math.abs(dz) > radius) return false;
      const polar = Math.atan2(dx, dz);
      const face = Math.floor(polar / angle) * angle + angle / 2;
      return dx * Math.sin(face) + dz * Math.cos(face) <= apothem;
    };
    this.surfaces.push({ contains, top, overhead: false });
  }

  /** Elevated floors only support characters approaching the top from above. */
  getY(x: number, z: number, feetY?: number): number {
    let y = this.terrainY(x, z);
    for (const surface of this.surfaces) {
      if (!surface.contains(x, z)) continue;
      const top = typeof surface.top === 'number' ? surface.top : surface.top(x, z);
      if (surface.overhead && (feetY === undefined || feetY < top - 0.12)) continue;
      y = Math.max(y, top);
    }
    return y;
  }

  dispose(): void {
    this.surfaces = [];
  }
}
