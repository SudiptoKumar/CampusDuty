import { createContext, useContext, useEffect, useRef, useState, ReactNode, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { clearUserState } from '@/lib/clearUserState';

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
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function authFetch(path: string, body?: Record<string, unknown>): Promise<Response> {
  return fetch(path, {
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CampusUser | null>(null);
  const [session, setSession] = useState<CampusSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [accessState, setAccessState] = useState<AccessState>('unknown');
  const queryClient = useQueryClient();
  const lastUserIdRef = useRef<string | null>(null);

  const applySession = useCallback(
    (nextUser: CampusUser | null) => {
      if (lastUserIdRef.current && nextUser && lastUserIdRef.current !== nextUser.id) {
        void clearUserState();
        queryClient.clear();
      }
      lastUserIdRef.current = nextUser?.id ?? null;
      setUser(nextUser);
      setSession(nextUser ? { user: nextUser } : null);
    },
    [queryClient],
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
        user_metadata: { name: data.user.name },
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
    let mounted = true;
    refreshSession().finally(() => {
      if (mounted) setIsLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [refreshSession]);

  const signUp = async (email: string, password: string, name?: string) => {
    try {
      const response = await authFetch('/api/auth/sign-up/email', {
        email,
        password,
        name: name || 'Student',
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

  const signOut = async () => {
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
    <AuthContext.Provider value={{ user, session, isLoading, accessState, signUp, signIn, signOut }}>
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
