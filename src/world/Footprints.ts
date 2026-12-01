import * as THREE from 'three';

/**
 * Ground contact feedback: fading boot-print decals + pooled dust puffs.
 *
 * Design notes
 * ------------
 * - **Sand**: a boot-sole shaped decal is stamped at the footfall point, alternating
 *   left / right feet, plus 0-2 tiny dust grains.
 * - **Stone**: implemented as a *faint scuff* (same sole mask, 0.10 effective opacity,
 *   0.72x size) so the player still gets contact feedback without muddy footprints on
 *   rock. Flip `STONE_SCUFF_OPACITY` to 0 if pure "stone shows nothing" is preferred.
 * - **Water**: `step()` and `burst()` are hard no-ops; the water system owns ripples
 *   and splash VFX, so this module never draws on water.
 * - **Draw calls**: exactly 2 — one `InstancedMesh` for every print in the pool and one
 *   `Points` cloud for every dust particle. Both are fully preallocated on creation:
 *   `step()` / `burst()` never allocate geometries, materials, textures or objects.
 * - Textures are generated with `document.createElement('canvas')` inside
 *   `createFootprintSystem()` only, so importing this module in a non-DOM context
 *   (server / build tooling) can never throw.
 * - Per-instance alpha on the decal `InstancedMesh` and per-particle point size are
 *   supplied through two tiny `onBeforeCompile` patches on stock `MeshBasicMaterial` /
 *   `PointsMaterial`; stock materials cannot vary those per instance otherwise.
 */

export type GroundKind = 'sand' | 'stone' | 'water';

export interface FootprintOptions {
  /** max footprints alive at once (default 96) */
  maxPrints?: number;
  /** seconds a footprint takes to fade out (default 9) */
  printLifetime?: number;
  /** max concurrent dust puffs (default 64) */
  maxPuffs?: number;
}

export interface FootprintSystem {
  /** Add to the scene at the origin: all submitted coordinates are group-local. */
  group: THREE.Group;
  /**
   * Call on each footfall. yaw = character facing (see `forward = (sin yaw, 0, cos yaw)`).
   * `y` is the ground height at the footfall. Water is a no-op; stone leaves a faint scuff.
   */
  step(x: number, y: number, z: number, yaw: number, kind: GroundKind): void;
  /**
   * Bigger burst: sprint start, landing, jumping out of sand. `strength` ~1 is a normal
   * footfall kick, ~2 is a hard landing; it scales particle count, speed and size.
   * Water is a no-op (the water system owns its splash).
   */
  burst(x: number, y: number, z: number, kind: GroundKind, strength: number): void;
  /** Advance lifetimes, fade decals and integrate dust. Call every frame. */
  update(dt: number): void;
  /** Free geometries, materials and generated textures. Idempotent. */
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------

const DEFAULT_MAX_PRINTS = 96;
const DEFAULT_PRINT_LIFETIME = 9;
const DEFAULT_MAX_PUFFS = 64;

/** Sole decal footprint dimensions in metres (canvas is 64x96 => same 2:3 ratio). */
const PRINT_WIDTH = 0.185;
const PRINT_LENGTH = 0.28;
/** Small lift above the supplied ground height (polygonOffset handles the rest). */
const PRINT_Y_LIFT = 0.012;
/** Fraction of the lifetime the print stays fully opaque before fading out. */
const PRINT_HOLD = 0.45;

const SAND_PRINT_OPACITY = 0.42;
/** Stone scuff opacity; expressed as a fraction of the sand material opacity. */
const STONE_SCUFF_OPACITY = 0.1;
const STONE_PRINT_SCALE = 0.72;

/** Footfall offsets relative to the character root, along facing / right vectors. */
const STEP_SIDE_OFFSET = 0.16;
const STEP_FORWARD_OFFSET = 0.22;

const DUST_SAND_HEX = 0xd9c39a;
const DUST_STONE_HEX = 0xbdb6ac;
const DUST_GRAVITY = 4.2;
const DUST_DRAG = 2.6;
const MAX_DUST_STRENGTH = 2.5;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function canvasTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 64x96 alpha mask of a boot sole: the heel is drawn at the top of the canvas (which
 * maps to the back of the foot), the tapered toe at the bottom. Worn tread grooves are
 * erased with `destination-out` so the print reads as a sole rather than a blob.
 * One texture is shared by every print.
 */
function createSoleMaskTexture(): THREE.CanvasTexture {
  const W = 64;
  const H = 96;
  const [canvas, ctx] = makeCanvas(W, H);

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255, 255, 255, 1)';

