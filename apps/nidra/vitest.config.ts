import { defineConfig } from 'vitest/config'

/**
 * NIDRA's tests run on the real graph: the committed N-Triples fossils in
 * public/graph, parsed by the real nucleus codec, read through the real
 * static-nt TripleSource and drawn by the real elements in happy-dom.
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'happy-dom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**'],
    testTimeout: 30000,
    fileParallelism: false,
  },
})
