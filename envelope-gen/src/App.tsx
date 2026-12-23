import { lazy, Suspense, useEffect } from 'react';
import { Header } from './features/shell/Header';
import { JobBar, Toasts } from './features/shell/Overlays';
import { Landing } from './features/onboarding/Landing';
import { Tour } from './features/onboarding/Tour';
import { HelpDialog } from './features/onboarding/HelpDialog';
import { FixDialog } from './features/fix/FixDialog';
import { DesignPage } from './features/design/DesignPage';
import { initLibrary } from './state/actions';
import { startEngine } from './state/engine';
import { useResult, useUi } from './state/stores';
import { useTheme } from './state/theme';

const PerformancePage = lazy(() => import('./features/performance/PerformancePage'));
const InsightsPage = lazy(() => import('./features/insights/InsightsPage'));
const LibraryPage = lazy(() => import('./features/library/LibraryPage'));
const ComparePage = lazy(() => import('./features/compare/ComparePage'));
const SavingsPage = lazy(() => import('./features/savings/SavingsPage'));
const ExportPage = lazy(() => import('./features/export/ExportPage'));

export function App() {
  const landing = useUi((s) => s.landing);
  const section = useUi((s) => s.section);
  const ready = useResult((s) => !!s.M);
  // canvases paint with the palette of the scheme on screen: remount them when it changes
  const scheme = useTheme((s) => s.scheme);
  useEffect(() => {
    startEngine();
    void initLibrary();
  }, []);
  if (landing) return <Landing />;
  return (
    <>
      <Header />
      <main id="main" key={scheme}>
        {!ready ? (
          <div className="page">
            <p className="note">Computing the first design…</p>
          </div>
        ) : (
          <Suspense fallback={<div className="page note">Loading…</div>}>
            {section === 'design' && <DesignPage />}
            {section === 'performance' && <PerformancePage />}
            {section === 'insights' && <InsightsPage />}
            {section === 'library' && <LibraryPage />}
            {section === 'compare' && <ComparePage />}
            {section === 'savings' && <SavingsPage />}
            {section === 'export' && <ExportPage />}
          </Suspense>
        )}
      </main>
      <JobBar />
      <Toasts />
      <Tour />
      <HelpDialog />
      <FixDialog />
    </>
  );
}
