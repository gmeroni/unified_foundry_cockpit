import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// The NORMAL weight axis only. The package's index.css also pulls in the italic
// face of every subset, and nothing in src/**/*.css sets font-style: italic —
// that is ten woff2 files emitted into dist/ that no page can ever request.
// (The remaining cyrillic/vietnamese subsets stay: each @font-face carries a
// unicode-range, so a browser never DOWNLOADS them for an en-IE/en-GB app. They
// cost build output, not transfer.)
import '@fontsource-variable/geist/wght.css';
import '@fontsource-variable/geist-mono/wght.css';
import './styles/tokens.css';
import './styles/glass.css';
import './styles/recipes.css';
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
