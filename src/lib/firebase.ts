// Firebase Auth only (sign-in). Campus Duty data stays in Neon;
// the server maps the Firebase UID to the existing Neon user UUID.
import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { withTimeout } from './timeout';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined || 'AIzaSyAQEPhBzOW_i8SckYSIssp-wJzAdWT4VDs',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined || 'campusduty-93118.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined || 'campusduty-93118',
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined || '1:434507089916:web:a75df1b276e7a3e9359479',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '434507089916' as
    | string
    | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'campusduty-93118.firebasestorage.app' as
    | string
    | undefined,
};

export function firebaseConfigured(): boolean {
  return Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);
}

let auth: Auth | null = null;

export function getFirebaseAuth(): Auth | null {
  if (!firebaseConfigured()) return null;
  if (!auth) {
    const app = getApps().length ? getApp() : initializeApp(config);
    auth = getAuth(app);
  }
  return auth;
}

/** Current Firebase ID token for API Authorization, or null. */
export async function firebaseIdToken(): Promise<string | null> {
  const instance = getFirebaseAuth();
  if (!instance) return null;
  // Never hang the boot/API path on Firebase persistence or token
  // refresh (WebView IndexedDB can stall): 4s hard deadline.
  try {
    if (!instance.currentUser) {
      await withTimeout(instance.authStateReady(), 2500, 'Firebase auth state');
    }
    if (!instance.currentUser) return null;
    return await withTimeout(instance.currentUser.getIdToken(), 2500, 'Firebase ID token');
  } catch {
    return null;
  }
}

export function firebaseErrorMessage(error: unknown): string {
  const code = (error as { code?: string } | null)?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email or password is not correct.';
    case 'auth/email-already-in-use':
      return 'An account already exists for this email. Sign in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 8 characters.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign in was cancelled.';
    case 'auth/popup-blocked':
      return 'Popup was blocked. Allow popups for this site and try again.';
    case 'auth/network-request-failed':
      return 'Network problem. Check your connection and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase yet.';
    default:
      return 'Sign in failed. Please try again.';
  }
}
