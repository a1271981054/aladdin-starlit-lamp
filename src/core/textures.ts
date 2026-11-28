import * as THREE from 'three';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

interface CanvasSet {
  col: HTMLCanvasElement;
  bump: HTMLCanvasElement;
  rough: HTMLCanvasElement;
}

const baseCache = new Map<string, CanvasSet>();

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function setupTex(c: HTMLCanvasElement, rx: number, ry: number, srgb: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 2;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function fromCache(key: string, builder: () => CanvasSet, rx: number, ry: number): PBRTextureSet {
  let set = baseCache.get(key);
  if (!set) {
    set = builder();
    baseCache.set(key, set);
  }
  return {
    map: setupTex(set.col, rx, ry, true),
    bumpMap: setupTex(set.bump, rx, ry, false),
    roughnessMap: setupTex(set.rough, rx, ry, false)
  };
}

// Fast deterministic tileable 2D value noise
function hash2(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = x * 374761393 + y * 668265263 + seed * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function smoothNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = hash2(x0, y0, period, seed);
  const n10 = hash2(x0 + 1, y0, period, seed);
  const n01 = hash2(x0, y0 + 1, period, seed);
  const n11 = hash2(x0 + 1, y0 + 1, period, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function fbmTileable(u: number, v: number, basePeriod: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += smoothNoise(u, v, p, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

export function createCobblestonePBR(rx = 5, ry = 12): PBRTextureSet {
  return fromCache('cobble_256', () => {
    const size = 256;
    const [cCol, ctxCol] = makeCanvas(size, size);
    const [cBump, ctxBump] = makeCanvas(size, size);
    const [cRough, ctxRough] = makeCanvas(size, size);
    const imgCol = ctxCol.createImageData(size, size);
    const imgBump = ctxBump.createImageData(size, size);
    const imgRough = ctxRough.createImageData(size, size);
    const rows = 6;
    const cols = 4;

    for (let py = 0; py < size; py++) {
      const v = py / size;
      const rowF = v * rows;
      const row = Math.floor(rowF);
      const rv = rowF - row;

      for (let px = 0; px < size; px++) {
        const u = px / size;
        const shift = (row % 2) * 0.5;
        const colF = u * cols + shift;
        const col = Math.floor(colF);
        const cu = colF - col;

        const n = fbmTileable(u, v, 8, 17, 3);
        const micro = fbmTileable(u, v, 24, 51, 2);
        const wobble = (n - 0.5) * 0.055;
        const edgeX = Math.min(cu, 1 - cu) + wobble;
        const edgeY = Math.min(rv, 1 - rv) + wobble;
        const edge = Math.min(edgeX, edgeY);

        const stoneId = hash2(col, row, 16, 42);
        const isMortar = edge < 0.068;
        const bevel = Math.min(1, Math.max(0, (edge - 0.055) / 0.095));
        const wear = n * 0.55 + micro * 0.45;

        let r: number, g: number, b: number, bump: number, rough: number;
        if (isMortar) {
          r = 88 + n * 24;
          g = 62 + n * 18;
          b = 44 + n * 14;
          bump = 24;
          rough = 244;
        } else {
          const warm = stoneId * 34 - 16;
          r = clampByte(174 + warm + (wear - 0.5) * 44);
          g = clampByte(128 + warm * 0.72 + (wear - 0.5) * 32);
          b = clampByte(86 + warm * 0.48 + (wear - 0.5) * 24);
          bump = clampByte((0.35 + bevel * 0.5 + wear * 0.15) * 255);
          rough = clampByte((0.64 + (1 - bevel) * 0.24 - wear * 0.14) * 255);
        }

        const idx = (py * size + px) * 4;
        imgCol.data[idx] = r;
        imgCol.data[idx + 1] = g;
        imgCol.data[idx + 2] = b;
        imgCol.data[idx + 3] = 255;
        imgBump.data[idx] = imgBump.data[idx + 1] = imgBump.data[idx + 2] = bump;
        imgBump.data[idx + 3] = 255;
        imgRough.data[idx] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = rough;
        imgRough.data[idx + 3] = 255;
      }
    }

    ctxCol.putImageData(imgCol, 0, 0);
    ctxBump.putImageData(imgBump, 0, 0);
    ctxRough.putImageData(imgRough, 0, 0);
    return { col: cCol, bump: cBump, rough: cRough };
  }, rx, ry);
}

export function createSandstoneWallPBR(rx = 3, ry = 2): PBRTextureSet {
  return fromCache('sandstone_256', () => {
    const size = 256;
    const [cCol, ctxCol] = makeCanvas(size, size);
    const [cBump, ctxBump] = makeCanvas(size, size);
    const [cRough, ctxRough] = makeCanvas(size, size);
    const imgCol = ctxCol.createImageData(size, size);
    const imgBump = ctxBump.createImageData(size, size);
    const imgRough = ctxRough.createImageData(size, size);

    for (let py = 0; py < size; py++) {
      const v = py / size;
      // Ground-contact AO darkening near bottom skirt of walls
      const groundAO = 0.8 + 0.2 * Math.min(1, v * 3.5);
      for (let px = 0; px < size; px++) {
        const u = px / size;
        const broad = fbmTileable(u, v, 4, 23, 3);
        const fine = fbmTileable(u, v, 20, 77, 2);
        const course = Math.sin(v * Math.PI * 16 + broad * 1.4) * 0.5 + 0.5;
        const mix = broad * 0.58 + fine * 0.3 + course * 0.12;

        const idx = (py * size + px) * 4;
        imgCol.data[idx] = clampByte((184 + (mix - 0.5) * 58) * groundAO);
        imgCol.data[idx + 1] = clampByte((129 + (mix - 0.5) * 44) * groundAO);
        imgCol.data[idx + 2] = clampByte((88 + (mix - 0.5) * 34) * groundAO);
        imgCol.data[idx + 3] = 255;

        const bVal = clampByte((0.26 + mix * 0.64) * 255);
        imgBump.data[idx] = imgBump.data[idx + 1] = imgBump.data[idx + 2] = bVal;
        imgBump.data[idx + 3] = 255;

        const rVal = clampByte((0.76 + (1 - mix) * 0.2) * 255);
        imgRough.data[idx] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = rVal;
        imgRough.data[idx + 3] = 255;
      }
    }

    ctxCol.putImageData(imgCol, 0, 0);
    ctxBump.putImageData(imgBump, 0, 0);
    ctxRough.putImageData(imgRough, 0, 0);
    return { col: cCol, bump: cBump, rough: cRough };
  }, rx, ry);
}

export function createDesertSandPBR(rx = 16, ry = 16): PBRTextureSet {
  return fromCache('desert_sand_256', () => {
    const size = 256;
    const [cCol, ctxCol] = makeCanvas(size, size);
    const [cBump, ctxBump] = makeCanvas(size, size);
    const [cRough, ctxRough] = makeCanvas(size, size);
    const imgCol = ctxCol.createImageData(size, size);
    const imgBump = ctxBump.createImageData(size, size);
    const imgRough = ctxRough.createImageData(size, size);

    for (let py = 0; py < size; py++) {
      const v = py / size;
      for (let px = 0; px < size; px++) {
        const u = px / size;
        const warp = fbmTileable(u, v, 4, 19, 2);
        const grain = fbmTileable(u, v, 32, 91, 2);
        const ripple = Math.sin((u * 12 + v * 4 + warp * 1.8) * Math.PI * 2) * 0.5 + 0.5;
        const val = ripple * 0.52 + warp * 0.34 + grain * 0.14;

        const idx = (py * size + px) * 4;
        imgCol.data[idx] = clampByte(206 + (val - 0.5) * 42);
        imgCol.data[idx + 1] = clampByte(156 + (val - 0.5) * 36);
        imgCol.data[idx + 2] = clampByte(102 + (val - 0.5) * 26);
        imgCol.data[idx + 3] = 255;

        const bVal = clampByte((0.2 + ripple * 0.65 + grain * 0.15) * 255);
        imgBump.data[idx] = imgBump.data[idx + 1] = imgBump.data[idx + 2] = bVal;
        imgBump.data[idx + 3] = 255;

        const rVal = clampByte((0.72 + grain * 0.22 - ripple * 0.08) * 255);
        imgRough.data[idx] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = rVal;
        imgRough.data[idx + 3] = 255;
      }
    }

    ctxCol.putImageData(imgCol, 0, 0);
    ctxBump.putImageData(imgBump, 0, 0);
    ctxRough.putImageData(imgRough, 0, 0);
    return { col: cCol, bump: cBump, rough: cRough };
  }, rx, ry);
}

export function createCaveStonePBR(rx = 4, ry = 4): PBRTextureSet {
  return fromCache('cavestone_256', () => {
    const size = 256;
    const [cCol, ctxCol] = makeCanvas(size, size);
    const [cBump, ctxBump] = makeCanvas(size, size);
    const [cRough, ctxRough] = makeCanvas(size, size);
    const imgCol = ctxCol.createImageData(size, size);
    const imgBump = ctxBump.createImageData(size, size);
    const imgRough = ctxRough.createImageData(size, size);

    for (let py = 0; py < size; py++) {
      const v = py / size;
      for (let px = 0; px < size; px++) {
        const u = px / size;
        const n1 = fbmTileable(u, v, 6, 101, 3);
        const strata = fbmTileable(u, v * 2.0, 8, 211, 2);
        const ridge = 1 - Math.abs(n1 * 2 - 1);
        const val = ridge * 0.55 + strata * 0.45;

        const idx = (py * size + px) * 4;
        imgCol.data[idx] = clampByte(24 + val * 36);
        imgCol.data[idx + 1] = clampByte(34 + val * 48);
        imgCol.data[idx + 2] = clampByte(72 + val * 74);
        imgCol.data[idx + 3] = 255;

        const bVal = clampByte(val * 255);
        imgBump.data[idx] = imgBump.data[idx + 1] = imgBump.data[idx + 2] = bVal;
        imgBump.data[idx + 3] = 255;

        const rVal = clampByte((0.86 - val * 0.36) * 255);
        imgRough.data[idx] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = rVal;
        imgRough.data[idx + 3] = 255;
      }
    }

    ctxCol.putImageData(imgCol, 0, 0);
    ctxBump.putImageData(imgBump, 0, 0);
    ctxRough.putImageData(imgRough, 0, 0);
    return { col: cCol, bump: cBump, rough: cRough };
  }, rx, ry);
}

export function createCarvedStonePBR(rx = 2, ry = 2): PBRTextureSet {
  return fromCache('carved_256', () => {
    const size = 256;
    const [cCol, ctxCol] = makeCanvas(size, size);
    const [cBump, ctxBump] = makeCanvas(size, size);
    const [cRough, ctxRough] = makeCanvas(size, size);
    const imgCol = ctxCol.createImageData(size, size);
    const imgBump = ctxBump.createImageData(size, size);
    const imgRough = ctxRough.createImageData(size, size);

    for (let py = 0; py < size; py++) {
      const v = py / size;
      for (let px = 0; px < size; px++) {
        const u = px / size;
        const n = fbmTileable(u, v, 8, 307, 3);
        const gx = Math.abs((u * 4) % 1 - 0.5);
        const gy = Math.abs((v * 4) % 1 - 0.5);
        const groove = gx > 0.44 || gy > 0.44 ? 0.55 : 1.0;

        const idx = (py * size + px) * 4;
        imgCol.data[idx] = clampByte((156 + (n - 0.5) * 44) * groove);
        imgCol.data[idx + 1] = clampByte((118 + (n - 0.5) * 34) * groove);
        imgCol.data[idx + 2] = clampByte((82 + (n - 0.5) * 26) * groove);
        imgCol.data[idx + 3] = 255;

        const bVal = clampByte(n * groove * 255);
        imgBump.data[idx] = imgBump.data[idx + 1] = imgBump.data[idx + 2] = bVal;
        imgBump.data[idx + 3] = 255;

        const rVal = clampByte((0.74 + (1 - n) * 0.18) * 255);
        imgRough.data[idx] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = rVal;
        imgRough.data[idx + 3] = 255;
      }
    }

    ctxCol.putImageData(imgCol, 0, 0);
    ctxBump.putImageData(imgBump, 0, 0);
    ctxRough.putImageData(imgRough, 0, 0);
    return { col: cCol, bump: cBump, rough: cRough };
  }, rx, ry);
}

export function createGoldTreasurePBR(rx = 3, ry = 3): PBRTextureSet {
  return fromCache('gold_256', () => {
    const size = 256;
    const [cCol, ctxCol] = makeCanvas(size, size);
    const [cBump, ctxBump] = makeCanvas(size, size);
    const [cRough, ctxRough] = makeCanvas(size, size);

    ctxCol.fillStyle = '#6e450a';
    ctxCol.fillRect(0, 0, size, size);
    ctxBump.fillStyle = '#303030';
    ctxBump.fillRect(0, 0, size, size);
    ctxRough.fillStyle = '#909090';
    ctxRough.fillRect(0, 0, size, size);

    for (let i = 0; i < 420; i++) {
      const x = hash2(i, 1, 997, 13) * size;
      const y = hash2(i, 2, 997, 29) * size;
      const r = 4 + hash2(i, 3, 997, 43) * 4.5;
      const shade = hash2(i, 4, 997, 61);
      const col = shade > 0.65 ? '#ffe785' : shade > 0.3 ? '#eeb338' : '#c98218';
      const bCol = shade > 0.5 ? '#ececec' : '#b8b8b8';

      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          const cx = x + ox;
          const cy = y + oy;
          if (cx < -r || cx > size + r || cy < -r || cy > size + r) continue;

          ctxCol.fillStyle = col;
          ctxCol.beginPath();
          ctxCol.arc(cx, cy, r, 0, Math.PI * 2);
          ctxCol.fill();
          ctxCol.strokeStyle = 'rgba(92, 46, 4, 0.6)';
          ctxCol.lineWidth = 1.8;
          ctxCol.stroke();

          ctxBump.fillStyle = bCol;
          ctxBump.beginPath();
          ctxBump.arc(cx, cy, r, 0, Math.PI * 2);
          ctxBump.fill();
          ctxBump.strokeStyle = '#242424';
          ctxBump.lineWidth = 2;
          ctxBump.stroke();

          ctxRough.fillStyle = shade > 0.5 ? '#262626' : '#404040';
          ctxRough.beginPath();
          ctxRough.arc(cx, cy, r, 0, Math.PI * 2);
          ctxRough.fill();
        }
      }
    }
    return { col: cCol, bump: cBump, rough: cRough };
  }, rx, ry);
}

export function createMarbleTilePBR(rx = 4, ry = 5): PBRTextureSet {
  return fromCache('marble_256', () => {
    const size = 256;
    const [cCol, ctxCol] = makeCanvas(size, size);
    const [cBump, ctxBump] = makeCanvas(size, size);
    const [cRough, ctxRough] = makeCanvas(size, size);
    const imgCol = ctxCol.createImageData(size, size);
    const imgBump = ctxBump.createImageData(size, size);
    const imgRough = ctxRough.createImageData(size, size);

    for (let py = 0; py < size; py++) {
      const v = py / size;
      for (let px = 0; px < size; px++) {
        const u = px / size;
        const tu = (u * 2) % 1;
        const tv = (v * 2) % 1;
        const seam = Math.min(tu, 1 - tu, tv, 1 - tv) < 0.022;

        const turb = fbmTileable(u, v, 4, 59, 3);
        const vein = Math.pow(Math.abs(Math.sin((u * 3.1 + v * 1.9 + turb * 2.4) * Math.PI)), 0.25);

        let r: number, g: number, b: number, bump: number, rough: number;
        if (seam) {
          r = 212;
          g = 172;
          b = 92;
          bump = 90;
          rough = 105;
        } else {
          const base = 224 + vein * 28;
          r = clampByte(base);
          g = clampByte(base - 6);
          b = clampByte(base - 14);
          bump = clampByte((0.76 + vein * 0.2) * 255);
          rough = clampByte((0.18 + (1 - vein) * 0.14) * 255);
        }

        const idx = (py * size + px) * 4;
        imgCol.data[idx] = r;
        imgCol.data[idx + 1] = g;
        imgCol.data[idx + 2] = b;
        imgCol.data[idx + 3] = 255;
        imgBump.data[idx] = imgBump.data[idx + 1] = imgBump.data[idx + 2] = bump;
        imgBump.data[idx + 3] = 255;
        imgRough.data[idx] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = rough;
        imgRough.data[idx + 3] = 255;
      }
    }

    ctxCol.putImageData(imgCol, 0, 0);
    ctxBump.putImageData(imgBump, 0, 0);
    ctxRough.putImageData(imgRough, 0, 0);
    return { col: cCol, bump: cBump, rough: cRough };
  }, rx, ry);
}

export function createCarvedWoodPBR(rx = 2, ry = 2): PBRTextureSet {
  return fromCache('wood_256', () => {
    const size = 256;
    const [cCol, ctxCol] = makeCanvas(size, size);
    const [cBump, ctxBump] = makeCanvas(size, size);
    const [cRough, ctxRough] = makeCanvas(size, size);
    const imgCol = ctxCol.createImageData(size, size);
    const imgBump = ctxBump.createImageData(size, size);
    const imgRough = ctxRough.createImageData(size, size);

    for (let py = 0; py < size; py++) {
      const v = py / size;
      for (let px = 0; px < size; px++) {
        const u = px / size;
        const n = fbmTileable(u, v * 0.25, 6, 83, 3);
        const ring = Math.sin((u * 14 + n * 4) * Math.PI) * 0.5 + 0.5;
        const val = ring * 0.65 + n * 0.35;

        const idx = (py * size + px) * 4;
        imgCol.data[idx] = clampByte(76 + val * 50);
        imgCol.data[idx + 1] = clampByte(45 + val * 30);
        imgCol.data[idx + 2] = clampByte(26 + val * 18);
        imgCol.data[idx + 3] = 255;

        const bVal = clampByte((0.32 + val * 0.54) * 255);
        imgBump.data[idx] = imgBump.data[idx + 1] = imgBump.data[idx + 2] = bVal;
        imgBump.data[idx + 3] = 255;

        const rVal = clampByte((0.68 - val * 0.22) * 255);
        imgRough.data[idx] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = rVal;
        imgRough.data[idx + 3] = 255;
      }
    }

    ctxCol.putImageData(imgCol, 0, 0);
    ctxBump.putImageData(imgBump, 0, 0);
    ctxRough.putImageData(imgRough, 0, 0);
    return { col: cCol, bump: cBump, rough: cRough };
  }, rx, ry);
}

/**
 * Rich royal silk-velvet cape weave with embroidered golden Arabesque border trim.
 */
export function createVelvetCapePBR(): PBRTextureSet {
  return fromCache('velvet_cape_256', () => {
    const size = 256;
    const [cCol, ctxCol] = makeCanvas(size, size);
    const [cBump, ctxBump] = makeCanvas(size, size);
    const [cRough, ctxRough] = makeCanvas(size, size);
    const imgCol = ctxCol.createImageData(size, size);
    const imgBump = ctxBump.createImageData(size, size);
    const imgRough = ctxRough.createImageData(size, size);

    for (let py = 0; py < size; py++) {
      const v = py / size; // 0 = top shoulder, 1 = bottom hem
      for (let px = 0; px < size; px++) {
        const u = px / size;
        const weave = ((px + py) % 2 === 0 ? 0.08 : -0.04) + fbmTileable(u, v, 16, 131, 2) * 0.2;
        const sideDist = Math.min(u, 1 - u);
        const hemDist = 1 - v;
        const isOuterTrim = sideDist < 0.055 || hemDist < 0.065;
        const isInnerFiligree =
          !isOuterTrim &&
          ((sideDist > 0.075 && sideDist < 0.115) || (hemDist > 0.085 && hemDist < 0.125)) &&
          Math.sin((u + v) * 64) * Math.cos((u - v) * 64) > 0.1;

        let r: number, g: number, b: number, bump: number, rough: number;
        if (isOuterTrim || isInnerFiligree) {
          r = clampByte(232 + weave * 35);
          g = clampByte(184 + weave * 30);
          b = clampByte(76 + weave * 18);
          bump = 215;
          rough = 72;
        } else {
          // Deep royal indigo-crimson twilight silk velvet gradient
          const grad = v * 0.25;
          r = clampByte(40 + grad * 48 + weave * 28);
          g = clampByte(32 + weave * 24);
          b = clampByte(108 + (1 - grad) * 28 + weave * 32);
          bump = clampByte((0.42 + weave * 0.4) * 255);
          rough = clampByte((0.68 - weave * 0.15) * 255);
        }

        const idx = (py * size + px) * 4;
        imgCol.data[idx] = r;
        imgCol.data[idx + 1] = g;
        imgCol.data[idx + 2] = b;
        imgCol.data[idx + 3] = 255;
        imgBump.data[idx] = imgBump.data[idx + 1] = imgBump.data[idx + 2] = bump;
        imgBump.data[idx + 3] = 255;
        imgRough.data[idx] = imgRough.data[idx + 1] = imgRough.data[idx + 2] = rough;
        imgRough.data[idx + 3] = 255;
      }
    }

    ctxCol.putImageData(imgCol, 0, 0);
    ctxBump.putImageData(imgBump, 0, 0);
    ctxRough.putImageData(imgRough, 0, 0);
    return { col: cCol, bump: cBump, rough: cRough };
  }, 1, 1);
}

let cachedGlowTex: THREE.CanvasTexture | null = null;
export function createSoftGlowTexture(): THREE.CanvasTexture {
  if (cachedGlowTex) return cachedGlowTex;
  const [c, ctx] = makeCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.32, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.16)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  cachedGlowTex = setupTex(c, 1, 1, true);
  cachedGlowTex.wrapS = THREE.ClampToEdgeWrapping;
  cachedGlowTex.wrapT = THREE.ClampToEdgeWrapping;
  return cachedGlowTex;
}

let cachedContactTex: THREE.CanvasTexture | null = null;
export function createContactShadowTexture(): THREE.CanvasTexture {
  if (cachedContactTex) return cachedContactTex;
  const [c, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(8, 8, 18, 0.56)');
  grad.addColorStop(0.55, 'rgba(8, 8, 18, 0.25)');
  grad.addColorStop(1, 'rgba(8, 8, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  cachedContactTex = setupTex(c, 1, 1, true);
  cachedContactTex.wrapS = THREE.ClampToEdgeWrapping;
  cachedContactTex.wrapT = THREE.ClampToEdgeWrapping;
  return cachedContactTex;
}
