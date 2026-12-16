import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      'oumv/protocol': path.resolve(import.meta.dirname, 'packages/oumv/src/protocol.ts'),
      'oumv/schema': path.resolve(import.meta.dirname, 'packages/oumv/src/schema.ts'),
      'oumv/conformance': path.resolve(import.meta.dirname, 'packages/oumv/src/conformance.ts'),
      'oumv/runtime-core': path.resolve(import.meta.dirname, 'packages/oumv/src/runtime-core.ts'),
      'oumv': path.resolve(import.meta.dirname, 'packages/oumv/src/index.ts'),
      '@oumv/protocol': path.resolve(import.meta.dirname, 'packages/protocol/src/index.ts'),
      '@oumv/schema': path.resolve(import.meta.dirname, 'packages/schema/src/index.ts'),
      '@oumv/conformance': path.resolve(import.meta.dirname, 'packages/conformance/src/index.ts'),
      '@oumv/runtime-core': path.resolve(import.meta.dirname, 'packages/runtime-core/src/index.ts'),
    },
  },
  test: {
    globals: true,
  },
});
