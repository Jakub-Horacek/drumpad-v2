import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts on purpose: unit tests only cover pure logic,
// so they don't need the Vue/PWA plugins.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
})
