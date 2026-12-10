import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Architecture guard. Mirrors the ESLint `no-restricted-imports` boundaries, but resolves
 * relative paths properly, so it catches anything the lint glob patterns might miss.
 */

const ROOT = resolve(import.meta.dirname, '../..');

const MODULES = [
  'rng',
  'modes',
  'session',
  'scoring',
  'persistence',
  'audio',
  'pwa',
  'ui',
] as const;
type Mod = (typeof MODULES)[number];

/** Which other src modules each module may import. */
const ALLOWED: Record<Mod, readonly Mod[]> = {
  rng: [],
  modes: [],
  session: ['rng', 'modes'],
  scoring: ['modes', 'session'],
  persistence: ['modes', 'session', 'scoring'],
  audio: ['modes'], // never `session`: audio must not be able to reach a target
  pwa: [],
  ui: ['rng', 'modes', 'session', 'scoring', 'persistence', 'audio', 'pwa'],
};

/** Pure modules may not depend on any npm package or virtual module. */
const NO_PACKAGES: ReadonlySet<Mod> = new Set([
  'rng',
  'modes',
  'session',
  'scoring',
  'persistence',
  'audio',
]);

/** Specific files a module may not import even though the module is allowed. */
const FORBIDDEN_FILES: Partial<Record<Mod, readonly string[]>> = {
  // The engine receives a RandomSource; only the composition root builds the crypto source.
  session: ['src/rng/crypto-source'],
};

const isMod = (s: string | undefined): s is Mod => MODULES.includes(s as Mod);

/** Module of a repo-relative posix path: a Mod, 'root' (e.g. src/main.tsx), or null (outside src). */
function moduleOf(repoPath: string): Mod | 'root' | null {
  const parts = repoPath.split('/');
  if (parts[0] !== 'src') return null;
  if (parts.length === 2) return 'root';
  const mod = parts[1];
  return isMod(mod) ? mod : 'root';
}

const stripExt = (p: string) => p.replace(/\.(tsx?|jsx?|mjs)$/, '').replace(/\/index$/, '');

/** Returns a violation message, or null if `specifier` is allowed from `fromFile`. */
export function checkImport(fromFile: string, specifier: string): string | null {
  const fromMod = moduleOf(fromFile);
  if (fromMod === null) return null; // only src/ is constrained

  const isRelative = specifier.startsWith('.') || specifier.startsWith('/');
  if (!isRelative) {
    if (fromMod !== 'root' && NO_PACKAGES.has(fromMod)) {
      return `${fromFile}: src/${fromMod} must not import package "${specifier}"`;
    }
    return null;
  }

  const target = posix.normalize(posix.join(posix.dirname(fromFile), specifier));
  const toMod = moduleOf(target);

  if (toMod === null) {
    return `${fromFile}: production code must not import outside src/ ("${specifier}" → ${target})`;
  }
  if (/(^|\/)seeded-rng/.test(target)) {
    return `${fromFile}: production code must not import the seeded RNG`;
  }
  if (fromMod === 'root') return null;
  if (toMod === 'root') {
    return `${fromFile}: modules must not import the composition root (${target})`;
  }
  if (toMod !== fromMod && !ALLOWED[fromMod].includes(toMod)) {
    return `${fromFile}: src/${fromMod} must not import src/${toMod} ("${specifier}")`;
  }
  const forbidden = FORBIDDEN_FILES[fromMod] ?? [];
  if (forbidden.includes(stripExt(target))) {
    return `${fromFile}: src/${fromMod} must not import ${target}`;
  }
  return null;
}

const IMPORT_RES = [
  /\bfrom\s*['"]([^'"]+)['"]/g,
  /\bimport\s*['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

export function specifiersIn(source: string): string[] {
  const out = new Set<string>();
  for (const re of IMPORT_RES) {
    for (const m of source.matchAll(re)) {
      if (m[1] !== undefined) out.add(m[1]);
    }
  }
  return [...out];
}

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && /\.(tsx?|jsx?|mjs)$/.test(e.name))
    .map((e) => join(e.parentPath, e.name));
}

describe('import boundary checker (self-test)', () => {
  it.each([
    ['src/session/engine.ts', '../tests/support/seeded-rng'],
    ['src/session/engine.ts', '../../tests/support/seeded-rng'],
    ['src/ui/app/App.tsx', '../../../e2e/helpers'],
    ['src/audio/prompt.ts', '../session/engine'],
    ['src/session/engine.ts', '../ui/app/App'],
    ['src/session/engine.ts', '../rng/crypto-source'],
    ['src/rng/random-source.ts', '../modes/registry'],
    ['src/scoring/wilson.ts', '../persistence/store'],
    ['src/session/engine.ts', 'preact'],
    ['src/ui/app/App.tsx', '../../main'],
  ])('flags %s → %s', (from, spec) => {
    expect(checkImport(from, spec)).not.toBeNull();
  });

  it.each([
    ['src/session/engine.ts', '../rng/random-source'],
    ['src/session/engine.ts', '../modes/registry'],
    ['src/session/engine.ts', './types'],
    ['src/audio/prompt.ts', '../modes/types'],
    ['src/ui/app/App.tsx', '../../session/engine'],
    ['src/ui/app/App.tsx', 'preact'],
    ['src/main.tsx', './rng/crypto-source'],
    ['src/main.tsx', './ui/app/App'],
  ])('allows %s → %s', (from, spec) => {
    expect(checkImport(from, spec)).toBeNull();
  });

  it('extracts static, side-effect, dynamic and type imports', () => {
    const src = [
      "import { a } from './a';",
      "import type { B } from '../b';",
      "import './c.css';",
      "const d = await import('./d');",
      "export * from './e';",
    ].join('\n');
    expect(specifiersIn(src).sort()).toEqual(['../b', './a', './c.css', './d', './e']);
  });
});

describe('src/ respects module boundaries', () => {
  it('has no boundary violations', () => {
    const files = listSourceFiles(join(ROOT, 'src'));
    expect(files.length).toBeGreaterThan(0);

    const violations = files.flatMap((abs) => {
      const rel = relative(ROOT, abs).split(sep).join('/');
      return specifiersIn(readFileSync(abs, 'utf8'))
        .map((spec) => checkImport(rel, spec))
        .filter((v): v is string => v !== null);
    });

    expect(violations).toEqual([]);
  });
});
