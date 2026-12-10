import { describe, expect, it } from 'vitest';
import {
  BACKUP_KEY_PREFIX,
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  STORAGE_KEY,
  parseEnvelope,
  type StoredSession,
} from '../../../src/persistence/schema';
import { SessionStore } from '../../../src/persistence/store';
import type { StorageBackend } from '../../../src/persistence/backend';
import { COLORS_PRIMARY, FIXED_NOW, NUMBERS, ZENER } from '../../support/pools';
import { FullBackend, MemoryBackend, blockedBackend } from '../../support/storage';
import { engineRecord } from './fixtures';

const open = (backend: StorageBackend | null, appVersion = '1.2.3') =>
  new SessionStore(backend, { appVersion, now: FIXED_NOW });

const complete = (id = 's1') =>
  engineRecord(COLORS_PRIMARY, {
    id,
    targets: [0, 1, 2, 0],
    answers: ['red', 'blue', 'pass'],
  });

const stored = (backend: MemoryBackend) => parseEnvelope(backend.json(STORAGE_KEY));

describe('SessionStore: round trip', () => {
  it('starts empty with default settings (20 trials, audio on, voice off)', () => {
    const snap = open(new MemoryBackend()).snapshot();
    expect(snap.sessions).toEqual([]);
    expect(snap.settings).toEqual(DEFAULT_SETTINGS);
    expect(snap.settings).toMatchObject({
      plannedTrials: 20,
      audioPrompt: true,
      voiceAnswering: false,
    });
    expect(snap.health).toEqual({ kind: 'ok' });
  });

  it('stores the full snapshot and reads back exactly what it wrote', () => {
    const backend = new MemoryBackend();
    const store = open(backend);
    const record = complete();
    expect(store.saveSession(record)).toEqual({ ok: true });
    expect(
      store.saveSession(
        engineRecord(ZENER, {
          id: 's2',
          targets: [3, 3],
          answers: ['square'],
          end: 'early',
          planned: 10,
        }),
      ),
    ).toEqual({ ok: true });

    const raw = backend.json(STORAGE_KEY) as { schemaVersion: number; sessions: StoredSession[] };
    expect(raw.schemaVersion).toBe(SCHEMA_VERSION);
    expect(raw.sessions[0]).toEqual({
      ...record,
      schemaVersion: SCHEMA_VERSION,
      appVersion: '1.2.3',
      notes: '',
    });
    expect(raw.sessions[0]).toMatchObject({
      pool: COLORS_PRIMARY,
      baseline: 1 / 3,
      protocol: 'practice',
      status: 'complete',
    });
    expect(raw.sessions[1]).toMatchObject({ status: 'incomplete', plannedTrials: 10 });

    const reopened = open(backend).snapshot();
    expect(reopened.sessions).toEqual(store.snapshot().sessions);
    expect(reopened.health).toEqual({ kind: 'ok' });
  });

  it('keeps the stored pool snapshot: later mode changes never rewrite old results', () => {
    const backend = new MemoryBackend();
    // A palette that differs from today's definitions (label and hex).
    const oldPalette = {
      ...COLORS_PRIMARY,
      targets: [
        { id: 'red', label: 'Crimson', hex: '#990000' },
        { id: 'yellow', label: 'Gold', hex: '#ffcc00' },
        { id: 'blue', label: 'Navy', hex: '#000080' },
      ],
    };
    open(backend).saveSession(engineRecord(oldPalette, { targets: [0, 0], answers: ['red'] }));
    const [session] = open(backend).snapshot().sessions;
    expect(session?.pool).toEqual(oldPalette);
    expect(session?.baseline).toBe(1 / 3);
  });

  it('upserts checkpoints of the same session and keeps its notes', () => {
    const backend = new MemoryBackend();
    const store = open(backend);
    const partial = engineRecord(NUMBERS, { targets: [1, 2, 3], answers: ['1'], planned: 10 });
    store.saveSession(partial);
    expect(store.setNotes('s1', 'first try')).toEqual({ ok: true });
    store.saveSession(
      engineRecord(NUMBERS, { targets: [1, 2, 3], answers: ['1', '5'], planned: 10 }),
    );
    const sessions = open(backend).snapshot().sessions;
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.trials).toHaveLength(2);
    expect(sessions[0]?.notes).toBe('first try');
  });
});

