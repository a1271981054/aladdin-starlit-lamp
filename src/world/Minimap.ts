export interface WorldPin {
  id: string;
  label: string;
  sublabel: string;
  x: number;
  z: number;
  y?: number;
  color: string;
}

export interface MinimapState {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  cameraYaw: number;
  objectiveX?: number;
  objectiveZ?: number;
  shards: Array<{ x: number; z: number; collected: boolean }>;
  pins: WorldPin[];
}

/**
 * Projects 3D world coordinates (wx, wz) onto normalized [0..1] UV coordinates
 * matching the hand-painted top-down parchment map (/ui/world_map_art.jpg).
 */
function worldToMapUV(wx: number, wz: number): [number, number] {
  const u = Math.max(0.04, Math.min(0.96, 0.5 + wx * (0.29 / 52)));
  const v = Math.max(0.05, Math.min(0.95, 0.53 + wz * (0.31 / 62)));
  return [u, v];
}

/**
 * Dual canvas renderer for:
 * 1) Live Heading-Up Rotating Circular Minimap (rotates smoothly with cameraYaw + N compass marker)
 * 2) North-Up Full World Map & Fast Travel modal backed by AI parchment map art.
 */
export class WorldMapRenderer {
  private miniCanvas: HTMLCanvasElement;
  private miniCtx: CanvasRenderingContext2D;
  private fullCanvas: HTMLCanvasElement;
  private fullCtx: CanvasRenderingContext2D;
  private mapImg: HTMLImageElement;
  private mapReady = false;
  private lastMiniKey = '';

