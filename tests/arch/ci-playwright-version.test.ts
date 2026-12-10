import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CI runs in the official Playwright container, whose preinstalled browsers match exactly one
 * Playwright release. If @playwright/test moves (e.g. a Dependabot npm bump) without the
 * image tag, e2e fails with "Executable doesn't exist". Bump both in the same PR.
 */

const ROOT = resolve(import.meta.dirname, '../..');

interface LockPackage {
  version?: string;
}
interface Lockfile {
  packages: Record<string, LockPackage | undefined>;
}

function lockedVersion(name: string): string {
  const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8')) as Lockfile;
  const version = lock.packages[`node_modules/${name}`]?.version;
  if (version === undefined) throw new Error(`${name} not found in package-lock.json`);
  return version;
}

function containerTags(): string[] {
  const workflow = readFileSync(resolve(ROOT, '.github/workflows/ci.yml'), 'utf8');
  return [...workflow.matchAll(/mcr\.microsoft\.com\/playwright:v([^\s'"-]+)-/g)].map(
    (m) => m[1] ?? '',
  );
}

describe('CI Playwright container', () => {
  it('uses at least one Playwright image', () => {
    expect(containerTags().length).toBeGreaterThan(0);
  });

  it('matches the locked @playwright/test and playwright-core versions', () => {
    const testVersion = lockedVersion('@playwright/test');
    expect(lockedVersion('playwright-core')).toBe(testVersion);
    for (const tag of containerTags()) {
      expect(tag, 'ci.yml container tag vs package-lock.json @playwright/test').toBe(testVersion);
    }
  });
});
