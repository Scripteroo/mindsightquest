import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Cloudflare Workers static assets (README, Deploy): Workers Builds runs `npm run build`, then
 * `npx wrangler deploy` with this config. The built headers are checked in e2e/deploy.spec.ts.
 */

const ROOT = resolve(import.meta.dirname, '../..');

interface WranglerConfig {
  name?: string;
  main?: string;
  compatibility_date?: string;
  send_metrics?: boolean;
  assets?: { directory?: string; not_found_handling?: string; binding?: string };
}

/** wrangler.jsonc, read with TypeScript's JSONC parser (comments, trailing commas). */
function wranglerConfig(): WranglerConfig {
  const file = resolve(ROOT, 'wrangler.jsonc');
  const result = ts.parseConfigFileTextToJson(file, readFileSync(file, 'utf8'));
  if (result.error !== undefined) {
    throw new Error(ts.flattenDiagnosticMessageText(result.error.messageText, '\n'));
  }
  return result.config as WranglerConfig;
}

describe('wrangler.jsonc', () => {
  it('serves the Vite build output as static assets', () => {
    const config = wranglerConfig();
    expect(config.name).toBe('mindsightquest');
    expect(config.assets?.directory).toBe('./dist');
    expect(config.compatibility_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('has no Worker script and no SPA fallback (routes are hash-based)', () => {
    const config = wranglerConfig();
    expect(config.main).toBeUndefined();
    expect(config.assets?.binding).toBeUndefined();
    expect(config.assets?.not_found_handling ?? 'none').toBe('none');
  });

  it('turns off Wrangler telemetry', () => {
    expect(wranglerConfig().send_metrics).toBe(false);
  });

  it('is deployed by a wrangler pinned to an exact version', () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as {
      devDependencies?: Record<string, string>;
    };
    expect(pkg.devDependencies?.['wrangler']).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
