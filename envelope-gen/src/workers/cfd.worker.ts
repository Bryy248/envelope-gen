// Dedicated worker for the CFD preview: steps the solver continuously and streams field slices to the page.
// Plain postMessage (not Comlink) because it is a stream, not a request/response job.
import type { CfdInput } from '../core/cfd/domain';
import { CfdSim, type CfdSlice } from '../core/cfd/sim';

export interface CfdView {
  utci: boolean;
  section: { axis: 'x' | 'y'; offset: number } | null;
}
export type CfdRequest =
  | { type: 'start'; key: string; input: CfdInput; view: CfdView }
  | { type: 'view'; view: CfdView }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'stop' };
export type CfdMessage =
  | {
      type: 'frame';
      key: string;
      steps: number;
      sps: number;
      residual: number;
      steady: boolean;
      plan: CfdSlice;
      section: CfdSlice | null;
      /** v4: 3D streamlines (3D volume mode), about once a second; null = keep the previous ones */
      streams3d: { pos: Float32Array; spd: Float32Array } | null;
      /** v4: 3D velocity field for volume particles, sent with the streamlines; null = keep the previous one */
      volume: import('../core/cfd/sim').FlowVolume | null;
      kpi: import('../core/cfd/sim').CfdKpi | null;
      grid: { nx: number; ny: number; nz: number; dx: number; H: number; Hmax: number };
    }
  | { type: 'restarted'; key: string };

let sim: CfdSim | null = null,
  key = '',
  view: CfdView = { utci: false, section: null },
  running = false,
  timer: ReturnType<typeof setTimeout> | null = null,
  lastPost = 0,
  lastResid = 0,
  spsAcc = 0,
  spsT = 0,
  sps = 0,
  done = false,
  lastStreams3d = 0;

const buffers = (s: CfdSlice | null): ArrayBuffer[] =>
  s
    ? ([s.u, s.v, s.speed, s.temp, s.pres, s.utci, s.solid]
        .filter(Boolean)
        .map((a) => (a as Float32Array | Uint8Array).buffer) as ArrayBuffer[])
    : [];

function post(withKpi: boolean): void {
  if (!sim) return;
  const plan = sim.plan(view.utci),
    section = view.section ? sim.section(view.section.axis, view.section.offset) : null,
    G = sim.G,
    now = performance.now(),
    s3 = G.d3 && (withKpi || now - lastStreams3d > 1000) ? sim.streams3d() : null;
  const vol = s3 ? sim.volume() : null;
  if (s3) lastStreams3d = now;
  const msg: CfdMessage = {
    type: 'frame',
    key,
    steps: sim.steps,
    sps,
    residual: sim.residual,
    steady: sim.steady,
    plan,
    section,
    streams3d: s3,
    volume: vol,
    kpi: withKpi ? sim.kpi() : null,
    grid: { nx: G.nx, ny: G.ny, nz: G.nz, dx: G.dx, H: G.H, Hmax: G.Hmax },
  };
  (self as unknown as Worker).postMessage(msg, [
    ...buffers(plan),
    ...buffers(section),
    ...(s3 ? [s3.pos.buffer, s3.spd.buffer] : []),
    ...(vol ? [vol.q.buffer, vol.solid.buffer] : []),
  ]);
}

function tick(): void {
  timer = null;
  if (!sim || !running) return;
  const t0 = performance.now();
  let n = 0;
  while (performance.now() - t0 < 30) {
    if (!sim.run(10)) (self as unknown as Worker).postMessage({ type: 'restarted', key } satisfies CfdMessage);
    n += 10;
  }
  const now = performance.now();
  spsAcc += n;
  spsT += now - t0;
  if (now - lastResid > 1000) {
    sps = spsT > 0 ? (spsAcc * 1000) / spsT : 0;
    spsAcc = spsT = 0;
    sim.updateResidual();
    lastResid = now;
  }
  if (sim.steady && !done) {
    // settled: send the KPIs once and stop stepping; the page keeps animating the last field
    done = true;
    running = false;
    post(true);
    return;
  }
  if (now - lastPost > 200) {
    lastPost = now;
    post(false);
  }
  timer = setTimeout(tick, 0);
}

function schedule(): void {
  if (!timer && running) timer = setTimeout(tick, 0);
}

self.onmessage = (e: MessageEvent<CfdRequest>) => {
  const m = e.data;
  if (m.type === 'start') {
    sim = new CfdSim(m.input);
    key = m.key;
    view = m.view;
    running = true;
    done = false;
    lastPost = lastResid = lastStreams3d = 0;
    spsAcc = spsT = sps = 0;
    post(false);
    schedule();
  } else if (m.type === 'view') {
    view = m.view;
    post(done);
  } else if (m.type === 'pause') running = false;
  else if (m.type === 'resume') {
    if (!done) {
      running = true;
      schedule();
    }
  } else if (m.type === 'stop') {
    running = false;
    sim = null;
  }
};
