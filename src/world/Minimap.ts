import { ATLAS_EDGE, createWorldAtlas } from './WorldAtlas';
import { SKY_ISLES } from './WorldTerrain';

export interface WorldPin {
  id: string;
  label: string;
  sublabel: string;
  tag: string;
  image: string;
  x: number;
  z: number;
  y?: number;
  color: string;
}

export interface MinimapState {
  playerX: number;
  playerY: number;
  playerZ: number;
  playerYaw: number;
  cameraYaw: number;
  objectiveX?: number;
  objectiveZ?: number;
  shards: Array<{ x: number; z: number; collected: boolean }>;
  pins: WorldPin[];
}

interface LabelBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface DrawnPin {
  pin: WorldPin;
  x: number;
  y: number;
  label?: LabelBox;
}

const preferredLabelSide: Record<string, readonly [number, number]> = {
  bazaar: [-1.2, 1.2], terrace: [-1, 0], cave: [1, 0], sky: [1, 1], harbor: [0, 1]
};
const labelSides = [[0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
const labelOffsets = [1, 1.4, 1.9].flatMap((reach) => labelSides.map(([dx, dy]) => [dx * reach, dy * reach]));

function overlaps(a: LabelBox, b: LabelBox): boolean {
  return a.x < b.x + b.width + 3 && a.x + a.width + 3 > b.x &&
    a.y < b.y + b.height + 3 && a.y + a.height + 3 > b.y;
}

/** Heading-up local map and north-up world map using the same atlas. */
export class WorldMapRenderer {
  private miniCanvas: HTMLCanvasElement;
  private miniCtx: CanvasRenderingContext2D;
  private fullCanvas: HTMLCanvasElement;
  private fullCtx: CanvasRenderingContext2D;
  private readonly atlasArtwork = new Image();
  private atlas: HTMLCanvasElement | null = null;
  private lastMiniKey = '';
  private fullZoom = 1;
  private fullCenterX = 0;
  private fullCenterZ = 0;
  private fullMapState: MinimapState | null = null;
  private fullHighlight: string | null = null;
  private drawnPins: DrawnPin[] = [];

  constructor(miniCanvas: HTMLCanvasElement, fullCanvas: HTMLCanvasElement) {
    this.miniCanvas = miniCanvas;
    this.miniCtx = miniCanvas.getContext('2d')!;
    this.fullCanvas = fullCanvas;
    this.fullCtx = fullCanvas.getContext('2d')!;
    this.atlasArtwork.addEventListener('load', () => {
      this.atlas = null;
      this.lastMiniKey = '';
      if (this.fullMapState) this.renderFullMap(this.fullMapState, this.fullHighlight);
    }, { once: true });
    this.atlasArtwork.src = './ui/world-map-image2.webp';
  }

  private getAtlas(): HTMLCanvasElement {
    const artwork = this.atlasArtwork.naturalWidth > 0 ? this.atlasArtwork : undefined;
    this.atlas ??= createWorldAtlas(artwork);
    return this.atlas;
  }

  private fullFit(width: number, height: number): number {
    return Math.max(1, Math.min(width, height) - 20) / (ATLAS_EDGE * 2);
  }

  resetFullView(): void {
    this.fullZoom = 1;
    this.fullCenterX = 0;
    this.fullCenterZ = 0;
  }

  transformFullMap(from: readonly [number, number], to: readonly [number, number], zoom: number): boolean {
    const width = this.fullCanvas.clientWidth;
    const height = this.fullCanvas.clientHeight;
    if (!width || !height) return false;
    const fit = this.fullFit(width, height);
    const oldScale = fit * this.fullZoom;
    const nextZoom = Math.max(1, Math.min(4.5, this.fullZoom * zoom));
    const nextScale = fit * nextZoom;
    // Convert the original anchor to world space, then keep it under the new midpoint.
    const nextX = this.fullCenterX + (from[0] - 0.5) * width / oldScale - (to[0] - 0.5) * width / nextScale;
    const nextZ = this.fullCenterZ + (from[1] - 0.5) * height / oldScale - (to[1] - 0.5) * height / nextScale;
    const clampedX = this.clampMapCenter(nextX, width, nextScale);
    const clampedZ = this.clampMapCenter(nextZ, height, nextScale);
    const changed = nextZoom !== this.fullZoom || clampedX !== this.fullCenterX || clampedZ !== this.fullCenterZ;
    this.fullZoom = nextZoom;
    this.fullCenterX = clampedX;
    this.fullCenterZ = clampedZ;
    return changed;
  }

  private clampMapCenter(center: number, span: number, scale: number): number {
    const limit = Math.max(0, ATLAS_EDGE - span / (2 * scale));
    return Math.max(-limit, Math.min(limit, center));
  }

  private drawPlayerArrow(ctx: CanvasRenderingContext2D, px: number, py: number, rotRad: number, radius: number): void {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rotRad);
    ctx.fillStyle = '#48f7ff';
    ctx.strokeStyle = '#09162e';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, -radius);
    ctx.lineTo(radius * 0.72, radius * 0.82);
    ctx.lineTo(0, radius * 0.38);
    ctx.lineTo(-radius * 0.72, radius * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  renderMinimap(state: MinimapState): void {
    const mask = state.shards.reduce((acc, shard, i) => (shard.collected ? acc | (1 << i) : acc), 0);
    const inSky = state.playerY >= 17;
    const key = [state.playerX.toFixed(1), state.playerZ.toFixed(1), Math.round(state.playerYaw * 80),
      Math.round(state.cameraYaw * 80), state.objectiveX, state.objectiveZ, mask, inSky].join(',');
    if (key === this.lastMiniKey) return;
    this.lastMiniKey = key;

    const ctx = this.miniCtx;
    const size = this.miniCanvas.width;
    const half = size / 2;
    const scale = half / (inSky ? 64 : 37);
    const angle = state.cameraYaw;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const toPixel = (x: number, z: number): [number, number] => {
      const dx = (x - state.playerX) * scale;
      const dz = (z - state.playerZ) * scale;
      return [half + dx * cos - dz * sin, half + dx * sin + dz * cos];
    };
    const within = (x: number, z: number, pad = 12): boolean => Math.hypot(x - half, z - half) < half - pad;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#2b2625';
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.translate(-state.playerX, -state.playerZ);
    ctx.drawImage(this.getAtlas(), -ATLAS_EDGE, -ATLAS_EDGE, ATLAS_EDGE * 2, ATLAS_EDGE * 2);
    if (inSky) {
      for (const isle of SKY_ISLES) {
        ctx.beginPath();
        ctx.arc(isle.x, isle.z, isle.radius, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(116,227,234,0.32)';
        ctx.strokeStyle = '#adf5e7';
        ctx.lineWidth = 0.58;
        ctx.setLineDash([1.35, 1.1]);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();

    const shade = ctx.createRadialGradient(half, half, half * 0.64, half, half, half);
    shade.addColorStop(0, 'rgba(19,25,33,0)');
    shade.addColorStop(1, 'rgba(19,25,33,0.54)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, size, size);

    for (const shard of state.shards) {
      if (shard.collected) continue;
      const [x, z] = toPixel(shard.x, shard.z);
      if (!within(x, z)) continue;
      ctx.fillStyle = '#ffde8a';
      ctx.strokeStyle = '#2c221a';
      ctx.lineWidth = 1.55;
      ctx.beginPath();
      ctx.arc(x, z, 3.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    for (const pin of state.pins) {
      if (pin.id === 'sky' && !inSky) continue;
      const [x, z] = toPixel(pin.x, pin.z);
      if (!within(x, z, 18) || Math.hypot(x - half, z - half) < 14) continue;
      ctx.fillStyle = pin.color;
      ctx.strokeStyle = '#fff0cc';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.arc(x, z, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (state.objectiveX !== undefined && state.objectiveZ !== undefined) {
      const [x, z] = toPixel(state.objectiveX, state.objectiveZ);
      const dx = x - half;
      const dz = z - half;
      const distance = Math.hypot(dx, dz);
      const limit = half - 18;
      const factor = distance > limit ? limit / distance : 1;
      const px = half + dx * factor;
      const pz = half + dz * factor;
      if (distance > 13) {
        ctx.lineCap = 'round';
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 2.8;
        ctx.strokeStyle = '#ffe19a';
        ctx.beginPath();
        ctx.moveTo(half + dx / distance * 15, half + dz / distance * 15);
        ctx.lineTo(px, pz);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.save();
        ctx.translate(px, pz);
        ctx.rotate(distance > limit ? Math.atan2(dz, dx) + Math.PI / 2 : Math.PI / 4);
        ctx.fillStyle = '#ffdd87';
        ctx.strokeStyle = '#4b311d';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        if (distance > limit) {
          ctx.moveTo(0, -8);
          ctx.lineTo(6, 5);
          ctx.lineTo(-6, 5);
          ctx.closePath();
        } else ctx.rect(-4.6, -4.6, 9.2, 9.2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    const northRadius = half - 13;
    const nx = half + Math.sin(angle) * northRadius;
    const nz = half - Math.cos(angle) * northRadius;
    ctx.fillStyle = '#192536';
    ctx.strokeStyle = '#d7b576';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(nx, nz, 10.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffe5ad';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, nz + 0.5);
    this.drawPlayerArrow(ctx, half, half, angle - state.playerYaw + Math.PI, 11.7);
    ctx.restore();
  }

  private drawCompassRose(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number): void {
    ctx.save();
    ctx.translate(cx, cy);

    ctx.fillStyle = 'rgba(10, 15, 34, 0.6)';
    ctx.strokeStyle = 'rgba(255, 214, 130, 0.65)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 214, 130, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, radius - 5, 0, Math.PI * 2);
    ctx.stroke();

    // Diagonal minor rays
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = 'rgba(255, 214, 130, 0.42)';
      ctx.beginPath();
      ctx.moveTo(0, -(radius - 7));
      ctx.lineTo(2.4, 0);
      ctx.lineTo(-2.4, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Cardinal 4-point star
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = i === 0 ? '#ffe598' : 'rgba(244, 214, 142, 0.78)';
      ctx.beginPath();
      ctx.moveTo(0, -(radius - 3));
      ctx.lineTo(3.8, 0);
      ctx.lineTo(0, -3.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(110, 74, 24, 0.85)';
      ctx.beginPath();
      ctx.moveTo(0, -(radius - 3));
      ctx.lineTo(-3.8, 0);
      ctx.lineTo(0, -3.8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.font = 'bold 10px "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe598';
    ctx.fillText('N', 0, -radius + 9);
    ctx.fillStyle = 'rgba(255, 234, 185, 0.65)';
    ctx.font = 'bold 8px sans-serif';
    ctx.fillText('S', 0, radius - 8);
    ctx.fillText('W', -radius + 8, 0.5);
    ctx.fillText('E', radius - 8, 0.5);
    ctx.restore();
  }

  renderFullMap(state: MinimapState, highlightPinId: string | null = null): void {
    const w = this.fullCanvas.clientWidth;
    const h = this.fullCanvas.clientHeight;
    if (!w || !h) return;
    this.fullMapState = state;
    this.fullHighlight = highlightPinId;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bufferWidth = Math.round(w * dpr);
    const bufferHeight = Math.round(h * dpr);
    if (this.fullCanvas.width !== bufferWidth || this.fullCanvas.height !== bufferHeight) {
      this.fullCanvas.width = bufferWidth;
      this.fullCanvas.height = bufferHeight;
    }
    const ctx = this.fullCtx;
    ctx.setTransform(bufferWidth / w, 0, 0, bufferHeight / h, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const scale = this.fullFit(w, h) * this.fullZoom;
    this.fullCenterX = this.clampMapCenter(this.fullCenterX, w, scale);
    this.fullCenterZ = this.clampMapCenter(this.fullCenterZ, h, scale);
    const toPx = (x: number, z: number): [number, number] => [
      w * 0.5 + (x - this.fullCenterX) * scale,
      h * 0.5 + (z - this.fullCenterZ) * scale
    ];
    const [left, top] = toPx(-ATLAS_EDGE, -ATLAS_EDGE);
    const size = 2 * ATLAS_EDGE * scale;
    const atlas = this.getAtlas();
    ctx.fillStyle = 'rgba(9, 17, 37, 0.6)';
    ctx.fillRect(0, 0, w, h);
    const textureSize = Math.max(w, h);
    ctx.globalAlpha = 0.13;
    ctx.drawImage(atlas, (w - textureSize) / 2, (h - textureSize) / 2, textureSize, textureSize);
    ctx.globalAlpha = 1;
    ctx.drawImage(atlas, left, top, size, size);
    ctx.strokeStyle = '#c4a574';
    ctx.lineWidth = 1;
    ctx.strokeRect(left, top, size, size);

    const [ux, uy] = toPx(state.playerX, state.playerZ);

    // Golden dashed route trajectory toward active quest objective
    if (typeof state.objectiveX === 'number' && typeof state.objectiveZ === 'number') {
      const [qx, qy] = toPx(state.objectiveX, state.objectiveZ);
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = 'rgba(255, 224, 132, 0.78)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(ux, uy);
      ctx.lineTo(qx, qy);
      ctx.stroke();
      ctx.restore();
    }

    for (const s of state.shards) {
      if (s.collected) continue;
      const [sx, sy] = toPx(s.x, s.z);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.fillStyle = 'rgba(255, 233, 110, 0.26)';
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe96e';
      ctx.strokeStyle = '#332005';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.lineTo(3, 0);
      ctx.lineTo(0, 4);
      ctx.lineTo(-3, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    if (typeof state.objectiveX === 'number' && typeof state.objectiveZ === 'number') {
      const [qx, qy] = toPx(state.objectiveX, state.objectiveZ);
      ctx.save();
      ctx.strokeStyle = '#ffd15c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(qx, qy, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    this.drawAtlasPins(state.pins.map((pin) => {
      const [x, y] = toPx(pin.x, pin.z);
      return { pin, x, y };
    }), w, h, ux, uy, highlightPinId);

    this.drawCompassRose(ctx, w - 27, 27, 18);

    // Bright cyan halo under Aladdin's directional marker
    const halo = ctx.createRadialGradient(ux, uy, 2, ux, uy, 22);
    halo.addColorStop(0, 'rgba(72, 247, 255, 0.45)');
    halo.addColorStop(1, 'rgba(72, 247, 255, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(ux, uy, 22, 0, Math.PI * 2);
    ctx.fill();
    this.drawPlayerArrow(ctx, ux, uy, -state.playerYaw + Math.PI, 9);
  }

  private drawAtlasPins(pins: DrawnPin[], w: number, h: number, playerX: number, playerY: number, highlight: string | null): void {
    const ctx = this.fullCtx;
    this.drawnPins = pins.filter(({ x, y }) => x >= 0 && x <= w && y >= 0 && y <= h);
    const reserved: LabelBox[] = this.drawnPins.map(({ x, y }) => ({ x: x - 7, y: y - 7, width: 14, height: 14 }));
    reserved.push({ x: playerX - 10, y: playerY - 10, width: 20, height: 20 });
    reserved.push({ x: w - 48, y: 6, width: 42, height: 42 });
    reserved.push({ x: 6, y: h - 49, width: 125, height: 43 });
    reserved.push({ x: 6, y: 6, width: 103, height: 24 });
    reserved.push({ x: w - 134, y: h - 34, width: 128, height: 28 });
    ctx.font = '700 12px "PingFang SC", "Noto Sans SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const item of this.drawnPins) {
      const { pin, x, y } = item;
      const highlighted = pin.id === highlight;
      const width = Math.ceil(ctx.measureText(pin.label).width) + 14;
      const height = 20;
      const sides = [preferredLabelSide[pin.id] ?? [0, -1], ...labelOffsets];
      for (const [dx, dy] of sides) {
        const box = {
          x: x - width / 2 + dx * (width / 2 + 10),
          y: y - height / 2 + dy * (height / 2 + 10),
          width, height
        };
        if (box.x < 6 || box.y < 6 || box.x + width > w - 6 || box.y + height > h - 6 ||
          reserved.some((area) => overlaps(area, box))) continue;
        item.label = box;
        reserved.push(box);
        ctx.strokeStyle = 'rgba(255, 237, 192, 0.82)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(box.x + width / 2, box.y + height / 2);
        ctx.stroke();
        ctx.fillStyle = highlighted ? 'rgba(13, 57, 78, 0.6)' : 'rgba(9, 16, 35, 0.6)';
        ctx.strokeStyle = highlighted ? '#73f3ff' : 'rgba(255, 225, 165, 0.8)';
        ctx.beginPath();
        ctx.roundRect(box.x, box.y, width, height, 7);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fff4db';
        ctx.fillText(pin.label, box.x + width / 2, box.y + height / 2 + 0.5);
        break;
      }
    }
    for (const { pin, x, y } of this.drawnPins) {
      const highlighted = pin.id === highlight;
      ctx.fillStyle = pin.color;
      ctx.strokeStyle = highlighted ? '#80f9ff' : '#fff1cd';
      ctx.lineWidth = highlighted ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(x, y, highlighted ? 8 : 5.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  hitTestFullMapPin(u: number, v: number): WorldPin | null {
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    const px = u * this.fullCanvas.clientWidth;
    const py = v * this.fullCanvas.clientHeight;
    let best: WorldPin | null = null;
    let bestD = 13;
    for (const { pin, x, y, label } of this.drawnPins) {
      if (label && px >= label.x && px <= label.x + label.width && py >= label.y && py <= label.y + label.height) return pin;
      const d = Math.hypot(px - x, py - y);
      if (d < bestD) {
        bestD = d;
        best = pin;
      }
    }
    return best;
  }
}
