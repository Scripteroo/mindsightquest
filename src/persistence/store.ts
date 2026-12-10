import type { SessionRecord } from '../session/types';
import { isQuotaError, type StorageBackend } from './backend';
import { envelopeToJson } from './export';
import { migrate } from './migrate';
import {
  BACKUP_KEY_PREFIX,
  SCHEMA_VERSION,
  STORAGE_KEY,
  emptyEnvelope,
  isObject,
  parseEnvelope,
  parseSession,
  parseSettings,
  type Envelope,
  type StoredSession,
  type StoredSettings,
} from './schema';

/** Whether the device can keep what the app writes. The UI must never say "saved" otherwise. */
export type StorageHealth =
  | { readonly kind: 'ok' }
  /** Storage can't be read or written at all (blocked, disabled, private mode). */
  | { readonly kind: 'unavailable' }
  /** The last write ran out of space. */
  | { readonly kind: 'full' }
  /** Data written by a newer version of the app: shown read-only, never overwritten. */
  | { readonly kind: 'read-only'; readonly reason: 'newer-version'; readonly version: number }
  /** Stored data couldn't be read and couldn't be backed up, so it is left untouched. */
  | { readonly kind: 'read-only'; readonly reason: 'unreadable' }
  /**
   * Data from an earlier version that couldn't be backed up before converting: shown converted,
   * but the original is left untouched and nothing is written.
   */
  | { readonly kind: 'read-only'; readonly reason: 'not-migrated' };

export type StoreNotice =
  /** Stored data couldn't be read; a copy was kept under `backupKey` and history starts empty. */
  | { readonly kind: 'recovered'; readonly backupKey: string }
  /** Prototype (or older) data was converted; the original is kept under `backupKey`. */
  | { readonly kind: 'migrated'; readonly from: number; readonly backupKey: string }
  /** Some stored sessions couldn't be read; they are kept verbatim and included in JSON export. */
  | { readonly kind: 'unreadable-sessions'; readonly count: number }
  /** Sessions left in progress (reload, closed tab) were kept as Incomplete. */
  | { readonly kind: 'finalized'; readonly count: number };

export type WriteResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'unavailable' | 'full' | 'read-only' };

export interface StoreSnapshot {
  readonly sessions: readonly StoredSession[];
  readonly settings: StoredSettings;
  readonly health: StorageHealth;
  readonly notices: readonly StoreNotice[];
  /** Sessions kept in memory for this visit but not (yet) written to the device. */
  readonly unsaved: ReadonlySet<string>;
  readonly backupKeys: readonly string[];
}

export interface StoreOptions {
  readonly appVersion: string;
  readonly now: () => Date;
}

const READ_ONLY: WriteResult = { ok: false, reason: 'read-only' };

/**
 * All stored data: one versioned envelope, rewritten whole on every change (sessions are a few
 * KB). Loading migrates older data, backs up anything unreadable, and turns sessions left in
 * progress into Incomplete records. Nothing here ever holds an unlocked trial: callers save
 * `SessionEngine.checkpoint()` output only (decision 10).
 */
export class SessionStore {
  readonly #backend: StorageBackend | null;
  readonly #options: StoreOptions;
  #envelope: Envelope = emptyEnvelope();
  #health: StorageHealth = { kind: 'ok' };
  /** False when the stored data couldn't be read: writing would overwrite what we never saw. */
  #canWrite = true;
  #notices: StoreNotice[] = [];
  #unsaved = new Set<string>();
  /** Stored text left untouched (newer version, or a migration held back); JSON export returns it as is. */
  #untouchedRaw: string | null = null;
  #snapshot: StoreSnapshot | null = null;

  constructor(backend: StorageBackend | null, options: StoreOptions) {
    this.#backend = backend;
    this.#options = options;
    this.#load();
  }

  snapshot(): StoreSnapshot {
    this.#snapshot ??= {
      sessions: this.#envelope.sessions,
      settings: this.#envelope.settings,
      health: this.#health,
      notices: this.#notices,
      unsaved: new Set(this.#unsaved),
      backupKeys: this.#backupKeys(),
    };
    return this.#snapshot;
  }

