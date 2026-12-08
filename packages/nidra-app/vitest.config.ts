import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    // The tested parts are pure (stream parsing, term parsing, shaping): no DOM needed.
    environment: 'node',
    include: ['src/**/*.test.ts'],
    exclude: ['node_modules/**'],
  },
})
