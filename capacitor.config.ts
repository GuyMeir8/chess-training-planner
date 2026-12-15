import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'app.chesstrainingplanner',
  appName: 'Chess Training Planner',
  webDir: 'dist',
  plugins: {
    // Route fetch through Android's native HTTP, which avoids CORS (SPEC.md §3.6).
    CapacitorHttp: { enabled: true },
  },
}

export default config