  /** Insert or update a session from an engine checkpoint, keeping its notes. */
  saveSession(record: SessionRecord): WriteResult {
    const existing = this.#envelope.sessions.find((s) => s.id === record.id);
    if (existing?.legacy !== undefined) return READ_ONLY;
    const stored: StoredSession = {
      id: record.id,
      pool: record.pool,
      baseline: record.baseline,
      protocol: record.protocol,
      plannedTrials: record.plannedTrials,
      status: record.status,
      startedAt: record.startedAt,
      endedAt: record.endedAt,
      trials: record.trials,
      schemaVersion: SCHEMA_VERSION,
      appVersion: this.#options.appVersion,
      notes: existing?.notes ?? '',
    };
    const sessions =
      existing === undefined
        ? [...this.#envelope.sessions, stored]
        : this.#envelope.sessions.map((s) => (s.id === record.id ? stored : s));
    // Results stay visible for this visit even if the device can't keep them.
    const result = this.#write({ ...this.#envelope, sessions }, { applyOnFailure: true });
    if (!result.ok) this.#unsaved.add(record.id);
    this.#changed();
    return result;
  }

  setNotes(id: string, notes: string): WriteResult {
    const session = this.#envelope.sessions.find((s) => s.id === id);
    if (session === undefined || session.legacy !== undefined) return READ_ONLY;
    const sessions = this.#envelope.sessions.map((s) => (s.id === id ? { ...s, notes } : s));
    return this.#commit({ ...this.#envelope, sessions });
  }

  deleteSession(id: string): WriteResult {
    const sessions = this.#envelope.sessions.filter((s) => s.id !== id);
    const result = this.#commit({ ...this.#envelope, sessions });
    if (result.ok) this.#unsaved.delete(id);
    return result;
  }

  /** Deletes every session, unreadable entry and backup copy. Settings are kept. */
  clearAll(): WriteResult {
    const result = this.#commit({ ...this.#envelope, sessions: [], unreadable: [] });
    if (!result.ok) return result;
    try {
      for (const key of this.#backupKeys()) this.#backend?.removeItem(key);
    } catch {
      // The sessions are gone; a backup that can't be removed is reported by the UI.
    }
    this.#notices = [];
    this.#unsaved.clear();
    this.#changed();
    return result;
  }

  saveSettings(settings: StoredSettings): WriteResult {
    const result = this.#write({ ...this.#envelope, settings }, { applyOnFailure: true });
    this.#changed();
    return result;
  }

  /** The full envelope as JSON (for a newer version's data: the stored text, unchanged). */
  exportJson(): string {
    return this.#untouchedRaw ?? envelopeToJson(this.#envelope, this.#backups());
  }

  /* ---------- internals ---------- */

  #changed(): void {
    this.#snapshot = null;
  }

  #commit(next: Envelope): WriteResult {
    const result = this.#write(next, { applyOnFailure: false });
    this.#changed();
    return result;
  }

  #write(next: Envelope, { applyOnFailure }: { applyOnFailure: boolean }): WriteResult {
    let result: WriteResult;
    if (this.#health.kind === 'read-only') result = READ_ONLY;
    else if (this.#backend === null || !this.#canWrite) {
      result = { ok: false, reason: 'unavailable' };
    } else {
      try {
        this.#backend.setItem(STORAGE_KEY, JSON.stringify(next));
        this.#health = { kind: 'ok' };
        this.#unsaved.clear();
        result = { ok: true };
      } catch (error) {
        const full = isQuotaError(error);
        this.#health = full ? { kind: 'full' } : { kind: 'unavailable' };
        result = { ok: false, reason: full ? 'full' : 'unavailable' };
      }
    }
    if (result.ok || applyOnFailure) this.#envelope = next;
    return result;
  }

  #backupKeys(): string[] {
    if (this.#backend === null || !this.#canWrite) return [];
    try {
      return this.#backend
        .keys()
        .filter((k) => k.startsWith(BACKUP_KEY_PREFIX))
        .sort();
    } catch {
      return [];
    }
  }

