import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initAutosave } from './state/persistence';
import { useStore } from './state/store';
import './styles/tokens.css';
import './styles/app.css';

initAutosave(); // debounced localStorage autosave for the lifetime of the app

if (import.meta.env.DEV) {
  // Dev-only handles for manual QA in the browser console.
  void import('./dev/sample').then(({ loadSampleData, loadWO04Q3, loadQ3Cockpit }) => {
    const w = window as unknown as Record<string, unknown>;
    w.cockpit = useStore;
    w.loadSampleData = loadSampleData;
    w.loadWO04Q3 = loadWO04Q3;
    w.loadQ3Cockpit = loadQ3Cockpit;
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
