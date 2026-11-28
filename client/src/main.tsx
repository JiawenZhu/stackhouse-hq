import { createRoot } from 'react-dom/client';
import { App } from './App';
import { useHqStore } from './hq/hqStore';

if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__stackhouseStore = useHqStore;
}

createRoot(document.getElementById('root')!).render(<App />);
