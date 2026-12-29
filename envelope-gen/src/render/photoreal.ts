// Spec #007: photoreal preview for the plain 3D view. Effect list and presets, and the post-processing pipeline
// (MSAA → SSAO → planar reflection → bloom → motion blur → gamma) built only from three r128 examples.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SSAOPass } from 'three/examples/jsm/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GammaCorrectionShader } from 'three/examples/jsm/shaders/GammaCorrectionShader.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';

export type RenderEffect =
  | 'env'
  | 'tone'
  | 'shadow'
  | 'ao'
  | 'bloom'
  | 'fog'
  | 'detail'
  | 'translucent'
  | 'motion'
  | 'reflect';
export type RenderPreset = 'off' | 'fast' | 'balanced' | 'high';
export type EnvMood = 'sky' | 'overcast' | 'studio' | 'golden';
export type RenderFx = Record<RenderEffect, boolean>;
export interface RenderOpts {
  env: EnvMood;
  fx: RenderFx;
}

/** Checklist order and labels (UI copy). */
export const EFFECTS: readonly (readonly [RenderEffect, string])[] = [
  ['env', 'Environment lighting'],
  ['tone', 'Tone mapping (ACES)'],
  ['shadow', 'Soft shadows'],
  ['ao', 'Ambient occlusion'],
  ['bloom', 'Bloom'],
  ['fog', 'Fog'],
  ['detail', 'Surface detail (normal maps)'],
  ['translucent', 'Translucent leaves and foil'],
  ['motion', 'Motion blur'],
  ['reflect', 'Ground reflection'],
];
export const MOODS: readonly (readonly [EnvMood, string])[] = [
  ['sky', 'Sky from design sun'],
  ['overcast', 'Overcast'],
  ['studio', 'Studio'],
  ['golden', 'Golden hour'],
];

const ON: Record<RenderPreset, RenderEffect[]> = {
  off: [],
  fast: ['env', 'tone', 'shadow'],
  balanced: ['env', 'tone', 'shadow', 'ao', 'bloom', 'fog', 'detail'],
  high: ['env', 'tone', 'shadow', 'ao', 'bloom', 'fog', 'detail', 'translucent', 'motion', 'reflect'],
};
export const presetFx = (p: RenderPreset): RenderFx =>
  Object.fromEntries(EFFECTS.map(([k]) => [k, ON[p].includes(k)])) as RenderFx;
/** The preset a checklist matches, or 'custom'. */
export const presetOf = (fx: RenderFx): RenderPreset | 'custom' =>
  (Object.keys(ON) as RenderPreset[]).find((p) => EFFECTS.every(([k]) => fx[k] === ON[p].includes(k))) ?? 'custom';
export const anyFx = (fx: RenderFx): boolean => EFFECTS.some(([k]) => fx[k]);
export const RENDER_OFF: RenderOpts = { env: 'sky', fx: presetFx('off') };

/**
 * SSAO on the frame the RenderPass already drew: skips SSAOPass's own beauty render and multiplies the blurred
 * occlusion onto the read buffer. Transparent meshes (glass, foil) and the reflector are hidden from the normal pass so
 * they do not darken.
 */
