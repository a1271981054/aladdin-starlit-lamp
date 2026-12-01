/**
 * Boot-time asset preloader.
 *
 * The open world lazy-loads ~57 GLBs and ~41 PBR/photo textures as it builds.
 * On a fast connection that is invisible, but on a slow one a model can pop in
 * after the player is already walking around. This module downloads and parses
 * everything up front so the loading screen - not gameplay - pays that cost:
 *
 *  - GLBs are `fetch`ed as a stream so the loading screen reports real bytes,
 *    parsed exactly once with `GLTFLoader.parseAsync` (no second download), and
 *    seeded into `modelLoader`'s shared scene cache, so `createOpenWorld` later
 *    clones them instead of re-fetching/re-parsing.
 *  - Images are `fetch`ed, `createImageBitmap`-decoded and kept in a module
 *    cache, which warms the browser HTTP cache and pays the decode cost before
 *    `THREE.TextureLoader` asks for the same URL during world build.
 *
 * Fail-open by design: a single broken asset is logged and skipped, never
 * rejects the whole preload (the runtime loader still has its own fallback).
 * Only an aborted `signal` rejects.
 *
 * No external dependencies.
 */
import type * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { isAssetCached, seedSceneCache } from './modelLoader';

export interface PreloadProgress {
  loaded: number;
  total: number;
  percent: number;
  label: string;
}

export interface PreloadFailure {
  kind: 'model' | 'image';
  /** Model name (no extension) or the image URL. */
  name: string;
  reason: string;
}

export interface PreloadOptions {
  /** GLB file names (without extension) under /models/ */
  models: string[];
  /** Extra image URLs to fetch and decode */
  images?: string[];
  /** called on every meaningful progress change */
  onProgress?: (p: PreloadProgress) => void;
  /** abort support */
  signal?: AbortSignal;
  /** parallel fetches (default 6) */
  concurrency?: number;
}

export interface PreloadResult {
  /** every fetched GLB, parsed and ready — keyed by model name */
  models: Map<string, THREE.Object3D>;
  bytesDownloaded: number;
  durationMs: number;
  /** Assets that failed to fetch/parse. The game still starts without them. */
  failures: PreloadFailure[];
}

const DEFAULT_CONCURRENCY = 6;
/** Weight of the model phase in `percent`; the rest belongs to the image phase. */
const MODEL_PHASE_SHARE = 0.8;
/** A single malformed/slow GLB must not trap the boot flow forever. */
const PARSE_TIMEOUT_MS = 20000;
const EMIT_INTERVAL_MS = 60;

/**
 * Mirrors `modelLoader.ts`'s loader configuration: GLTFLoader + meshopt only
 * (the runtime loader configures no DRACO decoder, and none of the shipped GLBs
 * use Draco), so the preloaded Object3D is identical to the runtime one.
 */
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);

/** Decoded images, kept alive after preload so the browser can reuse them. */
const imageCache = new Map<string, ImageBitmap>();

/** Returns the decoded bitmap a previous preload produced for `url`, if any. */
export function getPreloadedImage(url: string): ImageBitmap | undefined {
  return imageCache.get(url);
}

interface TrackedAsset {
  kind: 'model' | 'image';
  /** Model name without extension, or the image URL. */
  name: string;
  url: string;
  /** Total bytes from Content-Length / Blob.size; null while unknown. */
  size: number | null;
  received: number;
  /** Fetch + parse/decode finished (successfully or not). */
  settled: boolean;
}

interface PreloadState {
  models: TrackedAsset[];
  images: TrackedAsset[];
  bytesDownloaded: number;
  failures: PreloadFailure[];
  modelsDone: number;
  imagesDone: number;
  onProgress?: (p: PreloadProgress) => void;
  lastEmit: number;
}

function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new DOMException('资源预载已取消', 'AbortError');
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError(signal);
}

