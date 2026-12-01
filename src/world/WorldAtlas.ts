import {
  BAZAAR_PLAZA, CARAVAN_GATE, DISTRICT_PATHS, GROVES, HARBOR_SEA, MARKET_HOUSES, MARKET_STALLS, OASIS_POOL,
  PALACE_COURT, PALACE_PAVILIONS, RUINS_COURT, TERRACE_COURT, WALKABLE_BUILDINGS, WAYSIDE_ROCKS
} from './WorldLayout';
import {
  CANYON_ANCHOR, CANYON_WALLS, HARBOR_ANCHOR, TERRAIN_SCENERY, WORLD_BOUND, analyticGroundY
} from './WorldTerrain';

export const ATLAS_EDGE = WORLD_BOUND * 1.04;

function createRelief(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const size = 416;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const data = ctx.createImageData(size, size);
  const heights = new Float32Array(size * size);
  const metresPerPixel = (ATLAS_EDGE * 2) / size;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      heights[row * size + col] = analyticGroundY((col + 0.5) * metresPerPixel - ATLAS_EDGE, (row + 0.5) * metresPerPixel - ATLAS_EDGE);
    }
  }
  for (let row = 0; row < size; row++) {
    const z = (row + 0.5) * metresPerPixel - ATLAS_EDGE;
    for (let col = 0; col < size; col++) {
      const i = row * size + col;
      const x = (col + 0.5) * metresPerPixel - ATLAS_EDGE;
      const y = heights[i];
      const east = heights[i + (col < size - 1 ? 1 : 0)];
      const south = heights[i + (row < size - 1 ? size : 0)];
      const contour = y > 0.42 && (Math.floor(y / 1.3) !== Math.floor(east / 1.3) || Math.floor(y / 1.3) !== Math.floor(south / 1.3));
      const light = Math.min(28, Math.max(-26, y * 4 + (east - y + south - y) * 49)) - (contour ? 8 : 0);
      const canyon = x < -62 && z > 39 && z < 135 && y < -1.9;
      const oa = Math.max(0, 1 - Math.hypot(x - OASIS_POOL.x, z - OASIS_POOL.z) / 23);
      const border = x < -WORLD_BOUND || x > WORLD_BOUND || z < -WORLD_BOUND || z > WORLD_BOUND ? 18 : 0;
      data.data[i * 4] = 85 + light + (canyon ? 18 : 0) - oa * 26 - border;
      data.data[i * 4 + 1] = 68 + light - (canyon ? 7 : 0) + oa * 8 - border;
      data.data[i * 4 + 2] = 52 + light * 0.72 - (canyon ? 6 : 0) - border;
      data.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

/** The atlas shares the same metres, paths and site footprints as the 3D world. */
export function createWorldAtlas(artwork?: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1248;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(artwork ?? createRelief(), 0, 0, canvas.width, canvas.height);
  if (artwork) {
    ctx.fillStyle = 'rgba(23, 25, 41, 0.12)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(canvas.width / (ATLAS_EDGE * 2), canvas.height / (ATLAS_EDGE * 2));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  function drawRoads(): void {
    for (const path of DISTRICT_PATHS) {
      ctx.beginPath();
      const [first, ...rest] = path.points;
      ctx.moveTo(...first);
      for (const point of rest) ctx.lineTo(...point);
      if (artwork) {
        ctx.strokeStyle = 'rgba(73, 51, 38, 0.43)';
        ctx.lineWidth = 0.42;
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#403528';
        ctx.lineWidth = path.width + 1.1;
        ctx.stroke();
        ctx.strokeStyle = path.paved ? '#c0a879' : '#977950';
        ctx.lineWidth = path.width;
        ctx.stroke();
      }
    }
  }

  function drawEntrances(): void {
    for (const building of WALKABLE_BUILDINGS) {
      ctx.save();
      ctx.translate(building.x, building.z);
      ctx.rotate(-building.yaw);
      ctx.fillStyle = '#ffedc1';
      ctx.strokeStyle = '#715139';
      ctx.lineWidth = 0.29;
      ctx.fillRect(-1.04, building.depth / 2 - 0.53, 2.08, 1.1);
      ctx.strokeRect(-1.04, building.depth / 2 - 0.53, 2.08, 1.1);
      ctx.restore();
    }
  }

  if (artwork) {
    drawRoads();
    drawEntrances();
    return canvas;
  }

  function plot(x: number, z: number, width: number, depth: number, heading: number, fill: string, stroke: string): void {
    ctx.save();
    ctx.translate(x, z);
    ctx.rotate(-heading);
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 0.42;
    ctx.fillRect(-width / 2, -depth / 2, width, depth);
    ctx.strokeRect(-width / 2, -depth / 2, width, depth);
    ctx.restore();
  }

  for (const { x, z, radius } of GROVES) {
    ctx.beginPath();
    ctx.arc(x, z, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#435b42';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x - 0.3, z - 0.3, radius * 0.68, 0, Math.PI * 2);
    ctx.fillStyle = '#678e63';
    ctx.fill();
  }
  drawRoads();

  for (const water of [HARBOR_SEA, OASIS_POOL]) {
    ctx.beginPath();
    ctx.arc(water.x, water.z, water.radius, 0, Math.PI * 2);
    const fill = ctx.createRadialGradient(water.x, water.z, water.radius * 0.2, water.x, water.z, water.radius);
    fill.addColorStop(0, '#174856');
    fill.addColorStop(0.82, '#2b6470');
    fill.addColorStop(1, '#498b80');
    ctx.fillStyle = fill;
    ctx.strokeStyle = '#7ea596';
    ctx.lineWidth = water === OASIS_POOL ? 0.66 : 0.85;
    ctx.fill();
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(0, 0, BAZAAR_PLAZA.radius, 0, Math.PI * 2);
  ctx.fillStyle = '#997b57';
  ctx.strokeStyle = '#ccb28b';
  ctx.lineWidth = 0.58;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 3.25, 0, Math.PI * 2);
  ctx.fillStyle = '#448e91';
  ctx.strokeStyle = '#e2c492';
  ctx.lineWidth = 0.6;
  ctx.fill();
  ctx.stroke();

  for (const court of [PALACE_COURT, TERRACE_COURT, RUINS_COURT, HARBOR_ANCHOR.quay]) {
    plot(court.x, court.z, court.width, court.depth, 0, '#a38b6c', '#d5b893');
  }
  plot(0, -42.5, 18, 13, 0, '#b29b7e', '#d5b893');
  plot(-29.5, -10, 13.6, 16, 0, '#9b8261', '#bfa580');
  const pier = HARBOR_ANCHOR.pier;
  plot(pier.x, (pier.minZ + pier.maxZ) / 2, pier.halfWidth * 2, pier.maxZ - pier.minZ, 0, '#b08c65', '#e0b989');
  for (const ship of [HARBOR_ANCHOR.shipA, HARBOR_ANCHOR.shipB]) plot(ship.x, ship.z, 4.4, 13, 0, '#705345', '#c3a67a');
  plot(HARBOR_ANCHOR.lighthouse.x, HARBOR_ANCHOR.lighthouse.z, 4.7, 4.7, 0, '#d1b48a', '#624c37');
  plot(RUINS_COURT.x, -92, 14, 8, 0, '#806347', '#d2af75');
  plot(CANYON_ANCHOR.camp.x, CANYON_ANCHOR.camp.z, 11, 8, -0.2, '#815c48', '#b88764');
  plot(62, -16, 3.8, 12.2, 0, '#9c8174', '#d0b4a0');
  const gate = CARAVAN_GATE;
  for (const side of [-1, 1]) plot(gate.x + side * gate.width * 0.39, gate.z, gate.width * 0.22, gate.depth, 0, '#b19167', '#ecd3a1');
  for (const [x, z, h, yaw] of CANYON_WALLS) plot(x, z, h * 1.2, h * 0.4, yaw, '#95664f', '#b28062');
  for (const spot of TERRAIN_SCENERY) plot(spot.x, spot.z, spot.height * 1.4, spot.height * 1.4, spot.rotY, '#ac805c', '#d0a278');
  for (const rock of WAYSIDE_ROCKS) plot(rock.x, rock.z, rock.height * 1.1, rock.height * 0.76, rock.yaw, '#7d6551', '#a7886a');

  for (const house of MARKET_HOUSES) plot(house.x, house.z, house.h * 0.86, house.h * 0.78, house.ry, '#685249', '#c6a381');
  for (const stall of MARKET_STALLS) plot(stall.x, stall.z, stall.h * 1.08, stall.h * 0.86, stall.ry, '#9d5148', '#d9b48d');
  for (const wing of PALACE_PAVILIONS) plot(wing.x, wing.z, 7.2, 6.8, 0, '#98713c', '#ead086');
  for (const building of WALKABLE_BUILDINGS) {
    const fill = `#${building.accent.toString(16).padStart(6, '0')}`;
    plot(building.x, building.z, building.width, building.depth, building.yaw, fill, '#e4c896');
  }
  drawEntrances();
  return canvas;
}
