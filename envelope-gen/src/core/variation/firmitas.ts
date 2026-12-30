// v5 firmitas: safety factor (capacity / demand) per facade type at a zone's design wind pressure. Hand-calculation
// estimates with textbook capacities (spec v5 assumption A5), meant to flag risky combinations early, not to replace
// the structural engineer's check.
import { clamp } from '../../lib/math';
import type { FacadeType, MaterialKey } from '../data/tables';
import type { DesignParams } from '../types';
import type { VxParams } from './params';
import type { Zone } from './zones';

/**
 * Characteristic strength, MPa (yield for metals and plastics, modulus of rupture for brittle panels), divided by the
 * target safety factor (default 1.65, the ASD factor for yielding in the Aluminum Design Manual 2020).
 * Sources (spec v5, decisions): 6063-T6 Fty 25 ksi (Aluminum Association / ASTM B241), A36 Fy 250 MPa, timber C24
 * fm,k 24 MPa (EN 338), GFRC 10 MPa (low end of 10–16 MPa; aged design ≈ 6 MPa), terracotta and HDPE estimates.
 */
export const STRENGTH_MPA: Record<MaterialKey, number> = {
  alu: 172,
  steel: 250,
  terra: 8,
  hdpe: 20,
  wood: 24,
  gfrc: 10,
  bronze: 172,
  // #010 market materials (estimates, MATERIAL_INFO)
  acp: 100,
  fcb: 8,
  hpl: 60,
  wpc: 20,
  stone: 10,
  ceramic: 35,
};
/** ETFE foil: second yield ≈ 20 MPa; creep tests run at 8–12 MPa (UCL 2024), so 20 / 1.65 ≈ 12 MPa in service. */
export const ETFE_MPA = 20;
/** Rated cycles before an actuator or hinge needs replacing (assumption, labelled estimate). */
export const RATED_CYCLES = { actuator: 250000, crease: 200000 } as const;

export interface Firm {
  /** capacity / demand, capped at 9.9 */
  sf: number;
  /** what governs, for the tooltip and table */
  what: string;
}

const cap = (v: number) => clamp(Number.isFinite(v) ? v : 9.9, 0, 9.9);
const g = 9.81;

/** Perforated plate between supports: Roark simply supported plate, reduced by ligament efficiency. */
export function plateSf(S: DesignParams, open: number, pKpa: number, span: number): Firm {
  const t = Math.max(0.5, S.thick) / 1000,
    a = clamp(span, 0.2, 1.5),
    eta = clamp(1 - Math.sqrt((4 * clamp(open, 0, 0.9)) / Math.PI), 0.05, 1),
    sig = (0.287 * pKpa * 1000 * a * a) / (t * t) / eta / 1e6;
  return { sf: cap(STRENGTH_MPA[S.mat] / Math.max(sig, 1e-6)), what: `plate bending ${sig.toFixed(0)} MPa` };
}

/** Kinetic blade (hollow aerofoil) bending under wind plus actuator fatigue over the analysis period. */
export function bladeSf(S: DesignParams, z: Zone, cyclesPerYear: number): Firm {
  const L = S.w / Math.max(1, S.kc),
    c = (S.h / Math.max(1, S.kr)) * (S.kdepth / 100),
    h = 0.12 * c,
    t = Math.max(0.5, S.thick) / 1000,
    M = (z.p * 1000 * c * L * L) / 8,
    sig = M / Math.max(t * c * h, 1e-9) / 1e6,
    load = STRENGTH_MPA[S.mat] / Math.max(sig, 1e-6),
    fat = cyclesPerYear > 0 ? RATED_CYCLES.actuator / (cyclesPerYear * S.life) : 9.9;
  return fat < load
    ? { sf: cap(fat), what: `actuator fatigue ${Math.round(cyclesPerYear)} moves/yr` }
    : { sf: cap(load), what: `blade bending ${sig.toFixed(1)} MPa` };
}

