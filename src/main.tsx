import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles/tokens.css';
import './styles/glass.css';
import './styles/app.css';
import App from './App';
import { bootstrapPersistence, initAutosave } from './state/persistence';

// Set the theme before first paint to avoid a flash of the wrong palette.
(() => {
  const stored = localStorage.getItem('ufrm:theme');
  const theme =
    stored === 'light' || stored === 'dark'
      ? stored
      : window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
  document.documentElement.dataset.theme = theme;
})();

// Load from the file-backed store (when the dev server exposes it) BEFORE wiring
// autosave + rendering, so all browsers open the same on-disk data. Falls back
// to localStorage/seed if there's no server (static build). The await is bounded
// by fetchServerState's timeout, and resolves instantly when no API is present.
async function boot() {
  await bootstrapPersistence();
  initAutosave();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void boot();
