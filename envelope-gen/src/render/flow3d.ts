// CFD flow layer in the 3D viewport: coloured plan slice, moving particle trails and streamlines (after AeroBIM
// `draw3D` / `updateStreams`), plus an optional vertical section. Lives in Viewport3D.flow (origin at ground level).
import * as THREE from 'three';
import type { CfdSlice, FlowVolume } from '../core/cfd/sim';
import { clamp } from '../lib/math';
import { dropSpeed, medianDrop } from '../core/climate/rain';
import { FIELD_INFO, lutFor, type FlowField } from './colormap';
import type { Viewport3D } from './viewport3d';

export interface FlowOptions {
  field: FlowField;
  cvd: boolean;
  particles: boolean;
  streams: boolean;
  /** v4: arrows on the analysis plane */
  arrows?: boolean;
  /** v4: 3D velocity field from the solver (3D volume mode), for particles in the volume */
  volume?: FlowVolume | null;
  /** v4: 3D streamlines from the solver (3D volume mode); they replace the plane streamlines */
  streams3d?: { pos: Float32Array; spd: Float32Array } | null;
  /** wind direction in the plan (unit), to seed streamlines upstream */
  wdx: number;
  wdy: number;
}

/** #011 rain over the studio: intensity, the free wind, and the building box that stops drops (plan coordinates). */
export interface RainOptions {
  /** mm/h */
  i: number;
  /** free-stream wind at 10 m, m/s, blowing along (wdx, wdy) in the plan */
  ws: number;
  wdx: number;
  wdy: number;
  /** building box: x0, x1, y0, y1 (plan) and height (m) */
  box: [number, number, number, number, number];
  /** area the rain covers around the building: half side (m) */
  half: number;
}

export interface FlowRange {
  lo: number;
  hi: number;
}

const TL = 9;

