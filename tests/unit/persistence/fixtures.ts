import { createSession } from '../../../src/session/engine';
import type { PoolSnapshot } from '../../../src/modes/types';
import type { Protocol, SessionRecord } from '../../../src/session/types';
import { FIXED_NOW } from '../../support/pools';
import { scriptedRandomSource } from '../../support/seeded-rng';

/**
 * Prototype ("v0") data, built from the SPEC's description of the earlier prototype: one mode
 * whose levels were four basic colors, Shapes and Zener. No real export exists (decision 12),
 * so this shape is defined here and in src/persistence/migrate.ts (decision 44): no
 * `schemaVersion`; sessions carry `level`, `options` (labels), `date` and trials of
 * `{ target, guess, confidence?, time? }` where a null or "pass" guess is a Pass.
 */
export const PROTOTYPE_FOUR_COLORS = {
  id: 'proto-colors-1',
  level: 'colors',
  options: ['Red', 'Green', 'Blue', 'Yellow'],
  date: '2025-06-01T10:00:00.000Z',
  planned: 5,
  notes: 'Evening, quiet room, "felt warm"',
  trials: [
    { target: 'Red', guess: 'Red', confidence: 4, time: '2025-06-01T10:00:10.000Z' },
    { target: 'Green', guess: 'blue', confidence: 2, time: '2025-06-01T10:00:20.000Z' },
    { target: 'Yellow', guess: null, time: '2025-06-01T10:00:30.000Z' },
    { target: 'Blue', guess: 'pass', confidence: 3, time: '2025-06-01T10:00:40.000Z' },
  ],
};

export const PROTOTYPE_ZENER_MATCHING = {
  id: 'proto-zener-1',
  level: 'Zener',
  options: ['Star', 'Circle', 'Wavy Lines', 'Square', 'Cross'],
  date: '2025-06-02T09:00:00.000Z',
  trials: [
    { target: 'Circle', guess: 'circle' },
    { target: 'Wavy Lines', guess: 'Star', confidence: 5 },
  ],
};

/** "Zener" in name only: the symbols differ from today's Zener pool. */
export const PROTOTYPE_ZENER_OTHER = {
  id: 'proto-zener-2',
  level: 'zener',
  options: ['Circle', 'Cross', 'Waves', 'Square', 'Star'],
  date: '2025-06-03T09:00:00.000Z',
  trials: [{ target: 'Waves', guess: 'Waves' }],
};

export const PROTOTYPE_SHAPES = {
  id: 'proto-shapes-1',
  level: 'shapes',
  options: ['Triangle', 'Circle', 'Square'],
  date: '2025-06-04T09:00:00.000Z',
  trials: [
    { target: 'Triangle', guess: 'Square' },
    { target: 'Circle', guess: 'Circle' },
  ],
};

/** A guess that isn't in the pool: can't be migrated faithfully, so it is kept verbatim. */
export const PROTOTYPE_BROKEN = {
  id: 'proto-broken',
  level: 'colors',
  options: ['Red', 'Green', 'Blue', 'Yellow'],
  date: '2025-06-05T09:00:00.000Z',
  trials: [{ target: 'Red', guess: 'Purple' }],
};

export const PROTOTYPE_DATA = {
  sessions: [
    PROTOTYPE_FOUR_COLORS,
    PROTOTYPE_ZENER_MATCHING,
    PROTOTYPE_ZENER_OTHER,
    PROTOTYPE_SHAPES,
    PROTOTYPE_BROKEN,
  ],
};

/**
 * A real engine record: `answers` are target ids or "pass", locked in order with the given
 * forced targets. `end` decides the final status.
 */
export function engineRecord(
  pool: PoolSnapshot,
  options: {
    id?: string;
    protocol?: Protocol;
    planned?: number;
    targets: readonly number[];
    answers: readonly string[];
    end?: 'checkpoint' | 'early';
  },
): SessionRecord {
  const engine = createSession(
    {
      pool,
      protocol: options.protocol ?? 'practice',
      plannedTrials: options.planned ?? options.answers.length,
    },
    { rng: scriptedRandomSource(options.targets), id: options.id ?? 's1', now: FIXED_NOW },
  );
  for (const a of options.answers) {
    engine.select(a === 'pass' ? { kind: 'pass' } : { kind: 'answer', targetId: a });
    engine.lock();
    // Move on (drawing the next, unlocked trial) unless the block just ended.
    if (engine.view().status === 'in-progress') engine.next();
  }
  return options.end === 'early' && engine.view().status === 'in-progress'
    ? engine.endEarly()
    : engine.checkpoint();
}
