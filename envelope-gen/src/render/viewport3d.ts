// Three.js r128 model. Legacy `init3`, `cam3`, `draw3d`, `kin3dBuild`, `fx3d` (v2), `x3d` (v3), `sunTo3d`,
// camera presets and day/night sky (analysis-layer script). Geometry and materials are disposed on rebuild.
import type { SunHours } from '../core/climate/sunHours';
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { clamp, R } from '../lib/math';
import type { Ctx } from '../core/context';
import { DESIGN_DAYS, MATERIAL_INFO, MATERIALS } from '../core/data/tables';
import { sunPos } from '../core/climate/sun';
import { hash, inPoly, poly, spanAt } from '../core/geometry/basics';
import { cellAt, egDep, etLc, framePolys, fxPolys, lattice, nearCell, origP, pvSel } from '../core/geometry/typology';
import {
  bvModuleRgb,
  bvRowShare,
  bvThinOpacity,
  etfeFrit,
  fireStopLines,
  greenCanMax,
  greenLeafDry,
  greenLeafKeep,
  origamiFolds,
  origamiPv,
  origamiShift,
  slatTilt,
} from '../core/variation/look';
import { paramAtS } from '../core/variation/typology';
import { drivingRain, wetting, windSide } from '../core/climate/rain';
import { runoffVal } from '../core/physics/wind';
import { vxOf } from '../core/variation/params';
import { warpPoint } from '../core/geometry/massing';
import { bladeGeometry, outlineShape, screenGeometry } from '../core/export/formats';
import { isFX, nFl } from '../core/physics/typology';
import type { OverlayMode } from '../state/view';
import {
  cellCol,
  eoNow,
  fieldCanvas,
  layerField,
  matCol,
  safeCss,
  typologyColor,
  typologyValue,
  type LayerScale,
} from './colors';
import { T } from './theme';
import { hasComponents, maskCanvas, zoneParts, type FacadeComponent, type Rect } from '../core/components';
import { computeDesign } from '../core/evaluate';
import { accessoryMeshes } from '../core/geometry/components';
import { anyFx, PhotorealPipeline, RENDER_OFF, type RenderOpts } from './photoreal';
import { EnvironmentCache, MOOD_EXPOSURE } from './environment';
import { materialTile, normalTexture, type Finish } from './textures';

/** Spec #007: fog colour at the horizon per environment mood (the sky follows the design sun). */
const FOG_MOOD = { overcast: 0xc9ced3, studio: 0xc4c4c4, golden: 0xe2b98f } as const;

