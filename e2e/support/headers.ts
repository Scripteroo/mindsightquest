import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** One rule of a Cloudflare `_headers` file: a URL pattern and the headers it adds. */
export interface HeaderRule {
  readonly pattern: string;
  readonly headers: readonly (readonly [name: string, value: string])[];
}

/**
 * Parses a Cloudflare `_headers` file: `#` comments, an unindented URL pattern, then indented
 * `Name: value` lines. Detached headers (`! Name`) and placeholders are not supported; a line
 * using them throws, so the file cannot silently mean something this parser misses.
 */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: { pattern: string; headers: [string, string][] }[] = [];
  for (const [i, raw] of text.split('\n').entries()) {
    const line = raw.trimEnd();
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    const where = `_headers line ${String(i + 1)}`;
    if (!/^\s/.test(line)) {
      if (!line.startsWith('/') || line.includes(':')) throw new Error(`${where}: unsupported URL`);
      rules.push({ pattern: line, headers: [] });
      continue;
    }
    const rule = rules.at(-1);
    const match = /^\s+([A-Za-z0-9-]+):\s*(.+)$/.exec(line);
    if (rule === undefined || match?.[1] === undefined || match[2] === undefined) {
      throw new Error(`${where}: expected "Name: value" under a URL`);
    }
    rule.headers.push([match[1], match[2]]);
  }
  return rules;
}

/** Reads and parses `<root>/_headers`. */
export function readHeaders(root = 'dist'): HeaderRule[] {
  return parseHeaders(readFileSync(join(root, '_headers'), 'utf8'));
}

function matches(pattern: string, pathname: string): boolean {
  const source = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${source}$`).test(pathname);
}

/**
 * The headers Cloudflare adds to a response for `pathname`: every matching rule applies, and
 * a header set by more than one rule gets their values joined with ", ". Names are lower case.
 */
export function headersFor(rules: readonly HeaderRule[], pathname: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of rules) {
    if (!matches(rule.pattern, pathname)) continue;
    for (const [name, value] of rule.headers) {
      const key = name.toLowerCase();
      const previous = out[key];
      out[key] = previous === undefined ? value : `${previous}, ${value}`;
    }
  }
  return out;
}
