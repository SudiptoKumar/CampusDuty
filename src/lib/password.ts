// Single source for the signup password minimum, aligned with the
// auth server policy (8). Signup validation, the input minLength and
// the strength meter all read from here so they cannot drift apart.
export const MIN_PASSWORD_LENGTH = 8;

export type PasswordStrength = 'weak' | 'medium' | 'strong';

/** Below the minimum is weak; meeting it is medium; 12+ is strong. */
export function passwordStrength(password: string): PasswordStrength {
  if (password.length >= 12) return 'strong';
  if (password.length >= MIN_PASSWORD_LENGTH) return 'medium';
  return 'weak';
}

export function isPasswordLongEnough(password: string): boolean {
  return password.length >= MIN_PASSWORD_LENGTH;
}
