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
  private lastFullState: MinimapState | null = null;
  private lastFullHighlightId: string | null = null;

  constructor(miniCanvas: HTMLCanvasElement, fullCanvas: HTMLCanvasElement) {
    this.miniCanvas = miniCanvas;
    this.miniCtx = miniCanvas.getContext('2d')!;
    this.fullCanvas = fullCanvas;
    this.fullCtx = fullCanvas.getContext('2d')!;

    this.mapImg = new Image();
    this.mapImg.onload = () => {
      this.mapReady = true;
      if (this.lastFullState) {
        this.renderFullMap(this.lastFullState, this.lastFullHighlightId);
      }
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
        const maxR = half - 14;
        const fx = d > maxR ? half + (rx / d) * maxR : ox;
        const fy = d > maxR ? half + (ry / d) * maxR : oy;

        // Golden dashed guidance line visible directly inside top-left minimap
        if (d > 8) {
          ctx.save();
          ctx.setLineDash([7, 5]);
          ctx.lineCap = 'round';
          ctx.strokeStyle = 'rgba(12, 18, 38, 0.72)';
          ctx.lineWidth = 4.2;
          ctx.beginPath();
          ctx.moveTo(half, half);
          ctx.lineTo(fx, fy);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(255, 224, 122, 0.92)';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(half, half);
          ctx.lineTo(fx, fy);
          ctx.stroke();
          ctx.restore();
        }

        ctx.fillStyle = 'rgba(255, 209, 92, 0.24)';
        ctx.strokeStyle = '#ffd15c';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(fx, fy, 8.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Directional chevron pointer along perimeter when target lies outside minimap radius
        if (d > maxR) {
          const ang = Math.atan2(ry, rx);
          ctx.save();
          ctx.translate(fx, fy);
          ctx.rotate(ang);
          ctx.fillStyle = '#fff4c8';
          ctx.beginPath();
          ctx.moveTo(6.2, 0);
          ctx.lineTo(-2.2, -4.2);
          ctx.lineTo(-0.4, 0);
          ctx.lineTo(-2.2, 4.2);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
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
    this.lastFullState = state;
    this.lastFullHighlightId = highlightPinId;
    const w = this.fullCanvas.width;
    const h = this.fullCanvas.height;
    const ctx = this.fullCtx;
    ctx.clearRect(0, 0, w, h);

    if (this.mapReady && this.mapImg.naturalWidth > 0) {
      ctx.drawImage(this.mapImg, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#5e462d';
      ctx.fillRect(0, 0, w, h);
    }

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

    const toPx = (wx: number, wz: number): [number, number] => {
      const [u, v] = worldToMapUV(wx, wz);
      return [u * w, v * h];
    };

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

      const labelText = `✦ ${pin.label}`;
      ctx.font = 'bold 16px "PingFang SC", "Noto Sans SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(labelText).width;
      const pillW = tw + 22;
      const pillH = 26;
      const placeBelow = ly - 28 - pillH * 0.5 < 18;
      const pillX = Math.max(16 + pillW * 0.5, Math.min(w - 16 - pillW * 0.5, lx));
      const pillY = Math.max(16 + pillH * 0.5, Math.min(h - 16 - pillH * 0.5, placeBelow ? ly + 28 : ly - 28));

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