  constructor(miniCanvas: HTMLCanvasElement, fullCanvas: HTMLCanvasElement) {
    this.miniCanvas = miniCanvas;
    this.miniCtx = miniCanvas.getContext('2d')!;
    this.fullCanvas = fullCanvas;
    this.fullCtx = fullCanvas.getContext('2d')!;

    this.mapImg = new Image();
    this.mapImg.onload = () => {
      this.mapReady = true;
    };
    this.mapImg.src = './ui/world_map_art.jpg';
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
    const collectedMask = state.shards.reduce((acc, s, i) => (s.collected ? acc | (1 << i) : acc), 0);
    const qKey = `${state.playerX.toFixed(1)},${state.playerZ.toFixed(1)},${Math.round(state.playerYaw * 80)},${Math.round(
      state.cameraYaw * 80
    )},${state.objectiveX ?? ''},${state.objectiveZ ?? ''},${collectedMask},${this.mapReady ? 1 : 0}`;
    if (qKey === this.lastMiniKey) return;
    this.lastMiniKey = qKey;

    const size = this.miniCanvas.width;
    const half = size * 0.5;
    const ctx = this.miniCtx;
    ctx.clearRect(0, 0, size, size);

    const [cu, cv] = worldToMapUV(state.playerX, state.playerZ);
    const spanV = 0.22;
    const aspect =
      this.mapReady && this.mapImg.naturalHeight > 0 ? this.mapImg.naturalWidth / this.mapImg.naturalHeight : 16 / 9;
    const spanU = spanV / aspect;
    // Scale px per UV delta using full image diagonal coverage so rotation never clips corners
    const pxPerSpanU = size / (spanU * 2);
    const pxPerSpanV = size / (spanV * 2);

    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.clip();

    if (this.mapReady && this.mapImg.naturalWidth > 0) {
      const iw = this.mapImg.naturalWidth;
      const ih = this.mapImg.naturalHeight;
      // Rotate world map by cameraYaw so UP on minimap matches forward camera view (-Z when yaw=0)
      ctx.save();
      ctx.translate(half, half);
      ctx.rotate(state.cameraYaw);
      ctx.drawImage(this.mapImg, -cu * (iw / (spanU * 2 * iw)) * size, -cv * (ih / (spanV * 2 * ih)) * size, size / (spanU * 2), size / (spanV * 2));
      ctx.restore();

      const cosY = Math.cos(state.cameraYaw);
      const sinY = Math.sin(state.cameraYaw);
      const toMiniPx = (wx: number, wz: number): [number, number] => {
        const [u, v] = worldToMapUV(wx, wz);
        const dx = (u - cu) * pxPerSpanU;
        const dy = (v - cv) * pxPerSpanV;
        return [half + dx * cosY - dy * sinY, half + dx * sinY + dy * cosY];
      };

      // Subtle dark outer vignette
      const vig = ctx.createRadialGradient(half, half, size * 0.28, half, half, half);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(8,12,26,0.48)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, size, size);

      for (const s of state.shards) {
        if (s.collected) continue;
        const [px, py] = toMiniPx(s.x, s.z);
        ctx.fillStyle = '#ffe56b';
        ctx.strokeStyle = '#1b1406';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(px, py, 3.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      for (const pin of state.pins) {
        const [px, py] = toMiniPx(pin.x, pin.z);
        // Clamp off-edge pins gently inside compass rim for directional guidance
        const rx = px - half;
        const ry = py - half;
        const d = Math.hypot(rx, ry);
        const maxR = half - 14;
        const fx = d > maxR ? half + (rx / d) * maxR : px;
        const fy = d > maxR ? half + (ry / d) * maxR : py;
        ctx.fillStyle = pin.color;
        ctx.strokeStyle = '#fff5d1';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(fx, fy, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      if (typeof state.objectiveX === 'number' && typeof state.objectiveZ === 'number') {
        const [ox, oy] = toMiniPx(state.objectiveX, state.objectiveZ);
        const rx = ox - half;
        const ry = oy - half;
        const d = Math.hypot(rx, ry);
        const maxR = half - 13;
        const fx = d > maxR ? half + (rx / d) * maxR : ox;
        const fy = d > maxR ? half + (ry / d) * maxR : oy;
        ctx.strokeStyle = '#ffd15c';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(fx, fy, 8.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Orbiting North ('N') compass badge synced to camera rotation
      const northAngle = state.cameraYaw - Math.PI * 0.5;
      const nr = half - 13;
      const nx = half + Math.cos(northAngle) * nr;
      const ny = half + Math.sin(northAngle) * nr;
      ctx.fillStyle = 'rgba(12, 18, 42, 0.92)';
      ctx.strokeStyle = '#ffd27d';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(nx, ny, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffdf88';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', nx, ny + 0.5);

      // Center player arrow oriented relative to heading-up camera
      const relArrowRot = state.cameraYaw - state.playerYaw + Math.PI;
      this.drawPlayerArrow(ctx, half, half, relArrowRot, 8.8);
      ctx.restore();
      return;
    }

    ctx.fillStyle = '#4e3c2c';
    ctx.fillRect(0, 0, size, size);
    this.drawPlayerArrow(ctx, half, half, state.cameraYaw - state.playerYaw + Math.PI, 8.8);
    ctx.restore();
  }

  renderFullMap(state: MinimapState): void {
    const w = this.fullCanvas.width;
    const h = this.fullCanvas.height;
    const ctx = this.fullCtx;
    ctx.clearRect(0, 0, w, h);

    if (this.mapReady && this.mapImg.naturalWidth > 0) {
      ctx.drawImage(this.mapImg, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#6f5336';
      ctx.fillRect(0, 0, w, h);
    }

    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.3, w * 0.5, h * 0.5, w * 0.68);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(14,10,6,0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    const toPx = (wx: number, wz: number): [number, number] => {
      const [u, v] = worldToMapUV(wx, wz);
      return [u * w, v * h];
    };

    for (const s of state.shards) {
      if (s.collected) continue;
      const [sx, sy] = toPx(s.x, s.z);
      ctx.save();
      ctx.translate(sx, sy);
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
      ctx.fillStyle = pin.color;
      ctx.strokeStyle = '#fff6dc';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(lx, ly, 9.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = 'bold 17px "PingFang SC", "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(pin.label).width;
      const pillW = tw + 20;
      const pillH = 26;
      const pillY = ly - 25;

      ctx.fillStyle = 'rgba(11, 17, 38, 0.88)';
      ctx.strokeStyle = 'rgba(255, 210, 125, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(lx - pillW * 0.5, pillY - pillH * 0.5, pillW, pillH, 13);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fff2ce';
      ctx.fillText(pin.label, lx, pillY + 0.5);
    }

    if (typeof state.objectiveX === 'number' && typeof state.objectiveZ === 'number') {
      const [qx, qy] = toPx(state.objectiveX, state.objectiveZ);
      ctx.strokeStyle = '#ffd15c';
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.arc(qx, qy, 17, 0, Math.PI * 2);
      ctx.stroke();
    }

    const [ux, uy] = toPx(state.playerX, state.playerZ);
    this.drawPlayerArrow(ctx, ux, uy, -state.playerYaw + Math.PI, 13);
  }

  hitTestFullMapPin(u: number, v: number, pins: WorldPin[]): WorldPin | null {
    let best: WorldPin | null = null;
    let bestD = 0.14;
    for (const pin of pins) {
      const [pu, pv] = worldToMapUV(pin.x, pin.z);
      const d = Math.hypot(u - pu, v - pv);
      if (d < bestD) {
        bestD = d;
        best = pin;
      }
    }
    return best;
  }
}
