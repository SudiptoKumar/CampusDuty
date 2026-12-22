import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Dark contrast round 2 (2026-12-22): dialogs/sheets white, dashboard
// grey-on-black, Mini Store cards invisible, Notes search white-on-
// light. Ratios computed, not copied.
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

const BG = hsl(140, 7, 6);
const CARD = hsl(140, 6, 13);
const POPOVER = hsl(140, 6, 14);
const MUTED_BG = hsl(140, 6, 18);
const FG = hsl(140, 10, 96);
const MUTED_FG = hsl(140, 8, 72);
const BORDER = hsl(140, 6, 34);

describe('dark contrast round2 dec22', () => {
  it('dialog/sheet/popover ink passes AA on the raised surface', () => {
    expect(ratio(FG, POPOVER)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(MUTED_FG, POPOVER)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(POPOVER, BG)).toBeGreaterThan(1.2); // sheet lifts off page
  });

  it('dashboard cd-card is on the green-black ladder, ink passes', () => {
    expect(ratio(hex('#f4f6f4'), hex('#1c211d'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex('#b7c2ba'), hex('#1c211d'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex('#4a564d'), hex('#1c211d'))).toBeGreaterThanOrEqual(2);
  });

  it('Mini Store card fill and full border separate from page', () => {
    expect(ratio(CARD, BG)).toBeGreaterThan(1.15); // was 1.10 at 10%
    expect(ratio(BORDER, CARD)).toBeGreaterThanOrEqual(2); // /50 was 1.25
    expect(ratio(FG, CARD)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(MUTED_FG, CARD)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(MUTED_FG, MUTED_BG)).toBeGreaterThanOrEqual(4.5); // chips
  });

  it('Notes search typed text and placeholder pass on input surface', () => {
    expect(ratio(FG, BG)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(hex('#b7c2ba'), BG)).toBeGreaterThanOrEqual(4.5);
  });

  it('premium.css pins surfaces with :root.dark specificity', () => {
    expect(css).toContain(':root.dark{');
    expect(css).toContain('--cd-surface:#1c211d');
    expect(css).toContain('--card:140 6% 13%');
    expect(css).toContain('--popover:140 6% 14%');
    expect(css).toContain('.dark [role="dialog"]:not(.bg-sidebar)');
    expect(css).toContain('.dark .border-border\\/50{border-color:hsl(var(--border))}');
    expect(css).toContain('.dark input.bg-background');
  });
});
