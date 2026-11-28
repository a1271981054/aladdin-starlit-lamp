import * as THREE from 'three';
import { createSoftGlowTexture } from '../core/textures';

export type TimeMood = 'dusk' | 'night' | 'dawn';

interface HourKeyframe {
  hour: number;
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  cloudShadow: THREE.Color;
  cloudLit: THREE.Color;
  cloudDensity: number;
  sunColor: THREE.Color;
  dirColor: THREE.Color;
  dirIntensity: number;
  bounceColor: THREE.Color;
  bounceIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fogColor: THREE.Color;
  fogDensity: number;
  starOpacity: number;
  moonOpacity: number;
  lanternFactor: number;
}

const HOUR_KEYFRAMES: HourKeyframe[] = [
  {
    hour: 0.0, // Midnight
    zenith: new THREE.Color(0x04091e),
    mid: new THREE.Color(0x0e1e48),
    horizon: new THREE.Color(0x223c6c),
    cloudShadow: new THREE.Color(0x162447),
    cloudLit: new THREE.Color(0x4b6aa8),
    cloudDensity: 0.48,
    sunColor: new THREE.Color(0x9ec4ff),
    dirColor: new THREE.Color(0x90b6ff),
    dirIntensity: 1.55,
    bounceColor: new THREE.Color(0x3a4d82),
    bounceIntensity: 0.45,
    hemiSky: new THREE.Color(0x4362aa),
    hemiGround: new THREE.Color(0x1b1728),
    hemiIntensity: 0.85,
    fogColor: new THREE.Color(0x0f1a38),
    fogDensity: 0.0046,
    starOpacity: 1.0,
    moonOpacity: 1.0,
    lanternFactor: 1.45
  },
  {
    hour: 5.5, // Rose-Gold Dawn
    zenith: new THREE.Color(0x28235a),
    mid: new THREE.Color(0xbd6e7d),
    horizon: new THREE.Color(0xffe09f),
    cloudShadow: new THREE.Color(0x7d4c68),
    cloudLit: new THREE.Color(0xffdcb0),
    cloudDensity: 0.56,
    sunColor: new THREE.Color(0xffda94),
    dirColor: new THREE.Color(0xffd28e),
    dirIntensity: 2.35,
    bounceColor: new THREE.Color(0xd18d70),
    bounceIntensity: 0.62,
    hemiSky: new THREE.Color(0xffbfa6),
    hemiGround: new THREE.Color(0x52362a),
    hemiIntensity: 1.12,
    fogColor: new THREE.Color(0x744d68),
    fogDensity: 0.0042,
    starOpacity: 0.22,
    moonOpacity: 0.18,
    lanternFactor: 0.55
  },
  {
    hour: 8.8, // Crisp Arabian Morning
    zenith: new THREE.Color(0x1e5ca8),
    mid: new THREE.Color(0x63a6db),
    horizon: new THREE.Color(0xf6e6c4),
    cloudShadow: new THREE.Color(0x9bb2cc),
    cloudLit: new THREE.Color(0xfffaf0),
    cloudDensity: 0.54,
    sunColor: new THREE.Color(0xfff3d4),
    dirColor: new THREE.Color(0xffe9c2),
    dirIntensity: 2.75,
    bounceColor: new THREE.Color(0xe6ba82),
    bounceIntensity: 0.78,
    hemiSky: new THREE.Color(0x9cd1ff),
    hemiGround: new THREE.Color(0x7a5738),
    hemiIntensity: 1.18,
    fogColor: new THREE.Color(0xc5b8a4),
    fogDensity: 0.0028,
    starOpacity: 0.0,
    moonOpacity: 0.0,
    lanternFactor: 0.12
  },
  {
    hour: 13.0, // Golden Noon
    zenith: new THREE.Color(0x1653a0),
    mid: new THREE.Color(0x4b93d6),
    horizon: new THREE.Color(0xf9dfad),
    cloudShadow: new THREE.Color(0xa6bad0),
    cloudLit: new THREE.Color(0xffffff),
    cloudDensity: 0.52,
    sunColor: new THREE.Color(0xfff7e0),
    dirColor: new THREE.Color(0xfff2d6),
    dirIntensity: 2.95,
    bounceColor: new THREE.Color(0xefc07f),
    bounceIntensity: 0.85,
    hemiSky: new THREE.Color(0xa6d8ff),
    hemiGround: new THREE.Color(0x88613a),
    hemiIntensity: 1.24,
    fogColor: new THREE.Color(0xd7c19e),
    fogDensity: 0.0026,
    starOpacity: 0.0,
    moonOpacity: 0.0,
    lanternFactor: 0.08
  },
  {
    hour: 17.75, // Amber Dusk
    zenith: new THREE.Color(0x141b48),
    mid: new THREE.Color(0x653869),
    horizon: new THREE.Color(0xf08f54),
    cloudShadow: new THREE.Color(0x563259),
    cloudLit: new THREE.Color(0xffbe7d),
    cloudDensity: 0.62,
    sunColor: new THREE.Color(0xffb463),
    dirColor: new THREE.Color(0xffbe7d),
    dirIntensity: 2.45,
    bounceColor: new THREE.Color(0xc4724e),
    bounceIntensity: 0.64,
    hemiSky: new THREE.Color(0x9478bc),
    hemiGround: new THREE.Color(0x543420),
    hemiIntensity: 1.06,
    fogColor: new THREE.Color(0x4a3458),
    fogDensity: 0.0044,
    starOpacity: 0.48,
    moonOpacity: 0.58,
    lanternFactor: 1.05
  },
  {
    hour: 20.5, // Starlit Sapphire Twilight
    zenith: new THREE.Color(0x050b24),
    mid: new THREE.Color(0x11244f),
    horizon: new THREE.Color(0x284578),
    cloudShadow: new THREE.Color(0x142347),
    cloudLit: new THREE.Color(0x4a6aa6),
    cloudDensity: 0.5,
    sunColor: new THREE.Color(0x9fc4ff),
    dirColor: new THREE.Color(0x9abaff),
    dirIntensity: 1.75,
    bounceColor: new THREE.Color(0x3b4d82),
    bounceIntensity: 0.48,
    hemiSky: new THREE.Color(0x4c6cb5),
    hemiGround: new THREE.Color(0x231b2c),
    hemiIntensity: 0.92,
    fogColor: new THREE.Color(0x111d3c),
    fogDensity: 0.0048,
    starOpacity: 1.0,
    moonOpacity: 1.0,
    lanternFactor: 1.45
  }
];

