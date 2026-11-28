import { createRoot } from 'react-dom/client';
import { App } from './App';

// Dev-only handle on the store; imported lazily so the production entry chunk stays tiny.
if (import.meta.env.DEV) {
  void import('./hq/hqStore').then(({ useHqStore }) => {
    (window as unknown as Record<string, unknown>).__stackhouseStore = useHqStore;
  });
}

createRoot(document.getElementById('root')!).render(<App />);
