// Password hashing for Better Auth (Stage 1.8).
//
// New passwords use Better Auth's default scrypt hash. Imported Supabase
// accounts keep their bcrypt hash ($2a/$2b/$2y) as the credential-account
// password; that format itself is the legacy marker. On the first
// successful legacy sign-in the hash is upgraded to scrypt (see the
// session-create hook in better-auth.ts), so bcrypt verification is a
// migration bridge, not a permanent second scheme.
import bcrypt from "bcryptjs";
import {
  hashPassword as hashPasswordScrypt,
  verifyPassword as verifyPasswordScrypt,
} from "better-auth/crypto";

const LEGACY_BCRYPT_RE = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

export function isLegacyBcryptHash(hash: string): boolean {
  return LEGACY_BCRYPT_RE.test(hash);
}

/** True when a stored hash should be replaced after a successful login. */
export function needsPasswordUpgrade(hash: string): boolean {
  return isLegacyBcryptHash(hash);
}

/** Hash a new password with Better Auth's default (scrypt). */
export async function hashNewPassword(password: string): Promise<string> {
  return hashPasswordScrypt(password);
}

/**
 * Verify against either scheme. Malformed stored hashes fail closed
 * (false), never throw into the sign-in path.
 */
export async function verifyPassword(data: {
  hash: string;
  password: string;
}): Promise<boolean> {
  try {
    if (isLegacyBcryptHash(data.hash)) {
      return await bcrypt.compare(data.password, data.hash);
    }
    return await verifyPasswordScrypt(data);
  } catch {
    return false;
  }
}

export interface PasswordCheck {
  ok: boolean;
  /** Legacy bcrypt hash verified: caller should rehash with scrypt. */
  needsUpgrade: boolean;
}

export async function verifyAndClassify(data: {
  hash: string;
  password: string;
}): Promise<PasswordCheck> {
  const ok = await verifyPassword(data);
  return { ok, needsUpgrade: ok && needsPasswordUpgrade(data.hash) };
}
