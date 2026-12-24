import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(p, 'utf8');

describe('login color + APK sign-in Dec25', () => {
  it('auth page is one deep-green color full page, form in card', () => {
    const shell = read('src/features/auth/AuthShell.tsx');
    expect(shell).toContain('cd-hero min-h-dvh !rounded-none');
    expect(shell).not.toContain('bg-background lg:grid');
    expect(shell).toContain('bg-card');
  });

  it('firebase config has public defaults so APK CI without vars still signs in', () => {
    const fb = read('src/lib/firebase.ts');
    expect(fb).toContain("campusduty-93118.firebaseapp.com");
    expect(fb).toContain("projectId:");
    expect((fb.match(/\|\| '/g) ?? []).length).toBeGreaterThanOrEqual(6);
  });

  it('auth fetch uses API base on native instead of capacitor localhost', () => {
    const provider = read('src/features/auth/AuthProvider.tsx');
    expect(provider).toContain('VITE_API_BASE_URL');
    expect(provider).toContain('${apiBase}${path}');
  });
});
