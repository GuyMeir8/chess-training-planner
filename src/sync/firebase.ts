// Firebase: Google sign-in and the Firestore remote for the sync engine.
// Loaded only when sync is set up, so the app starts without it.
import { Capacitor } from '@capacitor/core'
import { initializeApp } from 'firebase/app'
import type { FirebaseApp } from 'firebase/app'
import {
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut as fbSignOut,
} from 'firebase/auth'
import type { Auth, User } from 'firebase/auth'
import { collection, doc, getDoc, getFirestore, onSnapshot, serverTimestamp, writeBatch } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import type { Remote, RemoteRecord } from './engine'
import { firebaseConfig } from './firebaseConfig'

let app: FirebaseApp | undefined
let auth: Auth | undefined
let store: Firestore | undefined

function init(): { auth: Auth; store: Firestore } {
  if (!firebaseConfig) throw new Error('Sync is not set up (no Firebase project yet).')
  if (!app) {
    app = initializeApp(firebaseConfig)
    // In the Android app the web sign-in pop-up can't run; persistence is set directly.
    auth = Capacitor.isNativePlatform() ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app)
    store = getFirestore(app)
  }
  return { auth: auth!, store: store! }
}

export function currentUser(): User | null {
  return init().auth.currentUser
}

export function watchUser(onUser: (user: User | null) => void): () => void {
  return onAuthStateChanged(init().auth, onUser)
}

export async function signIn(): Promise<void> {
  const { auth } = init()
  if (Capacitor.isNativePlatform()) {
    // Android's own Google account picker, then hand its token to the web SDK.
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication')
    const result = await FirebaseAuthentication.signInWithGoogle()
    const idToken = result.credential?.idToken
    if (!idToken) throw new Error('Google sign-in gave no token.')
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken))
  } else {
    await signInWithPopup(auth, new GoogleAuthProvider())
  }
}

export async function signOut(): Promise<void> {
  await fbSignOut(init().auth)
  if (Capacitor.isNativePlatform()) {
    const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication')
    await FirebaseAuthentication.signOut()
  }
}

/**
 * True if the project owner approved this account (a document allowedUsers/{uid},
 * added in the Firebase console; see firestore.rules). Copies of the app used by
 * someone else sign in but aren't approved, so they never sync to this project.
 */
export async function isApproved(uid: string): Promise<boolean> {
  const { store } = init()
  try {
    return (await getDoc(doc(store, 'allowedUsers', uid))).exists()
  } catch (e) {
    if ((e as { code?: string }).code === 'permission-denied') return false
    throw e
  }
}

// Firestore layout: users/{uid}/records/{table~id} = { key, json (null = deleted), updatedAt, device }.
const docId = (key: string) => key.replace('/', '~')
const DEVICE = Capacitor.isNativePlatform() ? 'phone' : 'web'

export function firestoreRemote(uid: string): Remote {
  const { store } = init()
  return {
    async push(records: RemoteRecord[]) {
      for (let i = 0; i < records.length; i += 400) {
        const batch = writeBatch(store)
        for (const r of records.slice(i, i + 400)) {
          batch.set(doc(store, 'users', uid, 'records', docId(r.key)), { key: r.key, json: r.json, updatedAt: serverTimestamp(), device: DEVICE })
        }
        await batch.commit()
      }
    },
  }
}

/** Calls onRecords with every record first (initial = true), then with each batch of changes from other devices. */
export function watchRecords(uid: string, onRecords: (records: RemoteRecord[], initial: boolean) => void, onError: (e: Error) => void): () => void {
  const { store } = init()
  let first = true
  return onSnapshot(
    collection(store, 'users', uid, 'records'),
    (snap) => {
      const records = snap
        .docChanges()
        .filter((c) => c.type !== 'removed' && !c.doc.metadata.hasPendingWrites)
        .map((c) => {
          const d = c.doc.data() as { key: string; json: string | null }
          return { key: d.key, json: d.json ?? null }
        })
      onRecords(records, first)
      first = false
    },
    onError,
  )
}
