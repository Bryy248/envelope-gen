import { ChevronDown, X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { DesignParams } from '../core/types';
import { beginEdit, commitEdit } from '../state/actions';
import { useDesign, useUi } from '../state/stores';

type NumKey = { [K in keyof DesignParams]: DesignParams[K] extends number ? K : never }[keyof DesignParams];

export interface SliderDef {
  k: NumKey;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
}

const fmtVal = (v: number, step: number) => (step < 1 ? +v.toFixed(String(step).split('.')[1]?.length ?? 2) : v);

/** Range slider bound to a design parameter (legacy `SL`). */
export function Slider({ def, onCommit }: { def: SliderDef; onCommit?: (v: number) => void }) {
  const v = useDesign((s) => s.params[def.k]) as number;
  const id = useId();
  const pct = ((v - def.min) / (def.max - def.min)) * 100;
  return (
    <div className="field">
      <div className="field-label">
        <label htmlFor={id}>{def.label}</label>
        <output className="val" htmlFor={id} aria-hidden>
          {fmtVal(v, def.step)}
          {def.unit}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={def.min}
        max={def.max}
        step={def.step}
        value={v}
        aria-valuetext={fmtVal(v, def.step) + def.unit}
        style={{ ['--pct' as string]: pct + '%' }}
        onPointerDown={beginEdit}
        onKeyDown={beginEdit}
        onChange={(e) => {
          const nv = +e.target.value;
          const patch: Partial<DesignParams> = { [def.k]: nv };
          if (def.k === 'wd' || def.k === 'ws') patch.wauto = false;
          useDesign.getState().set(patch, 'slider', def.k);
        }}
        onPointerUp={() => {
          commitEdit();
          onCommit?.(useDesign.getState().params[def.k] as number);
        }}
        onKeyUp={() => commitEdit()}
      />
    </div>
  );
}

export function Sliders({ defs }: { defs: SliderDef[] }) {
  return (
    <>
      {defs.map((d) => (
        <Slider key={d.k} def={d} />
      ))}
    </>
  );
}

/** Dropdown bound to a value. */
export function Select<T extends string | number>({
  label,
  value,
  options,
  onChange,
  hideLabel,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
  hideLabel?: boolean;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'field-label'}>
        {label}
      </label>
      <select
        id={id}
        className="select"
        value={String(value)}
        onChange={(e) => {
          const raw = e.target.value;
          const opt = options.find((o) => String(o[0]) === raw);
          if (opt) onChange(opt[0]);
        }}
      >
        {options.map(([v, l]) => (
          <option key={String(v)} value={String(v)}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Check({ label, checked, onChange, title }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; title?: string }) {
  return (
    <label className="check" title={title}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

/**
 * Pill toggle group: one pressed button out of a set (segmented control). Not the ARIA tabs pattern, because these
 * switch a view mode rather than reveal tab panels.
 */
export function PillTabs<T extends string | number>({
  items,
  value,
  onChange,
  label,
  small,
  disabled,
}: {
  items: readonly (readonly [T, string])[];
  value: T | null;
  onChange: (v: T) => void;
  label: string;
  small?: boolean;
  disabled?: (v: T) => boolean;
}) {
  return (
    <div className={'tabs' + (small ? ' small' : '')} role="group" aria-label={label}>
      {items.map(([v, l]) => (
        <button key={String(v)} type="button" className="tab" aria-pressed={v === value} disabled={disabled?.(v)} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** Section navigation (page-level), marked with aria-current rather than the tabs pattern. */
export function NavPills<T extends string>({ items, value, onChange, label }: { items: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <nav className="tabs" aria-label={label}>
      {items.map(([v, l]) => (
        <button key={v} type="button" className="tab" aria-current={v === value ? 'page' : undefined} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </nav>
  );
}

/** Accordion control group (legacy `details.acc`, emoji removed). */
export function Group({
  title,
  icon,
  open,
  children,
  id,
}: {
  title: string;
  icon?: ReactNode;
  open?: boolean;
  children: ReactNode;
  id?: string;
}) {
  return (
    <details className="group" open={open} id={id}>
      <summary>
        {icon}
        {title}
        <ChevronDown className="chev" size={16} strokeWidth={1.5} aria-hidden />
      </summary>
      <div className="group-body">{children}</div>
    </details>
  );
}

export function Card({ title, action, children, className, small }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; small?: boolean }) {
  return (
    <section className={'card ' + (className || '')}>
      {(title || action) && (
        <div className="card-head">
          {title ? <h2 className={'card-title' + (small ? ' sm' : '')}>{title}</h2> : <span />}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export type Level = 'g' | 'o' | 'r';
export const LEVEL_TEXT: Record<Level, string> = { g: 'Pass', o: 'Check', r: 'Fail' };
export function Status({ level, text }: { level: Level; text?: string }) {
  return <span className={'status ' + level}>{text ?? LEVEL_TEXT[level]}</span>;
}

/** Change chip: green = better than baseline, red = worse. Always signed. */
export function DeltaChip({ value, better, unit = '%', digits = 0 }: { value: number; better: boolean; unit?: string; digits?: number }) {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '±';
  return (
    <span className={'chip ' + (better ? 'good' : 'bad')}>
      {sign}
      {Math.abs(value).toFixed(digits)}
      {unit}
    </span>
  );
}

export function KpiCard({
  label,
  value,
  unit,
  caption,
  chip,
  onClick,
  title,
}: {
  label: string;
  value: string;
  unit?: string;
  caption?: ReactNode;
  chip?: ReactNode;
  onClick?: () => void;
  title?: string;
}) {
  const body = (
    <>
      <div className="kpi-top">
        <span className="kpi-label">{label}</span>
        {chip}
      </div>
      <div className="kpi-value">
        {value}
        {unit && <small>{unit}</small>}
      </div>
      {caption && <div className="kpi-cap">{caption}</div>}
    </>
  );
  return (
    <section className="card kpi" title={title} onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
      {body}
    </section>
  );
}

export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    // Light-dismiss fallback where <dialog closedby> is unsupported (Safari): press and release outside the box.
    if (!d || 'closedBy' in HTMLDialogElement.prototype) return;
    const outside = (e: PointerEvent) => {
      const r = d.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const down = (e: PointerEvent) => (pressedOutside = outside(e));
    const up = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) d.close();
    };
    d.addEventListener('pointerdown', down);
    d.addEventListener('pointerup', up);
    return () => {
      d.removeEventListener('pointerdown', down);
      d.removeEventListener('pointerup', up);
    };
  }, []);
  return (
    <dialog ref={ref} className="dlg" onClose={onClose} aria-labelledby={titleId} {...({ closedby: 'any' } as object)}>
      <div className="card">
        <div className="card-head">
          <h1 id={titleId} className="card-title">
            {title}
          </h1>
          <button type="button" className="btn icon ghost" onClick={onClose} aria-label="Close">
            <X size={20} strokeWidth={1.5} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Note({ k, children }: { k?: string; children?: ReactNode }) {
  const txt = useUi((s) => (k ? s.notes[k] : undefined));
  if (!txt && !children) return null;
  return (
    <p className="note" aria-live="polite">
      {txt || children}
    </p>
  );
}
