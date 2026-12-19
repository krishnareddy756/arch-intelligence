import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@arch-intelligence/contracts': fileURLToPath(
        new URL('./packages/contracts/src/index.ts', import.meta.url),
      ),
      '@arch-intelligence/core': fileURLToPath(
        new URL('./packages/core/src/index.ts', import.meta.url),
      ),
      '@arch-intelligence/code-analyzer': fileURLToPath(
        new URL('./packages/code-analyzer/src/index.ts', import.meta.url),
      ),
      '@arch-intelligence/dependency-analyzer': fileURLToPath(
        new URL('./packages/dependency-analyzer/src/index.ts', import.meta.url),
      ),
      '@arch-intelligence/architecture-discovery': fileURLToPath(
        new URL('./packages/architecture-discovery/src/index.ts', import.meta.url),
      ),
      '@arch-intelligence/ai-engine': fileURLToPath(
        new URL('./packages/ai-engine/src/index.ts', import.meta.url),
      ),
      '@arch-intelligence/diagram-engine/export': fileURLToPath(
        new URL('./packages/diagram-engine/src/export.ts', import.meta.url),
      ),
      '@arch-intelligence/diagram-engine': fileURLToPath(
        new URL('./packages/diagram-engine/src/index.ts', import.meta.url),
      ),
      '@arch-intelligence/documentation-engine': fileURLToPath(
        new URL('./packages/documentation-engine/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    include: [
      'apps/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
      'packages/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}',
    ],
  },
});
