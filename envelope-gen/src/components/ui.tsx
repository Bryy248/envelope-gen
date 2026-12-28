import { ChevronDown, Minus, Plus, X } from 'lucide-react';
import {
  Component,
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { DesignParams } from '../core/types';
import { beginEdit, commitEdit } from '../state/actions';
import { useDesign, useUi } from '../state/stores';

type NumKey = { [K in keyof DesignParams]-?: DesignParams[K] extends number ? K : never }[keyof DesignParams];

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

export function Check({
  label,
  checked,
  onChange,
  title,
  disabled,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <label className={'check' + (disabled ? ' disabled' : '')} title={title}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

const decimals = (step: number) => (Number.isInteger(step) ? 0 : (String(step).split('.')[1]?.length ?? 2));

/**
 * Number field with − and + buttons (replaces the browser spinner). The label sits outside the buttons so it names
 * the input only. Typing commits each valid in-range value (or only on blur / Enter with `commit="blur"`); blur
 * clamps and rounds to the step. `value` null shows an empty field (with `placeholder`) when `allowEmpty` is set.
 */
export function Stepper({
  label,
  value,
  onChange,
  min = -Infinity,
  max = Infinity,
  step = 1,
  id,
  unit,
  placeholder,
  title,
  disabled,
  allowEmpty,
  commit = 'input',
  inline,
  hideLabel,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  id?: string;
  unit?: string;
  placeholder?: string;
  title?: string;
  disabled?: boolean;
  allowEmpty?: boolean;
  commit?: 'input' | 'blur';
  /** label to the left of the field instead of above it */
  inline?: boolean;
  /** an outside <label htmlFor> already names the field */
  hideLabel?: boolean;
}) {
  const auto = useId(),
    fid = id ?? auto,
    dec = decimals(step),
    [draft, setDraft] = useState<string | null>(null);
  const fit = (v: number) => +Math.min(max, Math.max(min, v)).toFixed(dec);
  const shown = draft ?? (value == null ? '' : String(+value.toFixed(dec)));
  const finish = (t: string) => {
    setDraft(null);
    if (t.trim() === '') return void (allowEmpty ? onChange(null) : undefined);
    const v = +t.replace(',', '.');
    if (Number.isFinite(v) && fit(v) !== value) onChange(fit(v));
  };
  const bump = (dir: 1 | -1) => {
    setDraft(null);
    const base = value ?? (Number.isFinite(min) ? min : 0);
    onChange(fit(base + dir * step));
  };
  const field = (
    <span className={'stepper' + (disabled ? ' disabled' : '')} title={title}>
      <button
        type="button"
        tabIndex={-1}
        aria-label={'Decrease ' + label}
        disabled={disabled || (value != null && value <= min)}
        onClick={() => bump(-1)}
      >
        <Minus size={16} strokeWidth={2} aria-hidden />
      </button>
      <input
        id={fid}
        // text + spinbutton role keeps a dot decimal in every locale (type="number" shows 0,12 in id-ID)
        type="text"
        role="spinbutton"
        inputMode={dec ? 'decimal' : 'numeric'}
        autoComplete="off"
        aria-valuenow={value ?? undefined}
        aria-valuemin={Number.isFinite(min) ? min : undefined}
        aria-valuemax={Number.isFinite(max) ? max : undefined}
        value={shown}
        placeholder={placeholder}
        disabled={disabled}
        style={{ ['--chars' as string]: Math.max(2, shown.length || placeholder?.length || 2) }}
        onChange={(e) => {
          const t = e.target.value.replace(',', '.'),
            v = +t;
          setDraft(t);
          if (commit === 'input' && t !== '' && Number.isFinite(v) && v >= min && v <= max) onChange(v);
        }}
        onBlur={(e) => finish(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            bump(e.key === 'ArrowUp' ? 1 : -1);
          }
        }}
      />
      {unit && <span className="stepper-unit">{unit}</span>}
      <button
        type="button"
        tabIndex={-1}
        aria-label={'Increase ' + label}
        disabled={disabled || (value != null && value >= max)}
        onClick={() => bump(1)}
      >
        <Plus size={16} strokeWidth={2} aria-hidden />
      </button>
    </span>
  );
  if (hideLabel) return field;
  return (
    <div className={'stepper-field' + (inline ? ' inline' : '')}>
      <label htmlFor={fid}>{label}</label>
      {field}
    </div>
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
        <button
          key={String(v)}
          type="button"
          className="tab"
          aria-pressed={v === value}
          disabled={disabled?.(v)}
          onClick={() => onChange(v)}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

/** Section navigation (page-level), marked with aria-current rather than the tabs pattern. */
export function NavPills<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <nav className="tabs" aria-label={label}>
      {items.map(([v, l]) => (
        <button
          key={v}
          type="button"
          className="tab"
          aria-current={v === value ? 'page' : undefined}
          onClick={() => onChange(v)}
        >
          {l}
        </button>
      ))}
    </nav>
  );
}

/** Inside one of the six main sections (manual layout) every Group renders as a compact sub-group without its icon. */
export const NestedGroups = createContext(false);
export const useNested = (): boolean => useContext(NestedGroups);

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
  const sub = useNested();
  return (
    <details className={sub ? 'group sub' : 'group'} open={open} id={id}>
      <summary>
        {!sub && icon}
        {title}
        <ChevronDown className="chev" size={16} strokeWidth={1.5} aria-hidden />
      </summary>
      <div className="group-body">{children}</div>
    </details>
  );
}

/** One of the six main sections of the manual layout: plain text header, sub-groups inside. */
export function Section({
  title,
  open,
  children,
  id,
}: {
  title: string;
  open?: boolean;
  children: ReactNode;
  id: string;
}) {
  return (
    <details className="group main" open={open} id={id}>
      <summary>{title}</summary>
      <div className="group-body">
        <NestedGroups.Provider value={true}>{children}</NestedGroups.Provider>
      </div>
    </details>
  );
}

/** Open a group and every section around it (help links, tests). */
export function revealGroup(id: string): HTMLDetailsElement | null {
  const el = document.getElementById(id);
  if (!(el instanceof HTMLDetailsElement)) return null;
  for (let d: Element | null = el; d; d = d.parentElement?.closest('details') ?? null)
    if (d instanceof HTMLDetailsElement) d.open = true;
  return el;
}

export function Card({
  title,
  action,
  children,
  className,
  small,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  small?: boolean;
}) {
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
export function DeltaChip({
  value,
  better,
  unit = '%',
  digits = 0,
}: {
  value: number;
  better: boolean;
  unit?: string;
  digits?: number;
}) {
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
  trend,
}: {
  label: string;
  value: string;
  unit?: string;
  caption?: ReactNode;
  chip?: ReactNode;
  onClick?: () => void;
  title?: string;
  /** shown between the value and the caption */
  trend?: ReactNode;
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
      {trend}
      {caption && <div className="kpi-cap">{caption}</div>}
    </>
  );
  return (
    <section className="card kpi" title={title} onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
      {body}
    </section>
  );
}

export function Dialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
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

/** Keeps a crashing panel (e.g. WebGL failure) from blanking the whole app. */
export class ErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.warn('Panel failed and was replaced by its fallback:', e);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

let focusgroupReady = false;
/** Native `focusgroup` (Chrome/Edge 150+) gives the tablist its arrow keys; elsewhere load the polyfill once. */
function ensureFocusgroup(): void {
  if (focusgroupReady || typeof HTMLElement === 'undefined') return;
  focusgroupReady = true;
  if (!Object.hasOwn(HTMLElement.prototype, 'focusGroup'))
    // observe: tablists mount later than this first call
    void import('@microsoft/focusgroup-polyfill/shadowless')
      .then((m) => m.polyfillBodyAndObserve())
      .catch(() => undefined);
}

/**
 * ARIA tabs for sub-views of a page (not for page navigation). Selection follows focus; inactive panels use
 * hidden="until-found" so find-in-page can still reach them, and `beforematch` selects the matching tab.
 */
export function Tabs<T extends string>({
  label,
  idBase,
  items,
  value,
  onChange,
  panels,
}: {
  label: string;
  idBase: string;
  items: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
  panels: Record<T, ReactNode>;
}) {
  const refs = useRef(new Map<T, HTMLDivElement>());
  const tabRefs = useRef(new Map<T, HTMLButtonElement>());
  useEffect(ensureFocusgroup, []);
  // React treats `hidden` as a boolean, so set "until-found" on the element itself
  useLayoutEffect(() => {
    refs.current.forEach((el, k) => {
      if (k === value) el.removeAttribute('hidden');
      else el.setAttribute('hidden', 'until-found');
    });
    tabRefs.current
      .get(value)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' } as ScrollIntoViewOptions);
  }, [value]);
  useEffect(() => {
    const off: (() => void)[] = [];
    refs.current.forEach((el, k) => {
      const f = () => onChange(k);
      el.addEventListener('beforematch', f);
      off.push(() => el.removeEventListener('beforematch', f));
    });
    return () => off.forEach((f) => f());
  }, [onChange]);
  return (
    <div className="subtabs">
      <div
        className="subtab-list"
        role="tablist"
        aria-label={label}
        {...({ focusgroup: 'tablist nomemory' } as object)}
      >
        {items.map(([k, l]) => (
          <button
            key={k}
            ref={(el) => {
              if (el) tabRefs.current.set(k, el);
              else tabRefs.current.delete(k);
            }}
            type="button"
            role="tab"
            id={`${idBase}-${k}`}
            aria-selected={k === value}
            {...(k === value ? { focusgroupstart: '' } : {})}
            onClick={() => onChange(k)}
            onFocus={() => k !== value && onChange(k)}
          >
            {l}
          </button>
        ))}
      </div>
      {items.map(([k]) => (
        <div
          key={k}
          ref={(el) => {
            if (el) refs.current.set(k, el);
            else refs.current.delete(k);
          }}
          role="tabpanel"
          aria-labelledby={`${idBase}-${k}`}
          className="subtab-panel"
        >
          {panels[k]}
        </div>
      ))}
    </div>
  );
}