export interface WindSwayTarget {
  obj: THREE.Object3D;
  amp: number;
  freq: number;
  phase: number;
  axis: 'x' | 'z';
}

interface BirdActor {
  root: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  center: THREE.Vector3;
  radiusX: number;
  radiusZ: number;
  speed: number;
  phase: number;
  flapOffset: number;
}

/**
 * Automatic 24-hour celestial atmosphere controller:
 * Volumetric FBM GLSL sky clouds, continuous solar/lunar lighting arc + bounce fill light,
 * night-reactive lanterns, animated water shaders, swept gull-wing bird flocks, wind sway & dust motes.
 */
interface RealisticWaterUniforms {
  uTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
  uZenith: { value: THREE.Color };
  uHorizon: { value: THREE.Color };
  uSkyTint: { value: THREE.Color };
}

interface FountainSplashSystem {
  points: THREE.Points;
  vel: Float32Array;
  phase: Float32Array;
  origin: Float32Array;
}

export class SkyAndAtmosphere {
  readonly skyUniforms: {
    uZenith: { value: THREE.Color };
    uMid: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uCloudShadow: { value: THREE.Color };
    uCloudLit: { value: THREE.Color };
    uCloudDensity: { value: number };
    uTime: { value: number };
  };

  readonly waterUniformsList: RealisticWaterUniforms[] = [];
  private streamUniformsList: Array<{ uTime: { value: number }; uSunColor: { value: THREE.Color } }> = [];
  private fountainSplashes: FountainSplashSystem[] = [];
  readonly windTargets: WindSwayTarget[] = [];
  private lanternLights: Array<{ light: THREE.PointLight; baseIntensity: number }> = [];
  private birds: BirdActor[] = [];
  private stars: THREE.Points;
  private starMat: THREE.PointsMaterial;
  private moonGroup: THREE.Group;
  private ambientMotes: THREE.Points;
  private stepDust: THREE.Points;
  private stepDustVel: Float32Array;
  private stepDustLife: Float32Array;
  private stepDustIdx = 0;

  private sunLight: THREE.DirectionalLight;
  private bounceLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private sceneFog: THREE.FogExp2;

  // 24h continuous clock (1 full day = 180 seconds; starts at warm Golden Dusk 17:25)
  private worldHour = 17.4;
  private dayRateHoursPerSec = 24 / 180;
  private hourAccum = 0;
  private splashAccum = 0;
  private moteAccum = 0;

  private curZenith = new THREE.Color();
  private curMid = new THREE.Color();
  private curHorizon = new THREE.Color();
  private curCloudShadow = new THREE.Color();
  private curCloudLit = new THREE.Color();
  private curSunColor = new THREE.Color();
  private curSunDir = new THREE.Vector3(-0.65, 0.25, -0.72).normalize();
  private curCloudDensity = 0.6;
  private curDirColor = new THREE.Color();
  private curBounceColor = new THREE.Color();
  private curHemiSky = new THREE.Color();
  private curHemiGround = new THREE.Color();
  private curFogColor = new THREE.Color();

  constructor(
    scene: THREE.Scene,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    fog: THREE.FogExp2
  ) {
    this.sunLight = sunLight;
    this.hemiLight = hemiLight;
    this.sceneFog = fog;

    // Warm desert / cool night opposing bounce fill directional light for richer 3D shading
    this.bounceLight = new THREE.DirectionalLight(0xc4724e, 0.62);
    this.bounceLight.position.set(40, 18, 35);
    scene.add(this.bounceLight);

    this.skyUniforms = {
      uZenith: { value: this.curZenith },
      uMid: { value: this.curMid },
      uHorizon: { value: this.curHorizon },
      uSunDir: { value: this.curSunDir },
      uSunColor: { value: this.curSunColor },
      uCloudShadow: { value: this.curCloudShadow },
      uCloudLit: { value: this.curCloudLit },
      uCloudDensity: { value: this.curCloudDensity },
      uTime: { value: 0 }
    };

    const skyGeo = new THREE.SphereGeometry(280, 40, 26);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(worldPos.xyz);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uCloudShadow;
        uniform vec3 uCloudLit;
        uniform float uCloudDensity;
        uniform float uTime;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float fbm2(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 2; i++) {
            v += a * noise(p);
            p = rot * p * 2.04 + vec2(17.1, 31.4);
            a *= 0.5;
          }
          return v;
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 3; i++) {
            v += a * noise(p);
            p = rot * p * 2.04 + vec2(17.1, 31.4);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 sky = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
          sky = mix(sky, uZenith, smoothstep(0.24, 0.86, h));

          vec3 sDir = normalize(uSunDir);
          float sunAmt = max(dot(dir, sDir), 0.0);
          sky += uSunColor * pow(sunAmt, 14.0) * 0.42;
          sky += uSunColor * pow(sunAmt, 140.0) * 0.92;

          // Volumetric painterly FBM sky clouds overhead (smoothly fading toward horizon)
          if (dir.y > 0.015) {
            vec2 cuv = (dir.xz / (dir.y + 0.16)) * 1.15;
            vec2 drift = vec2(uTime * 0.012, uTime * 0.004);
            float warp = fbm2(cuv * 0.65 - drift * 0.6);
            float baseNoise = fbm(cuv * 1.15 + warp * 0.85 + drift);
            float cov = baseNoise * 0.82 + warp * 0.18;

            float cloudAlpha = smoothstep(0.50, 0.78, cov) * uCloudDensity * smoothstep(0.02, 0.22, dir.y);
            // Sunlit silver-lining rim vs cloud belly shading
            float sunLitMix = clamp(smoothstep(0.45, 0.82, baseNoise + dot(dir, sDir) * 0.25) * 0.68 + pow(sunAmt, 6.0) * 0.55, 0.0, 1.0);
            vec3 cloudCol = mix(uCloudShadow, uCloudLit, sunLitMix);
            sky = mix(sky, cloudCol, clamp(cloudAlpha, 0.0, 0.88));
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    // Twinkling starfield
    const starCount = 480;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.12 + Math.random() * 0.88);
      const r = 240 + Math.random() * 20;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xfff3d1,
      size: 1.55,
      map: createSoftGlowTexture(),
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    this.stars = new THREE.Points(starGeo, this.starMat);
    scene.add(this.stars);

    // Crescent Moon billboard group high in night sky
    this.moonGroup = new THREE.Group();
    const moonDisc = new THREE.Mesh(
      new THREE.CircleGeometry(7.2, 28),
      new THREE.MeshBasicMaterial({ color: 0xfff5d4, transparent: true, opacity: 0.92, fog: false })
    );
    const moonShadow = new THREE.Mesh(
      new THREE.CircleGeometry(6.5, 28),
      new THREE.MeshBasicMaterial({ color: 0x0e183a, transparent: true, opacity: 0.95, fog: false })
    );
    moonShadow.position.set(2.7, 1.5, 0.2);
    this.moonGroup.add(moonDisc, moonShadow);
    this.moonGroup.position.set(85, 118, -155);
    this.moonGroup.lookAt(0, 10, 0);
    scene.add(this.moonGroup);

    // Sleek Swept Gull-Wing Flapping Bird Flocks (replaces old rectangular wings!)
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0.04);
    wingShape.quadraticCurveTo(0.28, 0.16, 0.62, 0.02);
    wingShape.quadraticCurveTo(0.45, -0.09, 0.22, -0.1);
    wingShape.quadraticCurveTo(0.08, -0.08, 0, -0.05);
    wingShape.closePath();
    const wingGeo = new THREE.ShapeGeometry(wingShape);
    wingGeo.rotateX(Math.PI / 2);

