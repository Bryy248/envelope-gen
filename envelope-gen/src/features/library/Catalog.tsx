// v3 §3: catalog of the best design per facade type and market panel size, for the current site and goal.
import { FileImage, FileText, LayoutGrid, Save, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Card, Check, Select, Status } from '../../components/ui';
import { catalogKey, PANEL_SIZES } from '../../core/catalog';
import { FACADE_TYPE_NAMES, FACADE_TYPES, type FacadeType } from '../../core/data/tables';
import { thumbUrl } from '../../render/thumb';
import { applyEntry, buildCatalogNow, loadCatalog, saveEntry, useCatalog } from '../../state/catalog';
import { siteName } from '../../state/site';
import { useDesign, useUi } from '../../state/stores';
import { exportCatalog } from '../report/export';

type Sort = 'ottv' | 'cost' | 'pay' | 'passes';
const SORTS: readonly (readonly [Sort, string])[] = [
  ['passes', 'Most targets met'],
  ['ottv', 'Lowest OTTV'],
  ['cost', 'Lowest cost'],
  ['pay', 'Shortest payback'],
];

export function Catalog() {
  const { entries, key } = useCatalog();
  const S = useDesign((s) => s.params);
  const busy = useUi((s) => !!s.job);
  const [type, setType] = useState<FacadeType | 'all'>('all');
  const [size, setSize] = useState<string>('all');
  const [onlyPass, setOnlyPass] = useState(false);
  const [sort, setSort] = useState<Sort>('passes');
  useEffect(() => void loadCatalog(), []);
  const current = catalogKey(S);
  const stale = !!entries.length && key !== current;
  const list = useMemo(
    () =>
      entries
        .filter(
          (e) =>
            (type === 'all' || e.type === type) &&
            (size === 'all' || e.size.label === size) &&
            (!onlyPass || e.passes === 4),
        )
        .sort((a, b) =>
          sort === 'passes'
            ? b.passes - a.passes || a.m.ottv - b.m.ottv
            : sort === 'pay'
              ? (Number.isFinite(a.m.pay) ? a.m.pay : 1e9) - (Number.isFinite(b.m.pay) ? b.m.pay : 1e9)
              : a.m[sort] - b.m[sort],
        ),
    [entries, type, size, onlyPass, sort],
  );
  return (
    <Card
      title="Catalog: best design per facade type and panel size"
      small
      action={<LayoutGrid size={18} strokeWidth={1.5} aria-hidden />}
    >
      <p className="note" style={{ marginTop: 0, marginBottom: 12 }}>
        For {siteName()} with the facade facing this design’s direction, each entry is the auto-design for the goal set
        in Quick setup, with the panel grid fixed to a market format: {PANEL_SIZES.map((p) => p.label).join(', ')}.
        Formats come from supplier catalogues; confirm before ordering.
      </p>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <button type="button" className="btn small primary" disabled={busy} onClick={() => void buildCatalogNow()}>
          <Wand2 size={16} strokeWidth={1.5} aria-hidden />{' '}
          {entries.length && !stale ? 'Rebuild catalog' : 'Build catalog'}
        </button>
        {entries.length > 0 && (
          <>
            <button type="button" className="btn small" disabled={busy} onClick={() => void exportCatalog('pdf', list)}>
              <FileText size={16} strokeWidth={1.5} aria-hidden /> Catalog (PDF)
            </button>
            <button type="button" className="btn small" disabled={busy} onClick={() => void exportCatalog('png', list)}>
              <FileImage size={16} strokeWidth={1.5} aria-hidden /> Catalog (PNG)
            </button>
          </>
        )}
      </div>
      {stale && (
        <p className="callout" role="status">
          The site, facade size or goal changed since this catalog was built. Rebuild it for the current design.
        </p>
      )}
      {entries.length > 0 && (
        <div className="row catalog-filters" role="group" aria-label="Catalog filters">
          <Select<FacadeType | 'all'>
            label="Facade type"
            value={type}
            options={[['all', 'All types'] as const, ...FACADE_TYPES.map((t) => [t, FACADE_TYPE_NAMES[t]] as const)]}
            onChange={setType}
          />
          <Select
            label="Panel size"
            value={size}
            options={[['all', 'All sizes'] as const, ...PANEL_SIZES.map((p) => [p.label, p.label] as const)]}
            onChange={setSize}
          />
          <Select label="Sort" value={sort} options={SORTS} onChange={setSort} />
          <Check label="Only designs meeting all 4 targets" checked={onlyPass} onChange={setOnlyPass} />
        </div>
      )}
      {entries.length > 0 && (
        <p className="note">
          {list.length} of {entries.length} designs shown.
        </p>
      )}
      <ul className="catalog-grid">
        {list.map((e) => (
          <li key={e.type + e.size.label} className="catalog-card">
            <img src={thumbUrl(e.S)} alt="" />
            <div className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
              <b>{FACADE_TYPE_NAMES[e.type]}</b>
              <span className="chip">{e.size.label}</span>
            </div>
            <span className="note" style={{ margin: 0 }}>
              {e.panels.count} panels, fitted {(e.panels.cellW * 100).toFixed(0)} × {(e.panels.cellH * 100).toFixed(0)}{' '}
              cm
            </span>
            <dl className="catalog-m">
              <dt>OTTV</dt>
              <dd>
                <Status level={e.m.ottv <= 35 ? 'g' : e.m.ottv <= 45 ? 'o' : 'r'} text="" /> {e.m.ottv.toFixed(1)} W/m²
              </dd>
              <dt>sDA</dt>
              <dd>
                <Status level={e.m.sDA >= 55 ? 'g' : e.m.sDA >= 40 ? 'o' : 'r'} text="" /> {e.m.sDA.toFixed(0)} %
              </dd>
              <dt>ASE</dt>
              <dd>
                <Status level={e.m.ASE <= 10 ? 'g' : e.m.ASE <= 20 ? 'o' : 'r'} text="" /> {e.m.ASE.toFixed(0)} %
              </dd>
              <dt>Cost</dt>
              <dd>US$ {Math.round(e.m.cost).toLocaleString('en-US')}</dd>
              <dt>Payback</dt>
              <dd>{Number.isFinite(e.m.pay) && e.m.pay < 99 ? e.m.pay.toFixed(1) + ' yr' : '> 99 yr'}</dd>
            </dl>
            <span className="note" style={{ margin: 0 }}>
              {e.passes} of 4 targets met
            </span>
            <div className="row" style={{ gap: 6 }}>
              <button type="button" className="btn small primary" disabled={busy} onClick={() => applyEntry(e)}>
                Use this design
              </button>
              <button type="button" className="btn small" disabled={busy} onClick={() => void saveEntry(e)}>
                <Save size={14} strokeWidth={2} aria-hidden /> Save
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
