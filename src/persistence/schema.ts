import type { PoolSnapshot, TargetDef } from '../modes/types';
import type {
  Choice,
  Confidence,
  LockedTrial,
  Protocol,
  SessionRecord,
  SessionStatus,
} from '../session/types';

/**
 * Stored data, version 1. Everything on the device lives in one versioned envelope under
 * STORAGE_KEY. Bump SCHEMA_VERSION and add a migrator (migrate.ts) for any change to these
 * shapes; never drop or overwrite data that can't be parsed.
 */
export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = 'mindsightquest:data';
/** Copies of data that couldn't be read (or the pre-migration original) live under this prefix. */
export const BACKUP_KEY_PREFIX = 'mindsightquest:backup:';

export const TRIAL_COUNT_OPTIONS = [10, 20, 50] as const;

/** A session from an earlier prototype that doesn't map onto a current mode. Read-only. */
export interface LegacyInfo {
  /** Shown instead of a current mode or level name, e.g. "Colors — earlier version (4 colors)". */
  readonly label: string;
  /** The prototype "level" it came from. */
  readonly source: string;
}

/** A session as stored: the full engine snapshot plus notes and version stamps. */
export interface StoredSession extends SessionRecord {
  readonly schemaVersion: number;
  /** App version that last wrote the session ("prototype" for migrated prototype data). */
  readonly appVersion: string;
  readonly notes: string;
  readonly legacy?: LegacyInfo;
}

/** Setup defaults, remembered on the device. */
export interface StoredSettings {
  readonly protocol: Protocol;
  readonly plannedTrials: number;
  /** Last chosen level per mode (only Colors has more than one). */
  readonly levelByMode: Readonly<Record<string, string | null>>;
  /** Read the prompt (and reveals) aloud when speech synthesis is available. */
  readonly audioPrompt: boolean;
  /** Optional voice answering. Off by default; the microphone is used only while on. */
  readonly voiceAnswering: boolean;
}

export const DEFAULT_SETTINGS: StoredSettings = {
  protocol: 'practice',
  plannedTrials: 20,
  levelByMode: {},
  audioPrompt: true,
  voiceAnswering: false,
};

export interface Envelope {
  readonly schemaVersion: number;
  readonly sessions: readonly StoredSession[];
  readonly settings: StoredSettings;
  /** Stored session entries that couldn't be read. Kept verbatim (and exported), never dropped. */
  readonly unreadable: readonly unknown[];
}

export const emptyEnvelope = (): Envelope => ({
  schemaVersion: SCHEMA_VERSION,
  sessions: [],
  settings: DEFAULT_SETTINGS,
  unreadable: [],
});

/* ---------- Validation (hand-written: persistence imports no packages) ---------- */

type Obj = Readonly<Record<string, unknown>>;

export const isObject = (x: unknown): x is Obj =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

const isString = (x: unknown): x is string => typeof x === 'string';
const isNonEmpty = (x: unknown): x is string => isString(x) && x !== '';
const isInt = (x: unknown): x is number => Number.isSafeInteger(x);
const isProtocol = (x: unknown): x is Protocol => x === 'practice' || x === 'blind';
const isStatus = (x: unknown): x is SessionStatus =>
  x === 'in-progress' || x === 'complete' || x === 'incomplete';
const isConfidence = (x: unknown): x is Confidence =>
  x === 1 || x === 2 || x === 3 || x === 4 || x === 5;

function parseTarget(x: unknown): TargetDef | null {
  if (!isObject(x) || !isNonEmpty(x['id']) || !isNonEmpty(x['label'])) return null;
  const hex = x['hex'];
  if (hex === undefined) return { id: x['id'], label: x['label'] };
  return isString(hex) ? { id: x['id'], label: x['label'], hex } : null;
}

export function parsePool(x: unknown): PoolSnapshot | null {
  if (!isObject(x) || !isNonEmpty(x['modeId'])) return null;
  const levelId = x['levelId'];
  if (levelId !== null && !isNonEmpty(levelId)) return null;
  const raw = x['targets'];
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const targets: TargetDef[] = [];
  for (const item of raw) {
    const t = parseTarget(item);
    if (t === null || targets.some((o) => o.id === t.id)) return null;
    targets.push(t);
  }
  return { modeId: x['modeId'], levelId, targets };
}

function parseChoice(x: unknown, ids: ReadonlySet<string>): Choice | null {
  if (!isObject(x)) return null;
  if (x['kind'] === 'pass') return { kind: 'pass' };
  const targetId = x['targetId'];
  if (x['kind'] === 'answer' && isString(targetId) && ids.has(targetId)) {
    return { kind: 'answer', targetId };
  }
  return null;
}