  // One continuous boot-sole silhouette: broad rounded heel, mild arch pinch,
  // widest at the ball of the foot, then a gently tapered squarish toe.
  ctx.beginPath();
  ctx.moveTo(32, 5); // heel top centre
  ctx.bezierCurveTo(42, 5, 46, 11, 46, 20); // right heel shoulder
  ctx.bezierCurveTo(46, 29, 44, 37, 44, 45); // right arch (mild pinch)
  ctx.bezierCurveTo(44, 53, 51, 57, 51, 66); // flare out to the ball
  ctx.bezierCurveTo(51, 76, 48, 86, 44, 89); // right toe taper
  ctx.bezierCurveTo(40, 93, 24, 93, 20, 89); // toe box
  ctx.bezierCurveTo(16, 86, 13, 76, 13, 66); // left toe taper
  ctx.bezierCurveTo(13, 57, 20, 53, 20, 45); // left ball
  ctx.bezierCurveTo(20, 37, 18, 29, 18, 20); // left arch
  ctx.bezierCurveTo(18, 11, 22, 5, 32, 5); // left heel shoulder
  ctx.closePath();
  ctx.fill();

  // Worn tread grooves (erase alpha so the ground shows through).
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.lineWidth = 2.1;
  for (let i = 0; i < 3; i++) {
    const y = 62 + i * 8.5;
    ctx.beginPath();
    ctx.moveTo(17, y);
    ctx.quadraticCurveTo(32, y + 4.5, 48, y);
    ctx.stroke();
  }
  // Heel blocks: one bar low on the heel plus a chevron near the top.
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.moveTo(23, 31);
  ctx.quadraticCurveTo(32, 34, 41, 31);
  ctx.stroke();
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  ctx.moveTo(25, 14);
  ctx.lineTo(32, 19);
  ctx.lineTo(39, 14);
  ctx.stroke();

  // Deterministic edge wear speckles.
  let seed = 1337;
  const nextSeed = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 22; i++) {
    const x = 19 + nextSeed() * 26;
    const y = 9 + nextSeed() * 78;
    const r = 0.6 + nextSeed() * 1.5;
    ctx.fillStyle = `rgba(0, 0, 0, ${(0.2 + nextSeed() * 0.35).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';

  return canvasTexture(canvas);
}

/** 32x32 soft radial alpha sprite reused by every dust particle. */
function createDustSpriteTexture(): THREE.CanvasTexture {
  const SIZE = 32;
  const [canvas, ctx] = makeCanvas(SIZE, SIZE);
  const half = SIZE * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.62)');
  grad.addColorStop(0.7, 'rgba(255, 255, 255, 0.18)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, SIZE, SIZE);
  return canvasTexture(canvas);
}

/** Feed a per-instance `aFade` attribute into a stock MeshBasicMaterial's alpha. */
function applyPerInstanceFadeShader(material: THREE.MeshBasicMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute float aFade;\nvarying float vFade;\n${shader.vertexShader}`;
    const vertexPatched = shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n\tvFade = aFade;'
    );
    if (vertexPatched === shader.vertexShader) {
      console.warn('[Footprints] decal vertex shader patch missed; per-print fade disabled.');
    }
    shader.vertexShader = vertexPatched;

    shader.fragmentShader = `varying float vFade;\n${shader.fragmentShader}`;
    const fragmentPatched = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      '#include <opaque_fragment>\n\tgl_FragColor.a *= vFade;'
    );
    if (fragmentPatched === shader.fragmentShader) {
      console.warn('[Footprints] decal fragment shader patch missed; per-print fade disabled.');
    }
    shader.fragmentShader = fragmentPatched;
  };
  material.customProgramCacheKey = () => 'footprint-decal-fade-v1';
}

