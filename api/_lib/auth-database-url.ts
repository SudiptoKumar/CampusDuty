// Auth database connection selection.
//
// Prefer AUTH_DATABASE_URL so Better Auth and password OTP keep using
// the least-privilege cd_auth role when it is configured. If that env
// var is missing or blank, fall back to DATABASE_URL so auth can still
// run when only the main database connection is available.
export function resolveAuthDatabaseUrl(
  env: Record<string, string | undefined>,
): string | undefined {
  const authUrl = env.AUTH_DATABASE_URL?.trim();
  if (authUrl) return authUrl;
  const databaseUrl = env.DATABASE_URL?.trim();
  return databaseUrl || undefined;
}
