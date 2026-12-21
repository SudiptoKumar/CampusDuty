import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('auth routing + schema alignment', () => {
  it('explicit multi-segment routes exist', () => {
    expect(existsSync('api/auth/sign-up/email.ts')).toBe(true);
    expect(existsSync('api/auth/sign-in/email.ts')).toBe(true);
    expect(existsSync('api/auth/[...all].ts')).toBe(true);
    // Removed to stay within Vercel Hobby 12-function limit;
    // frontend uses Better Auth get-session + /api/bootstrap.
    expect(existsSync('api/auth/session.ts')).toBe(false);
  });
  it('schema canonical auth, cd_auth is role, rate_limit present', () => {
    const code = readFileSync('api/_lib/better-auth.ts', 'utf8');
    const sql = readFileSync('db/migrations/0003_better_auth.sql', 'utf8');
    expect(code).toContain('schemaName: "auth"');
    expect(sql).toContain('CREATE SCHEMA IF NOT EXISTS auth');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS auth.rate_limit');
    expect(sql).toContain('cd_auth_all');
    expect(sql).not.toContain('CREATE SCHEMA IF NOT EXISTS cd_auth');
  });
  it('0004 role repair is Neon-safe conditional, no unconditional ALTER ROLE', () => {
    const sql = readFileSync('db/migrations/0004_auth_repair.sql', 'utf8');
    // Neon owner is not superuser: a top-level ALTER ROLE ...
    // NOSUPERUSER fails even as a no-op. Repair must inspect
    // pg_roles first and only alter differing attributes.
    expect(sql).not.toMatch(/^ALTER ROLE cd_auth/m);
    expect(sql).toContain("FROM pg_roles WHERE rolname = 'cd_auth'");
    expect(sql).toContain('rolsuper OR r.rolreplication OR r.rolbypassrls');
    expect(sql).toContain('ALTER ROLE cd_auth LOGIN NOCREATEDB NOCREATEROLE INHERIT');
    expect(sql).toContain('RAISE EXCEPTION');
  });
  it('frontend wires Better Auth endpoints, no supabase auth', () => {
    const ui = readFileSync('src/features/auth/AuthProvider.tsx', 'utf8');
    expect(ui).toContain('/api/auth/sign-up/email');
    expect(ui).toContain('/api/auth/sign-in/email');
    expect(ui).toContain('/api/auth/sign-out');
    expect(ui).toContain('/api/auth/get-session');
    expect(ui).not.toContain('supabase.auth');
  });
});
