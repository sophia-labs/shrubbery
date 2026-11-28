import { defineConfig } from 'vitest/config'

/** The site's tests run in Node on the real files: the pinned install script, the config, the page renderer. */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**'],
  },
})
