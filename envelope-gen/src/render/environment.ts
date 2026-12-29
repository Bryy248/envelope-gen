// Spec #007: environment maps for the photoreal preview. The default sky is procedural (three r128 `Sky`, Preetham)
// with the sun placed at the design sun, so reflections, background and shadows agree. HDRI moods are CC0 Poly Haven
// files (public/hdri/SOURCES.md), loaded on first use and turned so their brightest light sits at the design sun's
// azimuth (r128 has no environment rotation, so the turn happens on a sphere before PMREM).
import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { EnvMood } from './photoreal';

/** Exposure per mood with ACES on (the files and the sky model differ in absolute level). */
export const MOOD_EXPOSURE: Record<EnvMood, number> = { sky: 0.38, overcast: 0.62, studio: 0.55, golden: 0.6 };

interface Hdri {
  tex: THREE.DataTexture;
  /** azimuth of the brightest sky pixel, as atan2(z, x) of its direction on a three SphereGeometry */
  az: number;
}
// loaded once per page; textures can be shared by several renderers
const hdris = new Map<Exclude<EnvMood, 'sky'>, Promise<Hdri>>();

function brightestAzimuth(tex: THREE.DataTexture): number {
  const { data, width: w, height: h } = tex.image as unknown as { data: Uint8Array; width: number; height: number };
  let best = -1,
    bu = 0;
  // upper half only: the sky, not the ground
  for (let y = 0; y < h / 2; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4,
        e = data[i + 3];
      if (!e) continue;
      const f = Math.pow(2, e - 136),
        lum = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) * f;
      if (lum > best) {
        best = lum;
        bu = (x + 0.5) / w;
      }
    }
  // SphereGeometry: phi = u·2π, direction (−cos φ, ·, sin φ)
  const phi = bu * Math.PI * 2;
  return Math.atan2(Math.sin(phi), -Math.cos(phi));
}

function loadHdri(mood: Exclude<EnvMood, 'sky'>): Promise<Hdri> {
  let p = hdris.get(mood);
  if (!p) {
    p = new RGBELoader().loadAsync(`${import.meta.env.BASE_URL}hdri/${mood}.hdr`).then((tex) => {
      const t = tex as THREE.DataTexture;
      return { tex: t, az: brightestAzimuth(t) };
    });
    // a failed download can be retried on the next pick
    p.catch(() => hdris.delete(mood));
    hdris.set(mood, p);
  }
  return p;
}

/** Environment textures for one renderer, cached by mood and (for the sky) sun direction to the nearest degree. */
export class EnvironmentCache {
  private pm: THREE.PMREMGenerator;
  private cur: { key: string; tex: THREE.Texture; horizon: THREE.Color } | null = null;
  private loaded = new Map<string, Hdri>();

  constructor(private r: THREE.WebGLRenderer) {
    this.pm = new THREE.PMREMGenerator(r);
  }

  /** Mean colour (linear) just above the horizon, 90° from the sun: the fog colour that meets the background. */
  get horizon(): THREE.Color | null {
    return this.cur?.horizon ?? null;
  }

  private sampleHorizon(sc: THREE.Scene, sun: THREE.Vector3): THREE.Color {
    const r = this.r,
      rt = new THREE.WebGLRenderTarget(8, 4),
      cam = new THREE.PerspectiveCamera(40, 2, 0.1, 100),
      a = Math.atan2(sun.z, sun.x) + Math.PI / 2,
      px = new Uint8Array(8 * 4 * 4),
      tm = r.toneMapping,
      prev = r.getRenderTarget();
    cam.lookAt(Math.cos(a), 0.05, Math.sin(a));
    r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(rt);
    r.render(sc, cam);
    r.readRenderTargetPixels(rt, 0, 0, 8, 4, px);
    r.setRenderTarget(prev);
    r.toneMapping = tm;
    rt.dispose();
    let R = 0,
      G = 0,
      B = 0;
    for (let i = 0; i < px.length; i += 4) {
      R += px[i];
      G += px[i + 1];
      B += px[i + 2];
    }
    const n = (px.length / 4) * 255;
    return new THREE.Color(R / n, G / n, B / n);
  }

  /**
   * The environment for `mood` with the sun along `sun` (unit vector, scene axes). Returns the procedural sky while an
   * HDRI is still loading, and calls `onReady` once it arrives.
   */
  get(mood: EnvMood, sun: THREE.Vector3, onReady: () => void): THREE.Texture {
    if (mood !== 'sky') {
      const h = this.loaded.get(mood);
      if (h) return this.hdri(mood, h, sun);
      void loadHdri(mood)
        .then((x) => {
          this.loaded.set(mood, x);
          onReady();
        })
        .catch(() => undefined);
    }
    return this.sky(sun);
  }

  private keep(key: string, make: () => { tex: THREE.Texture; horizon: THREE.Color }): THREE.Texture {
    if (this.cur?.key === key) return this.cur.tex;
    this.cur?.tex.dispose();
    this.cur = { key, ...make() };
    return this.cur.tex;
  }

  private sky(sun: THREE.Vector3): THREE.Texture {
    const deg = (v: number) => Math.round((v * 180) / Math.PI);
    const key = `sky:${deg(Math.atan2(sun.z, sun.x))}:${deg(Math.asin(Math.max(-1, Math.min(1, sun.y))))}`;
    return this.keep(key, () => {
      const sky = new Sky();
      sky.scale.setScalar(50);
      const u = (sky.material as THREE.ShaderMaterial).uniforms;
      u['turbidity'].value = 4;
      u['rayleigh'].value = 1.6;
      u['mieCoefficient'].value = 0.005;
      u['mieDirectionalG'].value = 0.8;
      u['sunPosition'].value.copy(sun);
      const sc = new THREE.Scene();
      sc.add(sky);
      const tex = this.pm.fromScene(sc, 0, 0.1, 100).texture,
        horizon = this.sampleHorizon(sc, sun);
      sky.geometry.dispose();
      (sky.material as THREE.Material).dispose();
      return { tex, horizon };
    });
  }

  private hdri(mood: EnvMood, h: Hdri, sun: THREE.Vector3): THREE.Texture {
    const turn = h.az - Math.atan2(sun.z, sun.x);
    return this.keep(`${mood}:${Math.round((turn * 180) / Math.PI)}`, () => {
      const geo = new THREE.SphereGeometry(50, 64, 32),
        mat = new THREE.MeshBasicMaterial({ map: h.tex, side: THREE.BackSide, toneMapped: false }),
        ball = new THREE.Mesh(geo, mat),
        sc = new THREE.Scene();
      ball.rotation.y = turn;
      sc.add(ball);
      const tex = this.pm.fromScene(sc, 0, 0.1, 100).texture,
        horizon = this.sampleHorizon(sc, sun);
      geo.dispose();
      mat.dispose();
      return { tex, horizon };
    });
  }

  dispose(): void {
    this.cur?.tex.dispose();
    this.cur = null;
    this.pm.dispose();
  }
}
