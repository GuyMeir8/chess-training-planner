// The Firebase project this copy of the app syncs to. It is NOT in the code: it comes
// from the file .env.local (never committed), so a copy of the code given to someone
// else has no link to your project. They set up their own (docs/firebase-setup.md);
// until then sync shows "Not set up". See .env.example for the names.
import type { FirebaseOptions } from 'firebase/app'

const env = import.meta.env

function read(): FirebaseOptions | null {
  const apiKey = env.VITE_FIREBASE_API_KEY as string | undefined
  const projectId = env.VITE_FIREBASE_PROJECT_ID as string | undefined
  const appId = env.VITE_FIREBASE_APP_ID as string | undefined
  if (!apiKey || !projectId || !appId) return null
  return {
    apiKey,
    authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) ?? `${projectId}.firebaseapp.com`,
    projectId,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
    appId,
  }
}

export const firebaseConfig: FirebaseOptions | null = read()
