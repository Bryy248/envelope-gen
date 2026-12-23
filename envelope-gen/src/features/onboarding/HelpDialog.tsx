import { Dialog } from '../../components/ui';
import { go } from '../../state/actions';
import { useUi, type Section } from '../../state/stores';

/** "How do I…?" with 10 jump links. Legacy `HELP`. */
const HELP: [string, Section, string?][] = [
  ['Choose a facade type and goal', 'design', 'g-quick'],
  ['Change the city or climate file', 'design', 'g-loc'],
  ['Change facade size, orientation, outline', 'design', 'g-base'],
  ['Pick glass or evaluate the whole building', 'design', 'g-bld'],
  ['Read the results (traffic lights)', 'performance'],
  ['Let the app improve the design', 'performance', 'auto-design'],
  ['Explore trade-offs (Pareto)', 'performance', 'pareto'],
  ['Edit one panel: click it in the Elevation view', 'design', 'viewport'],
  ['Save and compare versions', 'compare'],
  ['Export files', 'export'],
];

export function HelpDialog() {
  const open = useUi((s) => s.helpOpen);
  const close = () => useUi.getState().set({ helpOpen: false });
  return (
    <Dialog open={open} onClose={close} title="How do I…?">
      <p className="note" style={{ marginTop: 0 }}>
        Each link opens the right section. Simple mode hides expert panels; switch to Advanced in the header to see
        them.
      </p>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 4 }}>
        {HELP.map(([t, sec, id]) => (
          <li key={t} className="mrow" style={{ alignItems: 'center' }}>
            <span style={{ color: 'var(--text)' }}>{t}</span>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                close();
                go(sec);
                if (id)
                  setTimeout(() => {
                    const el = document.getElementById(id);
                    if (el instanceof HTMLDetailsElement) el.open = true;
                    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 120);
              }}
            >
              Show me
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
