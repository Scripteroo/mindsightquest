import { describe, expect, it } from 'vitest';
import { poolFor } from '../../../src/modes/registry';
import { migrate, migrateV0Session, versionOf } from '../../../src/persistence/migrate';
import {
  BACKUP_KEY_PREFIX,
  DEFAULT_SETTINGS,
  STORAGE_KEY,
  parseEnvelope,
} from '../../../src/persistence/schema';
import { SessionStore } from '../../../src/persistence/store';
import { FIXED_NOW } from '../../support/pools';
import { FullBackend, MemoryBackend } from '../../support/storage';
import {
  PROTOTYPE_BROKEN,
  PROTOTYPE_DATA,
  PROTOTYPE_FOUR_COLORS,
  PROTOTYPE_SHAPES,
  PROTOTYPE_ZENER_MATCHING,
  PROTOTYPE_ZENER_OTHER,
} from './fixtures';

describe('version detection and the migrator chain', () => {
  it('reads versions', () => {
    expect(versionOf({ sessions: [] })).toBe(0); // the unversioned prototype shape
    expect(versionOf({ schemaVersion: 1, sessions: [] })).toBe(1);
    expect(versionOf({ schemaVersion: 7 })).toBe(7);
    expect(versionOf({ schemaVersion: -1 })).toBeNull();
    expect(versionOf({ schemaVersion: '1' })).toBeNull();
    expect(versionOf({ hello: 1 })).toBeNull();
    expect(versionOf([])).toBeNull();
    expect(versionOf(null)).toBeNull();
  });

  it('classifies current, older, future and unrecognized data', () => {
    expect(migrate({ schemaVersion: 1, sessions: [] }).kind).toBe('current');
    expect(migrate(PROTOTYPE_DATA)).toMatchObject({ kind: 'migrated', from: 0 });
    expect(migrate({ schemaVersion: 3, sessions: [] })).toEqual({ kind: 'future', version: 3 });
    expect(migrate('text')).toEqual({ kind: 'unrecognized' });
  });

  it('produces a valid v1 envelope that keeps unconvertible sessions verbatim', () => {
    const result = migrate(PROTOTYPE_DATA);
    if (result.kind !== 'migrated') throw new Error('expected a migration');
    const envelope = parseEnvelope(result.data);
    expect(envelope?.sessions.map((s) => s.id)).toEqual([
      'proto-colors-1',
      'proto-zener-1',
      'proto-zener-2',
      'proto-shapes-1',
    ]);
    expect(envelope?.unreadable).toEqual([PROTOTYPE_BROKEN]);
  });
});

describe('prototype (v0) sessions', () => {
  it('four basic colors: a legacy session with its own 4-item pool and 25% baseline', () => {
    const s = migrateV0Session(PROTOTYPE_FOUR_COLORS, 0);
    expect(s).not.toBeNull();
    if (s === null) return;
    expect(s.pool.targets.map((t) => t.label)).toEqual(['Red', 'Green', 'Blue', 'Yellow']);
    expect(s.pool.targets.map((t) => t.id)).toEqual(['red', 'green', 'blue', 'yellow']);
    expect(s.baseline).toBe(0.25);
    expect(s.legacy).toEqual({
      label: 'Colors — earlier version (4 colors)',
      source: 'prototype-colors',
    });
    // Never relabeled as a current level.
    expect(s.pool.modeId).not.toBe('colors');
    expect(s.pool.levelId).toBeNull();
    expect(s.pool).not.toEqual(poolFor('colors', 'primary'));

    expect(s.trials).toEqual([
      {
        index: 0,
        targetId: 'red',
        choice: { kind: 'answer', targetId: 'red' },
        confidence: 4,
        lockedAt: '2025-06-01T10:00:10.000Z',
      },
      {
        index: 1,
        targetId: 'green',
        choice: { kind: 'answer', targetId: 'blue' },
        confidence: 2,
        lockedAt: '2025-06-01T10:00:20.000Z',
      },
      {
        index: 2,
        targetId: 'yellow',
        choice: { kind: 'pass' },
        confidence: null,
        lockedAt: '2025-06-01T10:00:30.000Z',
      },
      {
        // A pass never keeps a confidence rating (decision 31).
        index: 3,
        targetId: 'blue',
        choice: { kind: 'pass' },
        confidence: null,
        lockedAt: '2025-06-01T10:00:40.000Z',
      },
    ]);
    expect(s).toMatchObject({
      id: 'proto-colors-1',
      protocol: 'practice',
      plannedTrials: 5,
      status: 'incomplete',
      startedAt: '2025-06-01T10:00:00.000Z',
      endedAt: '2025-06-01T10:00:40.000Z',
      notes: 'Evening, quiet room, "felt warm"',
      appVersion: 'prototype',
      schemaVersion: 1,
    });
  });

  it('Zener-as-level with today’s symbols becomes a Zener-mode session', () => {
    const s = migrateV0Session(PROTOTYPE_ZENER_MATCHING, 1);
    expect(s?.legacy).toBeUndefined();
    expect(s?.pool).toEqual(poolFor('zener', null));
    expect(s?.baseline).toBe(0.2);
    expect(s?.trials.map((t) => [t.targetId, t.choice])).toEqual([
      ['circle', { kind: 'answer', targetId: 'circle' }],
      ['wavy-lines', { kind: 'answer', targetId: 'star' }],
    ]);
    expect(s?.status).toBe('complete');
  });

  it('Zener-as-level with different symbols stays legacy', () => {
    const s = migrateV0Session(PROTOTYPE_ZENER_OTHER, 2);
    expect(s?.pool.modeId).toBe('legacy-zener');
    expect(s?.legacy?.label).toBe('Zener — earlier version');
    expect(s?.pool.targets.map((t) => t.label)).toContain('Waves');
  });

  it('Shapes-as-level is kept read-only under a legacy label', () => {
    const s = migrateV0Session(PROTOTYPE_SHAPES, 3);
    expect(s?.legacy).toEqual({ label: 'Shapes — earlier version', source: 'prototype-shapes' });
    expect(s?.pool).toEqual({
      modeId: 'legacy-shapes',
      levelId: null,
      targets: [
        { id: 'triangle', label: 'Triangle' },
        { id: 'circle', label: 'Circle' },
        { id: 'square', label: 'Square' },
      ],
    });
    expect(s?.baseline).toBeCloseTo(1 / 3, 12);
  });

  it.each([
    ['an answer outside the pool', PROTOTYPE_BROKEN],
    [
      'a target outside the pool',
      { ...PROTOTYPE_SHAPES, trials: [{ target: 'Hexagon', guess: 'Circle' }] },
    ],
    ['fewer than two options', { ...PROTOTYPE_SHAPES, options: ['Circle'] }],
    ['duplicate options', { ...PROTOTYPE_SHAPES, options: ['Circle', 'circle', 'Square'] }],
    ['no date', { ...PROTOTYPE_SHAPES, date: undefined }],
    ['not an object', 'session'],
  ])('rejects %s (kept verbatim by the caller)', (_name, input) => {
    expect(migrateV0Session(input, 0)).toBeNull();
  });

  it('gives sessions without ids a stable id', () => {
    const noId: Record<string, unknown> = { ...PROTOTYPE_SHAPES };
    delete noId['id'];
    expect(migrateV0Session(noId, 4)?.id).toBe('prototype-5');
  });
});