    const birdMat = new THREE.MeshBasicMaterial({ color: 0x1b1a2d, side: THREE.DoubleSide });
    const flockCenters = [
      new THREE.Vector3(0, 24, 0),
      new THREE.Vector3(52, 27, 20),
      new THREE.Vector3(-42, 25, -18),
      new THREE.Vector3(0, 33, -62)
    ];
    for (let i = 0; i < 10; i++) {
      const root = new THREE.Group();
      const leftWing = new THREE.Mesh(wingGeo, birdMat);
      leftWing.scale.x = -1;
      const rightWing = new THREE.Mesh(wingGeo, birdMat);
      root.add(leftWing, rightWing);
      scene.add(root);
      this.birds.push({
        root,
        leftWing,
        rightWing,
        center: flockCenters[i % flockCenters.length],
        radiusX: 17 + (i % 5) * 6,
        radiusZ: 13 + (i % 4) * 5,
        speed: 0.22 + (i % 4) * 0.05,
        phase: (i / 10) * Math.PI * 2,
        flapOffset: i * 1.37
      });
    }

    // Floating golden desert dust motes across bazaar & oasis
    const moteCount = 180;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 160;
      motePos[i * 3 + 1] = 0.6 + Math.random() * 14;
      motePos[i * 3 + 2] = (Math.random() - 0.5) * 160;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    this.ambientMotes = new THREE.Points(
      moteGeo,
      new THREE.PointsMaterial({
        color: 0xffd584,
        size: 0.28,
        map: createSoftGlowTexture(),
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    );
    scene.add(this.ambientMotes);

    // Interactive footstep / magic carpet sparkle particle pool
    const poolSize = 96;
    const poolPos = new Float32Array(poolSize * 3);
    this.stepDustVel = new Float32Array(poolSize * 3);
    this.stepDustLife = new Float32Array(poolSize);
    for (let i = 0; i < poolSize; i++) poolPos[i * 3 + 1] = -999;
    const poolGeo = new THREE.BufferGeometry();
    poolGeo.setAttribute('position', new THREE.BufferAttribute(poolPos, 3));
    this.stepDust = new THREE.Points(
      poolGeo,
      new THREE.PointsMaterial({
        color: 0xffe49e,
        size: 0.42,
        map: createSoftGlowTexture(),
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    );
    scene.add(this.stepDust);

    this.applyHourState(this.worldHour);
  }

  registerLanternLight(light: THREE.PointLight, baseIntensity: number): void {
    this.lanternLights.push({ light, baseIntensity });
  }

  private makeWaterUniforms(): RealisticWaterUniforms {
    const u: RealisticWaterUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: this.curSunDir.clone() },
      uSunColor: { value: this.curSunColor.clone() },
      uZenith: { value: this.curZenith.clone() },
      uHorizon: { value: this.curHorizon.clone() },
      uSkyTint: { value: this.curHorizon.clone() }
    };
    this.waterUniformsList.push(u);
    return u;
  }

  /**
   * Builds a sculpted desert oasis lake with a sunken sandy basin floor,
   * multi-octave analytical Gerstner wave normals, Schlick Fresnel sky reflection,
   * crisp sun/moon specular sparkles, animated underwater caustics, and organic shoreline foam.
   */
  createOasisWaterSystem(radius = 10.6): THREE.Group {
    const group = new THREE.Group();

    // Sunken concave sandy lakebed so water reads visibly deeper toward center
    const bedGeo = new THREE.PlaneGeometry(radius * 2.02, radius * 2.02, 48, 48);
    bedGeo.rotateX(-Math.PI / 2);
    const bPos = bedGeo.attributes.position as THREE.BufferAttribute;
    const bCol = new Float32Array(bPos.count * 3);
    const shoreSand = new THREE.Color(0xd2b483);
    const deepSilt = new THREE.Color(0x0c3c4c);
    for (let i = 0; i < bPos.count; i++) {
      const x = bPos.getX(i);
      const z = bPos.getZ(i);
      const rNorm = Math.min(1.0, Math.hypot(x, z) / radius);
      const depth = (1.0 - rNorm * rNorm);
      bPos.setY(i, -0.06 - depth * 1.15);
      const c = shoreSand.clone().lerp(deepSilt, Math.pow(depth, 0.72));
      bCol[i * 3] = c.r;
      bCol[i * 3 + 1] = c.g;
      bCol[i * 3 + 2] = c.b;
    }
    bedGeo.setAttribute('color', new THREE.BufferAttribute(bCol, 3));
    bedGeo.computeVertexNormals();
    const bedMesh = new THREE.Mesh(
      bedGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94 })
    );
    group.add(bedMesh);