  #backups(): { key: string; raw: string }[] {
    const out: { key: string; raw: string }[] = [];
    for (const key of this.#backupKeys()) {
      try {
        const raw = this.#backend?.getItem(key);
        if (typeof raw === 'string') out.push({ key, raw });
      } catch {
        // Unreadable backups are skipped in export; they stay on the device.
      }
    }
    return out;
  }

  /** Copies `raw` to a new backup key. Returns the key, or null if it couldn't be written. */
  #backup(reason: 'unreadable' | 'pre-migration', raw: string): string | null {
    if (this.#backend === null) return null;
    const base = `${BACKUP_KEY_PREFIX}${reason}:${this.#options.now().toISOString()}`;
    try {
      let key = base;
      for (let n = 2; this.#backend.getItem(key) !== null; n += 1) key = `${base}-${String(n)}`;
      this.#backend.setItem(key, raw);
      return key;
    } catch {
      return null;
    }
  }

  #load(): void {
    if (this.#backend === null) {
      this.#health = { kind: 'unavailable' };
      this.#canWrite = false;
      return;
    }
    let raw: string | null;
    try {
      raw = this.#backend.getItem(STORAGE_KEY);
    } catch {
      this.#health = { kind: 'unavailable' };
      this.#canWrite = false;
      return;
    }
    if (raw === null) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.#recover(raw);
      return;
    }

    const migration = migrate(parsed);
    let envelope: Envelope | null = null;
    let mustWrite = false;
    switch (migration.kind) {
      case 'future':
        this.#openFuture(parsed, raw, migration.version);
        return;
      case 'unrecognized':
        this.#recover(raw);
        return;
      case 'current':
        envelope = parseEnvelope(migration.data);
        break;
      case 'migrated':
        envelope = parseEnvelope(migration.data);
        if (envelope !== null) {
          // Never replace the original without a copy of it (decision 49).
          const backupKey = this.#backup('pre-migration', raw);
          if (backupKey === null) {
            this.#health = { kind: 'read-only', reason: 'not-migrated' };
            this.#canWrite = false;
            this.#untouchedRaw = raw;
          } else {
            this.#notices.push({ kind: 'migrated', from: migration.from, backupKey });
            mustWrite = true;
          }
        }
        break;
    }
    if (envelope === null) {
      this.#recover(raw);
      return;
    }

    // Sessions left in progress (reload, closed tab, crash) become Incomplete with their
    // locked trials only (decision 9).
    let finalized = 0;
    const sessions = envelope.sessions.map((s) => {
      if (s.status !== 'in-progress') return s;
      finalized += 1;
      return {
        ...s,
        status: 'incomplete' as const,
        endedAt: s.trials.at(-1)?.lockedAt ?? s.startedAt,
      };
    });
    if (finalized > 0) {
      this.#notices.push({ kind: 'finalized', count: finalized });
      mustWrite = true;
    }
    if (envelope.unreadable.length > 0) {
      this.#notices.push({ kind: 'unreadable-sessions', count: envelope.unreadable.length });
    }
    this.#envelope = { ...envelope, sessions };
    if (mustWrite) this.#write(this.#envelope, { applyOnFailure: true });
  }

  /** Unreadable data: keep a verbatim copy before anything can replace it. */
  #recover(raw: string): void {
    const backupKey = this.#backup('unreadable', raw);
    if (backupKey === null) {
      this.#health = { kind: 'read-only', reason: 'unreadable' };
      return;
    }
    this.#notices.push({ kind: 'recovered', backupKey });
  }

  #openFuture(parsed: unknown, raw: string, version: number): void {
    this.#health = { kind: 'read-only', reason: 'newer-version', version };
    this.#untouchedRaw = raw;
    if (!isObject(parsed)) return;
    // Best effort: show whatever still reads as a current session. Nothing is written.
    const sessions = Array.isArray(parsed['sessions'])
      ? (parsed['sessions'] as unknown[])
          .map(parseSession)
          .filter((s): s is StoredSession => s !== null)
      : [];
    this.#envelope = {
      ...emptyEnvelope(),
      sessions,
      settings: parseSettings(parsed['settings']),
    };
  }
}
