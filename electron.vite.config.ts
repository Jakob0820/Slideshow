import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    // Alles einbündeln, damit die fertige App keine node_modules braucht.
    build: { externalizeDeps: false }
  },
  preload: { build: { externalizeDeps: false } },
  renderer: { plugins: [react()] }
})
