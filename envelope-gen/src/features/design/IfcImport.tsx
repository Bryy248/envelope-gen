// v3 §6.6: "Import .ifc" with storey and elevation choice and a preview of the traced outline before it is applied.
import * as Comlink from 'comlink';
import { useEffect, useId, useRef, useState } from 'react';
import { Dialog, Select } from '../../components/ui';
import type { IfcOutline, IfcPlane, IfcStorey } from '../../core/import/ifcOutline';
import { applyOutline } from '../../state/actions';
import { useUi } from '../../state/stores';
import type { IfcWorker } from '../../workers/ifc.worker';

let remote: Comlink.Remote<IfcWorker> | null = null;
const ifcWorker = () =>
  (remote ??= Comlink.wrap<IfcWorker>(
    new Worker(new URL('../../workers/ifc.worker.ts', import.meta.url), { type: 'module' }),
  ));

type Phase =
  | { k: 'idle' }
  | { k: 'reading'; name: string }
  | { k: 'error'; msg: string }
  | { k: 'ready'; name: string; schema: string; storeys: IfcStorey[]; elements: number };

export function IfcImport() {
  const ref = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>({ k: 'idle' });
  const [plane, setPlane] = useState<IfcPlane>('auto');
  const [storeys, setStoreys] = useState<number[]>([]);
  const [out, setOut] = useState<IfcOutline | null>(null);
  const listId = useId();

  const open = async (f: File) => {
    setPhase({ k: 'reading', name: f.name });
    setOut(null);
    setStoreys([]);
    setPlane('auto');
    try {
      const r = await ifcWorker().open(new Uint8Array(await f.arrayBuffer()));
      if (!r.elements) throw new Error('no walls, curtain walls, plates or members with geometry were found');
      setPhase({ k: 'ready', name: f.name, ...r });
    } catch (e) {
      setPhase({ k: 'error', msg: e instanceof Error ? e.message : String(e) });
    }
  };
  useEffect(() => {
    if (phase.k !== 'ready') return;
    let live = true;
    void ifcWorker()
      .outline({ storeys, plane })
      .then((o) => live && setOut(o));
    return () => {
      live = false;
    };
  }, [phase, storeys, plane]);

  const close = () => setPhase({ k: 'idle' });
  const apply = () => {
    if (!out || out.pts.length < 3) return;
    if (applyOutline(out.pts)) {
      useUi
        .getState()
        .note(
          'obj',
          `Imported the ${out.plane} elevation of ${phase.k === 'ready' ? phase.name : 'the model'}: ${out.w.toFixed(1)} × ${out.h.toFixed(1)} m, ${out.pts.length} corners.`,
        );
      close();
    } else useUi.getState().toast('Outline too small to use.', 'warn');
  };

  return (
    <>
      <button type="button" className="btn small" onClick={() => ref.current?.click()}>
        Import .ifc
      </button>
      <input
        ref={ref}
        type="file"
        accept=".ifc"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void open(f);
        }}
      />
      <Dialog open={phase.k !== 'idle'} onClose={close} title="Import facade from IFC">
        {phase.k === 'reading' && <p role="status">Reading {phase.name}…</p>}
        {phase.k === 'error' && (
          <p className="callout" role="alert">
            Could not read this IFC file: {phase.msg}.
          </p>
        )}
        {phase.k === 'ready' && (
          <div className="ifc-import">
            <p className="note" style={{ marginTop: 0 }}>
              {phase.name} · {phase.schema} · {phase.elements} walls, curtain walls, plates and members. The outline
              follows the elements as seen on the chosen elevation; concave shapes are kept and window openings count as
              facade.
            </p>
            <div className="row" style={{ gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <Select<IfcPlane>
                label="Elevation"
                value={plane}
                options={[
                  ['auto', 'Auto (the wider side)'],
                  ['front', 'Front (along the model X axis)'],
                  ['side', 'Side (along the model Y axis)'],
                ]}
                onChange={setPlane}
              />
              {phase.storeys.length > 1 && (
                <fieldset className="ifc-storeys" aria-describedby={listId}>
                  <legend className="field-label">Storeys</legend>
                  {phase.storeys.map((s) => (
                    <label key={s.id} className="check">
                      <input
                        type="checkbox"
                        checked={storeys.includes(s.id)}
                        onChange={(e) =>
                          setStoreys((v) => (e.target.checked ? [...v, s.id] : v.filter((x) => x !== s.id)))
                        }
                      />
                      {s.name} ({s.elevation.toFixed(1)} m)
                    </label>
                  ))}
                  <span id={listId} className="note" style={{ margin: 0 }}>
                    None ticked = all storeys.
                  </span>
                </fieldset>
              )}
            </div>
            <OutlinePreview out={out} />
            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={close}>
                Cancel
              </button>
              <button type="button" className="btn primary" disabled={!out || out.pts.length < 3} onClick={apply}>
                Apply outline
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}

function OutlinePreview({ out }: { out: IfcOutline | null }) {
  if (!out) return <p role="status">Tracing the outline…</p>;
  if (out.pts.length < 3) return <p className="callout">Nothing to trace on this elevation and storey choice.</p>;
  const pad = Math.max(out.w, out.h) * 0.04,
    d = 'M' + out.pts.map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join('L') + 'Z';
  return (
    <figure className="ifc-preview">
      <svg
        viewBox={`${-pad} ${-pad} ${out.w + 2 * pad} ${out.h + 2 * pad}`}
        role="img"
        aria-label={`Traced outline, ${out.w.toFixed(1)} by ${out.h.toFixed(1)} metres with ${out.pts.length} corners`}
      >
        <path d={d} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="note">
        {out.plane === 'front' ? 'Front' : 'Side'} elevation · {out.w.toFixed(1)} × {out.h.toFixed(1)} m ·{' '}
        {out.pts.length} corners from {out.triangles.toLocaleString('en-US')} triangles. Sizes above 40 m are scaled to
        fit the editor.
      </figcaption>
    </figure>
  );
}
