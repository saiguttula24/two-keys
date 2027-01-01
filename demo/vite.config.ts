import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { staticParts } from './build/static-parts.ts';

export default defineConfig({
  // Relative addresses, because the page lives in a folder of saiguttula24.github.io
  base: './',
  // The page runs the package from this repository, not a copy
  resolve: { alias: { 'two-keys': fileURLToPath(new URL('../src/index.ts', import.meta.url)) } },
  build: { target: 'es2023' },
  plugins: [staticParts()],
});
