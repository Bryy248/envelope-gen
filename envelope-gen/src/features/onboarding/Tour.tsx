import { useEffect, useState } from 'react';
import { markTourSeen, tourSeen } from '../../state/actions';
import { useUi } from '../../state/stores';

const STEPS: [string, string][] = [
  [
    '1 · Switch sections',
    'Use the tabs at the top to move between Design, Performance, Insights, Library, Compare, Savings and Export.',
  ],
  [
    '2 · Read the quick tiles',
    'The tiles beside the model show Cooling, Daylight, Glare, Wind and Payback. Click a red or amber tile to tune that metric.',
  ],
  [
    '3 · Explore and export',
    'Use the overlay tabs (Daylight, Glare, Sun hours…) to see results on the facade, then save a variant or export it.',
  ],
];

/** First-visit tour, shown once (localStorage `envgen_tour`). */
export function Tour() {
  const landing = useUi((s) => s.landing);
  const [step, setStep] = useState<number | null>(null);
  useEffect(() => {
    if (landing || tourSeen()) return;
    const t = setTimeout(() => setStep(0), 900);
    return () => clearTimeout(t);
  }, [landing]);
  if (step === null) return null;
  const end = () => {
    markTourSeen();
    setStep(null);
  };
  return (
    <div className="jobbar" role="dialog" aria-label="Tour" style={{ right: 'auto', left: 20 }}>
      <span className="note" style={{ margin: 0 }}>
        {step + 1} of {STEPS.length}
      </span>
      <b style={{ fontWeight: 500 }}>{STEPS[step][0]}</b>
      <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>{STEPS[step][1]}</p>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="btn small" onClick={end}>
          Skip tour
        </button>
        <button
          type="button"
          className="btn small primary"
          onClick={() => (step < STEPS.length - 1 ? setStep(step + 1) : end())}
        >
          {step < STEPS.length - 1 ? 'Next' : 'Got it'}
        </button>
      </div>
    </div>
  );
}
