import { Download, FolderOpen, Plus, Trash2, Upload } from 'lucide-react';
import { useRef } from 'react';
import { Card, Check } from '../../components/ui';
import {
  applyVariationPreset,
  exportLibrary,
  importLibrary,
  openVariant,
  removeVariant,
  saveVariant,
  toggleCompare,
} from '../../state/actions';
import { useLibrary } from '../../state/stores';
import { Catalog } from './Catalog';

export default function LibraryPage() {
  const vs = useLibrary((s) => s.variants);
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="page">
      <h1 className="page-title">Variant library</h1>
      <p className="page-sub">
        Variants are kept in this browser (IndexedDB), without images or weather files. Export the library as JSON to
        move it to another device.
      </p>
      <div style={{ marginBottom: 16 }}>
        <Catalog />
      </div>
      <h2 className="subhead">My variants</h2>
      <div className="row" style={{ marginBottom: 16 }}>
        <button type="button" className="btn primary" onClick={() => void saveVariant()}>
          <Plus size={18} strokeWidth={1.5} /> Save current design
        </button>
        <button type="button" className="btn" onClick={exportLibrary} disabled={!vs.length}>
          <Download size={18} strokeWidth={1.5} /> Export library (.json)
        </button>
        <button type="button" className="btn" onClick={() => ref.current?.click()}>
          <Upload size={18} strokeWidth={1.5} /> Import library
        </button>
        <input
          ref={ref}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => e.target.files?.[0] && void importLibrary(e.target.files[0])}
        />
      </div>
      {!vs.length ? (
        <p className="empty">No saved variants yet. Press Save current design. The library is kept in this browser.</p>
      ) : (
        <div className="cols-3">
          {vs.map((v, i) => (
            <Card key={v.n + v.name} small title={v.name}>
              <p className="note num" style={{ marginTop: 0 }}>
                OTTV {v.M.ottv.toFixed(1)} · −{v.M.red.toFixed(1)}% · {Math.round(v.M.net).toLocaleString('en-US')}{' '}
                kWh/yr net
              </p>
              <div className="row" style={{ marginTop: 12 }}>
                <Check label="Compare" checked={!!v.sel} onChange={(on) => void toggleCompare(i, on)} />
                <button type="button" className="btn small" onClick={() => openVariant(i)}>
                  <FolderOpen size={16} strokeWidth={1.5} /> Open
                </button>
                {v.P.vx && (
                  <button
                    type="button"
                    className="btn small"
                    title="Use this variant's facade type and variation settings on the current site"
                    onClick={() => applyVariationPreset(i)}
                  >
                    Use as preset
                  </button>
                )}
                <button
                  type="button"
                  className="btn small icon"
                  aria-label={'Delete ' + v.name}
                  title="Delete"
                  onClick={() => void removeVariant(i)}
                >
                  <Trash2 size={16} strokeWidth={1.5} />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
