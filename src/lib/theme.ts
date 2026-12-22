// Single source for the theme class model.
// Dark tokens (premium.css .dark) and Tailwind dark: variants
// (darkMode: ["class"]) both key off .dark on <html>; legacy
// index.css/tokens.css key off .light. Both classes are always
// set as a pair so every layer agrees. Before this, dark only
// removed .light and never added .dark: page/sidebar stayed
// light while token cards went dark with black text.
export type ThemeChoice = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export function resolveTheme(theme: string | null | undefined): ResolvedTheme {
  if (theme === 'dark') return 'dark';
  if (theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }
  return 'light';
}

export function applyThemeClass(
  theme: string | null | undefined,
  root: HTMLElement = document.documentElement,
): ResolvedTheme {
  const resolved = resolveTheme(theme);
  root.classList.toggle('dark', resolved === 'dark');
  root.classList.toggle('light', resolved === 'light');
  root.style.colorScheme = resolved;
  if (theme) localStorage.setItem('campus-duty-theme', theme);
  return resolved;
}
