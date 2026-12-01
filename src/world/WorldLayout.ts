export type MapPoint = readonly [x: number, z: number];

export interface DistrictPath {
  width: number;
  paved: boolean;
  points: readonly MapPoint[];
}

export const BAZAAR_PLAZA = { radius: 25.5, y: 0.064 };
export const PALACE_COURT = { x: 0, z: -67.5, width: 46, depth: 37, y: 2.8 };
export const TERRACE_COURT = { x: -48, z: -10, width: 24, depth: 24, y: 3.2 };
export const TERRACE_PLANTERS = [
  { x: -54.5, z: -4.3, model: 'oasis_young_palm_v30', height: 3.4, yaw: 0.42 },
  { x: -55.2, z: -17.5, model: 'tree_olive_courtyard', height: 2.85, yaw: 0 }
] as const;
export const TERRACE_LANTERNS = [[-45.4, -4.7], [-47.4, -17.2]] as const;
export const RUINS_COURT = { x: -105, z: -86, width: 24, depth: 30, y: 1.45 };
export const CARAVAN_GATE = { x: -0.25, z: 29.9, width: 10.8, height: 5.4, depth: 1.35 };
export const OASIS_POOL = { x: 42, z: 18, radius: 10.6, surfaceY: -0.04, depth: 2.15 };
export const HARBOR_SEA = { x: 0, z: 158, radius: 60, surfaceY: -0.32, depth: 2.05 };

export const DISTRICT_PATHS: readonly DistrictPath[] = [
  { width: 6.2, paved: true, points: [[0, -19], [0, -36], [0, -48.7]] },
  { width: 5.0, paved: true, points: [[-18, -8], [-21, -9.25], [-29, -10], [-37, -10], [-47, -10]] },
  { width: 4.3, paved: false, points: [[-38, -18], [-45, -27], [-60, -38], [-76, -54], [-91, -66], [-105, -73]] },
  { width: 5.7, paved: true, points: [[17, -8], [27, -8], [37, -10], [51, -16], [62, -16], [77, -16]] },
  { width: 4.7, paved: false, points: [[14, 10], [25, 13], [29, 22], [36.5, 30], [46, 32], [54, 28], [57, 19], [55, 8], [51, -16]] },
  { width: 5.8, paved: false, points: [[0, 20], [-0.5, 34], [3.5, 48], [4, 57], [2.5, 71], [2, 85], [0, 96], [0, 104]] },
  { width: 4.0, paved: false, points: [[4, 57], [12, 51], [25, 46], [38, 40], [46, 32]] },
  { width: 4.8, paved: false, points: [[2, 85], [-18, 76], [-34, 65], [-49, 59], [-65, 60], [-81, 66], [-97, 77], [-105, 86]] }
];

export interface BuildingPlan {
  id: string;
  label: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  wallHeight: number;
  yaw: number;
  style: 'shop' | 'lodge' | 'palace';
  accent: number;
  padY?: number;
  floorY?: number;
}

/** Yaw rotates the visible entrance, initially facing local +Z. */
export const WALKABLE_BUILDINGS: readonly BuildingPlan[] = [
  { id: 'carpet-house', label: '织毯工坊', x: 17.2, z: 4.5, width: 8.8, depth: 6.5, wallHeight: 4.1, yaw: -Math.PI / 2, style: 'shop', accent: 0x276e73 },
  { id: 'caravanserai', label: '商队驿站', x: 13, z: 58, width: 10.7, depth: 8.2, wallHeight: 4.4, yaw: -Math.PI / 2, style: 'lodge', accent: 0x3d7d72, padY: -0.22 },
  { id: 'oasis-rest', label: '绿洲茶亭', x: 48, z: 36.6, width: 8.2, depth: 6.1, wallHeight: 3.8, yaw: Math.PI, style: 'lodge', accent: 0x2d7e71, padY: 0.3 },
  { id: 'palace-hall', label: '王宫正殿', x: 0, z: -79, width: 15.5, depth: 10.8, wallHeight: 6.1, yaw: 0, style: 'palace', accent: 0x226d79, floorY: 2.8 },
  { id: 'harbor-warehouse', label: '港口货栈', x: 17.5, z: 99.1, width: 10.0, depth: 6.6, wallHeight: 4.3, yaw: Math.PI, style: 'shop', accent: 0x315c88, floorY: 0.6 }
];

