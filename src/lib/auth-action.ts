// Firebase custom auth action link parsing (mode + oobCode).
// Pure helpers so link handling is unit tested without Firebase.

export type AuthActionMode = 'verifyEmail' | 'resetPassword' | 'recoverEmail';

export interface AuthActionParams {
  mode: AuthActionMode | null;
  oobCode: string | null;
  continueUrl: string | null;
}

const MODES: AuthActionMode[] = ['verifyEmail', 'resetPassword', 'recoverEmail'];

export function parseAuthAction(search: string): AuthActionParams {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rawMode = params.get('mode');
  const mode = MODES.includes(rawMode as AuthActionMode)
    ? (rawMode as AuthActionMode)
    : null;
  const oobCode = params.get('oobCode')?.trim() || null;
  return { mode, oobCode, continueUrl: safeContinueUrl(params.get('continueUrl')) };
}

/** Only same-site paths are honoured, never an open redirect. */
export function safeContinueUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, 'https://campusduty.vercel.app');
    if (url.origin !== 'https://campusduty.vercel.app') return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

export function authActionErrorMessage(error: unknown): string {
  const code = (error as { code?: string } | null)?.code ?? '';
  switch (code) {
    case 'auth/expired-action-code':
      return 'This link has expired. Request a new email and try again.';
    case 'auth/invalid-action-code':
      return 'This link is not valid anymore. It may have already been used.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact support for help.';
    case 'auth/user-not-found':
      return 'No account was found for this link.';
    case 'auth/weak-password':
      return 'Password must be at least 8 characters.';
    case 'auth/network-request-failed':
      return 'Network problem. Check your connection and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes and try again.';
    default:
      return 'Something went wrong. Request a new email and try again.';
  }
}
