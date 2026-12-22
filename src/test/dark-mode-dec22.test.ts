import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { applyThemeClass, resolveTheme } from '@/lib/theme';

// Live bug 2026-12-22: Dark selected, page/sidebar stayed light,
// cards went dark navy, card text black. Cause: app toggled only
// .light (absence = dark) while premium dark tokens and Tailwind
// dark: variants wait for a .dark class that was never added.
describe('dark mode class model dec22', () => {
  it('dark adds .dark and removes .light', () => {
    document.documentElement.className = 'light';
    expect(applyThemeClass('dark')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.classList.contains('light')).toBe(false);
    expect(localStorage.getItem('campus-duty-theme')).toBe('dark');
  });

  it('light adds .light and removes .dark', () => {
    document.documentElement.className = 'dark';
    expect(applyThemeClass('light')).toBe('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('system resolves from prefers-color-scheme both ways', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    expect(resolveTheme('system')).toBe('dark');
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
    expect(resolveTheme('system')).toBe('light');
    vi.unstubAllGlobals();
  });

  it('every theme toggle site uses the shared helper', () => {
    for (const file of [
      'src/main.tsx',
      'src/hooks/useThemeApplicator.ts',
      'src/store/appStore.ts',
      'src/features/settings/SettingsPage.tsx',
    ]) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).toContain('applyThemeClass');
      expect(src, file).not.toMatch(/classList\.(add|remove)\('light'\)/);
    }
  });

  it('premium dark tokens hang off .dark, light off :root', () => {
    const css = readFileSync('src/styles/premium.css', 'utf8');
    expect(css).toContain('.dark{--cd-bg:#0f1110');
    expect(css).toContain('--card-foreground:140 10% 96%');
    expect(css).toContain('--sidebar-background:140 7% 7%');
  });
});