export const MARKET_HOUSES = [
  { x: -24, z: 18, h: 6.5, ry: 0 }, { x: 24, z: 18, h: 6.5, ry: Math.PI },
  { x: -26.5, z: -27.0, h: 7.7, ry: 0 }, { x: 24.5, z: -18, h: 7.1, ry: Math.PI },
  { x: -17.7, z: -23, h: 5.8, ry: 0.48 }, { x: 17.7, z: -23, h: 6.2, ry: Math.PI - 0.48 },
  { x: -21.8, z: 28, h: 5.7, ry: -0.25 }, { x: 21.8, z: 28, h: 5.2, ry: Math.PI + 0.25 },
  { x: -53, z: -33.5, h: 5.4, ry: 0.25 }
] as const;

export const MARKET_STALLS = [
  { x: -9.9, z: 12.3, h: 2.95, ry: 0 }, { x: 9.9, z: 12.3, h: 3.0, ry: Math.PI },
  { x: -11.8, z: -14.7, h: 3.05, ry: 0.2 }, { x: 11.8, z: -14.7, h: 3.15, ry: Math.PI - 0.2 },
  { x: -18.8, z: -15.4, h: 2.8, ry: -0.65 }, { x: 17.2, z: -13.1, h: 2.85, ry: Math.PI + 0.25 },
  { x: -7.2, z: 24.2, h: 2.8, ry: 0.4 }, { x: 7.2, z: 25.8, h: 3.05, ry: Math.PI - 0.4 }
] as const;

export const PALACE_PAVILIONS = [
  { x: -16, z: -78.5, height: 7.6 }, { x: 16, z: -78.5, height: 7.6 }
] as const;

interface Grove {
  x: number;
  z: number;
  radius: number;
  model: 'desert_palm' | 'oasis_young_palm_v30' | 'tree_date_palm_tall' | 'tree_olive_courtyard' | 'tree_acacia_desert';
  height: number;
  planter?: true;
}

export const GROVES: readonly Grove[] = [
  { x: -15.7, z: -5.1, radius: 3.5, model: 'tree_olive_courtyard', height: 4.2, planter: true },
  { x: 16.8, z: -5.7, radius: 3.3, model: 'tree_olive_courtyard', height: 4.6, planter: true },
  { x: -14.3, z: 24.1, radius: 3.8, model: 'desert_palm', height: 5.1 },
  { x: 37.0, z: 5.2, radius: 3.6, model: 'tree_date_palm_tall', height: 5.9 },
  { x: 32.1, z: 3.0, radius: 3.4, model: 'oasis_young_palm_v30', height: 4.35 },
  { x: 44.8, z: 3.8, radius: 3.9, model: 'tree_date_palm_tall', height: 6.9 },
  { x: 49.3, z: 6.3, radius: 3.4, model: 'oasis_young_palm_v30', height: 3.95 },
  { x: 28.9, z: 7.5, radius: 3.8, model: 'tree_olive_courtyard', height: 4.1 },
  { x: 59.7, z: 8.2, radius: 4.3, model: 'tree_date_palm_tall', height: 6.7 },
  { x: 61.4, z: 15.0, radius: 3.8, model: 'oasis_young_palm_v30', height: 4.4 },
  { x: 62.3, z: 21.7, radius: 4.1, model: 'tree_date_palm_tall', height: 6.1 },
  { x: 57.9, z: 28.5, radius: 4.4, model: 'tree_date_palm_tall', height: 6.45 },
  { x: 62.4, z: 31.4, radius: 3.9, model: 'tree_olive_courtyard', height: 4.85 },
  { x: 57.6, z: 37.3, radius: 4.2, model: 'desert_palm', height: 5.5 },
  { x: 36.6, z: 35.4, radius: 3.6, model: 'oasis_young_palm_v30', height: 4.6 },
  { x: 35.3, z: 37.7, radius: 3.5, model: 'tree_olive_courtyard', height: 4.7 },
  { x: 46.2, z: 43.8, radius: 4.0, model: 'tree_date_palm_tall', height: 6.3 },
  { x: 30.6, z: 34.4, radius: 3.7, model: 'desert_palm', height: 4.9 },
  { x: 26.5, z: 42.3, radius: 3.8, model: 'tree_acacia_desert', height: 4.85 },
  { x: 15.8, z: 32.4, radius: 3.6, model: 'tree_acacia_desert', height: 4.15 },
  { x: 17.8, z: 65.8, radius: 3.7, model: 'tree_acacia_desert', height: 4.25 },
  { x: 9.6, z: 75.2, radius: 3.35, model: 'tree_acacia_desert', height: 4.45 },
  { x: -27.5, z: 58.0, radius: 3.9, model: 'tree_acacia_desert', height: 4.5 },
  { x: -42.0, z: -29.4, radius: 3.4, model: 'tree_olive_courtyard', height: 4.0 },
  { x: -84.7, z: -52.0, radius: 4.0, model: 'tree_acacia_desert', height: 4.2 },
  { x: -19, z: -62.4, radius: 3.15, model: 'tree_olive_courtyard', height: 4.45, planter: true },
  { x: -13, z: -67.4, radius: 3.1, model: 'tree_olive_courtyard', height: 4.0, planter: true },
  { x: 13, z: -70.6, radius: 3.0, model: 'tree_olive_courtyard', height: 4.0, planter: true }
];

