import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { cancelWorker } from '../../workers/client';
import { useUi } from '../../state/stores';

/** Running job with progress and a Cancel button (terminates the worker). */
export function JobBar() {
  const job = useUi((s) => s.job);
  if (!job) return null;
  return (
    <div className="jobbar" role="status" aria-live="polite">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b style={{ fontWeight: 500 }}>{job.label}</b>
        <button type="button" className="btn small" onClick={cancelWorker}>
          <X size={16} strokeWidth={1.5} /> Cancel
        </button>
      </div>
      <div className="bar" aria-hidden>
        <i style={{ width: Math.round(job.progress * 100) + '%' }} />
      </div>
      <span className="note" style={{ margin: 0 }}>
        {job.message || `${Math.round(job.progress * 100)}%`}
      </span>
    </div>
  );
}

/** Stackable toasts in a manual popover (top layer, stays until timed out), announced politely. */
export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !('showPopover' in el)) return;
    const open = el.matches(':popover-open');
    if (toasts.length && !open) el.showPopover();
    else if (!toasts.length && open) el.hidePopover();
  }, [toasts.length]);
  return (
    <div ref={ref} className="toasts" {...({ popover: 'manual' } as object)} role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={'toast ' + (t.tone || '')}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
