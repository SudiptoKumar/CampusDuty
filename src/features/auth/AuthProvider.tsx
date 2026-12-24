import { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { clearUserState } from '@/lib/clearUserState';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  firebaseConfigured,
  firebaseErrorMessage,
  getFirebaseAuth,
} from '@/lib/firebase';
import { apiFetch } from '@/lib/api';
import { cleanDisplayName } from '@/lib/display-name';
import { requestPremiumAuthEmail } from '@/lib/auth-email';

// Minimal functional wiring to self-hosted Better Auth (Stage 1.9 fix).
// Existing UI unchanged (Stage 2A redesign still held); only the
// transport changed from Supabase Auth to /api/auth/* cookie sessions.
export interface CampusUser {
  id: string;
  email: string;
  user_metadata?: { name?: string };
}
export interface CampusSession {
  user: CampusUser;
}

export type AccessState = 'ok' | 'role_pending' | 'unknown';

interface AuthContextType {
  user: CampusUser | null;
  accessState: AccessState;
  session: CampusSession | null;
  isLoading: boolean;
  signUp: (email: string, password: string, name?: string) => Promise<{ error: Error | null; needsVerification: boolean }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signInWithGoogle: () => Promise<{ error: Error | null }>;
  sendPasswordReset: (email: string) => Promise<{ error: Error | null }>;
  firebaseEnabled: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function authFetch(path: string, body?: Record<string, unknown>): Promise<Response> {
  // Native APK: relative /api would hit capacitor://localhost and
  // never reach the server, leaving sign-in stuck. Use API base.
  const apiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '');
  const url = apiBase && !window.location.origin.startsWith(apiBase) ? `${apiBase}${path}` : path;
  return fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export const EMAIL_NOT_VERIFIED_MESSAGE =
  'Please verify your email first. Check your inbox for the verification link, then sign in.';

/** Clear, user-facing message for an auth error payload. */
export function authErrorMessage(
  status: number,
  data: { message?: string; error?: string; code?: string } | null | undefined,
): string {
  const code = data?.code || data?.error || '';
  const message = data?.message || '';
  if (code === 'EMAIL_NOT_VERIFIED' || /not verified|verify your email/i.test(message)) {
    return EMAIL_NOT_VERIFIED_MESSAGE;
  }
  return message || code || `Request failed (${status})`;
}

async function errorFrom(response: Response): Promise<Error> {
  try {
    const data = (await response.json()) as { message?: string; error?: string; code?: string };
    return new Error(authErrorMessage(response.status, data));
  } catch {
    return new Error(`Request failed (${response.status})`);
  }
}

/**
 * True when a sign-up response created the account but issued no
 * session because the email still needs verification (Better Auth
 * returns token: null / user.emailVerified: false in that case).
 */
export function signUpNeedsVerification(
  data: { token?: string | null; user?: { emailVerified?: boolean } | null } | null | undefined,
): boolean {
  if (!data) return false;
  // A session token was issued: signed in, no verification gate,
  // even if emailVerified is still false in the payload.
  if (typeof data.token === 'string' && data.token.length > 0) return false;
  if (data.user && data.user.emailVerified === false) return true;
  return data.token === null;
}

/** POST /api/auth/sign-out with the session cookie (same-origin). */
export function requestSignOut(fetchImpl: typeof fetch = fetch): Promise<Response> {
  return fetchImpl('/api/auth/sign-out', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

/**
 * Purge the offline queue for a signing-out / switched-away user:
 * stop its sync listener and delete its persisted queue (native
 * SQLite + web) so nothing queued by user A can flush as user B.
 * Dynamic import keeps Capacitor plugins out of the auth bundle.
 */
async function purgeOfflineQueue(ids: (string | null | undefined)[]): Promise<void> {
  const unique = [...new Set(ids.filter(Boolean) as string[])];
  if (!unique.length) return;
  try {
    const { purgeOfflineForSignOut } = await import('@/lib/offline/sync');
    await purgeOfflineForSignOut(unique);
  } catch { /* clearUserState still removes the web queue keys */ }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CampusUser | null>(null);
  const [session, setSession] = useState<CampusSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [accessState, setAccessState] = useState<AccessState>('unknown');
  const queryClient = useQueryClient();
  const lastUserIdRef = useRef<string | null>(null);

  const applySession = useCallback(
    (nextUser: CampusUser | null) => {
      if (lastUserIdRef.current && lastUserIdRef.current !== nextUser?.id) {
        // Sign-out or account switch: purge the previous user's
        // offline queue and drop its in-memory state.
        void purgeOfflineQueue([lastUserIdRef.current]);
        void clearUserState();
        queryClient.clear();
      }
      lastUserIdRef.current = nextUser?.id ?? null;
      setUser(nextUser);
      setSession(nextUser ? { user: nextUser } : null);
    },
    [queryClient],
  );

  const firebaseEnabled = firebaseConfigured();

  const checkAccess = useCallback(async () => {
    try {
      const data = await apiFetch<{ state?: string; user?: { id: string; email: string } }>('/api/bootstrap');
      if (data.user?.id) {
        const previousId = lastUserIdRef.current;
        setUser((prev) => prev && prev.id !== data.user!.id ? { ...prev, id: data.user!.id } : prev);
        setSession((prev) => prev && prev.user.id !== data.user!.id
          ? { user: { ...prev.user, id: data.user!.id } } : prev);
        lastUserIdRef.current = data.user.id;
        if (previousId && previousId !== data.user.id) {
          // Same person, new id (Firebase uid -> Neon id): move
          // any queued changes instead of stranding them.
          void (async () => {
            try {
              const { migrateOfflineQueue } = await import('@/lib/offline/native');
              await migrateOfflineQueue(previousId, data.user!.id);
              const { flushOfflineQueue } = await import('@/lib/offline/sync');
              if (navigator.onLine) await flushOfflineQueue(data.user!.id);
            } catch { /* queue stays under the old id for sign-out purge */ }
          })();
        }
      }
      setAccessState(data.state === 'role_pending' ? 'role_pending' : 'ok');
    } catch (error) {
      const code = (error as { code?: string }).code;
      setAccessState(code === 'role_pending' ? 'role_pending' : 'unknown');
    }
  }, []);

  const applyFirebaseUser = useCallback(
    async (fbUser: FirebaseUser | null): Promise<CampusUser | null> => {
      if (!fbUser || !fbUser.emailVerified) {
        applySession(null);
        if (!fbUser) setAccessState('unknown');
        return null;
      }
      const nextUser: CampusUser = {
        id: fbUser.uid,
        email: fbUser.email ?? '',
        user_metadata: { name: cleanDisplayName(fbUser.displayName) || undefined },
      };
      applySession(nextUser);
      await checkAccess();
      return nextUser;
    },
    [applySession, checkAccess],
  );

  const refreshSession = useCallback(async (): Promise<CampusUser | null> => {
    try {
      const response = await authFetch('/api/auth/get-session');
      if (!response.ok) {
        applySession(null);
        return null;
      }
      const data = (await response.json()) as {
        user?: { id: string; email: string; name?: string } | null;
      } | null;
      if (!data?.user) {
        applySession(null);
        return null;
      }
      const nextUser: CampusUser = {
        id: data.user.id,
        email: data.user.email,
        user_metadata: { name: cleanDisplayName(data.user.name) || undefined },
      };
      applySession(nextUser);
      // Clear access state instead of a blank dashboard: a migrated
      // role-less account gets 403 role_pending from /api/profile
      // until an admin grants a role. New signups are provisioned
      // (profile + student) by the signup hook / this same call.
      try {
        const profile = await authFetch('/api/profile');
        if (profile.status === 403) {
          const data = (await profile.json().catch(() => null)) as { error?: string } | null;
          setAccessState(data?.error === 'role_pending' ? 'role_pending' : 'unknown');
        } else {
          setAccessState(profile.ok ? 'ok' : 'unknown');
        }
      } catch {
        setAccessState('unknown');
      }
      return nextUser;
    } catch {
      applySession(null);
      return null;
    }
  }, [applySession]);

  useEffect(() => {
    const fbAuth = getFirebaseAuth();
    if (fbAuth) {
      const unsubscribe = onAuthStateChanged(fbAuth, (fbUser) => {
        void applyFirebaseUser(fbUser).finally(() => setIsLoading(false));
      });
      return unsubscribe;
    }
    let mounted = true;
    refreshSession().finally(() => {
      if (mounted) setIsLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [refreshSession, applyFirebaseUser]);

  const signUp = async (email: string, password: string, name?: string) => {
    const fbAuth = getFirebaseAuth();
    if (fbAuth) {
      try {
        const credential = await createUserWithEmailAndPassword(fbAuth, email, password);
        const displayName = cleanDisplayName(name);
        if (displayName) {
          await updateProfile(credential.user, { displayName });
          await credential.user.reload();
        }
        const idToken = await credential.user.getIdToken().catch(() => undefined);
        const premiumSent = await requestPremiumAuthEmail('send-verify', email, {
          idToken,
          name: displayName || undefined,
        });
        if (!premiumSent) await sendEmailVerification(credential.user);
        await firebaseSignOut(fbAuth);
        applySession(null);
        return { error: null, needsVerification: true };
      } catch (error) {
        return { error: new Error(firebaseErrorMessage(error)), needsVerification: false };
      }
    }
    try {
      const response = await authFetch('/api/auth/sign-up/email', {
        email,
        password,
        name: cleanDisplayName(name) || 'Student',
        callbackURL: window.location.origin,
      });
      if (!response.ok) return { error: await errorFrom(response), needsVerification: false };
      const data = (await response.json().catch(() => null)) as
        | { token?: string | null; user?: { emailVerified?: boolean } | null }
        | null;
      if (signUpNeedsVerification(data)) {
        // No session was issued: stay signed out and let the caller
        // route to /login with a check-your-email message instead of
        // sending an unverified account home.
        applySession(null);
        setAccessState('unknown');
        return { error: null, needsVerification: true };
      }
      await refreshSession();
      return { error: null, needsVerification: false };
    } catch (error) {
      return { error: error as Error, needsVerification: false };
    }
  };

  const signIn = async (email: string, password: string) => {
    const fbAuth = getFirebaseAuth();
    if (fbAuth) {
      try {
        const credential = await signInWithEmailAndPassword(fbAuth, email, password);
        if (!credential.user.emailVerified) {
          const idToken = await credential.user.getIdToken().catch(() => undefined);
          const premiumSent = await requestPremiumAuthEmail('send-verify', email, {
            idToken,
            name: cleanDisplayName(credential.user.displayName) || undefined,
          });
          if (!premiumSent) {
            await sendEmailVerification(credential.user).catch(() => undefined);
          }
          await firebaseSignOut(fbAuth);
          return { error: new Error(EMAIL_NOT_VERIFIED_MESSAGE) };
        }
        await applyFirebaseUser(credential.user);
        queryClient.invalidateQueries();
        return { error: null };
      } catch (error) {
        return { error: new Error(firebaseErrorMessage(error)) };
      }
    }
    try {
      const response = await authFetch('/api/auth/sign-in/email', { email, password });
      if (!response.ok) return { error: await errorFrom(response) };
      await refreshSession();
      queryClient.invalidateQueries();
      return { error: null };
    } catch (error) {
      return { error: error as Error };
    }
  };

  const signInWithGoogle = async () => {
    const fbAuth = getFirebaseAuth();
    if (!fbAuth) return { error: new Error('Google sign in is not configured yet.') };
    try {
      const credential = await signInWithPopup(fbAuth, new GoogleAuthProvider());
      await applyFirebaseUser(credential.user);
      queryClient.invalidateQueries();
      return { error: null };
    } catch (error) {
      return { error: new Error(firebaseErrorMessage(error)) };
    }
  };

  const sendPasswordReset = async (email: string) => {
    const fbAuth = getFirebaseAuth();
    if (!fbAuth) return { error: new Error('Password reset is not configured yet.') };
    try {
      const premiumSent = await requestPremiumAuthEmail('send-reset', email);
      if (!premiumSent) await sendPasswordResetEmail(fbAuth, email);
      return { error: null };
    } catch (error) {
      // Do not reveal whether the account exists.
      const code = (error as { code?: string }).code;
      if (code === 'auth/user-not-found') return { error: null };
      return { error: new Error(firebaseErrorMessage(error)) };
    }
  };

  const signOut = async () => {
    const fbAuth = getFirebaseAuth();
    // Purge first, while the session is still this user's: stop
    // the sync listener and delete the persisted queue so no
    // queued change can be sent under the next account.
    await purgeOfflineQueue([user?.id, lastUserIdRef.current, fbAuth?.currentUser?.uid]);
    if (fbAuth?.currentUser) {
      try {
        await firebaseSignOut(fbAuth);
      } finally {
        applySession(null);
        setAccessState('unknown');
        await clearUserState();
        queryClient.clear();
      }
      return;
    }
    try {
      await requestSignOut();
    } finally {
      applySession(null);
      setAccessState('unknown');
      await clearUserState();
      queryClient.clear();
    }
  };

  return (
    <AuthContext.Provider value={{ user, session, isLoading, accessState, signUp, signIn, signInWithGoogle, sendPasswordReset, firebaseEnabled, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
