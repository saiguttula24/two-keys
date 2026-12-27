import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { staticParts } from './build/static-parts.ts';

export default defineConfig({
  // The page runs the package from this repository, not a copy
  resolve: { alias: { 'two-keys': fileURLToPath(new URL('../src/index.ts', import.meta.url)) } },
  build: { target: 'es2023' },
  plugins: [staticParts()],
});
