// The legacy `S.view` string encodes 2D/3D × overlay mode ('geo', 'heat', '3dw', '3_glare', …). Kept in the params
// because the JSON export includes it; these helpers translate it for the UI.
export type Dim = '2d' | '3d';
export type OverlayMode =
  | 'plain'
  | 'heat'
  | 'wind'
  | 'runoff'
  | 'daylight'
  | 'glare'
  | 'sky'
  | 'shadow'
  | 'surface'
  | 'pressure'
  | 'carbon'
  | 'worst';

export const EXTRA_MODES: readonly (readonly [OverlayMode, string])[] = [
  ['daylight', 'Daylight'],
  ['glare', 'Glare'],
  ['sky', 'Sky view'],
  ['shadow', 'Sun hours'],
  ['surface', 'Surface temp'],
  ['pressure', 'Wind load'],
  ['carbon', 'Carbon'],
  ['worst', 'Worst issue'],
];
export const ALL_MODES: readonly (readonly [OverlayMode, string])[] = [
  ['plain', 'Elevation'],
  ['heat', 'Heat'],
  ['wind', 'Wind'],
  ['runoff', 'Runoff'],
  ...EXTRA_MODES,
];

const VMAP: Record<Dim, Record<OverlayMode, string>> = {
  '2d': { plain: 'geo', heat: 'heat', wind: 'wind', runoff: 'runoff' } as Record<OverlayMode, string>,
  '3d': { plain: '3d', heat: '3dh', wind: '3dw', runoff: '3dr' } as Record<OverlayMode, string>,
};
EXTRA_MODES.forEach(([k]) => {
  VMAP['2d'][k] = k;
  VMAP['3d'][k] = '3_' + k;
});

export const viewDim = (view: string): Dim => (view[0] === '3' ? '3d' : '2d');

/** Overlay kind of a view string. Legacy `kindOf` / `viewMode`. */
export function viewMode(view: string): OverlayMode {
  if (view === 'geo' || view === '3d') return 'plain';
  if (view === 'heat' || view === '3dh') return 'heat';
  if (view === 'wind' || view === '3dw') return 'wind';
  if (view === 'runoff' || view === '3dr') return 'runoff';
  const x = view.replace('3_', '');
  return EXTRA_MODES.some((m) => m[0] === x) ? (x as OverlayMode) : 'plain';
}

export const makeView = (dim: Dim, mode: OverlayMode): string => VMAP[dim][mode];