function parseTrial(x: unknown, ids: ReadonlySet<string>): LockedTrial | null {
  if (!isObject(x) || !isInt(x['index']) || x['index'] < 0) return null;
  const targetId = x['targetId'];
  if (!isString(targetId) || !ids.has(targetId) || !isString(x['lockedAt'])) return null;
  const choice = parseChoice(x['choice'], ids);
  const confidence = x['confidence'];
  if (choice === null || (confidence !== null && !isConfidence(confidence))) return null;
  // A Pass never carries a confidence rating (decision 31).
  if (choice.kind === 'pass' && confidence !== null) return null;
  return { index: x['index'], targetId, choice, confidence, lockedAt: x['lockedAt'] };
}

function parseLegacy(x: unknown): LegacyInfo | null | undefined {
  if (x === undefined) return undefined;
  if (!isObject(x) || !isNonEmpty(x['label']) || !isNonEmpty(x['source'])) return null;
  return { label: x['label'], source: x['source'] };
}

/** A v1 session, or null if any part is missing or inconsistent. Unknown fields are dropped. */
export function parseSession(x: unknown): StoredSession | null {
  if (!isObject(x) || !isNonEmpty(x['id'])) return null;
  const pool = parsePool(x['pool']);
  if (pool === null) return null;
  const { baseline, plannedTrials, startedAt, endedAt } = x;
  if (typeof baseline !== 'number' || Math.abs(baseline - 1 / pool.targets.length) > 1e-12) {
    return null;
  }
  if (!isProtocol(x['protocol']) || !isStatus(x['status'])) return null;
  if (!isInt(plannedTrials) || plannedTrials < 0) return null;
  if (!isString(startedAt) || (endedAt !== null && !isString(endedAt))) return null;
  if (!isInt(x['schemaVersion']) || !isString(x['appVersion']) || !isString(x['notes'])) {
    return null;
  }
  const rawTrials = x['trials'];
  if (!Array.isArray(rawTrials)) return null;
  const ids = new Set(pool.targets.map((t) => t.id));
  const trials: LockedTrial[] = [];
  for (const item of rawTrials) {
    const trial = parseTrial(item, ids);
    if (trial?.index !== trials.length) return null;
    trials.push(trial);
  }
  const legacy = parseLegacy(x['legacy']);
  if (legacy === null) return null;
  const session: StoredSession = {
    id: x['id'],
    pool,
    baseline,
    protocol: x['protocol'],
    plannedTrials,
    status: x['status'],
    startedAt,
    endedAt,
    trials,
    schemaVersion: x['schemaVersion'],
    appVersion: x['appVersion'],
    notes: x['notes'],
  };
  return legacy === undefined ? session : { ...session, legacy };
}

/** Settings are preferences, not results: any invalid field falls back to its default. */
export function parseSettings(x: unknown): StoredSettings {
  if (!isObject(x)) return DEFAULT_SETTINGS;
  const d = DEFAULT_SETTINGS;
  const planned = x['plannedTrials'];
  const levels = x['levelByMode'];
  const levelByMode: Record<string, string | null> = {};
  if (isObject(levels)) {
    for (const [mode, level] of Object.entries(levels)) {
      if (level === null || isString(level)) levelByMode[mode] = level;
    }
  }
  return {
    protocol: isProtocol(x['protocol']) ? x['protocol'] : d.protocol,
    plannedTrials: TRIAL_COUNT_OPTIONS.some((n) => n === planned)
      ? (planned as number)
      : d.plannedTrials,
    levelByMode,
    audioPrompt: typeof x['audioPrompt'] === 'boolean' ? x['audioPrompt'] : d.audioPrompt,
    voiceAnswering:
      typeof x['voiceAnswering'] === 'boolean' ? x['voiceAnswering'] : d.voiceAnswering,
  };
}

/**
 * A v1 envelope. Sessions that fail validation move to `unreadable` (verbatim) rather than
 * being dropped. Returns null if the envelope itself isn't a v1 envelope.
 */
export function parseEnvelope(x: unknown): Envelope | null {
  if (!isObject(x) || x['schemaVersion'] !== SCHEMA_VERSION || !Array.isArray(x['sessions'])) {
    return null;
  }
  const sessions: StoredSession[] = [];
  const kept = x['unreadable'];
  const unreadable: unknown[] = Array.isArray(kept) ? [...(kept as unknown[])] : [];
  const seen = new Set<string>();
  for (const item of x['sessions'] as unknown[]) {
    const session = parseSession(item);
    if (session === null || seen.has(session.id)) unreadable.push(item);
    else {
      seen.add(session.id);
      sessions.push(session);
    }
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    sessions,
    settings: parseSettings(x['settings']),
    unreadable,
  };
}
