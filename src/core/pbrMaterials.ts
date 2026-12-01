import * as THREE from 'three';

export interface PbrDetailSpec {
  /** Path (without extension) of a second, much higher-frequency map. */
  base: string;
  /** Detail tiles per UV unit. The ratio to the base repeat breaks up tiling. */
  repeat: number;
  /** 0..1 how strongly the detail modulates the albedo (default 0.45). */
  weight?: number;
}

export interface PbrSetSpec {
  /** Base name of the files in /textures/pbr, e.g. "sand" -> sand_diff.jpg */
  id: string;
  repeat: number;
  normalStrength?: number;
  /** Multiplied into the albedo so one set can serve several tints. */
  tint?: number;
  roughness?: number;
  /** Some sets supply only diffuse and normal maps. Defaults to true. */
  useRoughnessMap?: boolean;
  metalness?: number;
  /** AO+roughness+metal packed map (Poly Haven "arm"). */
  useArm?: boolean;
}

export interface PbrMaterialResult {
  material: THREE.MeshStandardMaterial;
  /** Resolves once every map has loaded (or failed). */
  ready: Promise<void>;
}

const cache = new Map<string, PbrMaterialResult>();
const loader = new THREE.TextureLoader();

function loadMap(
  url: string,
  repeat: number,
  srgb: boolean
): Promise<THREE.Texture | null> {
  return new Promise((resolve) => {
    loader.load(
      url,
      (tex) => {
        // Poly Haven sets are authored seamless, so plain repeat tiles cleanly
        // (mirroring them produced a kaleidoscope chevron on large flats).
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeat, repeat);
        tex.anisotropy = 8;
        if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
        resolve(tex);
      },
      undefined,
      () => resolve(null)
    );
  });
}

/**
 * Builds a material from Poly Haven (CC0) photo-scanned maps served out of
 * /textures/pbr. The material is returned immediately with a flat colour and the
 * maps are swapped in as they arrive, so nothing blocks the first frame.
 *
 * Pass `fallbackColor` to control what shows before the diffuse lands.
 */
export function pbrMaterial(
  spec: PbrSetSpec,
  fallbackColor = 0xffffff,
  detail?: PbrDetailSpec
): PbrMaterialResult {
  const key = `${spec.id}|${spec.repeat}|${spec.normalStrength ?? 1}|${spec.tint ?? 0}|${spec.roughness ?? 0.9}|${spec.useRoughnessMap !== false}|${spec.metalness ?? 0}|${spec.useArm ? 1 : 0}|d:${detail?.base ?? ''}|${detail?.repeat ?? 0}|${detail?.weight ?? 0}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const material = new THREE.MeshStandardMaterial({
    color: spec.tint ?? fallbackColor,
    roughness: spec.roughness ?? 0.9,
    metalness: spec.metalness ?? 0
  });

  // Seed a 1x1 map so `vMapUv` always exists — the detail layer patches
  // `map_fragment`, which would not compile without a base map bound.
  const seed = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  seed.needsUpdate = true;
  material.map = seed;

  let detailReady: Promise<void> | undefined;
  if (detail) {
    const detailMap: { value: THREE.Texture } = { value: seed };
    const detailWeight = { value: 0 };
    const detailScale = { value: detail.repeat / spec.repeat };
    material.customProgramCacheKey = () => 'pbr-detail';
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uDetailMap = detailMap;
      shader.uniforms.uDetailWeight = detailWeight;
      shader.uniforms.uDetailScale = detailScale;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform sampler2D uDetailMap;\nuniform float uDetailWeight;\nuniform float uDetailScale;'
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          vec3 detailTexel = texture2D(uDetailMap, vMapUv * uDetailScale).rgb;
          float detailLum = dot(detailTexel, vec3(0.299, 0.587, 0.114));
          // Brightness-neutral: 0.82..1.18 modulation keeps the average albedo intact.
          diffuseColor.rgb *= mix(1.0, 0.82 + detailLum * 0.36, uDetailWeight);`
        );
    };
    detailReady = loadMap(`${detail.base}.jpg`, detail.repeat, true).then((texture) => {
      if (!texture) return;
      detailMap.value = texture;
      detailWeight.value = detail.weight ?? 0.45;
    });
  }

  const base = `./textures/pbr/${spec.id}`;
  const ready = Promise.all([
    detailReady,
    loadMap(`${base}_diff.jpg`, spec.repeat, true).then((t) => {
      if (!t) return;
      material.map = t;
      material.color.setHex(spec.tint ?? 0xffffff);
      material.needsUpdate = true;
    }),
    loadMap(`${base}_nor.jpg`, spec.repeat, false).then((t) => {
      if (!t) return;
      material.normalMap = t;
      const s = spec.normalStrength ?? 1;
      material.normalScale = new THREE.Vector2(s, s);
      material.needsUpdate = true;
    }),
    spec.useRoughnessMap !== false
      ? loadMap(`${base}_rough.jpg`, spec.repeat, false).then((t) => {
          if (!t) return;
          material.roughnessMap = t;
          material.roughness = 1;
          material.needsUpdate = true;
        })
      : Promise.resolve(),
    spec.useArm
      ? loadMap(`${base}_arm.jpg`, spec.repeat, false).then((t) => {
          if (!t) return;
          material.aoMap = t;
          material.needsUpdate = true;
        })
      : Promise.resolve()
  ]).then(() => undefined);

  const result: PbrMaterialResult = { material, ready };
  cache.set(key, result);
  return result;
}

/** Fire-and-forget variant for call sites that only need the material. */
export function pbr(
  spec: PbrSetSpec,
  fallbackColor?: number,
  detail?: PbrDetailSpec
): THREE.MeshStandardMaterial {
  return pbrMaterial(spec, fallbackColor, detail).material;
}
