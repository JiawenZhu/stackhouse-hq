import { lazy, Suspense } from 'react';

const StackHouseApp = lazy(() => import('./hq/StackHouseApp').then((m) => ({ default: m.StackHouseApp })));
const LegacyOffice = lazy(() => import('./Office'));

export function App() {
  const legacy = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('legacy') === '1';
  return (
    <Suspense fallback={<div className="sh-loading-banner">Loading StackHouse HQ…</div>}>
      {legacy ? <LegacyOffice /> : <StackHouseApp />}
    </Suspense>
  );
}