export interface TypeFirmInput {
  S: DesignParams;
  vx: VxParams;
  z: Zone;
  /** dead load of the typology, kg/m² */
  kg: number;
}

/** Governing safety factor of a v2 typology at one zone. */
export function typologySf(type: FacadeType, I: TypeFirmInput): Firm {
  const { S, vx, z, kg } = I,
    p = z.p * 1000,
    fh = S.h / Math.max(1, Math.round(S.h / 3.2));
  switch (type) {
    case 'dsf': {
      // outer skin hung on brackets cantilevered across the cavity (1.5 m bracket spacing, one per floor)
      const cav = S.dsfW / 100,
        trib = 1.5 * fh,
        Mdead = kg * g * trib * cav,
        bend = 2500 / Math.max(Mdead, 1),
        anchor = 8000 / Math.max(p * trib, 1);
      return bend < anchor
        ? { sf: cap(bend), what: `bracket moment ${(Mdead / 1000).toFixed(2)} kN·m` }
        : { sf: cap(anchor), what: `anchor pull-out ${((p * trib) / 1000).toFixed(1)} kN` };
    }
    case 'bipv': {
      // uplift on each module rises with tilt; four clamps of 1.2 kN
      const A = S.panel ? S.panel.w * S.panel.h : Math.max(0.6, S.mod * S.mod * 2),
        F = p * A * (1 + (0.5 * S.bvTilt) / 60);
      return { sf: cap(4800 / Math.max(F, 1)), what: `module uplift ${(F / 1000).toFixed(1)} kN` };
    }
    case 'origami': {
      const moving = S.orAdapt || vx.orDof > 0 || vx.orSched > 0,
        cyc = moving ? 730 * (1 + 2 * (vx.orDof / 100)) : 0,
        fat = cyc ? RATED_CYCLES.crease / (cyc * S.life) : 9.9,
        pitch = clamp(S.mod * 1.6, 0.6, 1.4),
        plate = plateSf(S, 0, z.p, pitch / 2).sf;
      return fat < plate
        ? { sf: cap(fat), what: `crease fatigue ${Math.round(cyc)} folds/yr` }
        : { sf: cap(plate), what: 'facet bending' };
    }
    case 'green': {
      // saturated substrate (+20 %) and wind drag on the foliage, two anchors of 1 kN per m²
      const dead = kg * 1.2 * g,
        wind = p * 0.4,
        F = Math.hypot(dead, wind);
      return { sf: cap(2000 / Math.max(F, 1)), what: `anchor load ${(F / 1000).toFixed(2)} kN/m²` };
    }
    case 'eggcrate': {
      // fin as a cantilever plate under cross-wind (Cf 1.2)
      const d = S.egDepth / 100,
        t = Math.max(1, S.egThk) / 1000,
        sig = (3.6 * p * d * d) / (t * t) / 1e6;
      return { sf: cap(STRENGTH_MPA[S.mat] / Math.max(sig, 1e-6)), what: `fin root bending ${sig.toFixed(0)} MPa` };
    }
    case 'etfe': {
      // film hoop stress from bulge radius; inflation must exceed a share of the suction plus the reserve
      const L = vx.etSpan > 0 ? vx.etSpan : clamp(S.mod * 2.5, 1, 2.5),
        f = Math.max(0.05, 0.15 * L * Math.sqrt(S.etPa / 300)),
        Rb = (L * L) / 4 / (2 * f) + f / 2,
        sig = ((S.etPa + p) * Rb) / (2 * 250e-6) / 1e6,
        film = ETFE_MPA / Math.max(sig, 1e-6),
        press = S.etPa / Math.max(0.4 * p + vx.etBlow, 1);
      return film < press
        ? { sf: cap(film), what: `film stress ${sig.toFixed(1)} MPa` }
        : { sf: cap(press), what: `inflation ${S.etPa} Pa vs ${Math.round(0.4 * p + vx.etBlow)} Pa needed` };
    }
    default:
      return { sf: 9.9, what: '' };
  }
}