describe('loading prototype data', () => {
  it('migrates on load, keeps the original under a backup key, and writes v1', () => {
    const raw = JSON.stringify(PROTOTYPE_DATA);
    const backend = new MemoryBackend({ [STORAGE_KEY]: raw });
    const store = new SessionStore(backend, { appVersion: 't', now: FIXED_NOW });
    const backupKey = `${BACKUP_KEY_PREFIX}pre-migration:${FIXED_NOW().toISOString()}`;
    expect(store.snapshot().notices).toContainEqual({ kind: 'migrated', from: 0, backupKey });
    expect(store.snapshot().notices).toContainEqual({ kind: 'unreadable-sessions', count: 1 });
    expect(backend.data.get(backupKey)).toBe(raw);
    const written = backend.json(STORAGE_KEY) as { schemaVersion: number };
    expect(written.schemaVersion).toBe(1);

    // The next load reads v1 directly: no second migration, nothing lost.
    const again = new SessionStore(backend, { appVersion: 't', now: FIXED_NOW });
    expect(again.snapshot().notices.map((n) => n.kind)).toEqual(['unreadable-sessions']);
    expect(again.snapshot().sessions).toEqual(store.snapshot().sessions);
    expect(parseEnvelope(written)?.unreadable).toEqual([PROTOTYPE_BROKEN]);
  });

  it('never converts in place without a backup: no room for the copy → read-only, untouched', () => {
    const raw = JSON.stringify(PROTOTYPE_DATA);
    const backend = new FullBackend({ [STORAGE_KEY]: raw });
    const store = new SessionStore(backend, { appVersion: 't', now: FIXED_NOW });
    const snap = store.snapshot();
    expect(snap.health).toEqual({ kind: 'read-only', reason: 'not-migrated' });
    expect(snap.notices.map((n) => n.kind)).not.toContain('migrated');
    // Shown converted for this visit…
    expect(snap.sessions.map((s) => s.legacy?.label ?? s.id)).toContain(
      'Colors — earlier version (4 colors)',
    );
    // …but storage is exactly as it was, and stays so even once space frees up.
    backend.full = false;
    expect(store.setNotes('proto-shapes-1', 'x')).toEqual({ ok: false, reason: 'read-only' });
    expect(store.saveSettings(DEFAULT_SETTINGS)).toEqual({ ok: false, reason: 'read-only' });
    expect([...backend.data.entries()]).toEqual([[STORAGE_KEY, raw]]);
    // JSON export hands back the original text unchanged.
    expect(store.exportJson()).toBe(raw);
  });

  it('legacy sessions are read-only: no notes or overwrite, but they can be deleted', () => {
    const backend = new MemoryBackend({ [STORAGE_KEY]: JSON.stringify(PROTOTYPE_DATA) });
    const store = new SessionStore(backend, { appVersion: 't', now: FIXED_NOW });
    expect(store.setNotes('proto-shapes-1', 'x')).toEqual({ ok: false, reason: 'read-only' });
    const legacy = store.snapshot().sessions.find((s) => s.id === 'proto-colors-1');
    if (legacy === undefined) throw new Error('missing legacy session');
    expect(store.saveSession(legacy)).toEqual({ ok: false, reason: 'read-only' });
    expect(store.deleteSession('proto-shapes-1')).toEqual({ ok: true });
  });
});
