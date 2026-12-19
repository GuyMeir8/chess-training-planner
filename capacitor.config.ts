import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'app.chesstrainingplanner',
  appName: 'Chess Training Planner',
  webDir: 'dist',
  plugins: {
    // chess.com requests use native HTTP explicitly (src/games/chesscom.ts); fetch is
    // not taken over globally, so Firebase keeps its own connection.
    CapacitorHttp: { enabled: false },
    // Google sign-in happens natively; the web Firebase SDK then signs in with that
    // token (src/sync/auth.ts), so Firestore runs in the web layer on both platforms.
    FirebaseAuthentication: { skipNativeAuth: true, providers: ['google.com'] },
  },
}

export default config