describe('SessionStore: notes, delete, clear all, settings', () => {
  it('saves and edits notes', () => {
    const backend = new MemoryBackend();
    const store = open(backend);
    store.saveSession(complete());
    store.setNotes('s1', 'Line one,\n"quoted"');
    expect(open(backend).snapshot().sessions[0]?.notes).toBe('Line one,\n"quoted"');
    store.setNotes('s1', '');
    expect(open(backend).snapshot().sessions[0]?.notes).toBe('');
  });

  it('deletes one session and keeps the rest', () => {
    const backend = new MemoryBackend();
    const store = open(backend);
    store.saveSession(complete('a'));
    store.saveSession(complete('b'));
    expect(store.deleteSession('a')).toEqual({ ok: true });
    expect(
      open(backend)
        .snapshot()
        .sessions.map((s) => s.id),
    ).toEqual(['b']);
  });

  it('clear all removes sessions, unreadable entries and backups but keeps settings', () => {
    const backend = new MemoryBackend({
      [STORAGE_KEY]: JSON.stringify({
        schemaVersion: 1,
        sessions: [{ id: 'broken' }],
        settings: { ...DEFAULT_SETTINGS, plannedTrials: 50 },
        unreadable: [],
      }),
      [`${BACKUP_KEY_PREFIX}unreadable:x`]: 'old junk',
      'other-app:key': 'not ours',
    });
    const store = open(backend);
    store.saveSession(complete());
    expect(store.snapshot().backupKeys).toEqual([`${BACKUP_KEY_PREFIX}unreadable:x`]);
    expect(store.clearAll()).toEqual({ ok: true });
    const after = stored(backend);
    expect(after?.sessions).toEqual([]);
    expect(after?.unreadable).toEqual([]);
    expect(after?.settings.plannedTrials).toBe(50);
    expect(backend.keys().sort()).toEqual(['mindsightquest:data', 'other-app:key']);
    expect(store.snapshot().backupKeys).toEqual([]);
  });

  it('persists settings; invalid stored settings fall back to defaults', () => {
    const backend = new MemoryBackend();
    const settings = {
      protocol: 'blind' as const,
      plannedTrials: 50,
      levelByMode: { colors: 'eight' },
      audioPrompt: false,
      voiceAnswering: true,
    };
    open(backend).saveSettings(settings);
    expect(open(backend).snapshot().settings).toEqual(settings);

    const odd = new MemoryBackend({
      [STORAGE_KEY]: JSON.stringify({
        schemaVersion: 1,
        sessions: [],
        settings: {
          protocol: 'nope',
          plannedTrials: 7,
          audioPrompt: 'yes',
          levelByMode: { colors: 3 },
        },
      }),
    });
    expect(open(odd).snapshot().settings).toEqual(DEFAULT_SETTINGS);
  });
});

describe('SessionStore: reload mid-session', () => {
  it('turns a stored in-progress checkpoint into an Incomplete record with locked trials only', () => {
    const backend = new MemoryBackend();
    const checkpoint = engineRecord(COLORS_PRIMARY, {
      targets: [0, 1, 2],
      answers: ['red', 'yellow'],
      planned: 10,
    });
    expect(checkpoint.status).toBe('in-progress');
    open(backend).saveSession(checkpoint);

    const store = open(backend);
    const [session] = store.snapshot().sessions;
    expect(session?.status).toBe('incomplete');
    expect(session?.trials.map((t) => t.index)).toEqual([0, 1]);
    expect(session?.endedAt).toBe(checkpoint.trials[1]?.lockedAt);
    expect(store.snapshot().notices).toContainEqual({ kind: 'finalized', count: 1 });
    // Written back, so the next load sees a plain Incomplete session.
    expect(stored(backend)?.sessions[0]?.status).toBe('incomplete');
    expect(open(backend).snapshot().notices).toEqual([]);
  });
});