class FrameSSAO extends SSAOPass {
  private hidden: THREE.Object3D[] = [];
  constructor(scene: THREE.Scene, camera: THREE.Camera) {
    super(scene, camera, 2, 2);
    this.needsSwap = true;
    // OUTPUT.Default (0): the r128 type declarations omit this member
    this.output = 0 as unknown as typeof this.output;
    // nothing reads it: keep the unused beauty target tiny
    this.beautyRenderTarget.setSize(1, 1);
  }
  setSize(w: number, h: number): void {
    // half resolution: occlusion is low frequency and the blur hides the upscale
    super.setSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
    this.beautyRenderTarget.setSize(1, 1);
  }
  /** Only opaque meshes count (SSAOPass skips points and lines too). */
  private hide(): void {
    this.hidden = [];
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      const transparent = Array.isArray(m) ? m.some((x) => x.transparent) : !!m?.transparent;
      const drop = (o as THREE.Mesh).isMesh
        ? transparent || !!o.userData.noAO
        : !!((o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite);
      if (o.visible && drop) {
        o.visible = false;
        this.hidden.push(o);
      }
    });
  }
  private show(): void {
    this.hidden.forEach((o) => (o.visible = true));
    this.hidden = [];
  }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    this.hide();
    this.renderOverride(renderer, this.normalMaterial, this.normalRenderTarget, 0x7777ff, 1.0);
    this.show();
    this.ssaoMaterial.uniforms['kernelRadius'].value = this.kernelRadius;
    this.ssaoMaterial.uniforms['minDistance'].value = this.minDistance;
    this.ssaoMaterial.uniforms['maxDistance'].value = this.maxDistance;
    this.renderPass(renderer, this.ssaoMaterial, this.ssaoRenderTarget);
    this.renderPass(renderer, this.blurMaterial, this.blurRenderTarget);
    // renderPass draws to the screen when given null (r128 typings ask for a target)
    const out = (this.renderToScreen ? null : writeBuffer) as THREE.WebGLRenderTarget;
    this.copyMaterial.uniforms['tDiffuse'].value = readBuffer.texture;
    this.copyMaterial.blending = THREE.NoBlending;
    this.renderPass(renderer, this.copyMaterial, out);
    this.copyMaterial.uniforms['tDiffuse'].value = this.blurRenderTarget.texture;
    this.copyMaterial.blending = THREE.CustomBlending;
    this.renderPass(renderer, this.copyMaterial, out);
  }
}

/**
 * Camera motion blur: each pixel's depth is reprojected with the previous frame's view-projection matrix, and the
 * colour is averaged along that screen-space velocity (8 taps, length capped). Static objects only; moving blades
 * would need a velocity buffer.
 */
const MotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    invViewProj: { value: new THREE.Matrix4() },
    prevViewProj: { value: new THREE.Matrix4() },
    strength: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform mat4 invViewProj;
    uniform mat4 prevViewProj;
    uniform float strength;
    varying vec2 vUv;
    void main() {
      float d = texture2D(tDepth, vUv).x;
      vec4 ndc = vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
      vec4 world = invViewProj * ndc;
      world /= world.w;
      vec4 prev = prevViewProj * world;
      vec2 prevUv = prev.xy / prev.w * 0.5 + 0.5;
      vec2 vel = (vUv - prevUv) * strength;
      float len = length(vel);
      if (len > 0.04) vel *= 0.04 / len;
      vec4 c = texture2D(tDiffuse, vUv);
      for (int i = 1; i < 8; i++) c += texture2D(tDiffuse, vUv - vel * (float(i) / 7.0 - 0.5));
      gl_FragColor = c / 8.0;
    }`,
};

class MotionBlurPass extends ShaderPass {
  private depthRT: THREE.WebGLRenderTarget;
  private depthMat = new THREE.MeshBasicMaterial({ colorWrite: false });
  private prev = new THREE.Matrix4();
  private hasPrev = false;
  constructor(
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
  ) {
    super(MotionBlurShader);
    this.depthRT = new THREE.WebGLRenderTarget(2, 2);
    this.depthRT.depthTexture = new THREE.DepthTexture(2, 2);
    this.depthRT.depthTexture.type = THREE.UnsignedIntType;
  }
  setSize(w: number, h: number): void {
    this.depthRT.setSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
  }
  /** Forget the previous camera (after a jump, a resize or a still frame). */
  reset(): void {
    this.hasPrev = false;
  }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const cam = this.camera,
      vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    if (!this.hasPrev) this.prev.copy(vp);
    const ov = this.scene.overrideMaterial,
      bg = this.scene.background;
    this.scene.overrideMaterial = this.depthMat;
    this.scene.background = null;
    renderer.setRenderTarget(this.depthRT);
    renderer.clear();
    renderer.render(this.scene, cam);
    this.scene.overrideMaterial = ov;
    this.scene.background = bg;
    const u = this.uniforms as typeof MotionBlurShader.uniforms;
    u.tDepth.value = this.depthRT.depthTexture;
    u.invViewProj.value.copy(vp).invert();
    u.prevViewProj.value.copy(this.prev);
    this.prev.copy(vp);
    this.hasPrev = true;
    super.render(renderer, writeBuffer, readBuffer, 0, false);
  }
  dispose(): void {
    this.depthRT.depthTexture.dispose();
    this.depthRT.dispose();
    this.depthMat.dispose();
  }
}

/**
 * The composer for one viewport. `render(moving)` draws the interactive frame (no occlusion, no reflection, motion
 * blur on) while the camera moves, and the full frame once it stops.
 */
export class PhotorealPipeline {
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private ao: FrameSSAO;
  private bloom: UnrealBloomPass;
  private motion: MotionBlurPass;
  private fxaa: ShaderPass;
  private gamma: ShaderPass;
  private msaa: boolean;
  /** objects (the planar reflector) skipped on interactive frames */
  reflector: THREE.Object3D | null = null;
  private fx: RenderFx = presetFx('off');
  private reducedMotion: boolean;

  constructor(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    this.msaa = r.capabilities.isWebGL2;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const target = this.msaa
      ? new THREE.WebGLMultisampleRenderTarget(size.x, size.y, { format: THREE.RGBAFormat })
      : new THREE.WebGLRenderTarget(size.x, size.y, { format: THREE.RGBAFormat });
    this.composer = new EffectComposer(r, target);
    this.renderPass = new RenderPass(scene, cam);
    this.ao = new FrameSSAO(scene, cam);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.35, 0.45, 0.82);
    this.motion = new MotionBlurPass(scene, cam);
    this.fxaa = new ShaderPass(FXAAShader);
    this.gamma = new ShaderPass(GammaCorrectionShader);
    [this.renderPass, this.ao, this.bloom, this.motion, this.fxaa, this.gamma].forEach((p) => this.composer.addPass(p));
    this.reducedMotion =
      typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  configure(fx: RenderFx, scale: number): void {
    this.fx = fx;
    // occlusion radius follows the building (m): fins and reveals of a 30 m facade, setbacks of a 200 m tower
    this.ao.kernelRadius = Math.min(2.5, Math.max(0.6, scale * 0.025));
    this.ao.minDistance = 0.0002;
    this.ao.maxDistance = 0.02;
    this.bloom.strength = 0.35;
    this.fxaa.enabled = !this.msaa;
  }

  setSize(w: number, h: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    const dw = w * pixelRatio,
      dh = h * pixelRatio;
    (this.fxaa.uniforms as { resolution: { value: THREE.Vector2 } }).resolution.value.set(1 / dw, 1 / dh);
    this.motion.reset();
  }

  render(moving: boolean): void {
    const fx = this.fx;
    this.ao.enabled = fx.ao && !moving;
    this.bloom.enabled = fx.bloom;
    this.motion.enabled = fx.motion && moving && !this.reducedMotion;
    if (!this.motion.enabled) this.motion.reset();
    this.gamma.enabled = fx.tone;
    if (this.reflector) this.reflector.visible = fx.reflect && !moving;
    // the last enabled pass draws to the screen; keep one that always runs
    this.composer.render();
  }

  dispose(): void {
    // r128 names it dispose(); its type declaration spells it `dipose`
    (this.ao as unknown as { dispose: () => void }).dispose();
    this.bloom.dispose();
    this.motion.dispose();
    this.composer.renderTarget1.dispose();
    this.composer.renderTarget2.dispose();
  }
}
