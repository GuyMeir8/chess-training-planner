/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

// The app version lives in package.json only; Android reads it there too.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: {
    // Listen on the local network so the phone can open the dev server over Wi-Fi.
    host: true,
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
})
