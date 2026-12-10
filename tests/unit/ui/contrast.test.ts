import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * WCAG AA contrast for the color tokens in src/ui/styles/tokens.css: 4.5:1 for text (the app
 * has no text that only ever appears large), 3:1 for boundaries of controls, focus rings and
 * meaningful graphics (WCAG 1.4.11). Every color token must be listed under at least one role
 * below, so a new token can't skip the check.
 */

const css = readFileSync(resolve(import.meta.dirname, '../../../src/ui/styles/tokens.css'), 'utf8');

function tokens(source: string): Map<string, string> {
  const raw = new Map<string, string>();
  for (const m of source.matchAll(/(--color-[\w-]+):\s*([^;]+);/g)) {
    const [, name, value] = m;
    if (name !== undefined && value !== undefined) raw.set(name, value.trim());
  }
  const resolved = new Map<string, string>();
  const get = (name: string, depth = 0): string => {
    const value = raw.get(name);
    if (value === undefined || depth > 10) throw new Error(`Unknown token ${name}`);
    const ref = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    return ref === undefined ? value.toLowerCase() : get(ref, depth + 1);
  };
  for (const name of raw.keys()) resolved.set(name, get(name));
  return resolved;
}

const TOKENS = tokens(css);

function color(token: string): string {
  const value = TOKENS.get(token);
  if (value === undefined || !/^#[0-9a-f]{6}$/.test(value)) {
    throw new Error(`${token} must be a 6-digit hex color, got ${String(value)}`);
  }
  return value;
}

/** WCAG 2.x relative luminance and contrast ratio. */
function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Every surface text or a control can sit on. */
const BACKGROUNDS = [
  '--color-bg',
  '--color-surface',
  '--color-ivory',
  '--color-ivory-deep',
  '--color-paper',
  '--color-chartreuse',
  '--color-chartreuse-soft',
  '--color-accent',
];

/** Text colors used on those surfaces (body, muted hints, error and quiet-button text, "Notes saved"). */
const TEXT = [
  '--color-text',
  '--color-forest',
  '--color-text-muted',
  '--color-forest-muted',
  '--color-terracotta-deep',
  '--color-forest-soft',
];

/** Filled buttons: [text, fill]. */
const FILLED: readonly (readonly [string, string])[] = [
  ['--color-ivory', '--color-forest'], // primary button, skip link
  ['--color-ivory', '--color-forest-soft'], // primary button, hover
];

/** Control boundaries, focus rings, selected borders and the results scale's markers. */
const BOUNDARIES = [
  '--color-focus',
  '--color-terracotta',
  '--color-control-border',
  '--color-control-line',
  '--color-forest',
  '--color-forest-soft',
];

/** Decorative only (dividers between sections); never a control boundary or text. */
const DECORATIVE = ['--color-line'];

const AA_TEXT = 4.5;
const AA_NON_TEXT = 3;

describe('color tokens meet WCAG AA contrast', () => {
  it('reads every token from tokens.css', () => {
    expect(TOKENS.size).toBeGreaterThanOrEqual(15);
    for (const name of TOKENS.keys()) color(name);
  });

  it('every color token has a role (text, background, fill, boundary or decorative)', () => {
    const covered = new Set([
      ...BACKGROUNDS,
      ...TEXT,
      ...FILLED.flat(),
      ...BOUNDARIES,
      ...DECORATIVE,
    ]);
    expect([...TOKENS.keys()].filter((name) => !covered.has(name))).toEqual([]);
  });

  it.each(TEXT.flatMap((fg) => BACKGROUNDS.map((bg) => [fg, bg] as const)))(
    'text %s on %s ≥ 4.5:1',
    (fg, bg) => {
      expect(contrast(color(fg), color(bg))).toBeGreaterThanOrEqual(AA_TEXT);
    },
  );

  it.each(FILLED)('text %s on fill %s ≥ 4.5:1', (fg, bg) => {
    expect(contrast(color(fg), color(bg))).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it.each(BOUNDARIES.flatMap((fg) => BACKGROUNDS.map((bg) => [fg, bg] as const)))(
    'boundary %s on %s ≥ 3:1',
    (fg, bg) => {
      expect(contrast(color(fg), color(bg))).toBeGreaterThanOrEqual(AA_NON_TEXT);
    },
  );

  it('the decorative divider really is too light for a boundary (so it must stay decorative)', () => {
    expect(contrast(color('--color-line'), color('--color-surface'))).toBeLessThan(AA_NON_TEXT);
  });

  it('computes known reference ratios', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });
});