/** Reflector shader with an opacity, so a faint mirror can lie over the (opaque, occluded) ground. */
const FAINT_MIRROR = {
  uniforms: {
    color: { value: null as THREE.Color | null },
    tDiffuse: { value: null as THREE.Texture | null },
    textureMatrix: { value: null as THREE.Matrix4 | null },
    opacity: { value: 0.22 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float opacity;
    varying vec4 vUv;
    void main() {
      vec4 base = texture2DProj(tDiffuse, vUv);
      gl_FragColor = vec4(base.rgb * color, opacity);
    }`,
};

/** Planes keeping a facade rectangle (x right, y down from the top) in model space; three clips where n·p + c < 0. */
function clipPlanes(S: { w: number; h: number }, r: Rect): THREE.Plane[] {
  const e = 1e-3;
  return [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -(r.x0 - S.w / 2) + e),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), r.x1 - S.w / 2 + e),
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -(S.h / 2 - r.y1) + e),
    new THREE.Plane(new THREE.Vector3(0, -1, 0), S.h / 2 - r.y0 + e),
  ];
}

const sq = Math.sqrt;
export type CameraPreset = 'front' | 'oblique' | 'bird' | 'eye' | 'overview' | 'top';

interface Item {
  x: number;
  y: number;
  z: number;
  sx?: number;
  sy?: number;
  sz?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  col?: string | number;
  k?: string;
}

function warpGeom(S: Ctx['S'], geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let n = 0; n < pos.count; n++) {
    const p = warpPoint(S, pos.getX(n), pos.getY(n), pos.getZ(n));
    pos.setXYZ(n, p[0], p[1], p[2]);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** #015: the studio's dark background and ground (as before #011), under the coloured CFD plane */
const STUDIO_BG = 0x0e141b,
  STUDIO_GROUND = 0x1c2630;

const skyColorHex = (al: number): number => {
  if (al <= 0) return 0x0b1220;
  if (al < 0.12) return 0xd98a4e;
  const u = clamp((al - 0.12) / 0.9, 0, 1);
  return u < 0.5 ? 0x8fb3d9 : 0xbfe0ff;
};

export class Viewport3D {
  private r: THREE.WebGLRenderer;
  private sc = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
  private grp = new THREE.Group();
  /** CFD flow layer (render/flow3d.ts); origin at ground level below the model, follows the model group */
  readonly flow = new THREE.Group();
  private sun = new THREE.DirectionalLight(0xfff2dd, 1.2);
  private kin: { m: THREE.Mesh; q: { cur?: number } }[] | null = null;
  /** #008: colour range of the analysis layers */
  private lscale: LayerScale = 'target';

  /** #008: switch the analysis-layer colour range and redraw. */
  setLayerScale(s: LayerScale): void {
    if (s === this.lscale) return;
    this.lscale = s;
    if (this.last) this.update(this.last.ctx, this.last.kd);
  }
  private th = 0.5;
  private ph = 0.2;
  private rad = 30;
  /** v4 studio: side of the CFD domain (m), or 0 when the studio is closed */
  private studioL = 0;
  /** #015: studio background: dark (as before #011) or the #011 site with sky, grass and trees */
  private studioBg: 'studio' | 'site' = 'studio';
  private maxRad = 120;
  /** v4 studio decoration (compass, sun path, sun) in ground coordinates, follows the flow group */
  private deco = new THREE.Group();
  /** v4 Sun path tab: ground coloured by hours of direct sun */
  private sunPlane: THREE.Mesh | null = null;
  private eye: { y: number; z: number } | null = null;
  private dragging = false;
  private lx = 0;
  private ly = 0;
  private disposers: (() => void)[] = [];
  /** WebGL context lost (GPU reset, too many contexts): skip rendering until it is restored. */
  private lost = false;
  /** clipping planes applied to materials created while drawing a v2 zone */
  private clip: THREE.Plane[] | null = null;
  /** The lost event fires asynchronously, so also ask the context itself (three r128 crashes compiling on a lost context). */
  private get dead(): boolean {
    return this.lost || this.r.getContext().isContextLost();
  }
  /** last update arguments, replayed after a context restore */
  private last: { ctx: Ctx; kd: OverlayMode } | null = null;

  constructor(private el: HTMLElement) {
    this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.r.shadowMap.enabled = true;
    this.r.localClippingEnabled = true;
    el.appendChild(this.r.domElement);
    this.r.domElement.setAttribute('aria-hidden', 'true');
    this.sc.add(this.grp, this.flow, this.deco);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    // #008: no self-shadow acne (the diagonal stripes on the screen once it carries layer colours)
    this.sun.shadow.bias = -0.001;
    this.sun.shadow.normalBias = 0.12;
    this.hemi = new THREE.HemisphereLight(0xcfe3ff, 0x887766, 0.55);
    this.sc.add(this.sun, this.sun.target, this.hemi);
    const c = this.r.domElement;
    c.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    c.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      // render targets and PMREM textures died with the context: rebuild them
      this.pipe?.dispose();
      this.pipe = null;
      this.envc?.dispose();
      this.envc = null;
      if (this.last) this.update(this.last.ctx, this.last.kd);
    });
    c.style.cursor = 'grab';
    c.onpointerdown = (e) => {
      this.dragging = true;
      this.lx = e.clientX;
      this.ly = e.clientY;
      c.style.cursor = 'grabbing';
      c.setPointerCapture(e.pointerId);
    };
    c.onpointerup = () => {
      this.dragging = false;
      c.style.cursor = 'grab';
    };
    c.onpointermove = (e) => {
      if (!this.dragging) return;
      this.eye = null;
      this.th -= (e.clientX - this.lx) * 0.008;
      this.ph = clamp(this.ph + (e.clientY - this.ly) * 0.006, -0.1, 1.4);
      this.lx = e.clientX;
      this.ly = e.clientY;
      this.kick();
    };
    c.onwheel = (e) => {
      e.preventDefault();
      this.rad = clamp(this.rad * (1 + e.deltaY * 0.001), 6, this.maxRad);
      this.kick();
    };
  }

  /** Orbit with the keyboard (accessibility). */
  orbit(dTh: number, dPh: number, dRad = 0): void {
    this.eye = null;
    this.th += dTh;
    this.ph = clamp(this.ph + dPh, -0.1, 1.4);
    this.rad = clamp(this.rad * (1 + dRad), 6, this.maxRad);
    this.kick();
  }

  /** #007: draw an interactive frame now and one full-quality frame once the camera rests (~160 ms). */
  private kick(): void {
    if (!this.pipe) return this.render();
    this.moving = true;
    this.render();
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      this.idle = null;
      this.moving = false;
      this.render();
    }, 160);
  }

  render(): void {
    if (this.dead) return;
    const c = this.cam;
    if (this.eye) {
      c.position.set(0, this.eye.y, this.eye.z);
      c.lookAt(0, Math.min(0, this.eye.y + 2), 0);
    } else {
      c.position.set(
        Math.sin(this.th) * Math.cos(this.ph) * this.rad,
        Math.sin(this.ph) * this.rad,
        Math.cos(this.th) * Math.cos(this.ph) * this.rad,
      );
      c.lookAt(0, 0, 0);
    }
    if (this.pipe) {
      c.updateMatrixWorld();
      this.pipe.render(this.moving);
    } else this.r.render(this.sc, c);
  }

  preset(key: CameraPreset, S: Ctx['S']): void {
    const big = Math.max(S.w, S.h, 8),
      L = this.studioL || big * 3;
    if (key === 'overview') {
      // after AeroBIM fitCamera: from the upper corner, the whole site in view
      this.eye = null;
      this.th = -0.65;
      this.ph = 0.42;
      // #011: the building fills about a third of the view, so the studio reads as 3D rather than a flat map
      this.rad = this.studioL ? Math.max(big * 3.4, L * 0.6) : L * 1.25;
    } else if (key === 'top') {
      this.eye = null;
      this.th = 0;
      this.ph = 1.4;
      this.rad = L * 1.35;
    } else if (key === 'eye')
      this.eye = { y: -S.h / 2 + 1.6, z: this.studioL ? Math.max(big * 2.2, L * 0.3) : big * 0.9 + 5 };
    else {
      this.eye = null;
      if (key === 'front') {
        this.th = 0;
        this.ph = 0.05;
        this.rad = big * 1.3;
      } else if (key === 'oblique') {
        this.th = 0.6;
        this.ph = 0.25;
        this.rad = big * 1.3;
      } else {
        this.th = 0.5;
        this.ph = 1.25;
        this.rad = big * 1.7;
      }
    }
    this.render();
  }

  private clear(): void {
    this.disposers.forEach((d) => d());
    this.disposers = [];
    while (this.grp.children.length) this.grp.remove(this.grp.children[this.grp.children.length - 1]);
    this.grp.position.set(0, 0, 0);
  }

  /** #007 photoreal preview: options, the post-processing pipeline and the environment maps (null when off) */
  private opts: RenderOpts = RENDER_OFF;
  private pipe: PhotorealPipeline | null = null;
  private envc: EnvironmentCache | null = null;
  private moving = false;
  private idle: ReturnType<typeof setTimeout> | null = null;
  private envAt = 0;
  private sunDir = new THREE.Vector3(0, 1, 0);
  private hemi: THREE.HemisphereLight;
  private normals = new Map<string, THREE.Texture>();
  /** shared by every translucent material: sun direction (world) and strength */
  private trans = { tSun: { value: new THREE.Vector3(0, 1, 0) }, tSunI: { value: 0 } };
  private get fx() {
    return this.opts.fx;
  }

  /** Apply render options (#007). Overlay modes and the wind studio pass RENDER_OFF so data colours stay exact. */
  setRender(opts: RenderOpts): void {
    if (JSON.stringify(opts) === JSON.stringify(this.opts)) return;
    this.opts = opts;
    const fx = opts.fx,
      on = anyFx(fx) && !this.dead;
    this.r.shadowMap.type = fx.shadow ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.r.toneMapping = fx.tone ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    this.r.toneMappingExposure = fx.tone ? (fx.env ? MOOD_EXPOSURE[opts.env] : 0.9) : 1;
    // the pipeline's last pass converts to sRGB; the renderer itself stays linear as before
    this.r.outputEncoding = THREE.LinearEncoding;
    if (on && !this.pipe) {
      this.pipe = new PhotorealPipeline(this.r, this.sc, this.cam);
      const W0 = this.el.clientWidth || 600,
        H0 = this.el.clientHeight || 420;
      this.pipe.setSize(W0, H0, this.r.getPixelRatio());
    } else if (!on && this.pipe) {
      this.pipe.dispose();
      this.pipe = null;
    }
    if (!fx.env) this.sc.environment = null;
    if (this.last) {
      // a checklist change keeps the camera where the user put it
      this.keepCam = true;
      this.update(this.last.ctx, this.last.kd);
      this.keepCam = false;
    }
  }
  private keepCam = false;

  /** sRGB colour as authored → linear, when tone mapping (and so a gamma pass) is on. */
  private lin(c: THREE.Color): THREE.Color {
    return this.fx.tone ? c.convertSRGBToLinear() : c;
  }

  private normalMap(kind: Finish, repeat: number): THREE.Texture {
    const key = kind + ':' + repeat;
    let t = this.normals.get(key);
    if (!t) {
      t = normalTexture(kind);
      t.repeat.set(repeat, repeat);
      this.normals.set(key, t);
    }
    return t;
  }

  /** Environment map, background, fog and fill light for the current sun (#007). */
  private applyEnv(ctx: Ctx): void {
    const fx = this.fx,
      day = ctx.SUN.al > 0;
    this.hemi.intensity = fx.env ? (day ? 0.15 : 0.06) : 0.55;
    this.trans.tSun.value.copy(this.sunDir);
    this.trans.tSunI.value = day ? 0.55 : 0;
    this.r.toneMappingExposure = fx.tone ? (fx.env ? MOOD_EXPOSURE[this.opts.env] : 0.9) : 1;
    if (this.studioL || !fx.env) {
      this.sc.environment = null;
    } else {
      if (!this.envc) this.envc = new EnvironmentCache(this.r);
      const t = this.envc.get(this.opts.env, this.sunDir, () => {
        if (this.last) this.applyEnv(this.last.ctx);
        this.render();
      });
      this.sc.environment = t;
      this.sc.background = t;
      this.envAt = performance.now();
    }
    if (fx.fog && !this.studioL) {
      // with an environment, the fog meets the background at the horizon; otherwise the plain sky colour
      const h = fx.env ? this.envc?.horizon : null,
        col = h
          ? h.clone()
          : this.lin(
              new THREE.Color(this.opts.env === 'sky' || !fx.env ? skyColorHex(ctx.SUN.al) : FOG_MOOD[this.opts.env]),
            );
      const S = ctx.S,
        D = Math.max(60, Math.max(S.w, S.h) * 5);
      this.sc.fog = new THREE.FogExp2(col.getHex(), 0.83 / D);
    } else this.sc.fog = null;
  }

  /**
   * One material. #007 options: `finish` picks a normal map (default from metalness), `repeat` its tiling, `trans` a
   * back-light strength for thin translucent parts (leaves, ETFE foil).
   */
  private mat(
    o: THREE.MeshStandardMaterialParameters,
    x: { finish?: Finish; repeat?: number; trans?: number } = {},
  ): THREE.MeshStandardMaterial {
    const fx = this.fx,
      metal = (o.metalness ?? 0) >= 0.3;
    // environment on: brushed metal reads as metal, other finishes keep their roughness (#006 realistic preview)
    if (fx.env && !o.transparent)
      o = metal
        ? { ...o, metalness: 0.85, roughness: Math.min(o.roughness ?? 0.5, 0.4), envMapIntensity: 0.8 }
        : { ...o, envMapIntensity: 0.45 };
    if (fx.tone) {
      if (o.color !== undefined)
        o = { ...o, color: this.lin(new THREE.Color(o.color as THREE.Color | string | number)) };
      if (o.map) o.map.encoding = THREE.sRGBEncoding;
    }
    if (fx.detail && !o.transparent && !o.normalMap) {
      const finish = x.finish ?? (metal ? 'brushed' : 'fine');
      o = {
        ...o,
        normalMap: this.normalMap(finish, x.repeat ?? 1),
        normalScale: new THREE.Vector2(1, 1).multiplyScalar(
          finish === 'brushed' ? 0.2 : finish === 'porous' ? 0.35 : 0.15,
        ),
      };
    }
    const m = new THREE.MeshStandardMaterial(o);
    if (fx.translucent && x.trans) {
      const k = x.trans;
      m.onBeforeCompile = (sh) => {
        sh.uniforms.tSun = this.trans.tSun;
        sh.uniforms.tSunI = this.trans.tSunI;
        sh.fragmentShader =
          'uniform vec3 tSun;\nuniform float tSunI;\n' +
          sh.fragmentShader.replace(
            '#include <tonemapping_fragment>',
            `// #007 back light: faces turned away from the sun glow with their own colour
            float bk = max(0.0, -dot(normal, normalize((viewMatrix * vec4(tSun, 0.0)).xyz)));
            gl_FragColor.rgb += diffuseColor.rgb * tSunI * ${k.toFixed(2)} * bk;
            #include <tonemapping_fragment>`,
          );
      };
      m.customProgramCacheKey = () => 'trans' + k;
    }
    if (this.clip) {
      m.clippingPlanes = this.clip;
      m.clipShadows = true;
    }
    this.disposers.push(() => {
      if (m.map) m.map.dispose();
      m.dispose();
    });
    return m;
  }
  private geo<G extends THREE.BufferGeometry>(g: G): G {
    this.disposers.push(() => g.dispose());
    return g;
  }

  /** Rebuild the model for the current result. Legacy `draw3d` and its wrappers. */
  update(ctx: Ctx, kd: OverlayMode): void {
    this.last = { ctx, kd };
    if (this.dead) return;
    const S = ctx.S,
      SUN = ctx.SUN;
    const W0 = this.el.clientWidth || 600,
      H0 = this.el.clientHeight || 420;
    this.r.setSize(W0, H0);
    this.pipe?.setSize(W0, H0, this.r.getPixelRatio());
    this.pipe?.configure(this.fx, Math.max(S.w, S.h));
    this.cam.aspect = W0 / H0;
    this.cam.updateProjectionMatrix();
    this.clear();
    const grp = this.grp;
    const add = (
      g: THREE.BufferGeometry,
      c: THREE.MeshStandardMaterialParameters,
      x: number,
      y: number,
      z: number,
      sh?: boolean,
    ) => {
      const m = new THREE.Mesh(this.geo(g), this.mat(c)),
        p = warpPoint(S, x, y, z);
      m.position.set(p[0], p[1], p[2]);
      m.castShadow = !!sh;
      m.receiveShadow = true;
      grp.add(m);
    };
    const zones = hasComponents(S) ? zoneParts(ctx, computeDesign) : [];
    if (!zones.length) this.screen(ctx, kd);
    const wg = this.geo(new THREE.ExtrudeGeometry(outlineShape(S), { depth: 0.2, bevelEnabled: false }));
    wg.translate(-S.w / 2, -S.h / 2, -0.6);
    warpGeom(S, wg);
    const wall = new THREE.Mesh(wg, this.mat({ color: T.wall }, { finish: 'porous', repeat: 0.5 }));
    wall.receiveShadow = true;
    grp.add(wall);
    const nf = nFl(S),
      fh = S.h / nf,
      wh = (fh * S.wwr) / 100;
    for (let f = 0; f < nf; f++) {
      const ym = f * fh + fh / 2,
        sp = spanAt(S, S.h - ym);
      if (sp[1] - sp[0] < 0.5) continue;
      add(
        new THREE.BoxGeometry(sp[1] - sp[0], wh, 0.05),
        // #007: lit rooms behind the glass from dusk (sun below ~6°), the bloom source at night
        anyFx(this.fx) && SUN.al < 0.1
          ? { color: 0x6d92a8, roughness: 0.1, metalness: 0.3, emissive: 0xffc27a, emissiveIntensity: 1.1 }
          : { color: 0x6d92a8, roughness: 0.1, metalness: 0.3 },
        (sp[0] + sp[1]) / 2 - S.w / 2,
        -S.h / 2 + ym,
        -0.38,
      );
    }
    if (S.fin > 0)
      for (let x = S.fin; x < S.w; x += S.fin) {
        const sp = spanAt(S, S.h / 2);
        if (x < sp[0] || x > sp[1]) continue;
        add(new THREE.BoxGeometry(0.04, S.h, S.finD / 100), { color: 0x44506a }, x - S.w / 2, 0, S.finD / 200, true);
      }
    for (let f = 0; f < nf; f++) {
      const ym = f * fh + fh / 2,
        sp = spanAt(S, S.h - ym),
        wd = Math.max(0.5, sp[1] - sp[0]),
        cx = (sp[0] + sp[1]) / 2 - S.w / 2;
      if (S.oh > 0)
        add(
          new THREE.BoxGeometry(wd, 0.06, S.oh / 100),
          { color: 0x44506a },
          cx,
          -S.h / 2 + ym + wh / 2,
          S.oh / 200,
          true,
        );
      if (S.pl > 0)
        add(
          new THREE.BoxGeometry(wd, 0.35, S.pl / 100),
          { color: 0x4f9d6a },
          cx,
          -S.h / 2 + ym - wh / 2 - 0.15,
          S.pl / 200,
          true,
        );
    }
    (
      [
        [S.c1h, S.c1d, S.c1w, S.c1x],
        [S.c2h, S.c2d, S.c2w, S.c2x],
      ] as const
    ).forEach(([h, d, w, x]) => {
      if (h > 0)
        add(new THREE.BoxGeometry(w, h, 15), { color: 0xaab2bd, roughness: 0.9 }, x, -S.h / 2 + h / 2, d + 7.5, true);
    });
    add(new THREE.BoxGeometry(S.w, S.h, S.fd), { color: 0xbab4a6 }, 0, 0, -0.6 - S.fd / 2);
    // studio: a dark ground the size of the far clip (#015), or the #011 site with grass, paving and trees
    const site = this.studioL > 0 && this.studioBg === 'site',
      gs = this.studioL ? Math.max(260, this.studioL * 6) : 260,
      gr = new THREE.Mesh(
        this.geo(new THREE.PlaneGeometry(gs, gs)),
        this.mat(
          { color: this.studioL ? (site ? 0x5f7a4c : STUDIO_GROUND) : 0x7b8b72 },
          { finish: 'porous', repeat: 60 },
        ),
      );
    if (site) this.studioSite(ctx);
    gr.rotation.x = -Math.PI / 2;
    gr.position.y = -S.h / 2 - 0.01;
    gr.receiveShadow = true;
    grp.add(gr);
    // #007 ground reflection: a faint planar mirror just above the opaque ground (keeps its occlusion and shadows)
    if (this.pipe) this.pipe.reflector = null;
    if (this.fx.reflect && this.pipe && !this.studioL) {
      const W1 = this.el.clientWidth || 600,
        H1 = this.el.clientHeight || 420,
        pr = this.r.getPixelRatio(),
        mg = this.geo(new THREE.PlaneGeometry(gs, gs)),
        mirror = new Reflector(mg, {
          textureWidth: Math.round((W1 * pr) / 2),
          textureHeight: Math.round((H1 * pr) / 2),
          clipBias: 0.003,
          color: new THREE.Color(0xffffff),
          shader: FAINT_MIRROR,
        });
      const mm = mirror.material as THREE.ShaderMaterial;
      mm.transparent = true;
      mm.depthWrite = false;
      mirror.rotation.x = -Math.PI / 2;
      mirror.position.y = gr.position.y + 0.004;
      mirror.userData.noAO = true;
      this.disposers.push(() => {
        mirror.getRenderTarget().dispose();
        mm.dispose();
      });
      grp.add(mirror);
      this.pipe.reflector = mirror;
    }
    const wr = (S.wd - S.az) * R;
    // the analytic wind arrows; the studio shows the solver's particles and streamlines instead
    if (kd === 'wind' && !this.studioL) {
      const f = new THREE.Vector3(-Math.sin(wr), 0, Math.cos(wr)),
        d = f.clone().negate();
      for (let a = 0; a < 7; a++)
        for (let b = 0; b < 5; b++) {
          const gx = (a / 6 - 0.5) * S.w * 1.2,
            gy = (b / 4 - 0.5) * S.h * 0.9,
            z = clamp(S.h / 2 + gy, 3, 100),
            L = Math.max(2, S.ws * Math.pow(z / 10, 0.25) * 1.1),
            o = new THREE.Vector3(gx, gy, 0).add(f.clone().multiplyScalar(Math.max(S.w, S.h) * 0.7 + L));
          grp.add(new THREE.ArrowHelper(d.clone(), o, L, 0x1d6fb8, L * 0.3, L * 0.15));
        }
    }
    if (!this.studioL && !this.keepCam)
      this.rad = Math.max(S.w, S.h) * (kd === 'wind' ? 2.4 : 1.9) * (S.c1h > 0 || S.c2h > 0 ? 1.4 : 1);
    this.placeSun(ctx);
    const s = this.sun.shadow.camera as THREE.OrthographicCamera,
      e = Math.max(S.w, S.h, 60) * 1.3;
    s.left = -e;
    s.right = e;
    s.top = e;
    s.bottom = -e;
    s.far = 260;
    s.updateProjectionMatrix();
    if (!zones.length && isFX(S)) this.typology(ctx, kd);
    // v2 facade-type zones: each part drawn with its own design, clipped to its rectangles
    const planes: THREE.Plane[] = [];
    for (const part of zones)
      for (const rc of part.rects) {
        this.clip = clipPlanes(S, rc);
        planes.push(...this.clip);
        if (part.zone?.type === 'none') this.maskPlane(ctx, part.zone);
        else {
          this.screen(part.ctx, kd);
          if (isFX(part.ctx.S)) this.typology(part.ctx, kd);
        }
        this.clip = null;
      }
    this.accessories(ctx);
    this.extras(ctx);
    if (planes.length) {
      this.grp.updateMatrixWorld(true);
      planes.forEach((pl) => pl.applyMatrix4(this.grp.matrixWorld));
    }
    this.flow.position.set(this.grp.position.x, this.grp.position.y - S.h / 2, this.grp.position.z);
    this.deco.position.copy(this.flow.position);
    if (this.studioL) this.decorate(ctx);
    if (this.studioL && this.rainView) this.rainOverlay(ctx, this.rainView);
    this.background(ctx);
    this.applyEnv(ctx);
    this.render();
  }

  /** Plain background colour (studio or sky by sun height); the environment replaces it when #007 env is on. */
  private background(ctx: Ctx): void {
    const dark = this.studioL > 0 && this.studioBg === 'studio';
    this.sc.background = this.lin(new THREE.Color(dark ? STUDIO_BG : skyColorHex(ctx.SUN.al)));
  }

  /** #015: switch the studio between the dark background and the #011 site. */
  setStudioBackground(bg: 'studio' | 'site'): void {
    if (bg === this.studioBg) return;
    this.studioBg = bg;
    if (this.studioL && this.last) this.update(this.last.ctx, this.last.kd);
  }

  /** The screen (perforated panels or kinetic blades) of one design. Zones call it once per clipped rectangle. */
  private screen(ctx: Ctx, kd: OverlayMode): void {
    const S = ctx.S,
      B = ctx.B!,
      grp = this.grp,
      fld = layerField(ctx, kd, this.lscale);
    if (S.ftype === 'kin' && B.kin) {
      this.kin = [];
      const kg = new THREE.Group();
      B.cells.forEach((q) => {
        if (q.out) return;
        const m = new THREE.Mesh(
            this.geo(bladeGeometry(S, q)),
            this.mat({
              color: new THREE.Color(
                safeCss(kd === 'plain' ? matCol(ctx, q) : (fld?.css(q.x, q.y) ?? cellCol(ctx, q, kd))),
              ),
              roughness: MATERIAL_INFO[S.mat].look.rough,
              metalness: MATERIAL_INFO[S.mat].look.metal * 0.6,
              side: THREE.DoubleSide,
            }),
          ),
          p = warpPoint(S, q.x - S.w / 2, S.h / 2 - q.y, 0.18);
        m.position.set(p[0], p[1], p[2]);
        m.rotation.x = -q.cur! * R;
        m.castShadow = m.receiveShadow = true;
        kg.add(m);
        this.kin!.push({ m, q });
      });
      grp.add(kg);
    } else {
      this.kin = null;
      const geo = this.geo(screenGeometry(S, B));
      geo.translate(-S.w / 2, -S.h / 2, 0);
      let vc = false,
        map: THREE.CanvasTexture | null = null;
      if (fld) {
        // #008: the same interpolated field as the 2D elevation, as a texture. ExtrudeGeometry's UVs are the shape
        // coordinates in metres (y up from the base), so one repeat per facade width/height maps it 1:1.
        const px = Math.min(1024, Math.max(64, Math.round(Math.max(S.w, S.h) * 12))),
          cv = fieldCanvas(
            fld,
            S,
            (px * S.w) / Math.max(S.w, S.h),
            (px * S.h) / Math.max(S.w, S.h),
            matCol(ctx, { x: 0, y: 0 }),
          );
        map = new THREE.CanvasTexture(cv);
        map.repeat.set(1 / S.w, 1 / S.h);
        map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
        const t = map;
        this.disposers.push(() => t.dispose());
      } else if (kd === 'plain' && S.mat2 === 'none') {
        // #010: the material's own texture (1 tile per metre; UVs are metres), mean colour = the material colour
        map = new THREE.CanvasTexture(materialTile(MATERIAL_INFO[S.mat].look.tex, MATERIALS[S.mat][4]));
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        const t = map;
        this.disposers.push(() => t.dispose());
      } else if (kd !== 'plain' || S.mat2 !== 'none') {
        const ps = geo.attributes.position,
          col = new Float32Array(ps.count * 3);
        for (let n = 0; n < ps.count; n++) {
          const wx = ps.getX(n) + S.w / 2,
            wy = S.h / 2 - ps.getY(n);
          let hex: string;
          if (kd === 'plain') hex = matCol(ctx, { x: wx, y: wy });
          else {
            const cell = cellAt(B, wx, wy);
            hex = cell && !cell.out ? cellCol(ctx, cell, kd) : matCol(ctx, { x: wx, y: wy });
          }
          const cr = this.lin(new THREE.Color(safeCss(hex)));
          col[n * 3] = cr.r;
          col[n * 3 + 1] = cr.g;
          col[n * 3 + 2] = cr.b;
        }
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        vc = true;
      }
      warpGeom(S, geo);
      const mesh = new THREE.Mesh(
        geo,
        this.mat({
          color: vc || map ? 0xffffff : MATERIALS[S.mat][4],
          vertexColors: vc,
          ...(map ? { map } : {}),
          roughness: 0.6,
          ...(fld || vc
            ? { metalness: 0.05 }
            : { metalness: MATERIAL_INFO[S.mat].look.metal * 0.6, roughness: MATERIAL_INFO[S.mat].look.rough }),
          side: THREE.DoubleSide,
        }),
      );
      mesh.castShadow = mesh.receiveShadow = true;
      grp.add(mesh);
    }
  }

  /** v2 bare-glazing zone: the photo's openings as a textured plane just in front of the wall and glass. */
  private maskPlane(ctx: Ctx, z: FacadeComponent): void {
    const S = ctx.S,
      cv = maskCanvas(z);
    if (!cv) return;
    const tex = new THREE.CanvasTexture(cv);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.LinearFilter;
    const r = z.region,
      m = new THREE.Mesh(
        this.geo(new THREE.PlaneGeometry(r.x1 - r.x0, r.y1 - r.y0)),
        this.mat({ map: tex, roughness: 0.7, side: THREE.DoubleSide }),
      );
    const p = warpPoint(S, (r.x0 + r.x1) / 2 - S.w / 2, S.h / 2 - (r.y0 + r.y1) / 2, -0.33);
    m.position.set(p[0], p[1], p[2]);
    m.receiveShadow = true;
    this.grp.add(m);
  }

  /** v2 accessory components (fins, louver bands, frame grids). */
  private accessories(ctx: Ctx): void {
    const S = ctx.S;
    for (const a of accessoryMeshes(S)) {
      const g = new THREE.BufferGeometry(),
        pos = new Float32Array(a.pos.length);
      for (let i = 0; i < a.pos.length; i += 3) {
        const w = warpPoint(S, a.pos[i] - S.w / 2, S.h / 2 - a.pos[i + 1], a.pos[i + 2]);
        pos[i] = w[0];
        pos[i + 1] = w[1];
        pos[i + 2] = w[2];
      }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(
        this.geo(g),
        this.mat({ color: new THREE.Color(a.color), roughness: 0.8, side: THREE.DoubleSide }),
      );
      m.castShadow = m.receiveShadow = true;
      m.name = 'component:' + a.id;
      this.grp.add(m);
    }
  }

  private placeSun(ctx: Ctx): void {
    const S = ctx.S,
      SUN = ctx.SUN;
    const r = SUN.az - S.az * R,
      up = SUN.al > 0,
      v = new THREE.Vector3(
        -Math.sin(r) * Math.cos(SUN.al),
        Math.max(Math.sin(SUN.al), 0.02),
        Math.cos(r) * Math.cos(SUN.al),
      ).normalize();
    this.sunDir.copy(v);
    this.sun.position.copy(v.multiplyScalar(80));
    // #007: the environment already carries the sky's diffuse light, so the direct sun has to win for crisp shading
    this.sun.intensity = (up ? (v.z > 0 ? 1.3 : 0.3) : 0) * (this.fx.env ? 2.2 : 1);
  }

  /** Move the sun and re-pose kinetic blades without rebuilding (day animation). Legacy `sunTo3d`. */
  sunTo(ctx: Ctx): void {
    if (this.dead) return;
    this.placeSun(ctx);
    if (this.kin) this.kin.forEach(({ m, q }) => (m.rotation.x = -q.cur! * R));
    if (this.studioL) this.placeSunBall(ctx);
    this.background(ctx);
    // a new sky environment costs a PMREM bake: at most four per second while the day animates
    if (!this.fx.env || performance.now() - this.envAt > 250) this.applyEnv(ctx);
    else if (this.sc.environment) this.sc.background = this.sc.environment;
    this.kick();
  }

  /** v2 typology meshes. Legacy `fx3d`. */
  private typology(ctx: Ctx, kd3: OverlayMode): void {
    // #008: analysis layers colour every element from the shared layer field
    const tf = layerField(ctx, kd3, this.lscale);
    const S = ctx.S,
      B = ctx.B!,
      t = this.grp;
    const W = S.w,
      H = S.h,
      z0 = Math.max(S.depth / 100, 0.02),
      Ty = S.ftype,
      nf = nFl(S),
      fh = H / nf,
      P = (x: number, y: number, z: number) => warpPoint(S, x - W / 2, H / 2 - y, z);
    const hasOv = S.ov && Object.keys(S.ov).length > 0;
    const itemHook = (it: Item) => {
      if (hasOv && Math.max(it.sx || 0, it.sy || 0) < 3) {
        const c = nearCell(B, it.x, it.y),
          ov = c ? S.ov[c.i + ',' + c.j] : null;
        if (ov && c) {
          const sc = (ov.sc || 100) / 100;
          it.sx = (it.sx ?? 1) * sc;
          it.sy = (it.sy ?? 1) * sc;
          it.rz = (it.rz || 0) + (ov.rot || 0) * R;
          it.x += (ov.dx || 0) * c.cw;
          it.y += (ov.dy || 0) * c.ch;
          if (ov.fold) it.sz = (it.sz ?? 1) * (1 + ov.fold / 45);
        }
      }
      if (tf) it.col = tf.css(it.x, it.y) ?? it.col;
      if (kd3 !== 'plain' && !it.col)
        it.col = typologyColor(typologyValue(ctx, Ty, { x: it.x, y: it.y, k: it.k, sx: it.sx, sy: it.sy }, kd3), kd3);
    };
    const inst = (geo: THREE.BufferGeometry, mat: THREE.MeshStandardMaterial, items: Item[], sh?: boolean) => {
      if (!items.length) return;
      items.forEach(itemHook);
      if (kd3 !== 'plain' && mat.color) mat.color.set(0xffffff);
      const im = new THREE.InstancedMesh(geo, mat, items.length),
        d = new THREE.Object3D();
      items.forEach((it, i) => {
        const p = P(it.x, it.y, it.z);
        d.position.set(p[0], p[1], p[2]);
        d.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
        d.scale.set(it.sx == null ? 1 : it.sx, it.sy == null ? 1 : it.sy, it.sz == null ? 1 : it.sz);
        d.updateMatrix();
        im.setMatrixAt(i, d.matrix);
        if (it.col != null)
          im.setColorAt(i, this.lin(new THREE.Color(typeof it.col === 'string' ? safeCss(it.col) : it.col)));
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;
      im.castShadow = !!sh;
      im.receiveShadow = true;
      t.add(im);
    };
    const box = this.geo(new THREE.BoxGeometry(1, 1, 1)),
      // #008: on an analysis layer every element is matte and untextured so the data colour reads as is
      M_ = (o: THREE.MeshStandardMaterialParameters) =>
        this.mat(kd3 === 'plain' || o.transparent ? o : { ...o, map: null, metalness: 0, roughness: 0.85 });
    if (Ty === 'dsf') {
      const cav = S.dsfW / 100,
        v = S.dsfVent,
        bl = S.dsfBlind / 100,
        // v5: each floor's own cavity width (massing response); one plane for a free outline or no variation
        zoned = !!S.vx && (vxOf(S)?.mass ?? 0) > 0 && !poly(S),
        cavF = Array.from({ length: nf }, (_v, f) => (zoned ? paramAtS(S, 'dsfW', (f + 0.5) * fh) / 100 : cav)),
        zgF = cavF.map((c) => z0 + c),
        zg = z0 + cav,
        glassMat = M_({
          color: 0xa6d8ee,
          transparent: true,
          opacity: kd3 === 'plain' ? 0.22 : 0.5,
          roughness: 0.05,
          metalness: 0.25,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
      if (kd3 !== 'plain' && tf) glassMat.color.set(safeCss(tf.css(W / 2, H / 2) ?? '#888'));
      else if (kd3 !== 'plain')
        glassMat.color.set(typologyColor(typologyValue(ctx, 'dsf', { x: W / 2, y: H / 2, k: 'skin' }, kd3), kd3));
      if (zoned) {
        const panes: Item[] = cavF.map((_c, f) => ({
          x: W / 2,
          y: (f + 0.5) * fh,
          z: zgF[f],
          sx: W,
          sy: fh,
          sz: 0.01,
          col: undefined,
        }));
        const im = new THREE.InstancedMesh(box, glassMat, panes.length),
          d = new THREE.Object3D();
        panes.forEach((it, i) => {
          const p = P(it.x, it.y, it.z);
          d.position.set(p[0], p[1], p[2]);
          d.scale.set(it.sx!, it.sy!, it.sz!);
          d.updateMatrix();
          im.setMatrixAt(i, d.matrix);
        });
        im.frustumCulled = false;
        t.add(im);
      } else {
        const gg = this.geo(new THREE.ShapeGeometry(outlineShape(S)));
        gg.translate(-W / 2, -H / 2, 0);
        const gl = new THREE.Mesh(gg, glassMat);
        const gp = P(W / 2, H / 2, zg);
        gl.position.set(gp[0], gp[1], gp[2]);
        t.add(gl);
      }
      const it: Item[] = [];
      for (let x = 0; x <= W + 1e-6; x += 1.5)
        if (zoned)
          for (let f = 0; f < nf; f++) it.push({ x, y: (f + 0.5) * fh, z: zgF[f], sx: 0.05, sy: fh, sz: 0.07 });
        else it.push({ x, y: H / 2, z: zg, sx: 0.05, sy: H, sz: 0.07 });
      const cavAtLine = (f: number) => Math.max(cavF[Math.min(f, nf - 1)], cavF[Math.max(f - 1, 0)]);
      for (let f = 0; f <= nf; f++) it.push({ x: W / 2, y: f * fh, z: z0 + cavAtLine(f), sx: W, sy: 0.06, sz: 0.07 });
      if (v !== 'multi')
        for (let f = 0; f <= nf; f++) {
          const c = cavAtLine(f);
          it.push({ x: W / 2, y: f * fh, z: z0 + c / 2, sx: W, sy: 0.04, sz: c });
        }
      else
        it.push(
          { x: W / 2, y: 0, z: z0 + cavF[0] / 2, sx: W, sy: 0.04, sz: cavF[0] },
          { x: W / 2, y: H, z: z0 + cavF[nf - 1] / 2, sx: W, sy: 0.04, sz: cavF[nf - 1] },
        );
      if (v === 'shaft')
        for (let x = 4.5; x < W; x += 4.5)
          if (zoned)
            for (let f = 0; f < nf; f++)
              it.push({ x, y: (f + 0.5) * fh, z: z0 + cavF[f] / 2, sx: 0.04, sy: fh, sz: cavF[f] });
          else it.push({ x, y: H / 2, z: z0 + cav / 2, sx: 0.04, sy: H, sz: cav });
      // #009 fire-stop plates across the cavity
      fireStopLines(S).forEach((f) => {
        const c = cavAtLine(f);
        it.push({ x: W / 2, y: f * fh, z: z0 + c / 2, sx: W, sy: 0.12, sz: c });
      });
      inst(box, M_({ color: 0x44506a, roughness: 0.5, metalness: 0.4 }), it, true);
      const dm: Item[] = [];
      for (let f = 0; f < nf; f++)
        dm.push(
          {
            x: W / 2,
            y: f * fh + 0.1,
            z: zgF[f] + 0.02,
            sx: W * 0.96,
            sy: 0.14 * Math.max(0.1, S.dsfBot / 100),
            sz: 0.03,
          },
          {
            x: W / 2,
            y: (f + 1) * fh - 0.1,
            z: zgF[f] + 0.02,
            sx: W * 0.96,
            sy: 0.14 * Math.max(0.1, S.dsfTop / 100),
            sz: 0.03,
          },
        );
      inst(box, M_({ color: 0x2e9d7a }), dm);
      const bs: Item[] = [],
        ns = Math.round(8 * bl);
      for (let f = 0; f < nf; f++)
        for (let n = 1; n <= ns; n++)
          bs.push({
            x: W / 2,
            y: (f + 0.15 + (0.7 * n) / (ns + 1)) * fh,
            z: z0 + cavF[f] * 0.5,
            rx: slatTilt(S),
            sx: W * 0.97,
            sy: 0.012,
            sz: 0.1,
          });
      inst(box, M_({ color: 0x9aa3b2, roughness: 0.6 }), bs);
    } else if (Ty === 'bipv') {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      const c = cv.getContext('2d')!;
      c.fillStyle = '#fff';
      c.fillRect(0, 0, 128, 128);
      c.strokeStyle = '#8a97b8';
      c.lineWidth = 2;
      for (let i = 0; i <= 128; i += 32) {
        c.beginPath();
        c.moveTo(i, 0);
        c.lineTo(i, 128);
        c.stroke();
      }
      for (let i = 0; i <= 128; i += 21.3) {
        c.beginPath();
        c.moveTo(0, i);
        c.lineTo(128, i);
        c.stroke();
      }
      const tex = new THREE.CanvasTexture(cv),
        tech = S.bvTech,
        col = { mono: 0x1b2a4a, thin: 0x3a5a8c, color: 0x8a4f6a }[tech],
        T_ = S.bvTilt * R,
        it: Item[] = [];
      const sel = pvSel(S, B),
        share = bvRowShare(S),
        custom = !!bvModuleRgb(S, 0);
      B.cells.forEach((q) => {
        if (q.out || !sel.has(q.i + ',' + q.j)) return;
        // #009 sawtooth row gap and module look
        const h = q.ch * 0.9 * share,
          mc = bvModuleRgb(S, q.j);
        it.push({
          x: q.x,
          y: q.y + (q.ch * 0.9 - h) / 2,
          z: z0 + 0.02 + (h / 2) * Math.sin(T_),
          rx: -T_,
          sx: q.cw * 0.94,
          sy: h,
          sz: 0.03,
          col: mc ? `rgb(${mc.join(',')})` : undefined,
        });
      });
      inst(
        box,
        M_({
          color: custom ? 0xffffff : col,
          map: tex,
          roughness: 0.25,
          metalness: 0.55,
          transparent: tech === 'thin',
          opacity: tech === 'thin' ? bvThinOpacity(S) : 1,
        }),
        it,
        true,
      );
    } else if (Ty === 'origami') {
      const p = origP(S),
        L = lattice(S, S.orGrid, p),
        eo = eoNow(ctx),
        dp = S.orDepth / 100,
        rb = { tri: p / sq(3), hex: p / sq(3), dia: p * 0.7071 }[S.orGrid] * 0.98,
        // v5: folds per zone (massing curvature); one group of petals per fold count
        // #009 also capped by the zone maximum, and PV facets as their own group (key < 0)
        foldsAt = (y: number) => origamiFolds(S, y),
        byFolds = new Map<number, typeof L>(),
        [shx, shy] = origamiShift(S);
      L.forEach((c) => {
        const k = foldsAt(c.c[1]) * (origamiPv(S, c.c[0], c.c[1]) ? -1 : 1);
        byFolds.set(k, [...(byFolds.get(k) ?? []), c]);
      });
      const pvPetal = M_({
        color: 0x1d2b4a,
        roughness: 0.3,
        metalness: 0.5,
        flatShading: true,
        side: THREE.DoubleSide,
      });
      const petal = M_({
        color: 0xe9eef5,
        roughness: 0.45,
        metalness: 0.35,
        flatShading: true,
        side: THREE.DoubleSide,
      });
      byFolds.forEach((cells, key) => {
        const folds = Math.abs(key),
          g = this.geo(new THREE.CylinderGeometry(rb * Math.max(0.06, eo * 0.85), rb, dp, folds, 1, true));
        g.rotateX(Math.PI / 2);
        inst(
          g,
          key < 0 ? pvPetal : petal,
          cells.map((c) => {
            const q = nearCell(B, c.c[0], c.c[1]),
              // v5: the zone's own depth (massing response)
              zk = S.vx ? paramAtS(S, 'orDepth', c.c[1]) / Math.max(S.orDepth, 1e-6) : 1,
              k = (q ? 0.65 + 0.7 * (1 - q.o) : 1) * zk;
            // #009 blocking bias: petals lean so the opening turns away from the blocked side
            return {
              x: c.c[0],
              y: c.c[1],
              z: z0 + (dp * k) / 2,
              sz: k,
              rx: shy * 0.9,
              ry: -shx * 0.9,
              rz: S.orGrid === 'dia' ? Math.PI / 4 : 0,
            };
          }),
          true,
        );
      });
    } else if (Ty === 'green') {
      const pl = fxPolys(ctx, 'green'),
        sys = S.grSys,
        it: Item[] = [],
        pc = { mod: 0x5f4a38, trel: 0x6b7280, hyd: 0x8a8272 }[sys];
      pl.forEach((o) => {
        if (o.k === 'cable')
          it.push({
            x: o.p[0][0],
            y: (o.p[0][1] + o.p[1][1]) / 2,
            z: z0 + 0.15,
            sx: 0.012,
            sy: Math.abs(o.p[1][1] - o.p[0][1]),
            sz: 0.012,
          });
        else {
          const w = o.p[1][0] - o.p[0][0],
            h = o.p[2][1] - o.p[0][1];
          it.push({
            x: o.p[0][0] + w / 2,
            y: o.p[0][1] + h / 2,
            z: z0 + (sys === 'mod' ? 0.09 : 0.03),
            sx: w * 0.97,
            sy: h * 0.97,
            sz: sys === 'mod' ? 0.18 : 0.05,
          });
        }
      });
      inst(box, M_({ color: pc, roughness: 0.9 }), it);
      const n = Math.min(2200, Math.round(((W * H * S.grLAI * greenCanMax(S)) / 100) * 7)),
        gr = [0x2f7d3a, 0x3f9a46, 0x58b05a, 0x245f2c, 0x7cc06a],
        keep = greenLeafKeep(S),
        lv: Item[] = [];
      for (let i = 0; i < n; i++) {
        // #009 canopy cover per zone and the deciduous share (same leaves as the 2D elevation)
        if (!keep(hash(S.seed, i, 5, 43) * H, hash(S.seed, i, 13, 97))) continue;
        lv.push({
          x: hash(S.seed, i, 3, 41) * W,
          y: hash(S.seed, i, 5, 43) * H,
          z: z0 + 0.12 + hash(S.seed, i, 9, 47) * (0.05 + 0.03 * S.grLAI),
          rx: hash(S.seed, i, 1, 48) * 2 - 1,
          rz: hash(S.seed, i, 7, 45) * 3.14,
          sx: 0.2,
          sy: 0.14,
          sz: 0.008,
          col: greenLeafDry(S, i) ?? gr[i % 5],
        });
      }
      inst(box, this.mat({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide }, { trans: 0.9 }), lv, true);
    } else if (Ty === 'eggcrate') {
      const th = S.egThk / 1000,
        ch = S.egCh * R,
        it: Item[] = [];
      B.cells.forEach((q) => {
        if (q.out) return;
        const d = egDep(S, B, q.x, q.y);
        it.push(
          { x: q.x, y: q.y - q.ch / 2, z: z0 + d / 2, rx: ch, sx: q.cw, sy: th, sz: d },
          { x: q.x - q.cw / 2, y: q.y, z: z0 + d / 2, sx: th, sy: q.ch, sz: d },
        );
      });
      inst(
        box,
        M_({
          color: MATERIALS[S.mat][4],
          roughness: MATERIAL_INFO[S.mat].look.rough,
          metalness: MATERIAL_INFO[S.mat].look.metal * 0.6,
        }),
        it,
        true,
      );
    } else if (Ty === 'etfe') {
      const L = etLc(S),
        nx = Math.max(1, Math.round(W / L)),
        ny = Math.max(1, Math.round(H / L)),
        w = W / nx,
        h = H / ny,
        bg = (100 * 0.15 * L * sq(S.etPa / 300)) / 100,
        fr = S.etFrit / 100;
      const g = this.geo(new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2));
      g.rotateX(Math.PI / 2);
      // frit texture: deterministic dots (the legacy used Math.random here, which is display-only)
      const fritTex = (f: number) => {
        const cv = document.createElement('canvas');
        cv.width = cv.height = 256;
        const c = cv.getContext('2d')!;
        c.fillStyle = '#fff';
        for (let i = 0; i < Math.round(400 * f); i++) {
          c.beginPath();
          c.arc(hash(S.seed, i, 1, 61) * 256, hash(S.seed, i, 2, 62) * 256, 3 + hash(S.seed, i, 3, 63) * 3, 0, 7);
          c.fill();
        }
        const t = new THREE.CanvasTexture(cv);
        this.disposers.push(() => t.dispose());
        return t;
      };
      const tex = fritTex(fr);
      const pp = poly(S),
        cells: [number, number][] = [];
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          if (!(pp ? inPoly((i + 0.5) * w, (j + 0.5) * h, pp) : true)) continue;
          cells.push([(i + 0.5) * w, (j + 0.5) * h]);
        }
      for (let l = 0; l < S.etLay; l++) {
        const f = 1 - l * 0.16;
        inst(
          g,
          this.mat(
            {
              color: 0xcfe8ff,
              transparent: true,
              opacity: 0.2,
              roughness: 0.1,
              metalness: 0.1,
              side: THREE.DoubleSide,
              depthWrite: false,
            },
            { trans: 0.5 },
          ),
          cells.map((q) => ({
            x: q[0],
            y: q[1],
            z: z0 + 0.04 + l * 0.03,
            sx: (w / 2) * 0.96 * f,
            sy: (h / 2) * 0.96 * f,
            sz: bg * f,
          })),
        );
      }
      // #009 frit per zone and gradient: one frit texture per level (5 % steps); a single level without variation
      const byFrit = new Map<number, [number, number][]>();
      cells.forEach((q) => {
        const f = S.vx ? Math.round(etfeFrit(S, q[1]) * 20) / 20 : fr;
        byFrit.set(f, [...(byFrit.get(f) ?? []), q]);
      });
      byFrit.forEach((qs, f) =>
        inst(
          g,
          M_({
            color: 0xffffff,
            map: f === fr ? tex : fritTex(f),
            transparent: true,
            alphaTest: 0.5,
            roughness: 0.3,
            side: THREE.DoubleSide,
          }),
          qs.map((q) => ({
            x: q[0],
            y: q[1],
            z: z0 + 0.04,
            sx: (w / 2) * 0.962,
            sy: (h / 2) * 0.962,
            sz: bg * 1.004,
          })),
        ),
      );
      const fr_: Item[] = [];
      for (let i = 0; i <= nx; i++) fr_.push({ x: i * w, y: H / 2, z: z0 + 0.04, sx: 0.06, sy: H, sz: 0.08 });
      for (let j = 0; j <= ny; j++) fr_.push({ x: W / 2, y: j * h, z: z0 + 0.04, sx: W, sy: 0.06, sz: 0.08 });
      inst(box, M_({ color: 0x8a9096, metalness: 0.7, roughness: 0.35 }), fr_, true);
    }
  }

  /** v3: 360° massing, OSM context, sub-frame. Legacy `x3d`. */
  private extras(ctx: Ctx): void {
    const S = ctx.S,
      t = this.grp;
    const W = S.w,
      H = S.h,
      cz = -0.6 - W / 2;
    const P = (x: number, y: number, z: number) => warpPoint(S, x - W / 2, H / 2 - y, z);
    if (S.env360) {
      const base = t.children.slice().filter((c) => {
        const m = c as THREE.Mesh;
        const g = m.geometry as THREE.BufferGeometry & { parameters?: { depth?: number } };
        return (
          !(g && (g.type === 'PlaneGeometry' || (g.type === 'BoxGeometry' && g.parameters?.depth === 15))) &&
          c.type !== 'ArrowHelper'
        );
      });
      const core = new THREE.Mesh(
        this.geo(new THREE.BoxGeometry(W - 0.05, H, W - 0.05)),
        this.mat({ color: 0xbab4a6, roughness: 0.9 }),
      );
      core.position.set(0, 0, cz);
      t.add(core);
      [1, 2, 3].forEach((k) => {
        const th = (k * Math.PI) / 2,
          g = new THREE.Group();
        base.forEach((c) => g.add(c.clone()));
        g.rotation.y = th;
        g.position.set(-cz * Math.sin(th), 0, cz - cz * Math.cos(th));
        t.add(g);
      });
      t.position.set(0, 0, -cz);
      this.rad *= 1.55;
    }
    if (S.useOsm && ctx.osm.boxes.length)
      ctx.osm.boxes.forEach((b) => {
        const m = new THREE.Mesh(
          this.geo(new THREE.BoxGeometry(b[1] - b[0], b[3] - b[2], b[5] - b[4])),
          this.mat({ color: 0x9aa3b0, roughness: 0.9 }),
        );
        m.position.set((b[0] + b[1]) / 2, (b[2] + b[3]) / 2, (b[4] + b[5]) / 2);
        m.castShadow = m.receiveShadow = true;
        t.add(m);
      });
    if (S.showFr) {
      const box = this.geo(new THREE.BoxGeometry(1, 1, 1)),
        mat = this.mat({ color: 0xe8a93a, metalness: 0.6, roughness: 0.4 }),
        items = framePolys(S).map((o) =>
          o.k === 'mull'
            ? { x: o.p[0][0], y: H / 2, z: -0.5, sx: 0.07, sy: H, sz: 0.1 }
            : o.k === 'trans'
              ? { x: W / 2, y: o.p[0][1], z: -0.5, sx: W, sy: 0.06, sz: 0.1 }
              : {
                  x: (o.p[0][0] + o.p[1][0]) / 2,
                  y: (o.p[0][1] + o.p[2][1]) / 2,
                  z: -0.52,
                  sx: 0.12,
                  sy: 0.12,
                  sz: 0.12,
                },
        );
      const im = new THREE.InstancedMesh(box, mat, items.length),
        d = new THREE.Object3D();
      items.forEach((it, i) => {
        const p = P(it.x, it.y, it.z);
        d.position.set(p[0], p[1], p[2]);
        d.rotation.set(0, 0, 0);
        d.scale.set(it.sx, it.sy, it.sz);
        d.updateMatrix();
        im.setMatrixAt(i, d.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      im.frustumCulled = false;
      t.add(im);
    }
  }

  /** PNG of the current view (the drawing buffer is read right after rendering). */
  /** #011 rain mode of the studio: intensity (mm/h), wind from `wd` at `ws` m/s; null = no rain on the facade */
  private rainView: { i: number; wd: number; ws: number } | null = null;
  setRainView(o: { i: number; wd: number; ws: number } | null): void {
    const same = JSON.stringify(o) === JSON.stringify(this.rainView);
    this.rainView = o;
    if (!same && this.last) this.update(this.last.ctx, this.last.kd);
  }

  /** #011: paving round the building and low-poly trees in a ring beyond the analysis area. */
  private studioSite(ctx: Ctx): void {
    const S = ctx.S,
      L = this.studioL,
      y0 = -S.h / 2;
    const pv = new THREE.Mesh(
      this.geo(new THREE.PlaneGeometry(S.w + 16, S.fd + 16)),
      this.mat({ color: 0x9c9a92, roughness: 0.95 }, { finish: 'porous', repeat: 8 }),
    );
    pv.rotation.x = -Math.PI / 2;
    pv.position.set(0, y0 + 0.005, -0.6 - S.fd / 2);
    pv.receiveShadow = true;
    this.grp.add(pv);
    const n = 46,
      trunk: Item[] = [],
      crown: Item[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + hash(7, i, 1, 3) * 0.12;
      // #015: the Overview, Eye-level and Facade cameras look from the front (+z); no tree in their way
      if (Math.abs(Math.atan2(Math.cos(a), Math.sin(a))) < 1.25) continue;
      const r = L * (0.62 + 0.4 * hash(7, i, 2, 5)),
        h = 6 + 7 * hash(7, i, 3, 7),
        x = Math.cos(a) * r,
        z = Math.sin(a) * r - S.fd / 2;
      trunk.push({ x, y: y0 + h * 0.2, z, sx: 0.35, sy: h * 0.4, sz: 0.35 });
      crown.push({ x, y: y0 + h * 0.62, z, sx: h * 0.32, sy: h * 0.55, sz: h * 0.32 });
    }
    const box = this.geo(new THREE.BoxGeometry(1, 1, 1)),
      cone = this.geo(new THREE.ConeGeometry(1, 1, 7)),
      put = (g: THREE.BufferGeometry, m: THREE.Material, items: Item[]) => {
        const im = new THREE.InstancedMesh(g, m, items.length),
          d = new THREE.Object3D();
        items.forEach((it, k) => {
          d.position.set(it.x, it.y, it.z);
          d.scale.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
          d.updateMatrix();
          im.setMatrixAt(k, d.matrix);
        });
        im.castShadow = true;
        this.grp.add(im);
      };
    put(box, this.mat({ color: 0x6b4f3a, roughness: 0.9 }), trunk);
    put(cone, this.mat({ color: 0x3f6b3a, roughness: 0.85, flatShading: true }), crown);
  }

  /**
   * #011 rain on the facade: wetting (ISO 15927-3 driving rain spread with the Blocken & Carmeliet pattern), runoff
   * streaks from the runoff model, and puddles at the base where the water lands.
   */
  private rainOverlay(ctx: Ctx, o: { i: number; wd: number; ws: number }): void {
    const S = ctx.S,
      B = ctx.B;
    if (!B) return;
    const dr = drivingRain(o.ws, o.i, o.wd, S.az),
      // share of the free-field driving rain that reaches the wall, 0…1 for the colour
      amt = clamp(dr / Math.max(o.i * 0.9, 1), 0, 1),
      side = windSide(o.wd, S.az),
      W = 256,
      H = Math.max(32, Math.round((W * S.h) / Math.max(S.w, 1))),
      cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const g = cv.getContext('2d')!,
      img = g.createImageData(W, H),
      d = img.data;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const a = wetting((x + 0.5) / W, 1 - (y + 0.5) / H, side) * amt,
          p = (y * W + x) * 4;
        d[p] = 40;
        d[p + 1] = 120;
        d[p + 2] = 215;
        d[p + 3] = Math.round(a * 150);
      }
    g.putImageData(img, 0, 0);
    // runoff: water films running down below the wettest panels
    const kx = W / S.w,
      ky = H / S.h;
    g.lineCap = 'round';
    for (const c of B.cells) {
      if (c.out) continue;
      const v = runoffVal(ctx, c) * (0.35 + 0.65 * amt);
      if (v < 0.08) continue;
      g.strokeStyle = `rgba(225,240,255,${(0.2 + 0.6 * v).toFixed(3)})`;
      g.lineWidth = Math.max(1, c.cw * kx * 0.12);
      g.beginPath();
      g.moveTo(c.x * kx, (c.y - c.ch / 2) * ky);
      g.lineTo(c.x * kx, Math.min(H, (c.y + c.ch * (0.8 + 1.6 * v)) * ky));
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    this.disposers.push(() => tex.dispose());
    const film = new THREE.Mesh(
      this.geo(new THREE.PlaneGeometry(S.w, S.h)),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.disposers.push(() => (film.material as THREE.Material).dispose());
    film.position.set(0, 0, Math.max(S.depth / 100, 0.05) + 0.06);
    film.userData.noAO = true;
    this.grp.add(film);
    // puddles along the base, bigger under the columns that shed the most water
    const cols = new Map<number, number>();
    for (const c of B.cells)
      if (!c.out) cols.set(Math.round(c.x / 2), Math.max(cols.get(Math.round(c.x / 2)) ?? 0, runoffVal(ctx, c)));
    const pm = new THREE.MeshStandardMaterial({
        color: 0x5a7fa6,
        roughness: 0.05,
        metalness: 0.2,
        transparent: true,
        opacity: 0.55,
      }),
      disc = this.geo(new THREE.CircleGeometry(1, 20));
    this.disposers.push(() => pm.dispose());
    cols.forEach((v, k) => {
      const r = (0.4 + 1.6 * v) * (0.3 + 0.7 * amt);
      if (r < 0.2) return;
      const m = new THREE.Mesh(disc, pm);
      m.rotation.x = -Math.PI / 2;
      m.scale.set(r * 1.6, r, 1);
      m.position.set(k * 2 - S.w / 2, -S.h / 2 + 0.012, 0.6 + r * 0.8);
      m.userData.noAO = true;
      this.grp.add(m);
    });
  }

  /**
   * v4 wind & heat studio: dark scene, the whole CFD domain (side L, m) in reach of the camera, a compass on the ground
   * and the sun path of the design day overhead. null closes it.
   */
  setStudio(L: number | null, ctx: Ctx): void {
    const open = !!L && L > 0,
      first = open && !this.studioL;
    // nothing to do when it stays closed, or stays open on the same domain
    if ((!open && !this.studioL) || (open && L === this.studioL)) return;
    this.studioL = open ? L! : 0;
    this.maxRad = open ? Math.max(120, L! * 3) : 120;
    this.cam.far = open ? Math.max(500, L! * 10) : 500;
    this.cam.updateProjectionMatrix();
    this.clearDeco();
    if (this.last) this.update(this.last.ctx, this.last.kd);
    else if (open) this.decorate(ctx);
    if (first) this.preset('overview', ctx.S);
    else if (!open) this.preset('oblique', ctx.S);
    this.background(ctx);
    this.render();
  }

  private clearDeco(): void {
    this.deco.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mt = m.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mt) ? mt : mt ? [mt] : []).forEach((x) => {
        (x as THREE.SpriteMaterial).map?.dispose();
        x.dispose();
      });
    });
    while (this.deco.children.length) this.deco.remove(this.deco.children[0]);
  }

  /** Unit vector (viewport x, z) of a compass bearing: the facade (+z) faces S.az. */
  private bearing(S: Ctx['S'], deg: number): [number, number] {
    const a = (S.az - deg) * R;
    return [Math.sin(a), Math.cos(a)];
  }

  private decorate(ctx: Ctx): void {
    this.clearDeco();
    const S = ctx.S,
      L = this.studioL,
      rC = L * 0.5,
      ring: number[] = [];
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      ring.push(Math.sin(a) * rC, 0.05, Math.cos(a) * rC);
    }
    const line = (pts: number[], color: number, opacity = 1) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
      this.deco.add(l);
    };
    line(ring, 0x8a99a8, 0.8);
    (
      [
        ['N', 0],
        ['E', 90],
        ['S', 180],
        ['W', 270],
      ] as const
    ).forEach(([t, deg]) => {
      const [x, z] = this.bearing(S, deg),
        cv = document.createElement('canvas');
      cv.width = cv.height = 128;
      const g = cv.getContext('2d')!;
      g.fillStyle = t === 'N' ? '#ffd166' : '#ffffff';
      g.font = '700 96px Inter, system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(t, 64, 70);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false }));
      sp.scale.setScalar(L * 0.06);
      sp.position.set(x * rC * 1.1, L * 0.02, z * rC * 1.1);
      this.deco.add(sp);
    });
    // sun path of the design day (bright) and of both solstices (faint)
    const rS = L * 0.42,
      doy = S.doy ?? DESIGN_DAYS[S.mon][1],
      arc = (d: number) => {
        const pts: number[] = [];
        for (let h = 4; h <= 20; h += 0.25) {
          const p = sunPos(S.lat, d, h);
          if (p.al <= 0) continue;
          const [x, z] = this.bearing(S, p.az / R);
          pts.push(x * Math.cos(p.al) * rS, Math.sin(p.al) * rS, z * Math.cos(p.al) * rS);
        }
        return pts;
      };
    [172, 355].forEach((d) => {
      const pts = arc(d);
      if (pts.length > 5) line(pts, 0x9c7f3a, 0.55);
    });
    const day = arc(doy);
    if (day.length > 5) line(day, 0xf2c14e);
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(L * 0.014, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0xffd34d }),
    );
    ball.name = 'sun';
    this.deco.add(ball);
    this.placeSunBall(ctx);
  }

  /** Show (or remove, with null) the hours of direct sun on the ground, coloured with `lut` from 0 to the day length. */
  setSunHours(r: SunHours | null, lut: Uint8Array | null = null): void {
    if (this.sunPlane) {
      this.sc.remove(this.sunPlane);
      this.sunPlane.geometry.dispose();
      const m = this.sunPlane.material as THREE.MeshBasicMaterial;
      m.map?.dispose();
      m.dispose();
      this.sunPlane = null;
    }
    if (r && lut) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = r.n;
      const g = cv.getContext('2d')!,
        img = g.createImageData(r.n, r.n);
      for (let j = 0; j < r.n; j++)
        for (let i = 0; i < r.n; i++) {
          const v = r.hours[i + r.n * j],
            o = (i + r.n * j) * 4;
          if (v < 0) continue;
          const t = (Math.max(0, Math.min(1, v / Math.max(r.maxH, 1e-9))) * 255) | 0;
          img.data.set([lut[t * 3], lut[t * 3 + 1], lut[t * 3 + 2], 235], o);
        }
      g.putImageData(img, 0, 0);
      const tex = new THREE.CanvasTexture(cv);
      tex.magFilter = THREE.NearestFilter;
      const L = r.n * r.cell,
        m = new THREE.Mesh(
          new THREE.PlaneGeometry(L, L),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false }),
        );
      // plan (x, y) → viewport (x, z); texture row 0 is plan y0, i.e. the far (−z) edge after the rotation
      m.rotation.x = -Math.PI / 2;
      m.position.set(
        this.flow.position.x + r.x0 + L / 2,
        this.flow.position.y + 0.04,
        this.flow.position.z + r.y0 + L / 2,
      );
      this.sc.add(m);
      this.sunPlane = m;
    }
    this.render();
  }

  private placeSunBall(ctx: Ctx): void {
    const b = this.deco.getObjectByName('sun');
    if (!b) return;
    const p = ctx.SUN,
      rS = this.studioL * 0.42,
      [x, z] = this.bearing(ctx.S, p.az / R);
    b.visible = p.al > 0;
    b.position.set(x * Math.cos(p.al) * rS, Math.sin(p.al) * rS, z * Math.cos(p.al) * rS);
  }

  snapshot(): string | null {
    if (this.dead) return null;
    this.moving = false;
    this.render();
    return this.r.domElement.toDataURL('image/png');
  }

  resize(): void {
    if (this.dead) return;
    const W0 = this.el.clientWidth || 600,
      H0 = this.el.clientHeight || 420;
    this.r.setSize(W0, H0);
    this.pipe?.setSize(W0, H0, this.r.getPixelRatio());
    this.cam.aspect = W0 / H0;
    this.cam.updateProjectionMatrix();
    this.render();
  }

  dispose(): void {
    if (this.idle) clearTimeout(this.idle);
    this.clear();
    this.pipe?.dispose();
    this.pipe = null;
    this.envc?.dispose();
    this.envc = null;
    this.normals.forEach((t) => t.dispose());
    this.normals.clear();
    this.r.dispose();
    // Release the GL context now; browsers cap live contexts and drop the oldest otherwise.
    this.r.forceContextLoss();
    this.r.domElement.remove();
    this.last = null;
  }
}

let glProbe: boolean | null = null;
/** Probe once: each probe creates a WebGL context and browsers cap how many stay alive. */
export const webglAvailable = (): boolean => {
  if (glProbe !== null) return glProbe;
  try {
    const c = document.createElement('canvas'),
      g = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null;
    g?.getExtension('WEBGL_lose_context')?.loseContext();
    glProbe = !!g;
  } catch {
    glProbe = false;
  }
  return glProbe;
};
