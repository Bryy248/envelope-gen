// Shared, deterministic fixtures used by both the HTML recorder (record.mjs) and the TS golden tests.
// Plain JS so the recorder can import it without a TS loader.

/** mulberry32: the seeded PRNG that replaces Math.random in the legacy HTML during recording. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const PRESET_NAMES = ['West shield', 'Clean grid', 'Organic', 'Louvers', 'Kinetic louvers'];
export const TYPES = ['perf', 'kin', 'dsf', 'bipv', 'origami', 'green', 'eggcrate', 'etfe'];
/** Indices into the 28-city table: Jakarta, Surabaya, Dubai. */
export const CITIES = [0, 1, 11];
export const ORIENTS = [0, 90, 180, 270];

/** Every physics scenario: preset × typology × city × orientation, plus the deck case study. */
export function physicsScenarios() {
  const out = [];
  PRESET_NAMES.forEach((_, p) =>
    TYPES.forEach((t) =>
      CITIES.forEach((c) =>
        ORIENTS.forEach((az) => out.push({ id: `p${p}-${t}-c${c}-az${az}`, preset: p, type: t, city: c, az })),
      ),
    ),
  );
  // Deck case study: west facade in Jakarta, WWR 55 %.
  out.push({ id: 'case-jakarta-west', preset: null, type: 'perf', city: 0, az: 270, extra: { wwr: 55 } });
  // Edge cases.
  out.push({ id: 'edge-wwr10', preset: null, type: 'perf', city: 0, az: 270, extra: { wwr: 10 } });
  out.push({ id: 'edge-wwr90', preset: null, type: 'perf', city: 0, az: 270, extra: { wwr: 90 } });
  out.push({
    id: 'edge-massing',
    preset: null,
    type: 'perf',
    city: 0,
    az: 225,
    extra: { bow: 40, taper: 20, twist: 15, shear: 10, setback: 20, chamfer: 20, wave: 30, waveFreq: 3 },
  });
  out.push({
    id: 'edge-addons-ctx',
    preset: null,
    type: 'perf',
    city: 1,
    az: 270,
    extra: { fin: 1.5, finD: 40, oh: 60, pl: 30, c1h: 30, c1d: 15, c2h: 20, c2d: 30, mat2: 'terra', msplit: 40 },
  });
  out.push({
    id: 'edge-polygon',
    preset: null,
    type: 'perf',
    city: 0,
    az: 180,
    extra: {
      polyN: [
        [0.1, 0],
        [0.9, 0],
        [1, 1],
        [0, 1],
      ],
    },
  });
  out.push({
    id: 'edge-env360-glz',
    preset: null,
    type: 'perf',
    city: 0,
    az: 270,
    extra: { env360: true, glz: 'dle' },
  });
  out.push({
    id: 'edge-env360-bipv',
    preset: null,
    type: 'bipv',
    city: 11,
    az: 90,
    extra: { env360: true, glz: 'cus', gU: 1.2, gSHGC: 0.3 },
  });
  out.push({ id: 'edge-sni', preset: null, type: 'perf', city: 0, az: 315, extra: { sfsrc: 'sni' } });
  out.push({
    id: 'edge-kin-global',
    preset: 4,
    type: 'kin',
    city: 0,
    az: 270,
    extra: { kmode: 'global', kadapt: false, kaper: 30 },
  });
  out.push({ id: 'edge-kin-rect', preset: 4, type: 'kin', city: 11, az: 180, extra: { kshape: 'rect', kskew: 10 } });
  out.push({
    id: 'edge-overrides',
    preset: 0,
    type: 'perf',
    city: 0,
    az: 270,
    extra: { ov: { '3,2': { rot: 30, sc: 150, dx: 0.1 }, '5,4': { fold: 40 } }, sel: '3,2' },
  });
  out.push({ id: 'edge-goal-hr', preset: 2, type: 'green', city: 0, az: 270, extra: { goal: 'bal', hr: 9, mon: 1 } });
  return out;
}

/** A synthetic but well-formed EPW file (8,760 rows) for a hot-humid site. */
export function syntheticEPW() {
  const lines = [
    'LOCATION,Synthetic Tropic,JK,IDN,TEST,000000,-6.12,106.65,7.0,8.0',
    'DESIGN CONDITIONS,0',
    'TYPICAL/EXTREME PERIODS,0',
    'GROUND TEMPERATURES,0',
    'HOLIDAYS/DAYLIGHT SAVINGS,No,0,0,0',
    'COMMENTS 1,synthetic',
    'COMMENTS 2,synthetic',
    'DATA PERIODS,1,1,Data,Sunday, 1/ 1,12/31',
  ];
  const dim = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const rnd = mulberry32(42);
  let n = 0;
  for (let m = 1; m <= 12; m++)
    for (let d = 1; d <= dim[m - 1]; d++)
      for (let h = 1; h <= 24; h++) {
        n++;
        const day = Math.max(0, Math.sin(((h - 6) / 12) * Math.PI));
        const cloud = 0.55 + 0.45 * rnd();
        const ghi = Math.round(950 * day * cloud);
        const dni = Math.round(720 * day * cloud * cloud);
        const dhi = Math.round(Math.max(0, ghi - dni * day * 0.9));
        const ta = (27 + 4 * Math.sin(((h - 9) / 24) * 2 * Math.PI) + rnd()).toFixed(1);
        const wd = Math.round((90 + 80 * rnd()) / 10) * 10;
        const ws = (2 + 3 * rnd()).toFixed(1);
        const ill = n % 97 === 0 ? 999999 : Math.round(dhi * 115);
        // An injected spike so the outlier detector has something to find.
        const ghiOut = n % 1499 === 0 ? 1600 : ghi;
        const row = [
          2005,
          m,
          d,
          h,
          60,
          'A7A7',
          ta,
          24,
          80,
          100800,
          0,
          0,
          400,
          ghiOut,
          dni,
          dhi,
          0,
          0,
          ill,
          0,
          wd,
          ws,
          5,
          5,
          9999,
          77777,
          9,
          999999999,
          40,
          0.2,
          0,
          88,
          0.2,
          0,
          1.0,
        ];
        lines.push(row.join(','));
      }
  return lines.join('\n');
}

/** A synthetic facade photo: a 96×64 RGB grid of dark round openings on a terracotta-ish panel. */
export function syntheticImage() {
  const w = 96,
    h = 64,
    rgb = new Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const cx = (x % 12) - 6,
        cy = (y % 12) - 6,
        hole = cx * cx + cy * cy < 12 + ((x / 12) | 0);
      const i = (y * w + x) * 4;
      rgb[i] = hole ? 30 : 182;
      rgb[i + 1] = hole ? 40 : 98;
      rgb[i + 2] = hole ? 60 : 62;
      rgb[i + 3] = 255;
    }
  return { w, h, rgb };
}

export const CAL_TEXT = '100, 112\n140, 151\n180, 196\n220, 231\n260, 270\n300, 322';
