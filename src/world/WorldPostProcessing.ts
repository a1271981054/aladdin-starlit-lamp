import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

const fullscreenVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/** Half-resolution SSAO from the beauty pass depth, followed by grading in linear light. */
class AmbientOcclusionPass extends Pass {
  private readonly occlusion = new THREE.WebGLRenderTarget(1, 1, {
    format: THREE.RedFormat,
    depthBuffer: false
  });
  private readonly estimate = new THREE.ShaderMaterial({
    uniforms: {
      depthMap: { value: null },
      inverseProjection: { value: new THREE.Matrix4() },
      perspectiveScale: { value: new THREE.Vector2() },
      pixelSize: { value: new THREE.Vector2() }
    },
    vertexShader: fullscreenVertex,
    fragmentShader: /* glsl */ `
      uniform sampler2D depthMap;
      uniform mat4 inverseProjection;
      uniform vec2 perspectiveScale;
      uniform vec2 pixelSize;
      varying vec2 vUv;

      vec3 viewPosition(vec2 uv, float depth) {
        vec4 point = inverseProjection * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
        return point.xyz / point.w;
      }

      vec3 samplePosition(vec2 uv) {
        return viewPosition(uv, texture2D(depthMap, uv).r);
      }

      void main() {
        float depth = texture2D(depthMap, vUv).r;
        vec3 center = viewPosition(vUv, depth);
        if (depth >= 0.99999 || center.z < -96.0) {
          gl_FragColor = vec4(1.0);
          return;
        }

        vec2 right = vec2(pixelSize.x, 0.0);
        vec2 up = vec2(0.0, pixelSize.y);
        vec3 dx1 = samplePosition(vUv + right) - center;
        vec3 dx2 = center - samplePosition(vUv - right);
        vec3 dy1 = samplePosition(vUv + up) - center;
        vec3 dy2 = center - samplePosition(vUv - up);
        vec3 dx = abs(dx1.z) < abs(dx2.z) ? dx1 : dx2;
        vec3 dy = abs(dy1.z) < abs(dy2.z) ? dy1 : dy2;
        vec3 normal = normalize(cross(dx, dy));

        const float radius = 1.4;
        vec2 screenRadius = min(vec2(0.08), perspectiveScale * radius / max(0.1, -center.z));
        float occlusion = 0.0;
        for (int i = 0; i < 8; i++) {
          float angle = float(i) * 0.785398;
          float ring = mod(float(i), 2.0) < 0.5 ? 0.48 : 1.0;
          vec2 sampleUv = clamp(vUv + vec2(cos(angle), sin(angle)) * screenRadius * ring, 0.0, 1.0);
          vec3 delta = samplePosition(sampleUv) - center;
          float distanceToSample = length(delta);
          float hemisphere = max(0.0, dot(normal, delta / max(0.001, distanceToSample)) - 0.07);
          occlusion += hemisphere * (1.0 - smoothstep(0.08, radius, distanceToSample));
        }
        float strength = 1.0 - smoothstep(24.0, 96.0, -center.z);
        gl_FragColor = vec4(1.0 - 0.58 * strength * occlusion / 8.0);
      }
    `,
    depthTest: false,
    depthWrite: false
  });
  private readonly combine = new THREE.ShaderMaterial({
    uniforms: {
      sceneColor: { value: null },
      occlusionMap: { value: this.occlusion.texture }
    },
    vertexShader: fullscreenVertex,
    fragmentShader: /* glsl */ `
      uniform sampler2D sceneColor;
      uniform sampler2D occlusionMap;
      varying vec2 vUv;
      void main() {
        vec4 source = texture2D(sceneColor, vUv);
        vec3 color = source.rgb * texture2D(occlusionMap, vUv).r;
        float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
        vec3 grading = mix(vec3(0.96, 0.995, 1.045), vec3(1.04, 1.015, 0.965), smoothstep(0.08, 0.85, luminance));
        gl_FragColor = vec4(max(vec3(0.0), mix(vec3(luminance), color, 1.06) * grading), source.a);
      }
    `,
    depthTest: false,
    depthWrite: false
  });
  private readonly quad = new FullScreenQuad(this.estimate);

  setCamera(camera: THREE.PerspectiveCamera): void {
    this.estimate.uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
    const scale = camera.projectionMatrix.elements;
    this.estimate.uniforms.perspectiveScale.value.set(scale[0] * 0.5, scale[5] * 0.5);
  }

  setSize(width: number, height: number): void {
    this.occlusion.setSize(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2)));
    this.estimate.uniforms.pixelSize.value.set(1 / width, 1 / height);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    this.estimate.uniforms.depthMap.value = readBuffer.depthTexture;
    this.combine.uniforms.sceneColor.value = readBuffer.texture;
    renderer.setRenderTarget(this.occlusion);
    this.quad.material = this.estimate;
    this.quad.render(renderer);
    renderer.setRenderTarget(writeBuffer);
    this.quad.material = this.combine;
    this.quad.render(renderer);
  }

  dispose(): void {
    this.occlusion.dispose();
    this.estimate.dispose();
    this.combine.dispose();
    this.quad.dispose();
  }
}

export class WorldPostProcessing {
  private readonly composer: EffectComposer;
  private readonly scenePass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
  private readonly occlusionPass = new AmbientOcclusionPass();
  private readonly bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.24, 0.26, 1.12);
  private readonly outputPass = new OutputPass();
  private readonly antialiasPass = new SMAAPass(1, 1);
  private readonly size = new THREE.Vector2();
  private width = 0;
  private height = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const sceneTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType)
    });
    this.composer = new EffectComposer(renderer, sceneTarget);
    this.composer.setPixelRatio(1);
    this.composer.addPass(this.scenePass);
    this.composer.addPass(this.occlusionPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
    this.composer.addPass(this.antialiasPass);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number): void {
    const { x, y } = this.renderer.getDrawingBufferSize(this.size);
    if (this.width !== x || this.height !== y) {
      this.width = x;
      this.height = y;
      this.composer.setSize(x, y);
    }
    this.scenePass.scene = scene;
    this.scenePass.camera = camera;
    this.occlusionPass.setCamera(camera);
    const autoReset = this.renderer.info.autoReset;
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    try {
      this.composer.render(dt);
    } finally {
      this.renderer.setRenderTarget(null);
      this.renderer.info.autoReset = autoReset;
    }
  }

  dispose(): void {
    this.occlusionPass.dispose();
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.antialiasPass.dispose();
    this.composer.dispose();
  }
}
