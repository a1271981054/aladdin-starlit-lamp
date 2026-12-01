import * as THREE from 'three';

export type BasinWaterKind = 'oasis' | 'harbor';

// World-space wave vectors avoid stretched repeats when the same material spans a larger basin.
const SWELL_FIELD = /* glsl */ `
  vec3 wave(vec2 p, vec2 k, float amplitude, float phase, float footprint) {
    float angle = dot(k, p) - phase;
    float filtered = 1.0 - smoothstep(0.7, 2.45, length(k) * footprint);
    return amplitude * filtered * vec3(k * cos(angle), sin(angle));
  }

  vec3 swell(vec2 p, float time, float sea, float footprint) {
    vec2 warped = p + vec2(
      0.57 * sin(dot(p, vec2(0.16, 0.13)) - time * 0.39),
      0.42 * sin(dot(p, vec2(0.09, -0.18)) + time * 0.31)
    );
    float f = mix(1.0, 0.76, sea);
    vec3 motion = wave(warped, vec2(0.63, 1.23) * f, mix(0.023, 0.066, sea), time * 1.29, footprint);
    motion += wave(warped, vec2(-1.28, 1.67) * f, mix(0.012, 0.036, sea), time * 1.72 + 0.8, footprint);
    motion += wave(warped, vec2(1.85, 1.05) * f, mix(0.009, 0.023, sea), time * 1.56 + 2.9, footprint);
    return motion;
  }
`;

export function createBasinWaterMesh(
  radius: number,
  kind: BasinWaterKind,
  depth: number,
  skyUniforms: Record<string, THREE.IUniform>
): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const sea = kind === 'harbor';
  const segments = sea ? 64 : 36;
  const geometry = new THREE.PlaneGeometry(radius * 2, radius * 2, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...skyUniforms,
      uRadius: { value: radius },
      uBasinDepth: { value: depth },
      uSea: { value: Number(sea) },
      uDeep: { value: new THREE.Color(sea ? 0x0b5770 : 0x117767) },
      uShallows: { value: new THREE.Color(sea ? 0x64bdb5 : 0x80caaa) }
    },
    fog: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uRadius;
      uniform float uSea;
      varying vec3 vWorld;
      varying vec2 vBasin;
      #include <fog_pars_vertex>
      ${SWELL_FIELD}

      void main() {
        vec3 p = position;
        float shore = 1.0 - smoothstep(uRadius - mix(1.25, 3.2, uSea), uRadius, length(p.xz));
        p.y += swell(p.xz, uTime, uSea, 0.0).z * shore;
        vBasin = p.xz;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uRadius;
      uniform float uBasinDepth;
      uniform float uSea;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uDeep;
      uniform vec3 uShallows;
      varying vec3 vWorld;
      varying vec2 vBasin;
      #include <fog_pars_fragment>
      ${SWELL_FIELD}

      void main() {
        vec2 p = vBasin;
        float radial = length(p);
        float footprint = max(length(dFdx(p)), length(dFdy(p)));
        if (radial > uRadius) discard;
        float radiusFraction = radial / uRadius;
        float depth = 0.02 + (1.0 - radiusFraction * radiusFraction) * uBasinDepth;
        float shore = 1.0 - smoothstep(uRadius - mix(1.25, 3.2, uSea), uRadius, radial);

        vec2 distortion = vec2(
          sin(dot(p, vec2(0.74, 0.53)) + uTime * 0.63),
          cos(dot(p, vec2(-0.42, 0.93)) - uTime * 0.52)
        );
        vec2 q = p + 0.22 * distortion;
        vec2 slope = swell(p, uTime, uSea, footprint).xy * shore;
        slope += wave(q, vec2(1.1, 4.7), 0.016, uTime * 2.7, footprint).xy;
        slope += wave(q, vec2(-4.2, 5.1), 0.011, uTime * 3.2 + 1.1, footprint).xy;
        slope += wave(q, vec2(8.6, 2.7), 0.006, uTime * 4.1 + 2.4, footprint).xy;
        slope += wave(q, vec2(2.8, -13.3), 0.003, uTime * 5.0, footprint).xy;
        vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));
        vec3 view = normalize(cameraPosition - vWorld);

        // Pale, sandy shallows remain transparent; deeper water absorbs the warm tones.
        float deep = 1.0 - exp(-depth * mix(1.04, 1.22, uSea));
        float daylight = smoothstep(0.048, 0.42, dot(uHorizon, vec3(0.21, 0.72, 0.07)));
        vec3 body = mix(uShallows, uDeep, deep) * mix(0.33, 1.01, daylight);
        vec2 floorCoord = p + distortion * 0.6 + slope * min(depth, 1.2);
        float causticA = sin(dot(floorCoord, vec2(4.13, 2.22)) + uTime * 1.08);
        float causticB = cos(dot(floorCoord, vec2(-1.46, 4.09)) - uTime * 1.24);
        float caustics = pow(1.0 - abs(causticA * causticB), 7.0);
        float causticFade = smoothstep(0.035, 0.22, depth) * (1.0 - smoothstep(0.40, 1.24, depth));
        causticFade *= 1.0 - smoothstep(0.05, 0.24, footprint);
        body += vec3(0.15, 0.27, 0.14) * caustics * causticFade * daylight * 0.42;

        // Short, broken wavelets roll over the bank. Keep the wet outline stationary.
        float shorePhase = radial * mix(13.2, 8.1, uSea) - uTime * mix(1.46, 2.25, uSea) + distortion.x;
        float shoreBreaks = smoothstep(0.01, 0.73, distortion.x * 0.68 + distortion.y * 0.32);
        float foam = smoothstep(0.52, 0.94, sin(shorePhase)) * shoreBreaks;
        foam *= smoothstep(0.035, 0.082, depth) * (1.0 - smoothstep(0.12, mix(0.31, 0.53, uSea), depth));
        foam *= 1.0 - smoothstep(0.10, 0.46, footprint);

        vec3 facing = gl_FrontFacing ? normal : -normal;
        vec3 reflected = reflect(-view, facing);
        float grazing = 1.0 - clamp(dot(facing, view), 0.0, 1.0);
        float fresnel = 0.025 + 0.975 * pow(grazing, 4.5);
        vec3 sky = mix(uHorizon, uZenith, clamp(reflected.y * 1.27 + 0.14, 0.0, 1.0));
        float sunFacing = max(dot(reflected, normalize(uSunDir)), 0.0);
        float glint = pow(sunFacing, 115.0) * 0.61 + pow(sunFacing, 22.0) * 0.13;

        vec3 color = mix(body, sky, fresnel * 0.82) + uSunColor * glint;
        color = mix(color, mix(vec3(0.08, 0.18, 0.23), vec3(0.58, 0.76, 0.71), daylight), foam * mix(0.16, 0.40, uSea));
        float fade = 1.0 - smoothstep(uRadius - mix(0.22, 0.44, uSea), uRadius, radial);
        float opacity = clamp(0.23 + deep * 0.65 + fresnel * 0.23 + foam * 0.08, 0.0, 0.96);
        if (!gl_FrontFacing) {
          color = mix(body, sky, 0.27 + fresnel * 0.22);
          opacity = clamp(opacity + 0.12, 0.0, 0.92);
        }
        gl_FragColor = vec4(color, opacity * fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = kind === 'harbor' ? 'harbor-surface' : 'oasis-surface';
  return mesh;
}
