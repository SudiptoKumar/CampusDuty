// Premium branded auth email via our backend (Firebase Admin link
// rewritten to /auth/action, sent through Gmail SMTP). Returns
// false when the backend is not configured or fails, so callers
// fall back to Firebase's own verification / reset mail.
export async function requestPremiumAuthEmail(
  action: 'send-verify' | 'send-reset',
  email: string,
  options: { idToken?: string; name?: string } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const response = await fetchImpl('/api/auth/forgot-password', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(options.idToken
          ? { Authorization: `Bearer ${options.idToken}` }
          : {}),
      },
      body: JSON.stringify({ action, email, name: options.name }),
    });
    return response.ok;
  } catch {
    return false;
  }
}