/** Feed a per-particle `aSize` multiplier into a stock PointsMaterial's gl_PointSize. */
function applyPerParticleSizeShader(material: THREE.PointsMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `attribute float aSize;\n${shader.vertexShader}`;
    const patched = shader.vertexShader.replace('gl_PointSize = size;', 'gl_PointSize = size * aSize;');
    if (patched === shader.vertexShader) {
      console.warn('[Footprints] dust point-size shader patch missed; per-particle size disabled.');
    }
    shader.vertexShader = patched;
  };
  material.customProgramCacheKey = () => 'footprint-dust-size-v1';
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createFootprintSystem(opts: FootprintOptions = {}): FootprintSystem {
  const maxPrints = Math.max(1, Math.floor(opts.maxPrints ?? DEFAULT_MAX_PRINTS));
  const printLifetime = Math.max(0.25, opts.printLifetime ?? DEFAULT_PRINT_LIFETIME);
  const maxPuffs = Math.max(1, Math.floor(opts.maxPuffs ?? DEFAULT_MAX_PUFFS));

  // ---- shared textures ----------------------------------------------------
  const soleTexture = createSoleMaskTexture();
  const dustTexture = createDustSpriteTexture();
  const sandDustColor = new THREE.Color(DUST_SAND_HEX);
  const stoneDustColor = new THREE.Color(DUST_STONE_HEX);

  // ---- footprint decal pool (1 draw call) --------------------------------
  const printGeometry = new THREE.PlaneGeometry(PRINT_WIDTH, PRINT_LENGTH);
  printGeometry.rotateX(-Math.PI / 2);

  const printFadeAttribute = new THREE.InstancedBufferAttribute(new Float32Array(maxPrints), 1);
  printFadeAttribute.setUsage(THREE.DynamicDrawUsage);
  printGeometry.setAttribute('aFade', printFadeAttribute);
  const printFade = printFadeAttribute.array as Float32Array;

  const printMaterial = new THREE.MeshBasicMaterial({
    map: soleTexture,
    color: 0x3b2a1b,
    transparent: true,
    opacity: SAND_PRINT_OPACITY,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  applyPerInstanceFadeShader(printMaterial);

  const printMesh = new THREE.InstancedMesh(printGeometry, printMaterial, maxPrints);
  printMesh.name = 'footprints-decal';
  printMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  printMesh.frustumCulled = false;
  printMesh.renderOrder = 1;

  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < maxPrints; i++) printMesh.setMatrixAt(i, zeroMatrix);
  printMesh.instanceMatrix.needsUpdate = true;

  const printAge = new Float32Array(maxPrints);
  const printLife = new Float32Array(maxPrints);
  const printStrength = new Float32Array(maxPrints);
  const printAlive = new Uint8Array(maxPrints);
  let printCursor = 0;
  let printAliveCount = 0;

  // ---- dust puff pool (1 draw call) --------------------------------------
  const dustPositions = new Float32Array(maxPuffs * 3);
  const dustColors = new Float32Array(maxPuffs * 4);
  const dustSizes = new Float32Array(maxPuffs);

  const dustPositionAttribute = new THREE.BufferAttribute(dustPositions, 3);
  dustPositionAttribute.setUsage(THREE.DynamicDrawUsage);
  const dustColorAttribute = new THREE.BufferAttribute(dustColors, 4);
  dustColorAttribute.setUsage(THREE.DynamicDrawUsage);
  const dustSizeAttribute = new THREE.BufferAttribute(dustSizes, 1);
  dustSizeAttribute.setUsage(THREE.DynamicDrawUsage);

  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', dustPositionAttribute);
  dustGeometry.setAttribute('color', dustColorAttribute);
  dustGeometry.setAttribute('aSize', dustSizeAttribute);

  for (let i = 0; i < maxPuffs; i++) {
    dustPositions[i * 3 + 1] = -1000;
    dustColors[i * 4] = 1;
    dustColors[i * 4 + 1] = 1;
    dustColors[i * 4 + 2] = 1;
    dustSizes[i] = 0;
  }

  const dustMaterial = new THREE.PointsMaterial({
    size: 0.22,
    sizeAttenuation: true,
    map: dustTexture,
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    opacity: 1
  });
  applyPerParticleSizeShader(dustMaterial);

  const dustPoints = new THREE.Points(dustGeometry, dustMaterial);
  dustPoints.name = 'footprints-dust';
  dustPoints.frustumCulled = false;
  dustPoints.renderOrder = 2;

  // Per-particle simulation state.
  const dustVelocity = new Float32Array(maxPuffs * 3);
  const dustAge = new Float32Array(maxPuffs);
  const dustLife = new Float32Array(maxPuffs);
  const dustSizeStart = new Float32Array(maxPuffs);
  const dustSizeEnd = new Float32Array(maxPuffs);
  const dustBaseAlpha = new Float32Array(maxPuffs);
  const dustFloorY = new Float32Array(maxPuffs);
  const dustAlive = new Uint8Array(maxPuffs);
  let dustCursor = 0;
  let dustActiveCount = 0;
  let dustNeedsUpload = false;

  // Scratch objects — reused every spawn, never allocated per step.
  const tmpMatrix = new THREE.Matrix4();
  const tmpPosition = new THREE.Vector3();
  const tmpQuaternion = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);

  let footSide = 1; // alternates left / right foot
  let disposed = false;

  const group = new THREE.Group();
  group.name = 'Footprints';
  group.add(printMesh);
  group.add(dustPoints);

  // ---- footprint spawning -------------------------------------------------
  function spawnPrint(x: number, y: number, z: number, yaw: number, strength: number, scale: number): void {
    const slot = printCursor;
    printCursor = (printCursor + 1) % maxPrints;
    if (!printAlive[slot]) printAliveCount++;

    printAlive[slot] = 1;
    printAge[slot] = 0;
    printLife[slot] = printLifetime;
    printStrength[slot] = strength;

    const forwardX = Math.sin(yaw);
    const forwardZ = Math.cos(yaw);
    // Character's right vector for a yaw-rotated +Z facing.
    const rightX = -forwardZ;
    const rightZ = forwardX;

    const side = footSide;
    footSide = -footSide;

    tmpPosition.set(
      x + rightX * STEP_SIDE_OFFSET * side + forwardX * STEP_FORWARD_OFFSET + rand(-0.015, 0.015),
      y + PRINT_Y_LIFT,
      z + rightZ * STEP_SIDE_OFFSET * side + forwardZ * STEP_FORWARD_OFFSET + rand(-0.015, 0.015)
    );
    tmpQuaternion.setFromAxisAngle(upAxis, yaw + rand(-0.09, 0.09));
    tmpScale.setScalar(rand(0.93, 1.06) * scale);
    tmpMatrix.compose(tmpPosition, tmpQuaternion, tmpScale);

    printMesh.setMatrixAt(slot, tmpMatrix);
    printMesh.instanceMatrix.needsUpdate = true;

    printFade[slot] = strength;
    printFadeAttribute.needsUpdate = true;
  }

  // ---- dust spawning ------------------------------------------------------
  function pushPuff(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    sizeStart: number,
    sizeEnd: number,
    alpha: number,
    color: THREE.Color,
    floorY: number
  ): void {
    const slot = dustCursor;
    dustCursor = (dustCursor + 1) % maxPuffs;
    if (!dustAlive[slot]) dustActiveCount++;

    dustAlive[slot] = 1;
    dustAge[slot] = 0;
    dustLife[slot] = life;
    dustSizeStart[slot] = sizeStart;
    dustSizeEnd[slot] = sizeEnd;
    dustBaseAlpha[slot] = alpha;
    dustFloorY[slot] = floorY;

    const i3 = slot * 3;
    dustPositions[i3] = x;
    dustPositions[i3 + 1] = y;
    dustPositions[i3 + 2] = z;
    dustVelocity[i3] = vx;
    dustVelocity[i3 + 1] = vy;
    dustVelocity[i3 + 2] = vz;

    const i4 = slot * 4;
    dustColors[i4] = color.r;
    dustColors[i4 + 1] = color.g;
    dustColors[i4 + 2] = color.b;
    dustColors[i4 + 3] = 0;
    dustSizes[slot] = sizeStart;

    dustNeedsUpload = true;
  }

  function emitStepGrains(x: number, y: number, z: number, kind: GroundKind): void {
    const color = kind === 'stone' ? stoneDustColor : sandDustColor;
    let count: number;
    if (kind === 'stone') {
      count = Math.random() < 0.55 ? 0 : 1;
    } else {
      const roll = Math.random();
      count = roll < 0.5 ? 0 : roll < 0.85 ? 1 : 2;
    }

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const outward = rand(0.05, 0.2);
      pushPuff(
        x + Math.cos(angle) * rand(0.02, 0.09),
        y + rand(0.02, 0.06),
        z + Math.sin(angle) * rand(0.02, 0.09),
        Math.cos(angle) * outward,
        rand(0.18, 0.4),
        Math.sin(angle) * outward,
        rand(0.32, 0.5),
        rand(0.1, 0.16),
        rand(0.24, 0.36),
        rand(0.45, 0.62),
        color,
        y + 0.005
      );
    }
  }

  function emitBurstDust(x: number, y: number, z: number, kind: GroundKind, strength: number): void {
    const s = clamp(strength, 0.35, MAX_DUST_STRENGTH);
    const color = kind === 'stone' ? stoneDustColor : sandDustColor;
    const stoneScale = kind === 'stone' ? 0.85 : 1;
    const count = Math.round(clamp((10 + Math.random() * 6) * (0.55 + 0.45 * s), 4, 34));
    const speedScale = 0.55 + 0.35 * s;

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const outward = rand(0.25, 1.15) * speedScale;
      pushPuff(
        x + Math.cos(angle) * rand(0.02, 0.16),
        y + rand(0.03, 0.14),
        z + Math.sin(angle) * rand(0.02, 0.16),
        Math.cos(angle) * outward,
        rand(0.55, 1.5) * speedScale,
        Math.sin(angle) * outward,
        rand(0.5, 0.78),
        rand(0.32, 0.5) * stoneScale,
        rand(0.7, 1.05) * stoneScale,
        rand(0.45, 0.68),
        color,
        y + 0.005
      );
    }
  }

  // ---- simulation ---------------------------------------------------------
  function updatePrints(dt: number): void {
    if (printAliveCount === 0) return;
    let fadeDirty = false;
    for (let i = 0; i < maxPrints; i++) {
      if (!printAlive[i]) continue;
      const age = printAge[i] + dt;
      if (age >= printLife[i]) {
        printAlive[i] = 0;
        printAliveCount--;
        printFade[i] = 0;
        printMesh.setMatrixAt(i, zeroMatrix);
        printMesh.instanceMatrix.needsUpdate = true;
        fadeDirty = true;
        continue;
      }
      printAge[i] = age;
      const t = age / printLife[i];
      const fade = t <= PRINT_HOLD ? 1 : 1 - smoothstep01((t - PRINT_HOLD) / (1 - PRINT_HOLD));
      const next = printStrength[i] * fade;
      if (Math.abs(next - printFade[i]) > 1e-4) {
        printFade[i] = next;
        fadeDirty = true;
      }
    }
    if (fadeDirty) printFadeAttribute.needsUpdate = true;
  }

  function flushDustBuffers(): void {
    dustPositionAttribute.needsUpdate = true;
    dustColorAttribute.needsUpdate = true;
    dustSizeAttribute.needsUpdate = true;
  }

  function updateDust(dt: number): void {
    if (dustActiveCount === 0) {
      if (dustNeedsUpload) {
        flushDustBuffers();
        dustNeedsUpload = false;
      }
      return;
    }

    let upload = false;
    for (let i = 0; i < maxPuffs; i++) {
      if (!dustAlive[i]) continue;

      const age = dustAge[i] + dt;
      const life = dustLife[i];
      const i3 = i * 3;
      const i4 = i * 4;

      if (age >= life) {
        dustAlive[i] = 0;
        dustActiveCount--;
        dustSizes[i] = 0;
        dustColors[i4 + 3] = 0;
        dustPositions[i3 + 1] = -1000;
        upload = true;
        continue;
      }

      dustAge[i] = age;
      const damp = 1 / (1 + DUST_DRAG * dt);
      let vx = dustVelocity[i3] * damp;
      let vy = dustVelocity[i3 + 1] * damp - DUST_GRAVITY * dt;
      let vz = dustVelocity[i3 + 2] * damp;

      let px = dustPositions[i3] + vx * dt;
      let py = dustPositions[i3 + 1] + vy * dt;
      let pz = dustPositions[i3 + 2] + vz * dt;

      // Settle on the ground instead of sinking through it.
      if (py < dustFloorY[i]) {
        py = dustFloorY[i];
        vy = 0;
        vx *= 0.35;
        vz *= 0.35;
      }
      dustVelocity[i3] = vx;
      dustVelocity[i3 + 1] = vy;
      dustVelocity[i3 + 2] = vz;
      dustPositions[i3] = px;
      dustPositions[i3 + 1] = py;
      dustPositions[i3 + 2] = pz;

      const t = age / life;
      const grow = Math.min(1, t * 2.3);
      dustSizes[i] = dustSizeStart[i] + (dustSizeEnd[i] - dustSizeStart[i]) * grow;
      dustColors[i4 + 3] = dustBaseAlpha[i] * Math.min(1, t * 7) * Math.pow(1 - t, 1.5);
      upload = true;
    }

    if (upload || dustNeedsUpload) {
      flushDustBuffers();
      dustNeedsUpload = false;
    }
  }

  // ---- public methods -----------------------------------------------------
  function step(x: number, y: number, z: number, yaw: number, kind: GroundKind): void {
    if (disposed || kind === 'water') return;

    if (kind === 'sand') {
      spawnPrint(x, y, z, yaw, 1, 1);
    } else {
      spawnPrint(x, y, z, yaw, STONE_SCUFF_OPACITY / SAND_PRINT_OPACITY, STONE_PRINT_SCALE);
    }
    emitStepGrains(x, y, z, kind);
  }

  function burst(x: number, y: number, z: number, kind: GroundKind, strength: number): void {
    if (disposed || kind === 'water') return;
    emitBurstDust(x, y, z, kind, strength);
  }

  function update(dt: number): void {
    if (disposed || !(dt > 0)) return;
    updatePrints(dt);
    updateDust(Math.min(dt, 0.1));
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;

    group.remove(printMesh);
    group.remove(dustPoints);
    group.clear();

    printGeometry.dispose();
    printMaterial.dispose();
    printMesh.dispose();
    soleTexture.dispose();

    dustGeometry.dispose();
    dustMaterial.dispose();
    dustTexture.dispose();
  }

  return { group, step, burst, update, dispose };
}
