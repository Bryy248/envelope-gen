import { CircleHelp, Home, RotateCcw, Undo2 } from 'lucide-react';
import { NavPills, PillTabs } from '../../components/ui';
import { ThemeToggle } from './ThemeToggle';
import { go, resetParams, undoParams } from '../../state/actions';
import { useHistory, useResult, useUi, type Section } from '../../state/stores';

export const SECTIONS: readonly (readonly [Section, string])[] = [
  ['design', 'Design'],
  ['performance', 'Performance'],
  ['insights', 'Insights'],
  ['library', 'Library'],
  ['compare', 'Compare'],
  ['savings', 'Savings'],
  ['export', 'Export'],
];

export function Header() {
  const section = useUi((s) => s.section);
  const simple = useUi((s) => s.simple);
  const canUndo = useHistory((s) => s.undo.length > 0);
  const M = useResult((s) => s.M);
  const fast = useResult((s) => s.fast);
  return (
    <header className="header">
      <button
        type="button"
        className="btn icon ghost"
        title="Start page"
        aria-label="Start page"
        onClick={() => useUi.getState().set({ landing: true })}
      >
        <Home size={20} strokeWidth={1.5} />
      </button>
      <div className="logo">
        Envelope Gen
        {M && (
          <small className="num" aria-live="polite">
            {fast
              ? `Fast estimate: OTTV ${fast.ottv[0].toFixed(1)} ±${fast.ottv[1].toFixed(1)}`
              : `OTTV ${M.ottv.toFixed(1)} W/m² · −${M.red.toFixed(0)}%`}
          </small>
        )}
      </div>
      <NavPills label="Sections" items={SECTIONS} value={section} onChange={go} />
      <div className="header-actions">
        <button
          type="button"
          className="btn icon ghost"
          title="Undo the last parameter change"
          aria-label="Undo"
          disabled={!canUndo}
          onClick={undoParams}
        >
          <Undo2 size={20} strokeWidth={1.5} />
        </button>
        <button
          type="button"
          className="btn icon ghost"
          title="Reset all parameters to the starting design (saved variants are kept)"
          aria-label="Reset"
          onClick={resetParams}
        >
          <RotateCcw size={20} strokeWidth={1.5} />
        </button>
        <PillTabs
          small
          label="Interface mode"
          items={[
            ['s', 'Simple'],
            ['a', 'Advanced'],
          ]}
          value={simple ? 's' : 'a'}
          onChange={(v) => useUi.getState().setSimple(v === 's')}
        />
        <ThemeToggle />
        <button
          type="button"
          className="btn icon ghost"
          title="How do I…?"
          aria-label="Help"
          onClick={() => useUi.getState().set({ helpOpen: true })}
        >
          <CircleHelp size={20} strokeWidth={1.5} />
        </button>
      </div>
    </header>
  );
}
