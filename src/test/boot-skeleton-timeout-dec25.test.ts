import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fetchWithTimeout, withTimeout, TimeoutError } from '@/lib/timeout';

const read = (p: string) => readFileSync(p, 'utf8');
const hang = () => new Promise<never>(() => undefined);

describe('boot skeleton timeout Dec25 (Karn video)', () => {
  it('withTimeout rejects a hung auth promise at the deadline', async () => {
    vi.useFakeTimers();
    const pending = withTimeout(hang(), 6000, 'Auth boot');
    const assertion = expect(pending).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(6000);
    await assertion;
    vi.useRealTimers();
  });

  it('withTimeout passes a fast result through unchanged', async () => {
    await expect(withTimeout(Promise.resolve('home'), 6000)).resolves.toBe('home');
  });

  it('fetchWithTimeout aborts a hung request', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')));
      }));
    const pending = fetchWithTimeout('/api/bootstrap', {}, 10000, fetchImpl as typeof fetch);
    const assertion = expect(pending).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(10000);
    await assertion;
    vi.useRealTimers();
  });

  it('auth boot has a hard deadline, cached home, and retry state', () => {
    const provider = read('src/features/auth/AuthProvider.tsx');
    expect(provider).toContain('BOOT_TIMEOUT_MS = 6000');
    expect(provider).toContain('setBootError');
    expect(provider).toContain('readCachedUser');
    expect(provider).toContain('retryBoot');
    // Bootstrap access check must not block boot completion.
    expect(provider).toContain('void checkAccess()');
    expect(provider).not.toContain('await checkAccess()');
  });

  it('protected route: skeleton only without cached user, error has retry + login', () => {
    const app = read('src/App.tsx');
    expect(app).toContain('isLoading && !user');
    expect(app).toContain('Could not check your account');
    expect(app).toContain('Try again');
    expect(app).toContain('Go to sign in');
  });

  it('firebase empty CI vars fall back to public defaults, token is time-boxed', () => {
    const fb = read('src/lib/firebase.ts');
    expect(fb).not.toContain("?? 'campusduty-93118");
    expect(fb).toContain("|| 'campusduty-93118.firebaseapp.com'");
    expect(fb).toContain('withTimeout(instance.authStateReady(), 2500');
    expect(fb).toContain('withTimeout(instance.currentUser.getIdToken(), 2500');
  });

  it('api requests carry connect/read/abort deadlines', () => {
    const api = read('src/lib/api.ts');
    expect(api).toContain('connectTimeout: 8000');
    expect(api).toContain('readTimeout: 12000');
    expect(api).toContain('fetchWithTimeout(path');
  });

  it('index boot splash has an 8s watchdog with retry', () => {
    const html = read('index.html');
    expect(html).toContain('Taking too long to start');
    expect(html).toContain('}, 8000);');
    expect(html).toContain('location.reload()');
  });

  it('cached identity never starts sync or profile queries unverified', () => {
    const provider = read('src/features/auth/AuthProvider.tsx');
    expect(provider).toContain('readCachedUser()?.id ?? null');
    expect(provider).toContain('authVerified');
    // Firebase uid vs Neon id same person: email match skips purge.
    expect(provider).toContain('samePerson');
    expect(provider).toContain('lastEmailRef');
    const shell = read('src/components/layout/AppShell.tsx');
    expect(shell).toContain('!userId || !authVerified');
    const profile = read('src/hooks/useProfile.ts');
    expect(profile).toContain('enabled: !!user && authVerified');
  });

  it('lazy page skeleton has a stuck watchdog with retry', () => {
    const app = read('src/App.tsx');
    expect(app).toContain('This page is taking too long');
    expect(app).toContain('setTimeout(() => setStuck(true), 10000)');
    const api = read('src/lib/api.ts');
    expect(api).toContain("withTimeout(response.json(), 5000, 'API body')");
  });

  it('debug signer is pinned so CI APKs install over each other', () => {
    const gradle = read('android/app/build.gradle');
    expect(gradle).toContain("storeFile file('../debug.keystore')");
    expect(gradle).toContain('versionCode 2');
  });
});
