// #010: facade material as choice cards (a radio per card): swatch of the rendered texture, price range with its
// source, one reason to pick it, fire class and the caution worth knowing. Used in Quick setup (every start path).
import { useId, useMemo } from 'react';
import {
  ALL_MATERIAL_KEYS,
  FACADE_TYPE_NAMES,
  MATERIAL_INFO,
  materialPriceText,
  MATERIALS,
  NOT_TYPICAL,
  type MaterialKey,
} from '../../core/data/tables';
import { materialTile } from '../../render/textures';
import { setMaterial } from '../../state/actions';
import { useDesign } from '../../state/stores';

const priceText = materialPriceText;

export function MaterialPicker() {
  const mat = useDesign((s) => s.params.mat);
  const ftype = useDesign((s) => s.params.ftype);
  const name = useId();
  const swatch = useMemo(
    () =>
      Object.fromEntries(
        ALL_MATERIAL_KEYS.map((m) => [m, materialTile(MATERIAL_INFO[m].look.tex, MATERIALS[m][4]).toDataURL()]),
      ) as Record<MaterialKey, string>,
    [],
  );
  const odd = NOT_TYPICAL[ftype] ?? [];
  const cur = MATERIAL_INFO[mat];
  return (
    <fieldset className="mat-picker">
      <legend className="group-label">Facade material</legend>
      <div className="mat-grid">
        {ALL_MATERIAL_KEYS.map((m) => (
          <label key={m} className="mat-card" title={MATERIAL_INFO[m].src}>
            <input type="radio" name={name} value={m} checked={mat === m} onChange={() => setMaterial(m)} />
            <img src={swatch[m]} alt="" width={40} height={40} />
            <b>{MATERIALS[m][0]}</b>
            <small>{priceText(m)}</small>
            <small>
              Fire {MATERIAL_INFO[m].fire} · {MATERIAL_INFO[m].life} yr
              {odd.includes(m) ? ` · Not typical for ${FACADE_TYPE_NAMES[ftype].toLowerCase()}` : ''}
            </small>
          </label>
        ))}
      </div>
      <p className="note" style={{ margin: 0 }}>
        {MATERIALS[mat][0]}: {cur.why[0].toLowerCase() + cur.why.slice(1)}.{cur.warn ? ` ${cur.warn}.` : ''} Price:{' '}
        {priceText(mat)} ({cur.src}), material only.
      </p>
    </fieldset>
  );
}
