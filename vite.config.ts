/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `base` is '/' in dev and for the file:// build; CI sets VITE_BASE to '/<repo>/'
// for the GitHub Pages project site. HashRouter keeps client routing Pages-safe.
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE ?? '/',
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
