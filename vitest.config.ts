import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Testes de universo rodam dias simulados; em máquinas de CI isso passa de 5 s.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 120_000, hookTimeout: 120_000 }
})
