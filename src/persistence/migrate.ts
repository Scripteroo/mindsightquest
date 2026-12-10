import { chanceBaseline } from '../modes/baseline';
import { poolFor } from '../modes/registry';
import type { PoolSnapshot, TargetDef } from '../modes/types';
import type { Choice, LockedTrial, SessionStatus } from '../session/types';
import {
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  isObject,
  type LegacyInfo,
  type StoredSession,
} from './schema';

/**
 * Migrator chain. Version 0 is the unversioned shape an earlier prototype used (no
 * `schemaVersion`; one mode whose "levels" were Colors, Shapes and Zener). No real prototype
 * data exists, so v0 is defined by the SPEC's description and the fixtures in
 * tests/unit/persistence/fixtures (decision 44). Each step turns version N into N + 1; the
 * result is validated by parseEnvelope.
 */

export type MigrationResult =
  | { readonly kind: 'current'; readonly data: unknown }
  | { readonly kind: 'migrated'; readonly from: number; readonly data: unknown }
  /** Written by a newer app: open read-only, never overwrite. */
  | { readonly kind: 'future'; readonly version: number }
  | { readonly kind: 'unrecognized' };

type Migrator = (data: Readonly<Record<string, unknown>>) => Record<string, unknown>;

const MIGRATORS: Readonly<Record<number, Migrator>> = {
  0: migrateV0toV1,
};

/** The version of a parsed blob: its `schemaVersion`, 0 for the prototype shape, else null. */
export function versionOf(data: unknown): number | null {
  if (!isObject(data)) return null;
  const v = data['schemaVersion'];
  if (v === undefined) return Array.isArray(data['sessions']) ? 0 : null;
  return Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null;
}

export function migrate(data: unknown): MigrationResult {
  const from = versionOf(data);
  if (from === null || !isObject(data)) return { kind: 'unrecognized' };
  if (from > SCHEMA_VERSION) return { kind: 'future', version: from };
  if (from === SCHEMA_VERSION) return { kind: 'current', data };
  let current: Readonly<Record<string, unknown>> = data;
  for (let v = from; v < SCHEMA_VERSION; v += 1) {
    const step = MIGRATORS[v];
    if (step === undefined) return { kind: 'unrecognized' };
    current = step(current);
  }
  return { kind: 'migrated', from, data: current };
}

/* ---------- v0 (prototype) → v1 ---------- */

const slug = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const norm = (label: string) => label.trim().toLowerCase();

function legacyPool(level: string, options: readonly string[]): PoolSnapshot | null {
  const targets: TargetDef[] = [];
  for (const label of options) {
    const base = slug(label);
    if (base === '' || targets.some((t) => norm(t.label) === norm(label))) return null;
    let id = base;
    for (let n = 2; targets.some((t) => t.id === id); n += 1) id = `${base}-${String(n)}`;
    targets.push({ id, label: label.trim() });
  }
  return { modeId: `legacy-${slug(level) || 'level'}`, levelId: null, targets };
}

function legacyInfo(level: string, size: number): LegacyInfo {
  const name = norm(level);
  if (name === 'colors' || name === 'colours') {
    return {
      label: `Colors — earlier version (${String(size)} colors)`,
      source: `prototype-${name}`,
    };
  }
  const title = level.trim().charAt(0).toUpperCase() + level.trim().slice(1);
  return { label: `${title} — earlier version`, source: `prototype-${slug(level) || 'level'}` };
}

/** True when the prototype's options are exactly the current Zener symbols (any order/case). */
function matchesCurrentZener(options: readonly string[]): boolean {
  const zener = poolFor('zener', null).targets.map((t) => norm(t.label));
  const given = options.map(norm);
  return given.length === zener.length && new Set(given).size === zener.length
    ? zener.every((l) => given.includes(l))
    : false;
}

/** One prototype session in the current shape, or null if it can't be read faithfully. */
export function migrateV0Session(x: unknown, index: number): StoredSession | null {
  if (!isObject(x)) return null;
  const { level, options, date, trials } = x;
  if (typeof level !== 'string' || typeof date !== 'string' || !Array.isArray(trials)) {
    return null;
  }
  if (!Array.isArray(options) || options.length < 2) return null;
  if (!options.every((o): o is string => typeof o === 'string')) return null;

  // Zener-as-level becomes the Zener mode only when its pool is exactly today's Zener pool.
  // Everything else (four basic colors, Shapes, other levels) stays a read-only legacy session
  // with its own pool, so it is never relabeled as a current level.
  const isZener = norm(level) === 'zener' && matchesCurrentZener(options);
  const pool = isZener ? poolFor('zener', null) : legacyPool(level, options);
  if (pool === null) return null;
  const idFor = (label: unknown): string | undefined =>
    typeof label === 'string'
      ? pool.targets.find((t) => norm(t.label) === norm(label))?.id
      : undefined;

  const locked: LockedTrial[] = [];
  for (const raw of trials as unknown[]) {
    if (!isObject(raw)) return null;
    const targetId = idFor(raw['target']);
    if (targetId === undefined) return null;
    const guess = raw['guess'];
    let choice: Choice;
    if (guess === null || (typeof guess === 'string' && norm(guess) === 'pass')) {
      choice = { kind: 'pass' };
    } else {
      const answer = idFor(guess);
      if (answer === undefined) return null;
      choice = { kind: 'answer', targetId: answer };
    }
    const c = raw['confidence'];
    const confidence =
      choice.kind === 'answer' && (c === 1 || c === 2 || c === 3 || c === 4 || c === 5) ? c : null;
    const time = raw['time'];
    locked.push({
      index: locked.length,
      targetId,
      choice,
      confidence,
      lockedAt: typeof time === 'string' ? time : date,
    });
  }

  const plannedRaw = x['planned'];
  const plannedTrials =
    Number.isSafeInteger(plannedRaw) && (plannedRaw as number) >= locked.length
      ? (plannedRaw as number)
      : locked.length;
  const status: SessionStatus = locked.length >= plannedTrials ? 'complete' : 'incomplete';
  const id = x['id'];
  const notes = x['notes'];
  const session: StoredSession = {
    id: typeof id === 'string' && id !== '' ? id : `prototype-${String(index + 1)}`,
    pool,
    baseline: chanceBaseline(pool.targets.length),
    protocol: x['protocol'] === 'blind' ? 'blind' : 'practice',
    plannedTrials,
    status,
    startedAt: date,
    endedAt: locked.at(-1)?.lockedAt ?? date,
    trials: locked,
    schemaVersion: SCHEMA_VERSION,
    appVersion: 'prototype',
    notes: typeof notes === 'string' ? notes : '',
  };
  return isZener ? session : { ...session, legacy: legacyInfo(level, pool.targets.length) };
}

function migrateV0toV1(data: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const sessions: StoredSession[] = [];
  const unreadable: unknown[] = [];
  const raw = Array.isArray(data['sessions']) ? (data['sessions'] as unknown[]) : [];
  raw.forEach((item, i) => {
    const session = migrateV0Session(item, i);
    if (session === null || sessions.some((s) => s.id === session.id)) unreadable.push(item);
    else sessions.push(session);
  });
  return { schemaVersion: 1, sessions, settings: DEFAULT_SETTINGS, unreadable };
}