function isAbortError(error: unknown, signal: AbortSignal | undefined): boolean {
  if (signal?.aborted) return true;
  return error instanceof DOMException && error.name === 'AbortError';
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${label} 解析超时（>${timeoutMs}ms）`));
    }, timeoutMs);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        window.clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/** How far through their phase a list of assets is, 0..1 (byte-aware when possible). */
function phaseFraction(assets: TrackedAsset[]): number {
  if (assets.length === 0) return 1;
  let sum = 0;
  for (const asset of assets) {
    if (asset.settled) {
      sum += 1;
      continue;
    }
    if (asset.size !== null && asset.size > 0) {
      // Up to 90% for the download; the last 10% lands when parsing finishes.
      sum += Math.min(1, asset.received / asset.size) * 0.9;
    }
    // Unknown size: fall back to item counts (0 until settled).
  }
  return Math.min(1, sum / assets.length);
}

function estimateTotalBytes(state: PreloadState): number {
  let total = 0;
  for (const asset of [...state.models, ...state.images]) {
    total += asset.size ?? asset.received;
  }
  return Math.max(total, state.bytesDownloaded);
}

function currentLabel(state: PreloadState): string {
  if (state.modelsDone < state.models.length) {
    return `模型 ${state.modelsDone}/${state.models.length}`;
  }
  if (state.imagesDone < state.images.length) {
    return `贴图 ${state.imagesDone}/${state.images.length}`;
  }
  return '资源就绪';
}

function buildProgress(state: PreloadState): PreloadProgress {
  const hasModels = state.models.length > 0;
  const hasImages = state.images.length > 0;
  const modelShare = hasModels ? (hasImages ? MODEL_PHASE_SHARE : 1) : 0;
  const raw =
    modelShare * phaseFraction(state.models) +
    (1 - modelShare) * phaseFraction(state.images);
  return {
    loaded: state.bytesDownloaded,
    total: estimateTotalBytes(state),
    percent: Math.max(0, Math.min(100, raw * 100)),
    label: currentLabel(state)
  };
}

function emitProgress(state: PreloadState, force = false): void {
  if (!state.onProgress) return;
  const now = performance.now();
  if (!force && now - state.lastEmit < EMIT_INTERVAL_MS) return;
  state.lastEmit = now;
  try {
    state.onProgress(buildProgress(state));
  } catch {
    // A listener error must never abort the preload (and with it the boot flow).
  }
}

/** Reads a response body chunk by chunk so `onBytes` sees real network progress. */
async function readResponseBuffer(
  response: Response,
  asset: TrackedAsset,
  onBytes: (delta: number) => void,
  signal: AbortSignal | undefined
): Promise<ArrayBuffer> {
  // Content-Length is the encoded size; it only matches the bytes we read when
  // the response is not compressed (static .glb files are not).
  const contentLength = response.headers.get('content-length');
  const contentEncoding = response.headers.get('content-encoding');
  if (contentLength && !contentEncoding) {
    const size = Number(contentLength);
    if (Number.isFinite(size) && size > 0) asset.size = size;
  }

  if (!response.body) {
    const buffer = await response.arrayBuffer();
    asset.received = buffer.byteLength;
    onBytes(buffer.byteLength);
    return buffer;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      throwIfAborted(signal);
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      chunks.push(value);
      total += value.byteLength;
      asset.received = total;
      onBytes(value.byteLength);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

async function loadModelAsset(
  asset: TrackedAsset,
  signal: AbortSignal | undefined,
  onBytes: (delta: number) => void
): Promise<THREE.Object3D> {
  const response = await fetch(asset.url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const buffer = await readResponseBuffer(response, asset, onBytes, signal);
  const gltf = await withTimeout(loader.parseAsync(buffer, ''), PARSE_TIMEOUT_MS, asset.name);
  // Hand the same scene the runtime loader would have built to its shared cache,
  // so world construction clones it instead of downloading + parsing it again.
  seedSceneCache(asset.name, gltf);
  return gltf.scene;
}

async function loadImageAsset(
  asset: TrackedAsset,
  signal: AbortSignal | undefined,
  onBytes: (delta: number) => void
): Promise<void> {
  const response = await fetch(asset.url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  asset.size = blob.size;
  asset.received = blob.size;
  onBytes(blob.size);
  const bitmap = await withTimeout(createImageBitmap(blob), PARSE_TIMEOUT_MS, asset.name);
  const previous = imageCache.get(asset.url);
  imageCache.set(asset.url, bitmap);
  if (previous && previous !== bitmap) previous.close();
}

function trackAsset(kind: 'model' | 'image', name: string, url: string): TrackedAsset {
  return { kind, name, url, size: null, received: 0, settled: false };
}

function makeState(opts: PreloadOptions): PreloadState {
  const models = (opts.models ?? []).filter((name) => typeof name === 'string' && name.length > 0);
  const images = opts.images ?? [];
  return {
    // Mirror `modelLoader`'s exact request path so the HTTP cache entry matches.
    models: models.map((name) => trackAsset('model', name, `./models/${name}.glb`)),
    images: images.map((url) => trackAsset('image', url, url)),
    bytesDownloaded: 0,
    failures: [],
    modelsDone: 0,
    imagesDone: 0,
    onProgress: opts.onProgress,
    lastEmit: 0
  };
}

/** Runs `worker` over `assets` with a bounded number of parallel slots. */
async function runQueue(
  assets: TrackedAsset[],
  concurrency: number,
  signal: AbortSignal | undefined,
  state: PreloadState,
  phase: 'models' | 'images',
  worker: (asset: TrackedAsset, onBytes: (delta: number) => void) => Promise<void>
): Promise<void> {
  // Already-settled assets were skipped by the caller (e.g. models that were
  // already in the shared cache) and must not be downloaded again.
  const queue = assets.filter((asset) => !asset.settled);
  const slots = Math.max(1, Math.min(concurrency, queue.length || 1));

  const runners = Array.from({ length: slots }, async () => {
    for (;;) {
      throwIfAborted(signal);
      const asset = queue.shift();
      if (!asset) return;
      try {
        await worker(asset, (delta) => {
          state.bytesDownloaded += delta;
          emitProgress(state);
        });
        asset.settled = true;
      } catch (error) {
        if (isAbortError(error, signal)) throw error;
        asset.settled = true;
        const reason = error instanceof Error ? error.message : String(error);
        state.failures.push({ kind: asset.kind, name: asset.name, reason });
        console.warn(
          `[preload] ${asset.kind === 'model' ? '模型' : '贴图'} ${asset.name} 预载失败，继续启动`,
          error
        );
      } finally {
        if (asset.settled) {
          if (phase === 'models') state.modelsDone += 1;
          else state.imagesDone += 1;
          emitProgress(state, true);
        }
      }
      // GLB parsing is CPU-heavy; yield a macrotask so the bar can paint.
      await new Promise<void>((resolve) => {
        window.setTimeout(() => resolve(), 0);
      });
    }
  });

  const settled = await Promise.allSettled(runners);
  throwIfAborted(signal);
  for (const result of settled) {
    if (result.status === 'rejected') throw result.reason;
  }
}

export async function preloadGameAssets(opts: PreloadOptions): Promise<PreloadResult> {
  const startedAt = performance.now();
  const signal = opts.signal;
  throwIfAborted(signal);

  const concurrency = Math.max(
    1,
    Math.min(12, Math.floor(opts.concurrency ?? DEFAULT_CONCURRENCY))
  );
  const state = makeState(opts);
  const resultModels = new Map<string, THREE.Object3D>();

  // Models already in the shared cache need neither a download nor a parse.
  for (const asset of state.models) {
    if (isAssetCached(asset.name)) {
      asset.settled = true;
      state.modelsDone += 1;
    }
  }

  emitProgress(state, true);

  await runQueue(state.models, concurrency, signal, state, 'models', async (asset, onBytes) => {
    const object = await loadModelAsset(asset, signal, onBytes);
    resultModels.set(asset.name, object);
  });
  throwIfAborted(signal);

  await runQueue(state.images, concurrency, signal, state, 'images', async (asset, onBytes) => {
    await loadImageAsset(asset, signal, onBytes);
  });
  throwIfAborted(signal);

  emitProgress(state, true);
  return {
    models: resultModels,
    bytesDownloaded: state.bytesDownloaded,
    durationMs: performance.now() - startedAt,
    failures: state.failures
  };
}
