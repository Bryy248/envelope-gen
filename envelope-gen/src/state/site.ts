// Project site: city, coordinates and facade direction, set on the landing page before any start path.
// Every calculation reads lat/lon/az from the design, so confirming the site updates the whole studio.
import { ALL_CITIES } from '../core/data/cities';
import { create } from 'zustand';
import { nearest } from '../core/climate/irradiance';
import { lsJson, lsSet } from '../lib/storage';
import { useDesign } from './stores';

export interface Site {
  /** what the user typed or picked (may be a city outside the built-in list) */
  name: string;
  lat: number;
  lon: number;
  /** facade azimuth, degrees clockwise from north (0, 45, … 315) */
  az: number;
}

const KEY = 'envgen_site';
const valid = (s: Partial<Site> | null): s is Site =>
  !!s &&
  typeof s.name === 'string' &&
  Math.abs(s.lat ?? 99) <= 70 &&
  Math.abs(s.lon ?? 999) <= 180 &&
  [0, 45, 90, 135, 180, 225, 270, 315].includes(s.az ?? -1);

const stored = lsJson<Site | null>(KEY, null);
export const useSite = create<{ site: Site | null }>(() => ({ site: valid(stored) ? stored : null }));

function apply(s: Site): void {
  // a site change invalidates an uploaded weather file for another place
  const cur = useDesign.getState().params;
  useDesign
    .getState()
    .set({ lat: s.lat, lon: s.lon, az: s.az, ...(cur.lat !== s.lat || cur.lon !== s.lon ? { epw: null } : {}) });
}

export function confirmSite(s: Site): void {
  useSite.setState({ site: s });
  lsSet(KEY, JSON.stringify(s));
  apply(s);
  // v4: a project started from onboarding follows the wind of its design month (older designs keep year-round)
  if (!useDesign.getState().params.wsrc) useDesign.getState().set({ wsrc: 'month', wauto: true });
}

/** Name to show for the current design location: the confirmed site, else the nearest built-in city. */
export function siteName(): string {
  const S = useDesign.getState().params,
    s = useSite.getState().site;
  if (s && Math.abs(s.lat - S.lat) < 1e-6 && Math.abs(s.lon - S.lon) < 1e-6) return s.name;
  return S.epw ? S.epw.name.split(',')[0] : ALL_CITIES[nearest(S).i][0];
}

// a returning user starts at their last confirmed site
if (useSite.getState().site) apply(useSite.getState().site!);