describe('SessionStore: full or unavailable storage', () => {
  it('quota exceeded: keeps the session for this visit, marks it unsaved, writes nothing', () => {
    const backend = new FullBackend();
    const store = open(backend);
    const result = store.saveSession(complete());
    expect(result).toEqual({ ok: false, reason: 'full' });
    const snap = store.snapshot();
    expect(snap.health).toEqual({ kind: 'full' });
    expect(snap.unsaved.has('s1')).toBe(true);
    expect(snap.sessions.map((s) => s.id)).toEqual(['s1']);
    expect(backend.data.size).toBe(0);

    // Notes and deletion aren't applied when they can't be written.
    expect(store.setNotes('s1', 'x')).toEqual({ ok: false, reason: 'full' });
    expect(store.snapshot().sessions[0]?.notes).toBe('');
    expect(store.deleteSession('s1')).toEqual({ ok: false, reason: 'full' });
    expect(store.snapshot().sessions).toHaveLength(1);

    // Space frees up: the next write saves everything and clears the flag.
    backend.full = false;
    expect(store.saveSession(complete('s2'))).toEqual({ ok: true });
    expect(store.snapshot().unsaved.size).toBe(0);
    expect(store.snapshot().health).toEqual({ kind: 'ok' });
    expect(stored(backend)?.sessions.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it.each([
    ['blocked storage', blockedBackend],
    ['no storage at all', null],
  ])('%s: reports unavailable and keeps results only in memory', (_name, backend) => {
    const store = open(backend);
    expect(store.snapshot().health).toEqual({ kind: 'unavailable' });
    expect(store.saveSession(complete())).toEqual({ ok: false, reason: 'unavailable' });
    expect(store.snapshot().unsaved.has('s1')).toBe(true);
    expect(store.saveSettings(DEFAULT_SETTINGS)).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('never writes when the stored data could not be read', () => {
    // Reads fail but writes would "work": writing would overwrite data never seen.
    const backend = new MemoryBackend({ [STORAGE_KEY]: 'precious' });
    backend.getItem = () => {
      throw new Error('SecurityError');
    };
    const store = open(backend);
    store.saveSession(complete());
    store.saveSettings(DEFAULT_SETTINGS);
    expect(store.clearAll()).toEqual({ ok: false, reason: 'unavailable' });
    expect(backend.writes).toEqual([]);
    expect(backend.data.get(STORAGE_KEY)).toBe('precious');
  });
});

describe('SessionStore: unreadable and future data', () => {
  it.each([
    ['broken JSON', '{"schemaVersion":1,"sessions":[{'],
    ['not an envelope', '[1,2,3]'],
    ['wrong shape', '{"hello":"world"}'],
    ['bad sessions list', '{"schemaVersion":1,"sessions":"nope"}'],
  ])('%s: copies the exact text to a backup key before anything else', (_name, raw) => {
    const backend = new MemoryBackend({ [STORAGE_KEY]: raw });
    const store = open(backend);
    const key = `${BACKUP_KEY_PREFIX}unreadable:${FIXED_NOW().toISOString()}`;
    expect(backend.data.get(key)).toBe(raw);
    expect(backend.data.get(STORAGE_KEY)).toBe(raw); // untouched until a later write
    expect(store.snapshot().notices).toEqual([{ kind: 'recovered', backupKey: key }]);
    expect(store.snapshot().sessions).toEqual([]);

    store.saveSession(complete());
    expect(backend.data.get(key)).toBe(raw); // the backup survives new writes
    expect(JSON.parse(store.exportJson())).toMatchObject({ backups: [{ key, raw }] });
  });

  it('never overwrites unreadable data it could not back up', () => {
    const backend = new FullBackend({ [STORAGE_KEY]: 'garbage' });
    const store = open(backend);
    expect(store.snapshot().health).toEqual({ kind: 'read-only', reason: 'unreadable' });
    backend.full = false;
    expect(store.saveSession(complete())).toEqual({ ok: false, reason: 'read-only' });
    expect(backend.writes).toEqual([]);
    expect(backend.data.get(STORAGE_KEY)).toBe('garbage');
  });

  it('keeps individual unreadable sessions verbatim instead of dropping them', () => {
    const good = { ...complete('ok'), schemaVersion: 1, appVersion: 'x', notes: '' };
    const bad = { id: 'bad', pool: 'not a pool' };
    const dup = { ...good };
    const backend = new MemoryBackend({
      [STORAGE_KEY]: JSON.stringify({ schemaVersion: 1, sessions: [good, bad, dup], settings: {} }),
    });
    const store = open(backend);
    expect(store.snapshot().sessions.map((s) => s.id)).toEqual(['ok']);
    expect(store.snapshot().notices).toContainEqual({ kind: 'unreadable-sessions', count: 2 });
    store.saveSession(complete('new'));
    expect(stored(backend)?.unreadable).toEqual([bad, dup]);
    expect(JSON.parse(store.exportJson())).toMatchObject({ unreadable: [bad, dup] });
  });

  it('data from a newer version opens read-only and is never overwritten', () => {
    const v1 = { ...complete('known'), schemaVersion: 1, appVersion: '1.0.0', notes: '' };
    const raw = JSON.stringify({
      schemaVersion: 2,
      sessions: [v1, { id: 'future', shape: 'unknown' }],
      settings: { ...DEFAULT_SETTINGS, plannedTrials: 50 },
      somethingNew: true,
    });
    const backend = new MemoryBackend({ [STORAGE_KEY]: raw });
    const store = open(backend);
    expect(store.snapshot().health).toEqual({
      kind: 'read-only',
      reason: 'newer-version',
      version: 2,
    });
    expect(store.snapshot().sessions.map((s) => s.id)).toEqual(['known']);
    expect(store.snapshot().settings.plannedTrials).toBe(50);

    const refused = { ok: false, reason: 'read-only' };
    expect(store.saveSession(complete('new'))).toEqual(refused);
    expect(store.setNotes('known', 'x')).toEqual(refused);
    expect(store.deleteSession('known')).toEqual(refused);
    expect(store.clearAll()).toEqual(refused);
    expect(store.saveSettings(DEFAULT_SETTINGS)).toEqual(refused);
    expect(backend.writes).toEqual([]);
    expect(backend.data.get(STORAGE_KEY)).toBe(raw);
    // Export hands back exactly what is stored.
    expect(store.exportJson()).toBe(raw);
  });
});
