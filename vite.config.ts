/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Listen on the local network so the phone can open the dev server over Wi-Fi.
    host: true,
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
})
