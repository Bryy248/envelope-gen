import { Card, DeltaChip, ErrorBoundary, KpiCard, Status } from '../../components/ui';
import { useResult, useUi } from '../../state/stores';
import { ControlPanel } from './ControlPanel';
import { OutlineDialog } from './OutlineDialog';
import { Glance, LayersPanel, NextStep, SitePlan, SunAndSection, TypicalSection } from './Panels';
import { Viewport } from './Viewport';
import { OttvTrend } from './OttvTrend';

export function DesignPage() {
  const M = useResult((s) => s.M);
  const fast = useResult((s) => s.fast);
  const computing = useResult((s) => s.computing);
  const outline = useUi((s) => s.outlineOpen);
  if (!M) return null;
  const ov = M.ottv <= 35 ? 'g' : M.ottv <= 45 ? 'o' : 'r';
  return (
    <div className="page">
      <div className="studio">
        <ControlPanel />
        <div className="grid" style={{ minWidth: 0 }}>
          <ErrorBoundary
            fallback={
              <Card title="Model view" small>
                <p className="note">
                  The 3D view stopped (the browser lost its WebGL context). Reload the page to bring it back; your
                  design is kept in the other panels.
                </p>
              </Card>
            }
          >
            <Viewport />
          </ErrorBoundary>
          <NextStep />
          <SunAndSection />
          <LayersPanel />
        </div>
        <aside className="rail-right" aria-label="Results">
          <KpiCard
            label="OTTV"
            value={fast ? fast.ottv[0].toFixed(1) : M.ottv.toFixed(1)}
            unit="W/m²"
            chip={<DeltaChip value={-M.red} better={M.red > 0} digits={0} />}
            trend={<OttvTrend />}
            caption={
              <>
                <Status level={ov} /> SNI limit 35 W/m² · bare glazing {M.base.toFixed(1)}
                {fast && (
                  <span className="fastbadge">
                    {' '}
                    · fast estimate ±{fast.ottv[1].toFixed(1)}, release the slider for the full simulation
                  </span>
                )}
                {computing && <span className="fastbadge"> · hourly simulation running</span>}
                {M.hourly && !computing && <span className="fastbadge"> · hourly simulation</span>}
              </>
            }
          />
          <Glance />
          <Card title="Site & orientation" small>
            <SitePlan />
            <h3 className="subhead">Section · typical floor</h3>
            <TypicalSection />
          </Card>
        </aside>
      </div>
      {outline && <OutlineDialog />}
    </div>
  );
}
