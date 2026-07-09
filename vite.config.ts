/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { statePersistence } from './vite-plugin-state';

// `base` is '/' in dev and for the file:// build; CI sets VITE_BASE to '/<repo>/'
// for the GitHub Pages project site. HashRouter keeps client routing Pages-safe.
export default defineConfig({
  plugins: [react(), statePersistence()],
  base: process.env.VITE_BASE ?? '/',
  // Bind to the port assigned by the harness (PORT env) when present; falls back
  // to Vite's default. Vite does not read PORT on its own, so wire it explicitly.
  server: {
    port: process.env.PORT ? Number(process.env.PORT) : 5173,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/engine/**', 'src/state/**', 'src/lib/**', 'src/domain/**'],
    },
  },
});
