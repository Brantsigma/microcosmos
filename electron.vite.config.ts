import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import { resolve } from 'node:path'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: { index: resolve('app/main.ts'), 'sim-host': resolve('src/sim-host/main.ts') },
        external: ['node:sqlite']
      }
    }
  },
  preload: {
    build: {
      rollupOptions: {
        input: { index: resolve('app/preload.ts') },
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    root: resolve('src/observatory'),
    build: { rollupOptions: { input: resolve('src/observatory/index.html') } },
    plugins: [react()]
  }
})
