import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['apps/web/{lib,test}/**/*.test.ts'] },
  resolve: { alias: { '@': fileURLToPath(new URL('./apps/web', import.meta.url)) } },
});