export const WAYSIDE_ROCKS = [
  { x: 65.0, z: -27.0, height: 7.3, yaw: 0.65 }, { x: 69.7, z: -6.0, height: 7.9, yaw: -1.04 },
  { x: 76.7, z: -39.5, height: 5.8, yaw: 1.2 }, { x: 80.0, z: 1.2, height: 4.1, yaw: -0.47 },
  { x: 28, z: 33.6, height: 1.44, yaw: 0.73 }, { x: 58.4, z: 33.4, height: 1.55, yaw: 1.11 },
  { x: -9.7, z: 39.2, height: 1.41, yaw: -0.4 }, { x: -12.6, z: 52.8, height: 1.64, yaw: 1.3 },
  { x: 13.5, z: 69.8, height: 1.32, yaw: -0.7 }, { x: -15.2, z: 73.4, height: 1.6, yaw: 0.73 },
  { x: -34.8, z: 57.5, height: 2.2, yaw: -0.7 }, { x: -55.3, z: 66.9, height: 2.4, yaw: 0.73 },
  { x: -66.5, z: -45.6, height: 2.4, yaw: -0.6 }
] as const;

export const PATH_LAMPS: readonly MapPoint[] = [
  [-6.9, 16.8], [6.9, 16.8], [-7.2, -19.4], [7.2, -19.4], [-5.3, -29], [5.3, -29],
  [29.6, -11.2], [48.7, -18.9], [26.8, 16.5],
  [35.8, 27.1], [54.5, 32.9], [-4.4, 38.5], [7.0, 48.8], [7.5, 62.5],
  [-0.9, 72], [5, 82.4], [-5.4, -55.1], [5.4, -55.1], [-8.6, -68.3], [8.6, -68.3]
];

const pathSegments = DISTRICT_PATHS.flatMap(({ width, paved, points }) => points.slice(1).map(([bx, bz], index) => {
  const [ax, az] = points[index];
  const dx = bx - ax;
  const dz = bz - az;
  return { ax, az, dx, dz, inverseLengthSq: 1 / (dx * dx + dz * dz), radius: width / 2, paved };
}));

/** Signed distance to the closest trail edge. */
export function distanceToPath(x: number, z: number, paved: boolean): number {
  let distance = Infinity;
  for (const segment of pathSegments) {
    if (segment.paved !== paved) continue;
    const ox = x - segment.ax;
    const oz = z - segment.az;
    const t = Math.min(1, Math.max(0, (ox * segment.dx + oz * segment.dz) * segment.inverseLengthSq));
    const distX = ox - segment.dx * t;
    const distZ = oz - segment.dz * t;
    if (Math.abs(distX) >= segment.radius + 2 || Math.abs(distZ) >= segment.radius + 2) continue;
    distance = Math.min(distance, Math.sqrt(distX * distX + distZ * distZ) - segment.radius);
  }
  return distance;
}
