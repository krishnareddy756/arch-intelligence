import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const workspacePath = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@arch-intelligence/contracts': workspacePath('packages/contracts/src/index.ts'),
      '@arch-intelligence/core': workspacePath('packages/core/src/index.ts'),
      '@arch-intelligence/diagram-engine': workspacePath('packages/diagram-engine/src/index.ts'),
    },
  },
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': 'http://127.0.0.1:3001',
      '/healthz': 'http://127.0.0.1:3001',
      '/readyz': 'http://127.0.0.1:3001',
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (
            normalized.includes('/node_modules/.pnpm/@xyflow+') ||
            normalized.includes('/node_modules/.pnpm/d3-')
          ) {
            return 'diagram-canvas';
          }
          if (/\/node_modules\/\.pnpm\/(react|react-dom|scheduler)@/.test(normalized)) {
            return 'react-vendor';
          }
          if (
            normalized.includes('/node_modules/.pnpm/html-to-image@') ||
            normalized.includes('/node_modules/.pnpm/@noble+hashes@') ||
            normalized.includes('/node_modules/.pnpm/zod@')
          ) {
            return 'shared-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