export class FlowLayer {
  private plan: CfdSlice | null = null;
  private tex: THREE.CanvasTexture;
  private texCv = document.createElement('canvas');
  private planMesh: THREE.Mesh;
  private secCv = document.createElement('canvas');
  private secTex: THREE.CanvasTexture;
  private secMesh: THREE.Mesh;
  private trails: THREE.LineSegments;
  private streams: THREE.LineSegments;
  private streams3d: THREE.LineSegments;
  private arrows: THREE.LineSegments;
  private last3d: FlowOptions['streams3d'] = null;
  /** v4: 3D velocity field (3D volume mode); particles move through it instead of along the plane */
  private vol: FlowVolume | null = null;
  private opt: FlowOptions | null = null;
  range: FlowRange = { lo: 0, hi: 1 };
  private rangeInit = false;
  private vref = 1;
  private P: {
    n: number;
    hist: Float32Array;
    age: Float32Array;
    life: Float32Array;
    head: number;
    pos: Float32Array;
    col: Float32Array;
  } | null = null;
  private raf = 0;
  private lastStreams = 0;
  /** #011 rain: drop positions (plan x, y, height) and white streaks */
  private rain: RainOptions | null = null;
  private drops: Float32Array | null = null;
  private rainLines: THREE.LineSegments;
  private readonly reduce =
    typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  constructor(private v: Viewport3D) {
    this.tex = new THREE.CanvasTexture(this.texCv);
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = false;
    // #015: opaque, so the colours match the legend whatever lies under the plane (solid cells are cut by alphaTest).
    // An opaque plane must write depth, or the ground drawn after it covers it; the offset pushes its depth back a
    // little so the streamlines and particles drawn at the same height stay on top of it.
    this.planMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: this.tex,
        alphaTest: 0.5,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 2,
        polygonOffsetUnits: 2,
      }),
    );
    this.planMesh.rotation.x = -Math.PI / 2;
    this.secTex = new THREE.CanvasTexture(this.secCv);
    this.secTex.minFilter = THREE.LinearFilter;
    this.secTex.generateMipmaps = false;
    this.secMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: this.secTex,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.trails = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.trails.frustumCulled = false;
    this.streams = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false }),
    );
    this.streams.frustumCulled = false;
    this.streams3d = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95 }),
    );
    this.streams3d.frustumCulled = false;
    this.arrows = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }),
    );
    this.arrows.frustumCulled = false;
    this.rainLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    v.flow.add(this.planMesh, this.secMesh, this.trails, this.streams, this.streams3d, this.arrows, this.rainLines);
    this.planMesh.visible = this.secMesh.visible = false;
  }

  /** New solver output (and display options). */
  setFrame(plan: CfdSlice, section: CfdSlice | null, opt: FlowOptions): void {
    const geomChanged = !this.plan || this.plan.w !== plan.w || this.plan.x0 !== plan.x0 || this.plan.dx !== plan.dx;
    const fieldChanged = this.opt?.field !== opt.field;
    this.plan = plan;
    this.opt = opt;
    const field3 = opt.volume ?? null;
    if (geomChanged || !!field3 !== !!this.vol) this.P = null;
    this.vol = field3;
    if (geomChanged || fieldChanged) this.rangeInit = false;
    this.updateRange(this.values(plan, opt.field), plan.solid);
    this.paint(this.texCv, plan, opt, false);
    this.tex.needsUpdate = true;
    const L = plan.w * plan.dx;
    this.planMesh.scale.set(L, L, 1);
    this.planMesh.position.set(plan.x0 + L / 2, plan.z + 0.02, plan.y0 + L / 2);
    this.planMesh.visible = true;
    if (section) {
      this.paint(this.secCv, section, opt, true);
      this.secTex.needsUpdate = true;
      const Ls = section.w * section.dx,
        Hs = section.h * section.dx;
      this.secMesh.scale.set(Ls, Hs, 1);
      if (section.axis === 'x') {
        this.secMesh.rotation.set(0, 0, 0);
        this.secMesh.position.set(section.x0 + Ls / 2, Hs / 2, section.offset);
      } else {
        this.secMesh.rotation.set(0, -Math.PI / 2, 0);
        this.secMesh.position.set(section.offset, Hs / 2, section.x0 + Ls / 2);
      }
      this.secMesh.visible = true;
    } else this.secMesh.visible = false;
    const vol = !!(opt.streams && opt.streams3d);
    this.streams.visible = opt.streams && !vol;
    this.streams3d.visible = vol;
    if (vol && (opt.streams3d !== this.last3d || fieldChanged)) this.build3d(opt.streams3d!);
    this.last3d = opt.streams3d ?? null;
    this.arrows.visible = !!opt.arrows;
    if (opt.arrows) this.buildArrows();
    this.trails.visible = opt.particles && !this.reduce;
    const now = performance.now();
    if (opt.streams && !vol && (geomChanged || now - this.lastStreams > 1000)) {
      this.lastStreams = now;
      this.buildStreams();
    }
    if (!this.raf) this.loop();
  }

  private values(s: CfdSlice, f: FlowField): Float32Array {
    return f === 'speed' ? s.speed : f === 'temp' ? s.temp : f === 'pres' ? s.pres : (s.utci ?? s.temp);
  }

  /** Auto range from quantiles, eased between frames (AeroBIM `updateRange`). */
  private updateRange(a: Float32Array, solid: Uint8Array): void {
    const n = a.length,
      st = Math.max(1, Math.floor(n / 6000)),
      vals: number[] = [];
    let spMax: number[] = [];
    for (let o = 0; o < n; o += st) if (!solid[o]) vals.push(a[o]);
    if (this.plan) for (let o = 0; o < n; o += st) if (!solid[o]) spMax.push(this.plan.speed[o]);
    if (!vals.length) return;
    vals.sort((x, y) => x - y);
    spMax = spMax.sort((x, y) => x - y);
    const q = (arr: number[], p: number) => arr[Math.min(arr.length - 1, Math.floor(p * arr.length))];
    const f = this.opt!.field;
    let lo: number, hi: number;
    if (f === 'speed') {
      lo = 0;
      hi = Math.max(q(vals, 0.995), 0.05);
    } else if (FIELD_INFO[f].sym) {
      const m = Math.max(Math.abs(q(vals, 0.02)), Math.abs(q(vals, 0.98)), 1e-4);
      lo = -m;
      hi = m;
    } else {
      lo = Math.floor(q(vals, 0.01) * 10) / 10;
      hi = Math.max(q(vals, 0.995), lo + 0.6);
    }
    const k = this.rangeInit ? 0.25 : 1;
    this.range = { lo: this.range.lo + (lo - this.range.lo) * k, hi: this.range.hi + (hi - this.range.hi) * k };
    if (spMax.length) this.vref += (Math.max(q(spMax, 0.98), 1e-4) - this.vref) * k;
    this.rangeInit = true;
  }

  private paint(cv: HTMLCanvasElement, s: CfdSlice, opt: FlowOptions, flip: boolean): void {
    const { w, h } = s,
      // #015: draw at up to 4× the solver grid (max 512 px) with bilinear values, so colours and contours stay smooth
      // close to the camera instead of showing the 128² cells
      k = Math.max(1, Math.min(4, Math.floor(512 / Math.max(w, h)))),
      W = w * k,
      H = h * k;
    if (cv.width !== W || cv.height !== H) {
      cv.width = W;
      cv.height = H;
    }
    const c = cv.getContext('2d')!,
      img = c.createImageData(W, H),
      d = img.data,
      lut = lutFor(opt.field, opt.cvd),
      vals = this.values(s, opt.field),
      { lo, hi } = this.range,
      sc = 255 / Math.max(hi - lo, 1e-9),
      fine = new Float32Array(W * H),
      open = new Uint8Array(W * H);
    // bilinear over the open neighbours (solid cells do not bleed their values into the air)
    for (let B = 0; B < H; B++) {
      const gy = Math.min(Math.max((B + 0.5) / k - 0.5, 0), h - 1),
        j = Math.min(Math.floor(gy), h - 2),
        fy = gy - j;
      for (let A = 0; A < W; A++) {
        const gx = Math.min(Math.max((A + 0.5) / k - 0.5, 0), w - 1),
          i = Math.min(Math.floor(gx), w - 2),
          fx = gx - i,
          o = Math.floor((B / H) * h) * w + Math.floor((A / W) * w),
          q = B * W + A;
        if (s.solid[o]) continue;
        open[q] = 1;
        let sum = 0,
          wt = 0;
        for (const [di, dj, f] of [
          [0, 0, (1 - fx) * (1 - fy)],
          [1, 0, fx * (1 - fy)],
          [0, 1, (1 - fx) * fy],
          [1, 1, fx * fy],
        ] as const) {
          const c0 = (j + dj) * w + i + di;
          if (!s.solid[c0] && f > 0) {
            sum += vals[c0] * f;
            wt += f;
          }
        }
        fine[q] = wt > 0 ? sum / wt : vals[o];
      }
    }
    for (let B = 0; B < H; B++) {
      let p = (flip ? H - 1 - B : B) * W * 4,
        q = B * W;
      for (let A = 0; A < W; A++, q++, p += 4) {
        if (!open[q]) {
          d[p + 3] = 0;
          continue;
        }
        let t = (fine[q] - lo) * sc;
        t = (t < 0 ? 0 : t > 255 ? 255 : t | 0) * 3;
        d[p] = lut[t];
        d[p + 1] = lut[t + 1];
        d[p + 2] = lut[t + 2];
        d[p + 3] = 255;
      }
    }
    // #011 contour lines: darken where the value crosses one of 8 equal steps (on the fine grid: thin and smooth)
    for (let B = 1; B < H; B++)
      for (let A = 1; A < W; A++) {
        const q = B * W + A;
        if (!open[q] || !open[q - 1] || !open[q - W]) continue;
        const l0 = Math.floor((fine[q] - lo) * sc * (8 / 255)),
          l1 = Math.floor((fine[q - 1] - lo) * sc * (8 / 255)),
          l2 = Math.floor((fine[q - W] - lo) * sc * (8 / 255));
        if (l0 !== l1 || l0 !== l2) {
          const p = ((flip ? H - 1 - B : B) * W + A) * 4;
          d[p] *= 0.72;
          d[p + 1] *= 0.72;
          d[p + 2] *= 0.72;
        }
      }
    c.putImageData(img, 0, 0);
  }

  /** Bilinear velocity in the plan slice at (x, y); null inside solids or outside. */
  private vel(x: number, y: number): [number, number] | null {
    const s = this.plan!;
    const gx = (x - s.x0) / s.dx - 0.5,
      gy = (y - s.y0) / s.dx - 0.5,
      i = Math.floor(gx),
      j = Math.floor(gy);
    if (i < 0 || j < 0 || i >= s.w - 1 || j >= s.h - 1) return null;
    if (s.solid[Math.round(gx) + s.w * Math.round(gy)]) return null;
    const fx = gx - i,
      fy = gy - j,
      c = i + s.w * j,
      L = (A: Float32Array) =>
        (A[c] * (1 - fx) + A[c + 1] * fx) * (1 - fy) + (A[c + s.w] * (1 - fx) + A[c + s.w + 1] * fx) * fy;
    return [L(s.u), L(s.v)];
  }

  private colour(sp: number, lut: Uint8Array): [number, number, number] {
    const [lo, hi] = this.opt!.field === 'speed' ? [this.range.lo, this.range.hi] : [0, this.vref];
    const t = ((clamp((sp - lo) / Math.max(hi - lo, 1e-9), 0, 1) * 255) | 0) * 3;
    return [lut[t] / 255, lut[t + 1] / 255, lut[t + 2] / 255];
  }

  private buildStreams(): void {
    const s = this.plan!,
      opt = this.opt!,
      L = s.w * s.dx,
      cx = s.x0 + L / 2,
      cy = s.y0 + L / 2,
      fx = opt.wdx,
      fy = opt.wdy,
      qx = -fy,
      qy = fx,
      n = 64,
      st = Math.max(s.dx * 0.8, L / 500),
      hl = L / 2 - s.dx * 1.5,
      z = s.z + 0.08,
      lut = lutFor('speed', opt.cvd),
      pos: number[] = [],
      col: number[] = [];
    for (let k = 0; k < n; k++) {
      const t = ((k + 0.5) / n - 0.5) * 1.38 * L;
      let x = cx - fx * L * 0.7 + qx * t,
        y = cy - fy * L * 0.7 + qy * t,
        g = 0;
      while ((Math.abs(x - cx) > hl || Math.abs(y - cy) > hl) && g++ < 2000) {
        x += fx * st;
        y += fy * st;
      }
      if (g >= 2000) continue;
      for (let i = 0; i < 900; i++) {
        const v = this.vel(x, y);
        if (!v) break;
        const sp = Math.hypot(v[0], v[1]);
        if (sp < this.vref * 0.01) break;
        const nx = x + (v[0] / sp) * st,
          ny = y + (v[1] / sp) * st,
          [r, gg, b] = opt.field === 'speed' ? this.colour(sp, lut) : [1, 1, 1];
        pos.push(x, z, y, nx, z, ny);
        col.push(r, gg, b, r, gg, b);
        x = nx;
        y = ny;
      }
    }
    this.streams.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.streams.geometry = g;
  }

  /** 3D streamlines: plan (x, y, height) → viewport (x, height, y), coloured by speed. */
  private build3d(s: { pos: Float32Array; spd: Float32Array }): void {
    const opt = this.opt!,
      lut = lutFor('speed', opt.cvd),
      pos = new Float32Array(s.pos.length),
      col = new Float32Array(s.pos.length);
    for (let i = 0, v = 0; i < s.pos.length; i += 3, v++) {
      pos[i] = s.pos[i];
      pos[i + 1] = s.pos[i + 2];
      pos[i + 2] = s.pos[i + 1];
      const [r, g, b] = opt.field === 'speed' ? this.colour(s.spd[v], lut) : [1, 1, 1];
      col[i] = r;
      col[i + 1] = g;
      col[i + 2] = b;
    }
    this.streams3d.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.streams3d.geometry = g;
  }

  /** Arrows on a regular grid of the analysis plane: length and colour follow the local wind speed. */
  private buildArrows(): void {
    const s = this.plan!,
      opt = this.opt!,
      L = s.w * s.dx,
      n = 26,
      step = L / n,
      z = s.z + 0.12,
      lut = lutFor('speed', opt.cvd),
      pos: number[] = [],
      col: number[] = [];
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++) {
        const x = s.x0 + (a + 0.5) * step,
          y = s.y0 + (b + 0.5) * step,
          v = this.vel(x, y);
        if (!v) continue;
        const sp = Math.hypot(v[0], v[1]);
        if (sp < this.vref * 0.02) continue;
        const len = step * 0.85 * clamp(sp / this.vref, 0.25, 1.3),
          ux = v[0] / sp,
          uy = v[1] / sp,
          x0 = x - (ux * len) / 2,
          y0 = y - (uy * len) / 2,
          x1 = x + (ux * len) / 2,
          y1 = y + (uy * len) / 2,
          hl = len * 0.35,
          // arrowhead: two short strokes back from the tip, ±28°
          c = Math.cos(0.49),
          sn = Math.sin(0.49),
          [r, g, bl] = opt.field === 'speed' ? this.colour(sp, lut) : [1, 1, 1];
        pos.push(x0, z, y0, x1, z, y1);
        pos.push(x1, z, y1, x1 - (ux * c - uy * sn) * hl, z, y1 - (uy * c + ux * sn) * hl);
        pos.push(x1, z, y1, x1 - (ux * c + uy * sn) * hl, z, y1 - (uy * c - ux * sn) * hl);
        for (let k = 0; k < 6; k++) col.push(r, g, bl);
      }
    this.arrows.geometry.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.arrows.geometry = g;
  }

  /** Trilinear velocity (m/s) in the 3D volume at plan (x, y) and height z; null outside or in a solid cell. */
  private vel3(x: number, y: number, z: number): [number, number, number] | null {
    const V = this.vol!,
      fx = (x - V.x0) / V.dx - 0.5,
      fy = (y - V.y0) / V.dx - 0.5,
      fz = z / V.dx + 0.5,
      i = Math.floor(fx),
      j = Math.floor(fy),
      k = Math.floor(fz);
    if (i < 1 || j < 1 || k < 1 || i >= V.nx - 2 || j >= V.ny - 2 || k >= V.nz - 2) return null;
    const NL = V.nx * V.ny,
      ax = fx - i,
      ay = fy - j,
      az = fz - k;
    let u = 0,
      v = 0,
      w = 0;
    for (let c = 0; c < 8; c++) {
      const di = c & 1,
        dj = (c >> 1) & 1,
        dk = c >> 2,
        q = i + di + V.nx * (j + dj) + NL * (k + dk);
      if (V.solid[q]) return null;
      const wt = (di ? ax : 1 - ax) * (dj ? ay : 1 - ay) * (dk ? az : 1 - az);
      u += V.q[q * 3] * wt;
      v += V.q[q * 3 + 1] * wt;
      w += V.q[q * 3 + 2] * wt;
    }
    return [u * V.scale, v * V.scale, w * V.scale];
  }

  /** New particle: on the analysis plane, or anywhere in the volume up to about 1.35 × the building (AeroBIM spawn3). */
  private spawn(i: number): void {
    const s = this.plan!,
      P = this.P!,
      V = this.vol,
      L = s.w * s.dx;
    let x = 0,
      y = 0,
      z = s.z + 0.12,
      t = 0;
    const top = V ? Math.min((V.nz - 2) * V.dx * 0.8, Math.max(V.hmax * 1.35, s.z * 2.5)) : 0;
    do {
      x = s.x0 + L * (0.01 + Math.random() * 0.98);
      y = s.y0 + L * (0.01 + Math.random() * 0.98);
      if (V) z = V.dx * 0.6 + Math.random() * Math.max(top - V.dx * 0.6, V.dx);
    } while (!(V ? this.vel3(x, y, z) : this.vel(x, y)) && ++t < 12);
    for (let j = 0; j < TL; j++) {
      const o = (i * TL + j) * 3;
      P.hist[o] = x;
      P.hist[o + 1] = y;
      P.hist[o + 2] = z;
    }
    P.age[i] = 0;
    P.life[i] = 70 + Math.random() * 150;
  }

  private stepParticles(): void {
    const s = this.plan!,
      opt = this.opt!,
      V = this.vol;
    // more particles when they fill a volume instead of one plane
    const n = V ? 2600 : 1500;
    if (!this.P || this.P.n !== n) {
      this.P = {
        n,
        hist: new Float32Array(n * TL * 3),
        age: new Float32Array(n),
        life: new Float32Array(n),
        head: 0,
        pos: new Float32Array(n * (TL - 1) * 6),
        col: new Float32Array(n * (TL - 1) * 6),
      };
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(this.P.pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(this.P.col, 3));
      this.trails.geometry.dispose();
      this.trails.geometry = g;
      for (let i = 0; i < n; i++) {
        this.spawn(i);
        this.P.age[i] = Math.random() * this.P.life[i];
      }
    }
    const P = this.P,
      L = s.w * s.dx,
      k = L / 250 / Math.max(this.vref, 1e-3),
      lut = lutFor('speed', opt.cvd),
      h0 = P.head,
      h1 = (h0 + 1) % TL;
    let q = 0;
    for (let i = 0; i < n; i++) {
      const b = i * TL * 3,
        o = b + h0 * 3,
        x = P.hist[o],
        y = P.hist[o + 1],
        z = P.hist[o + 2];
      P.age[i]++;
      const v3 = V ? this.vel3(x, y, z) : null,
        v2 = V ? null : this.vel(x, y);
      let sp = 0;
      if ((!v3 && !v2) || P.age[i] > P.life[i]) this.spawn(i);
      else if (v3) {
        P.hist[b + h1 * 3] = x + v3[0] * k;
        P.hist[b + h1 * 3 + 1] = y + v3[1] * k;
        P.hist[b + h1 * 3 + 2] = Math.max(V!.dx * 0.55, z + v3[2] * k);
        sp = Math.hypot(v3[0], v3[1], v3[2]);
      } else {
        P.hist[b + h1 * 3] = x + v2![0] * k;
        P.hist[b + h1 * 3 + 1] = y + v2![1] * k;
        P.hist[b + h1 * 3 + 2] = z;
        sp = Math.hypot(v2![0], v2![1]);
      }
      const [r, g, bl] = opt.field === 'speed' ? this.colour(sp, lut) : [0.9, 0.95, 1];
      for (let j = 0; j < TL - 1; j++) {
        const a = b + ((h1 + 1 + j) % TL) * 3,
          c = b + ((h1 + 2 + j) % TL) * 3,
          f0 = j / (TL - 1),
          f1 = (j + 1) / (TL - 1);
        // plan (x, y, height) → viewport (x, height, y)
        P.pos[q] = P.hist[a];
        P.pos[q + 1] = P.hist[a + 2];
        P.pos[q + 2] = P.hist[a + 1];
        P.pos[q + 3] = P.hist[c];
        P.pos[q + 4] = P.hist[c + 2];
        P.pos[q + 5] = P.hist[c + 1];
        P.col[q] = r * f0;
        P.col[q + 1] = g * f0;
        P.col[q + 2] = bl * f0;
        P.col[q + 3] = r * f1;
        P.col[q + 4] = g * f1;
        P.col[q + 5] = bl * f1;
        q += 6;
      }
    }
    P.head = h1;
    const g = this.trails.geometry as THREE.BufferGeometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }

  private loop = (): void => {
    this.raf = 0;
    if (!this.plan || !this.opt) return;
    const parts = this.opt.particles && !this.reduce,
      rain = !!this.rain && !this.reduce;
    if (parts) this.stepParticles();
    if (rain) this.stepRain(1 / 60);
    this.v.render();
    if (parts || rain) this.raf = requestAnimationFrame(this.loop);
  };

  /**
   * #011: wind (m/s, plan u, v and vertical w) at a point: the 3D solver volume when there is one, else the plan slice
   * scaled to the height with the 0.22 power law, else the free stream. Null inside a solid.
   */
  windAt(x: number, y: number, z: number): [number, number, number] | null {
    if (this.vol) return this.vel3(x, y, z);
    const r = this.rain,
      pl = this.plan;
    if (pl) {
      const q = this.vel(x, y);
      if (!q) return null;
      const f = Math.pow(Math.max(z, 0.5) / Math.max(pl.z, 0.5), 0.22);
      return [q[0] * f, q[1] * f, 0];
    }
    const f = r ? r.ws * Math.pow(Math.max(z, 0.5) / 10, 0.22) : 0;
    return [(r?.wdx ?? 0) * f, (r?.wdy ?? 0) * f, 0];
  }

  /** #011: start, change or stop the rain (null). Reduced motion draws one still frame of streaks. */
  setRain(o: RainOptions | null): void {
    this.rain = o;
    this.rainLines.visible = !!o;
    if (!o) {
      this.drops = null;
      this.v.render();
      return;
    }
    // more drops in heavier rain, capped for speed
    const n = Math.round(clamp(900 * Math.sqrt(o.i), 600, 5200));
    if (!this.drops || this.drops.length !== n * 3) {
      this.drops = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) this.spawnDrop(k, true);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
      this.rainLines.geometry.dispose();
      this.rainLines.geometry = g;
    }
    this.stepRain(0);
    if (this.reduce) this.v.render();
    else if (!this.raf) this.raf = requestAnimationFrame(this.loop);
  }

  private spawnDrop(k: number, anywhere: boolean): void {
    const r = this.rain!,
      d = this.drops!,
      top = Math.max(r.box[4] * 1.6, 25),
      // seed upwind so the slanted rain still covers the whole area
      ux = -r.wdx * r.ws * (top / 6.5),
      uy = -r.wdy * r.ws * (top / 6.5);
    d[k * 3] = (Math.random() * 2 - 1) * r.half + ux * (anywhere ? 0.5 : 1);
    d[k * 3 + 1] = (Math.random() * 2 - 1) * r.half + uy * (anywhere ? 0.5 : 1);
    d[k * 3 + 2] = anywhere ? Math.random() * top : top * (0.9 + Math.random() * 0.1);
  }

  /** Move every drop by dt seconds and write its streak (the path of the last ~0.12 s). */
  private stepRain(dt: number): void {
    const r = this.rain!,
      d = this.drops!,
      pos = (this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array,
      vt = dropSpeed(medianDrop(r.i)),
      [bx0, bx1, by0, by1, bh] = r.box,
      n = d.length / 3,
      streak = 0.12;
    for (let k = 0; k < n; k++) {
      let x = d[k * 3],
        y = d[k * 3 + 1],
        z = d[k * 3 + 2];
      const w = this.windAt(x, y, z) ?? [0, 0, 0],
        vx = w[0],
        vy = w[1],
        vz = w[2] - vt;
      x += vx * dt;
      y += vy * dt;
      z += vz * dt;
      // the drop hits the ground or the building: a new one starts at the top
      if (
        z <= 0 ||
        (x > bx0 && x < bx1 && y > by0 && y < by1 && z < bh) ||
        Math.abs(x) > r.half * 2.2 ||
        Math.abs(y) > r.half * 2.2
      ) {
        this.spawnDrop(k, false);
        x = d[k * 3];
        y = d[k * 3 + 1];
        z = d[k * 3 + 2];
      }
      d[k * 3] = x;
      d[k * 3 + 1] = y;
      d[k * 3 + 2] = z;
      // plan (x, y, height) → viewport (x, height, y)
      const o = k * 6;
      pos[o] = x;
      pos[o + 1] = z;
      pos[o + 2] = y;
      pos[o + 3] = x - vx * streak;
      pos[o + 4] = z - vz * streak;
      pos[o + 5] = y - vy * streak;
    }
    (this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  hide(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.plan = null;
    this.planMesh.visible = this.secMesh.visible = this.trails.visible = this.streams.visible = false;
    this.streams3d.visible = this.arrows.visible = false;
    this.rain = null;
    this.drops = null;
    this.rainLines.visible = false;
    this.last3d = null;
    this.vol = null;
    this.P = null;
    this.v.render();
  }

  dispose(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const o of [
      this.planMesh,
      this.secMesh,
      this.trails,
      this.streams,
      this.streams3d,
      this.arrows,
      this.rainLines,
    ]) {
      this.v.flow.remove(o);
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
    this.tex.dispose();
    this.secTex.dispose();
  }
}
