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

const fullLabelOffsets: Record<string, readonly [number, number]> = {
  bazaar: [35, 27], terrace: [-48, -17], cave: [53, -24], sky: [42, 24], harbor: [44, -24]
};

/** Heading-up local map and north-up world map using the same atlas. */
export class WorldMapRenderer {
  private miniCanvas: HTMLCanvasElement;
  private miniCtx: CanvasRenderingContext2D;
  private fullCanvas: HTMLCanvasElement;
  private fullCtx: CanvasRenderingContext2D;
  private readonly atlasArtwork = new Image();
  private atlas: HTMLCanvasElement | null = null;
  private lastMiniKey = '';

  constructor(miniCanvas: HTMLCanvasElement, fullCanvas: HTMLCanvasElement) {
    this.miniCanvas = miniCanvas;
    this.miniCtx = miniCanvas.getContext('2d')!;
    this.fullCanvas = fullCanvas;
    this.fullCtx = fullCanvas.getContext('2d')!;
    this.atlasArtwork.addEventListener('load', () => {
      this.atlas = null;
      this.lastMiniKey = '';
    }, { once: true });
    this.atlasArtwork.src = './ui/world-map-image2.webp';
  }

  private getAtlas(): HTMLCanvasElement {
    const artwork = this.atlasArtwork.naturalWidth > 0 ? this.atlasArtwork : undefined;
    this.atlas ??= createWorldAtlas(artwork);
    return this.atlas;
  }

  private fullProjection() {
    const { width, height } = this.fullCanvas;
    const size = Math.min(width, height) - 34;
    const left = (width - size) / 2;
    const top = (height - size) / 2;
    const scale = size / (ATLAS_EDGE * 2);
    return {
      left, top, size,
      toPixel: (x: number, z: number): [number, number] => [left + (x + ATLAS_EDGE) * scale, top + (z + ATLAS_EDGE) * scale]
    };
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

    ctx.fillStyle = 'rgba(10, 15, 34, 0.72)';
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
    const w = this.fullCanvas.width;
    const h = this.fullCanvas.height;
    const ctx = this.fullCtx;
    const { left, top, size, toPixel: toPx } = this.fullProjection();
    ctx.fillStyle = '#29252a';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(this.getAtlas(), left, top, size, size);
    ctx.strokeStyle = '#cea570';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(left, top, size, size);

    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.34, w * 0.5, h * 0.5, w * 0.66);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(16,10,5,0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // Inset antique-gold cartographer double frame & corner diamonds
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 218, 138, 0.52)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.strokeStyle = 'rgba(255, 218, 138, 0.24)';
    ctx.lineWidth = 1;
    ctx.strokeRect(15, 15, w - 30, h - 30);
    const corners: Array<[number, number]> = [
      [10, 10],
      [w - 10, 10],
      [10, h - 10],
      [w - 10, h - 10]
    ];
    ctx.fillStyle = '#ffe196';
    for (const [cx, cy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 4.5);
      ctx.lineTo(cx + 4.5, cy);
      ctx.lineTo(cx, cy + 4.5);
      ctx.lineTo(cx - 4.5, cy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    const [ux, uy] = toPx(state.playerX, state.playerZ);

    // Golden dashed route trajectory toward active quest objective
    if (typeof state.objectiveX === 'number' && typeof state.objectiveZ === 'number') {
      const [qx, qy] = toPx(state.objectiveX, state.objectiveZ);
      ctx.save();
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = 'rgba(255, 224, 132, 0.78)';
      ctx.lineWidth = 2.4;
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
      ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffe96e';
      ctx.strokeStyle = '#332005';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, -6.5);
      ctx.lineTo(5, 0);
      ctx.lineTo(0, 6.5);
      ctx.lineTo(-5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    for (const pin of state.pins) {
      const [lx, ly] = toPx(pin.x, pin.z);
      const highlighted = pin.id === highlightPinId;

      if (highlighted) {
        ctx.save();
        ctx.strokeStyle = '#4ef2ff';
        ctx.lineWidth = 3;
        ctx.fillStyle = 'rgba(78, 242, 255, 0.22)';
        ctx.beginPath();
        ctx.arc(lx, ly, 16.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Soft drop shadow + gold collar + jewel pin core
      ctx.fillStyle = 'rgba(8, 6, 4, 0.45)';
      ctx.beginPath();
      ctx.ellipse(lx, ly + 4, 11, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fff3d1';
      ctx.strokeStyle = '#6b4714';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(lx, ly, 11.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = pin.color;
      ctx.beginPath();
      ctx.arc(lx, ly, 8.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(lx - 2.6, ly - 2.6, 2.3, 0, Math.PI * 2);
      ctx.fill();

      const labelText = pin.label;
      ctx.font = 'bold 15px "PingFang SC", "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(labelText).width;
      const pillW = tw + 22;
      const pillH = 26;
      const [offsetX, offsetY] = fullLabelOffsets[pin.id] ?? [0, -27];
      const pillX = Math.max(16 + pillW * 0.5, Math.min(w - 16 - pillW * 0.5, lx + offsetX));
      const pillY = Math.max(16 + pillH * 0.5, Math.min(h - 16 - pillH * 0.5, ly + offsetY));
      if (offsetX) {
        ctx.strokeStyle = 'rgba(255, 216, 153, 0.65)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(pillX, pillY);
        ctx.stroke();
      }

      ctx.fillStyle = highlighted ? 'rgba(15, 29, 64, 0.96)' : 'rgba(11, 17, 38, 0.9)';
      ctx.strokeStyle = highlighted ? '#4ef2ff' : 'rgba(255, 214, 130, 0.78)';
      ctx.lineWidth = highlighted ? 2 : 1.5;
      ctx.beginPath();
      ctx.roundRect(pillX - pillW * 0.5, pillY - pillH * 0.5, pillW, pillH, 13);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = highlighted ? '#ffffff' : '#fff3d4';
      ctx.fillText(labelText, pillX, pillY + 0.5);
    }

    if (typeof state.objectiveX === 'number' && typeof state.objectiveZ === 'number') {
      const [qx, qy] = toPx(state.objectiveX, state.objectiveZ);
      ctx.save();
      ctx.strokeStyle = '#ffd15c';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(qx, qy, 17.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 236, 170, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(qx, qy, 23, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    this.drawCompassRose(ctx, w - 52, 52, 24);

    // Bright cyan halo under Aladdin's directional marker
    const halo = ctx.createRadialGradient(ux, uy, 2, ux, uy, 22);
    halo.addColorStop(0, 'rgba(72, 247, 255, 0.45)');
    halo.addColorStop(1, 'rgba(72, 247, 255, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(ux, uy, 22, 0, Math.PI * 2);
    ctx.fill();
    this.drawPlayerArrow(ctx, ux, uy, -state.playerYaw + Math.PI, 13.5);
  }

  hitTestFullMapPin(u: number, v: number, pins: WorldPin[]): WorldPin | null {
    let best: WorldPin | null = null;
    let bestD = 26;
    const { toPixel } = this.fullProjection();
    const px = u * this.fullCanvas.width;
    const py = v * this.fullCanvas.height;
    for (const pin of pins) {
      const [x, y] = toPixel(pin.x, pin.z);
      const [offsetX, offsetY] = fullLabelOffsets[pin.id] ?? [0, -27];
      const d = Math.min(Math.hypot(px - x, py - y), Math.hypot(px - x - offsetX, py - y - offsetY) + 7);
      if (d < bestD) {
        bestD = d;
        best = pin;
      }
    }
    return best;
  }
}