    const uniforms = {
      ...this.makeWaterUniforms(),
      uRadius: { value: radius }
    };

    const surfGeo = new THREE.PlaneGeometry(radius * 2.0, radius * 2.0, 52, 52);
    surfGeo.rotateX(-Math.PI / 2);
    const surfMat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec2 vLocalXZ;
        uniform float uTime;
        uniform float uRadius;
        void main() {
          vec3 p = position;
          float rNorm = clamp(length(p.xz) / uRadius, 0.0, 1.0);
          float damp = 1.0 - smoothstep(0.68, 0.98, rNorm);
          float w1 = sin(p.x * 1.15 + uTime * 2.1) * cos(p.z * 0.95 - uTime * 1.6);
          float w2 = sin((p.x * 0.7 - p.z * 1.3) * 1.6 + uTime * 2.8);
          p.y += (w1 * 0.028 + w2 * 0.018) * damp;
          vLocalXZ = p.xz;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vWorldPos;
        varying vec2 vLocalXZ;
        uniform float uTime;
        uniform float uRadius;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uZenith;
        uniform vec3 uHorizon;

        float waveHeight(vec2 p) {
          float h = 0.0;
          h += sin(p.x * 2.4 + uTime * 1.9 + cos(p.y * 1.3)) * 0.045;
          h += cos(p.y * 3.1 - uTime * 2.3 + sin(p.x * 1.7)) * 0.036;
          h += sin((p.x + p.y) * 5.2 - uTime * 3.1) * 0.022;
          h += cos((p.x - p.y) * 7.8 + uTime * 3.9) * 0.014;
          return h;
        }

        void main() {
          float r = length(vLocalXZ);
          float rNorm = r / uRadius;
          if (rNorm > 1.0) discard;

          // Organic shoreline wobble using polar angle
          float ang = atan(vLocalXZ.y, vLocalXZ.x);
          float edgeWobble = 0.965 + 0.03 * sin(ang * 5.0 + 0.7) + 0.015 * cos(ang * 9.0 - uTime * 0.6);
          if (rNorm > edgeWobble) discard;

          float eps = 0.06;
          float hC = waveHeight(vLocalXZ);
          float hX = waveHeight(vLocalXZ + vec2(eps, 0.0));
          float hZ = waveHeight(vLocalXZ + vec2(0.0, eps));
          vec3 N = normalize(vec3(-(hX - hC) / eps * 1.85, 1.0, -(hZ - hC) / eps * 1.85));

          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 R = reflect(-V, N);
          float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);

          vec3 skyRefl = mix(uHorizon * 0.85, uZenith, clamp(R.y * 1.35 + 0.15, 0.0, 1.0));

          float depthFactor = clamp(1.0 - rNorm / edgeWobble, 0.0, 1.0);
          vec3 shallowCol = vec3(0.08, 0.56, 0.54);
          vec3 deepCol = vec3(0.02, 0.16, 0.30);
          vec3 waterBody = mix(shallowCol, deepCol, smoothstep(0.06, 0.65, depthFactor));

          // Animated dual underwater caustics in shallow margin
          vec2 cUv = vLocalXZ * 1.55;
          float c1 = sin(cUv.x * 2.2 + uTime * 1.8) * cos(cUv.y * 2.4 - uTime * 1.4);
          float c2 = sin((cUv.x - cUv.y) * 2.8 + uTime * 2.1);
          float caustic = smoothstep(0.45, 0.95, abs(c1 + c2) * 0.5) * (1.0 - depthFactor * 0.52);
          waterBody += vec3(0.18, 0.64, 0.62) * caustic * 0.45;

          // Sun / Moon directional specular sparkles
          vec3 sDir = normalize(uSunDir);
          float specSharp = pow(max(dot(R, sDir), 0.0), 150.0);
          float specBroad = pow(max(dot(R, sDir), 0.0), 26.0);
          vec3 specular = uSunColor * (specSharp * 1.85 + specBroad * 0.22);

          // Shoreline foam ring
          float shoreWave = sin(r * 5.0 - uTime * 2.8 + sin(ang * 6.0) * 0.8);
          float foamBand = smoothstep(edgeWobble - 0.14, edgeWobble - 0.03, rNorm);
          float foam = foamBand * smoothstep(0.1, 0.78, shoreWave * 0.5 + 0.5) * 0.65;

          vec3 col = mix(waterBody, skyRefl, fresnel * 0.42) + specular + vec3(0.92, 0.98, 1.0) * foam;
          float shoreFade = 1.0 - smoothstep(edgeWobble - 0.12, edgeWobble, rNorm);
          float alpha = mix(0.48, 0.92, depthFactor) * shoreFade;
          gl_FragColor = vec4(col, clamp(alpha + foam * 0.25 * shoreFade, 0.0, 0.96));
        }
      `
    });
    const surfMesh = new THREE.Mesh(surfGeo, surfMat);
    surfMesh.position.y = 0.02;
    group.add(surfMesh);
    return group;
  }

  /**
   * Builds a dynamic realistic Bazaar Fountain system with central crown geyser,
   * 12 tapered translucent cascading water jets, falling rim water curtain,
   * Fresnel basin pools with multi-point impact ripples & frothy white foam, and 260 droplets.
   */
  createFountainWaterSystem(): THREE.Group {
    const group = new THREE.Group();

    const makePoolMesh = (radius: number, y: number, impactMode: 'lower' | 'upper') => {
      const u = {
        ...this.makeWaterUniforms(),
        uRadius: { value: radius },
        uImpacts: { value: impactMode === 'lower' ? 1.0 : 0.5 }
      };
      const geo = new THREE.PlaneGeometry(radius * 2.0, radius * 2.0, 36, 36);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.ShaderMaterial({
        uniforms: u,
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          varying vec3 vWorldPos;
          varying vec2 vXZ;
          uniform float uTime;
          void main() {
            vec3 p = position;
            float d = length(p.xz);
            p.y += sin(d * 7.5 - uTime * 5.8) * 0.012 + cos(p.x * 5.0 + p.z * 5.0 - uTime * 4.2) * 0.006;
            vXZ = p.xz;
            vec4 wp = modelMatrix * vec4(p, 1.0);
            vWorldPos = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vWorldPos;
          varying vec2 vXZ;
          uniform float uTime;
          uniform float uRadius;
          uniform float uImpacts;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform vec3 uZenith;
          uniform vec3 uHorizon;

          void main() {
            float d = length(vXZ);
            if (d > uRadius) discard;
            float radialNorm = d / max(uRadius, 0.01);
            float ang = atan(vXZ.y, vXZ.x);
            float ripple = sin(d * 13.0 - uTime * 6.8 + sin(ang * 4.0) * 0.6) * 0.5 + 0.5;
            float impactFoam = 0.0;
            if (uImpacts > 0.75) {
              // 8 jet impact points around r=1.42
              float minD = 9.0;
              for (int k = 0; k < 8; k++) {
                float a = float(k) * 0.78539816;
                vec2 pt = vec2(cos(a), sin(a)) * 1.42;
                minD = min(minD, length(vXZ - pt));
              }
              float ring = sin(minD * 22.0 - uTime * 11.0) * 0.5 + 0.5;
              impactFoam = smoothstep(0.55, 0.96, ring) * smoothstep(0.52, 0.0, minD);
              // Curtain splash ring at r=0.86
              float dCurtain = abs(d - 0.86);
              impactFoam += smoothstep(0.18, 0.0, dCurtain) * (0.35 + 0.35 * sin(ang * 12.0 - uTime * 8.0));
            } else {
              float centerBoil = smoothstep(0.42, 0.0, d) * (0.45 + 0.4 * sin(d * 20.0 - uTime * 10.0));
              impactFoam = centerBoil;
            }
            vec3 V = normalize(cameraPosition - vWorldPos);
            vec3 N = normalize(vec3(
              cos(vXZ.x * 11.0 + uTime * 4.8) * 0.16 + sin(d * 16.0 - uTime * 7.0) * (vXZ.x / max(d, 0.02)) * 0.1,
              1.0,
              sin(vXZ.y * 11.0 - uTime * 4.6) * 0.16 + sin(d * 16.0 - uTime * 7.0) * (vXZ.y / max(d, 0.02)) * 0.1
            ));
            float fresnel = 0.12 + 0.88 * pow(1.0 - max(dot(N, V), 0.0), 3.4);
            vec3 skyRefl = mix(uHorizon, uZenith, clamp(reflect(-V, N).y + 0.18, 0.0, 1.0));
            float spec = pow(max(dot(reflect(-V, N), normalize(uSunDir)), 0.0), 88.0);
            vec3 deepCol = mix(vec3(0.03, 0.30, 0.44), vec3(0.14, 0.62, 0.72), ripple * 0.4 + 0.25);
            vec3 col = mix(deepCol, skyRefl, fresnel * 0.72) + uSunColor * spec * 1.45 + vec3(0.92, 0.98, 1.0) * clamp(impactFoam, 0.0, 1.0) * 0.88;
            float alpha = mix(0.68, 0.88, fresnel * 0.5 + clamp(impactFoam, 0.0, 0.6) * 0.5 + radialNorm * 0.15);
            gl_FragColor = vec4(col, alpha);
          }
        `
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = y;
      return mesh;
    };

    group.add(makePoolMesh(2.04, 0.78, 'lower'));
    group.add(makePoolMesh(0.64, 2.18, 'upper'));

    const streamU = {
      uTime: { value: 0 },
      uSunColor: { value: this.curSunColor.clone() }
    };
    this.streamUniformsList.push(streamU);
    const streamMat = new THREE.ShaderMaterial({
      uniforms: streamU,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        uniform float uTime;
        uniform vec3 uSunColor;
        void main() {
          vec3 N = normalize(vNormalV);
          vec3 V = normalize(vViewPos);
          float fresnel = pow(1.0 - abs(dot(N, V)), 2.1);
          float strand1 = sin(vUv.x * 34.0 - uTime * 15.5 + vUv.y * 12.56) * 0.5 + 0.5;
          float strand2 = cos(vUv.x * 58.0 - uTime * 21.0 - vUv.y * 18.84) * 0.5 + 0.5;
          float foam = smoothstep(0.45, 0.96, strand1 * 0.55 + strand2 * 0.45);
          // Break apart slightly near impact end for natural spray look
          float sprayNoise = smoothstep(0.15, 0.85, sin(vUv.x * 46.0 - uTime * 18.0 + vUv.y * 25.0) * 0.5 + 0.5);
          float aeration = mix(0.25, 0.9, vUv.x) * foam;
          vec3 waterBase = mix(vec3(0.45, 0.82, 0.92), vec3(0.95, 0.99, 1.0), clamp(foam * 0.65 + fresnel * 0.55, 0.0, 1.0));
          waterBase += uSunColor * (fresnel * 0.4 + aeration * 0.22);
          float endFade = smoothstep(0.0, 0.06, vUv.x) * (1.0 - smoothstep(0.88, 1.0, vUv.x) * (1.0 - sprayNoise * 0.65));
          float alpha = clamp((0.22 + fresnel * 0.34 + aeration * 0.38) * endFade, 0.0, 0.82);
          gl_FragColor = vec4(waterBase, alpha);
        }
      `
    });

    const createTaperedStreamGeo = (
      curve: THREE.Curve<THREE.Vector3>,
      segs: number,
      rStart: number,
      rEnd: number,
      radialSegs = 8
    ) => {
      const geo = new THREE.TubeGeometry(curve, segs, 1.0, radialSegs, false);
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
      const center = new THREE.Vector3();
      const vertex = new THREE.Vector3();
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        curve.getPointAt(t, center);
        const r = rStart + (rEnd - rStart) * Math.pow(t, 0.85);
        for (let j = 0; j <= radialSegs; j++) {
          const idx = i * (radialSegs + 1) + j;
          vertex.fromBufferAttribute(posAttr, idx);
          vertex.sub(center).multiplyScalar(r).add(center);
          posAttr.setXYZ(idx, vertex.x, vertex.y, vertex.z);
          // Also encode progress along tube cleanly in u
          uvAttr.setX(idx, t);
        }
      }
      geo.computeVertexNormals();
      return geo;
    };

    const addTaperedArc = (p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, rStart: number, rEnd: number) => {
      const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
      const tube = new THREE.Mesh(createTaperedStreamGeo(curve, 22, rStart, rEnd, 8), streamMat);
      group.add(tube);
    };

    // Central Crown Vertical Fountain Plume (from finial y=3.02 up to y=4.05)
    addTaperedArc(
      new THREE.Vector3(0, 2.95, 0),
      new THREE.Vector3(0.02, 3.65, 0.02),
      new THREE.Vector3(0, 4.08, 0),
      0.045,
      0.016
    );

    // 4 Upper Tier Diagonal Parabolic Jets
    for (const [sx, sz] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
      addTaperedArc(
        new THREE.Vector3(sx * 0.11, 3.06, sz * 0.11),
        new THREE.Vector3(sx * 0.34, 3.24, sz * 0.34),
        new THREE.Vector3(sx * 0.45, 2.18, sz * 0.45),
        0.018,
        0.036
      );
    }

    // 8 Lower Main Spout Jets arcing naturally under gravity into Lower Basin
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      addTaperedArc(
        new THREE.Vector3(dx * 0.56, 2.14, dz * 0.56),
        new THREE.Vector3(dx * 1.12, 2.10, dz * 1.12),
        new THREE.Vector3(dx * 1.42, 0.76, dz * 1.42),
        0.024,
        0.056
      );
    }

    // Translucent Overflow Curtain draping smoothly around Upper Rim -> Lower Basin
    const curtainGeo = new THREE.CylinderGeometry(0.62, 0.88, 1.38, 28, 8, true);
    const cUv = curtainGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < cUv.count; i++) {
      // Swap/align vUv.x = downward flow progress so streamMat animates vertically downward
      const origU = cUv.getX(i);
      const origV = cUv.getY(i);
      cUv.setXY(i, 1.0 - origV, origU);
    }
    const curtainMesh = new THREE.Mesh(curtainGeo, streamMat);
    curtainMesh.position.y = 1.47;
    group.add(curtainMesh);

    // 260 Fine Gravity-Driven Plume & Splash Droplets (realistic soft water beads)
    const count = 260;
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    const origin = new Float32Array(count * 3);
    const spots: Array<[number, number, number, number]> = [[0, 3.35, 0, 84]];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      spots.push([Math.cos(a) * 1.42, 0.80, Math.sin(a) * 1.42, 22]);
    }
    let idx = 0;
    for (const [ox, oy, oz, n] of spots) {
      for (let i = 0; i < n; i++) {
        const ang = Math.random() * Math.PI * 2;
        const isCrown = ox === 0 && oz === 0;
        const radial = isCrown ? 0.18 + Math.random() * 0.42 : 0.35 + Math.random() * 0.72;
        origin[idx * 3] = ox;
        origin[idx * 3 + 1] = oy;
        origin[idx * 3 + 2] = oz;
        pos[idx * 3] = ox;
        pos[idx * 3 + 1] = oy;
        pos[idx * 3 + 2] = oz;
        vel[idx * 3] = Math.cos(ang) * radial;
        vel[idx * 3 + 1] = (isCrown ? 2.85 : 1.55) + Math.random() * 0.85;
        vel[idx * 3 + 2] = Math.sin(ang) * radial;
        phase[idx] = Math.random();
        idx += 1;
      }
    }
    const splashGeo = new THREE.BufferGeometry();
    splashGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const splashPoints = new THREE.Points(
      splashGeo,
      new THREE.PointsMaterial({
        color: 0xeafaff,
        size: 0.12,
        map: createSoftGlowTexture(),
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        blending: THREE.NormalBlending
      })
    );
    group.add(splashPoints);
    this.fountainSplashes.push({ points: splashPoints, vel, phase, origin });

    return group;
  }

  createAnimatedWaterMesh(radius: number, isFountain = false): THREE.Group {
    return isFountain ? this.createFountainWaterSystem() : this.createOasisWaterSystem(radius);
  }

  setMood(mood: TimeMood): void {
    if (mood === 'dusk') this.worldHour = 17.5;
    else if (mood === 'night') this.worldHour = 21.5;
    else this.worldHour = 5.6;
    this.applyHourState(this.worldHour);
  }

  getMood(): TimeMood {
    if (this.worldHour >= 5.0 && this.worldHour < 10.5) return 'dawn';
    if (this.worldHour >= 10.5 && this.worldHour < 19.2) return 'dusk';
    return 'night';
  }

  getWorldHour(): number {
    return this.worldHour;
  }

  setWorldHour(h: number): void {
    this.worldHour = ((h % 24) + 24) % 24;
    this.applyHourState(this.worldHour);
  }

  advanceHours(delta: number): void {
    this.setWorldHour(this.worldHour + delta);
  }

  getClockPhase(): 'day' | 'night' {
    return this.worldHour >= 5.0 && this.worldHour < 18.8 ? 'day' : 'night';
  }

  getTimeLabel(): string {
    const h = Math.floor(this.worldHour) % 24;
    const m = Math.floor((this.worldHour - Math.floor(this.worldHour)) * 60);
    const hh = String(h).padStart(2, '0');
    const mm = String(m).padStart(2, '0');
    let period = '星夜';
    if (this.worldHour >= 5.0 && this.worldHour < 7.5) {
      period = '破晓';
    } else if (this.worldHour >= 7.5 && this.worldHour < 11.5) {
      period = '清晨';
    } else if (this.worldHour >= 11.5 && this.worldHour < 16.5) {
      period = '正午';
    } else if (this.worldHour >= 16.5 && this.worldHour < 19.3) {
      period = '黄昏';
    }
    return `${hh}:${mm} · ${period}`;
  }

  updateLanternProximity(playerX: number, playerZ: number): void {
    const isNightish = this.worldHour < 6.8 || this.worldHour >= 16.8;
    const maxDistSq = 34 * 34;
    for (const item of this.lanternLights) {
      const p = item.light.position;
      const dx = p.x - playerX;
      const dz = p.z - playerZ;
      item.light.visible = isNightish && dx * dx + dz * dz < maxDistSq;
    }
  }

  getSkyLightDir(): THREE.Vector3 {
    return this.curSunDir;
  }

  private applyHourState(hour: number): void {
    const h = ((hour % 24) + 24) % 24;
    let k0 = HOUR_KEYFRAMES[HOUR_KEYFRAMES.length - 1];
    let k1 = HOUR_KEYFRAMES[0];
    let span = 24 - k0.hour + k1.hour;
    let t = 0;

    for (let i = 0; i < HOUR_KEYFRAMES.length - 1; i++) {
      const a = HOUR_KEYFRAMES[i];
      const b = HOUR_KEYFRAMES[i + 1];
      if (h >= a.hour && h <= b.hour) {
        k0 = a;
        k1 = b;
        span = Math.max(0.001, b.hour - a.hour);
        t = (h - a.hour) / span;
        break;
      }
    }
    if (h > HOUR_KEYFRAMES[HOUR_KEYFRAMES.length - 1].hour) {
      k0 = HOUR_KEYFRAMES[HOUR_KEYFRAMES.length - 1];
      k1 = HOUR_KEYFRAMES[0];
      span = 24 - k0.hour + k1.hour;
      t = (h - k0.hour) / span;
    } else if (h < HOUR_KEYFRAMES[0].hour) {
      k0 = HOUR_KEYFRAMES[HOUR_KEYFRAMES.length - 1];
      k1 = HOUR_KEYFRAMES[0];
      span = 24 - k0.hour + k1.hour;
      t = (h + (24 - k0.hour)) / span;
    }
    t = t * t * (3 - 2 * t);

    this.curZenith.lerpColors(k0.zenith, k1.zenith, t);
    this.curMid.lerpColors(k0.mid, k1.mid, t);
    this.curHorizon.lerpColors(k0.horizon, k1.horizon, t);
    this.curCloudShadow.lerpColors(k0.cloudShadow, k1.cloudShadow, t);
    this.curCloudLit.lerpColors(k0.cloudLit, k1.cloudLit, t);
    this.curSunColor.lerpColors(k0.sunColor, k1.sunColor, t);
    this.curDirColor.lerpColors(k0.dirColor, k1.dirColor, t);
    this.curBounceColor.lerpColors(k0.bounceColor, k1.bounceColor, t);
    this.curHemiSky.lerpColors(k0.hemiSky, k1.hemiSky, t);
    this.curHemiGround.lerpColors(k0.hemiGround, k1.hemiGround, t);
    this.curFogColor.lerpColors(k0.fogColor, k1.fogColor, t);

    this.curCloudDensity = k0.cloudDensity + (k1.cloudDensity - k0.cloudDensity) * t;
    this.skyUniforms.uCloudDensity.value = this.curCloudDensity;

    // Real solar/lunar orbital elevation arc (East +X at dawn -> high South/West -> Moon night arc)
    const isDay = h >= 5.2 && h <= 18.8;
    if (isDay) {
      const dayT = (h - 5.2) / 13.6;
      const az = Math.PI * (0.1 + dayT * 0.85);
      const elev = Math.sin(dayT * Math.PI) * 0.72 + 0.14;
      this.curSunDir.set(Math.cos(az), elev, -Math.sin(az) * 0.85).normalize();
    } else {
      const nightElapsed = h > 18.8 ? h - 18.8 : h + (24 - 18.8);
      const nightT = nightElapsed / 10.4;
      const az = Math.PI * (0.2 + nightT * 0.65);
      const elev = Math.sin(nightT * Math.PI) * 0.55 + 0.25;
      this.curSunDir.set(Math.cos(az), elev, -0.68).normalize();
    }

    this.sceneFog.color.copy(this.curFogColor);
    this.sceneFog.density = k0.fogDensity + (k1.fogDensity - k0.fogDensity) * t;

    this.sunLight.color.copy(this.curDirColor);
    this.sunLight.intensity = k0.dirIntensity + (k1.dirIntensity - k0.dirIntensity) * t;

    this.bounceLight.color.copy(this.curBounceColor);
    this.bounceLight.intensity = k0.bounceIntensity + (k1.bounceIntensity - k0.bounceIntensity) * t;
    this.bounceLight.position.set(-this.curSunDir.x * 45, 18, -this.curSunDir.z * 45);

    this.hemiLight.color.copy(this.curHemiSky);
    this.hemiLight.groundColor.copy(this.curHemiGround);
    this.hemiLight.intensity = k0.hemiIntensity + (k1.hemiIntensity - k0.hemiIntensity) * t;

    const starOp = k0.starOpacity + (k1.starOpacity - k0.starOpacity) * t;
    const moonOp = k0.moonOpacity + (k1.moonOpacity - k0.moonOpacity) * t;
    this.starMat.opacity = starOp;
    this.moonGroup.visible = moonOp > 0.08;

    const lf = k0.lanternFactor + (k1.lanternFactor - k0.lanternFactor) * t;
    for (const item of this.lanternLights) {
      item.light.intensity = item.baseIntensity * lf;
    }
  }

  spawnDust(x: number, y: number, z: number, count = 2, magicTint = false): void {
    const pos = this.stepDust.geometry.attributes.position as THREE.BufferAttribute;
    (this.stepDust.material as THREE.PointsMaterial).color.setHex(magicTint ? 0x7ef2ff : 0xffdf99);
    for (let i = 0; i < count; i++) {
      const idx = this.stepDustIdx;
      this.stepDustIdx = (this.stepDustIdx + 1) % this.stepDustLife.length;
      pos.setXYZ(idx, x + (Math.random() - 0.5) * 0.45, y + 0.12, z + (Math.random() - 0.5) * 0.45);
      this.stepDustVel[idx * 3] = (Math.random() - 0.5) * 0.9;
      this.stepDustVel[idx * 3 + 1] = 0.5 + Math.random() * 0.85;
      this.stepDustVel[idx * 3 + 2] = (Math.random() - 0.5) * 0.9;
      this.stepDustLife[idx] = 0.75 + Math.random() * 0.35;
    }
    pos.needsUpdate = true;
  }

  update(dt: number, elapsed: number, playerPos?: THREE.Vector3): void {
    this.worldHour = (this.worldHour + dt * this.dayRateHoursPerSec) % 24;
    this.skyUniforms.uTime.value = elapsed;
    this.hourAccum += dt;
    if (this.hourAccum >= 0.125) {
      this.hourAccum = 0;
      this.applyHourState(this.worldHour);
    }

    this.stars.rotation.y = elapsed * 0.004;

    for (const wu of this.waterUniformsList) {
      wu.uTime.value = elapsed;
      wu.uSunDir.value.copy(this.curSunDir);
      wu.uSunColor.value.copy(this.curSunColor);
      wu.uZenith.value.copy(this.curZenith);
      wu.uHorizon.value.copy(this.curHorizon);
      wu.uSkyTint.value.copy(this.curHorizon);
    }
    for (const su of this.streamUniformsList) {
      su.uTime.value = elapsed;
      su.uSunColor.value.copy(this.curSunColor);
    }
    this.splashAccum += dt;
    const nearFountain = !playerPos || playerPos.x * playerPos.x + playerPos.z * playerPos.z < 38 * 38;
    if (nearFountain && this.splashAccum >= 0.033) {
      const sdt = this.splashAccum;
      this.splashAccum = 0;
      for (const sys of this.fountainSplashes) {
        const posAttr = sys.points.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < sys.phase.length; i++) {
          sys.phase[i] = (sys.phase[i] + sdt * 1.55) % 1.0;
          const life = sys.phase[i];
          const tSec = life * 0.68;
          const px = sys.origin[i * 3] + sys.vel[i * 3] * tSec;
          const py = sys.origin[i * 3 + 1] + sys.vel[i * 3 + 1] * tSec - 4.9 * tSec * tSec;
          const pz = sys.origin[i * 3 + 2] + sys.vel[i * 3 + 2] * tSec;
          posAttr.setXYZ(i, px, Math.max(sys.origin[i * 3 + 1] - 0.15, py), pz);
        }
        posAttr.needsUpdate = true;
      }
    }

    for (const w of this.windTargets) {
      const val = Math.sin(elapsed * w.freq + w.phase) * w.amp;
      if (w.axis === 'x') w.obj.rotation.x = val;
      else w.obj.rotation.z = val;
    }

    for (const b of this.birds) {
      const a = b.phase + elapsed * b.speed;
      const nx = b.center.x + Math.cos(a) * b.radiusX;
      const nz = b.center.z + Math.sin(a) * b.radiusZ;
      const ny = b.center.y + Math.sin(a * 2 + b.flapOffset) * 1.4;
      const dx = -Math.sin(a) * b.radiusX;
      const dz = Math.cos(a) * b.radiusZ;
      b.root.position.set(nx, ny, nz);
      b.root.rotation.y = Math.atan2(dx, dz);
      const flap = Math.sin(elapsed * 8.5 + b.flapOffset) * 0.62;
      b.leftWing.rotation.z = -flap;
      b.rightWing.rotation.z = flap;
    }

    this.moteAccum += dt;
    if (this.moteAccum >= 0.05) {
      const mdt = this.moteAccum;
      this.moteAccum = 0;
      const motePos = this.ambientMotes.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < motePos.count; i++) {
        let y = motePos.getY(i) + mdt * 0.25;
        const x = motePos.getX(i) + Math.sin(elapsed * 0.6 + i) * mdt * 0.15;
        if (y > 15) y = 0.6;
        motePos.setXY(i, x, y);
      }
      motePos.needsUpdate = true;
    }

    const dPos = this.stepDust.geometry.attributes.position as THREE.BufferAttribute;
    let dirty = false;
    for (let i = 0; i < this.stepDustLife.length; i++) {
      if (this.stepDustLife[i] <= 0) continue;
      dirty = true;
      this.stepDustLife[i] -= dt;
      if (this.stepDustLife[i] <= 0) {
        dPos.setY(i, -999);
      } else {
        dPos.setXYZ(
          i,
          dPos.getX(i) + this.stepDustVel[i * 3] * dt,
          dPos.getY(i) + this.stepDustVel[i * 3 + 1] * dt,
          dPos.getZ(i) + this.stepDustVel[i * 3 + 2] * dt
        );
      }
    }
    if (dirty) dPos.needsUpdate = true;
  }
}
