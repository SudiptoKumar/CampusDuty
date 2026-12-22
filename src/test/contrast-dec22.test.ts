import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// WCAG 2.2 AA contrast guard for the premium tokens (2026-12-22).
// Ratios are computed, not copied, so a token edit that drops a
// pair below AA fails here before it reaches a phone.
const css = readFileSync('src/styles/premium.css', 'utf8');

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [0, 2, 4].map((i) => parseInt(h.slice(i + 1, i + 3), 16)) as Rgb;
const hsl = (h: number, s: number, l: number): Rgb => {
  const c = (1 - Math.abs((2 * l) / 100 - 1)) * (s / 100);
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l / 100 - c / 2;
  const seg: Rgb[] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]];
  return seg[Math.floor(h / 60) % 6].map((v) => Math.round((v + m) * 255)) as Rgb;
};
const lum = ([r, g, b]: Rgb) => {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const WHITE = hex('#ffffff');
const LIGHT_BG = hex('#f7f7f5');
const DARK_BG = hsl(140, 7, 6);
const DARK_CARD = hsl(140, 6, 10);

describe('contrast tokens dec22', () => {
  it('light text pairs pass AA normal text', () => {
    expect(ratio(hsl(140, 8, 34), WHITE)).toBeGreaterThanOrEqual(4.5); // muted on card
    expect(ratio(hsl(140, 8, 34), LIGHT_BG)).toBeGreaterThanOrEqual(4.5); // muted on bg
    expect(ratio(hex('#465349'), WHITE)).toBeGreaterThanOrEqual(4.5); // cd-muted/placeholder
    expect(ratio(WHITE, hsl(142, 76, 25))).toBeGreaterThanOrEqual(4.5); // primary button
    expect(ratio(hsl(142, 76, 25), WHITE)).toBeGreaterThanOrEqual(4.5); // primary text/link
    expect(ratio(WHITE, hsl(0, 72, 45))).toBeGreaterThanOrEqual(4.5); // destructive button
    expect(ratio(hsl(0, 72, 45), WHITE)).toBeGreaterThanOrEqual(4.5); // destructive text
  });

  it('dark text pairs pass AA normal text', () => {
    expect(ratio(hsl(140, 8, 72), DARK_CARD)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hsl(140, 8, 72), DARK_BG)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex('#b7c2ba'), DARK_CARD)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hsl(0, 0, 9), hsl(142, 71, 45))).toBeGreaterThanOrEqual(4.5); // primary button
    expect(ratio(hsl(0, 80, 68), DARK_CARD)).toBeGreaterThanOrEqual(4.5); // destructive text
    expect(ratio(hsl(0, 0, 9), hsl(0, 80, 68))).toBeGreaterThanOrEqual(4.5); // destructive button
  });

  it('meaningful input borders pass AA non-text 3:1', () => {
    expect(ratio(hsl(140, 8, 52), WHITE)).toBeGreaterThanOrEqual(3);
    expect(ratio(hsl(140, 8, 52), LIGHT_BG)).toBeGreaterThanOrEqual(3);
    expect(ratio(hsl(140, 8, 42), DARK_CARD)).toBeGreaterThanOrEqual(3);
    expect(ratio(hsl(140, 8, 42), DARK_BG)).toBeGreaterThanOrEqual(3);
  });

  it('semantic status text tokens pass on card both themes', () => {
    for (const h of ['#92400e', '#854d0e', '#9a3412', '#166534', '#065f46', '#b91c1c', '#1d4ed8', '#7e22ce', '#be185d']) {
      expect(ratio(hex(h), WHITE)).toBeGreaterThanOrEqual(4.5);
    }
    for (const h of ['#fbbf24', '#facc15', '#fb923c', '#4ade80', '#34d399', '#f87171', '#60a5fa', '#c084fc', '#f472b6']) {
      expect(ratio(hex(h), DARK_CARD)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('premium.css carries the contrast block and placeholder rule', () => {
    expect(css).toContain('--muted-foreground:140 8% 34%');
    expect(css).toContain('--muted-foreground:140 8% 72%');
    expect(css).toContain('--input:140 8% 52%');
    expect(css).toContain('--input:140 8% 42%');
    expect(css).toContain('input::placeholder,textarea::placeholder{color:var(--cd-muted);opacity:1}');
    expect(css).toContain('.text-amber-400,.text-amber-500');
  });
});
