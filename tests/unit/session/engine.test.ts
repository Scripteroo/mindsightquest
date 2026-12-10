import { describe, expect, it } from 'vitest';
import type { PoolSnapshot } from '../../../src/modes/types';
import {
  MAX_PLANNED_TRIALS,
  SessionConfigError,
  SessionStateError,
  type SessionEngine,
  createSession,
  outcomeOf,
} from '../../../src/session/engine';
import type { Choice, Protocol, TrialView } from '../../../src/session/types';
import { summarize } from '../../../src/scoring/summary';
import { ALL_POOLS, COLORS_PRIMARY, FIXED_NOW, NUMBERS, ZENER } from '../../support/pools';
import { scriptedRandomSource, seededRandomSource } from '../../support/seeded-rng';
import { tally, uniformityPValue } from '../../support/stats';

const answer = (targetId: string): Choice => ({ kind: 'answer', targetId });
const PASS: Choice = { kind: 'pass' };

function engineWith(opts: {
  pool?: PoolSnapshot;
  protocol?: Protocol;
  planned?: number;
  targets?: readonly number[];
  seed?: number;
}) {
  const pool = opts.pool ?? COLORS_PRIMARY;
  const rng =
    opts.targets !== undefined
      ? scriptedRandomSource(opts.targets)
      : seededRandomSource(opts.seed ?? 1);
  return createSession(
    { pool, protocol: opts.protocol ?? 'practice', plannedTrials: opts.planned ?? 3 },
    { rng, id: 'session-1', now: FIXED_NOW },
  );
}

function current(engine: SessionEngine): TrialView {
  const view = engine.view().current;
  if (view === null) throw new Error('expected a current trial');
  return view;
}

describe('SessionEngine — target draw timing', () => {
  it('draws the first target at construction, before any response', () => {
    const rng = scriptedRandomSource([1, 2]);
    createSession(
      { pool: COLORS_PRIMARY, protocol: 'practice', plannedTrials: 2 },
      { rng, id: 's', now: FIXED_NOW },
    );
    expect(rng.consumed).toBe(1);
  });

  it('draws the next target only when advancing, one draw per trial', () => {
    const rng = scriptedRandomSource([1, 2]);
    const engine = createSession(
      { pool: COLORS_PRIMARY, protocol: 'practice', plannedTrials: 2 },
      { rng, id: 's', now: FIXED_NOW },
    );
    engine.select(PASS);
    engine.lock();
    expect(rng.consumed).toBe(1);
    engine.next();
    expect(rng.consumed).toBe(2);
  });
});

describe('SessionEngine — answer locking', () => {
  it('requires a selection (answer or Pass) before lock', () => {
    const engine = engineWith({ targets: [0] });
    expect(() => {
      engine.lock();
    }).toThrow(SessionStateError);
    engine.select(answer('red'));
    engine.select(null);
    expect(() => {
      engine.lock();
    }).toThrow(SessionStateError);
  });

  it('allows changing the selection freely before lock', () => {
    const engine = engineWith({ targets: [0] });
    engine.select(answer('red'));
    engine.select(answer('blue'));
    engine.select(PASS);
    engine.select(answer('yellow'));
    engine.lock();
    expect(engine.checkpoint().trials[0]?.choice).toEqual(answer('yellow'));
  });

  it('rejects answers that are not in the pool', () => {
    const engine = engineWith({ targets: [0] });
    expect(() => {
      engine.select(answer('green'));
    }).toThrow(SessionConfigError);
  });

  it('a locked answer cannot be changed', () => {
    const engine = engineWith({ targets: [0, 1] });
    engine.select(answer('red'));
    engine.setConfidence(3);
    engine.lock();
    const before = JSON.stringify(engine.checkpoint());

    expect(() => {
      engine.select(answer('blue'));
    }).toThrow(SessionStateError);
    expect(() => {
      engine.select(null);
    }).toThrow(SessionStateError);
    expect(() => {
      engine.setConfidence(5);
    }).toThrow(SessionStateError);
    expect(() => {
      engine.lock();
    }).toThrow(SessionStateError);

    expect(JSON.stringify(engine.checkpoint())).toBe(before);
  });

  it('cannot advance before lock', () => {
    const engine = engineWith({ targets: [0] });
    expect(() => {
      engine.next();
    }).toThrow(SessionStateError);
  });

  it('records trial indices in order with the injected clock', () => {
    const engine = engineWith({ targets: [0, 1, 2], planned: 3 });
    for (let i = 0; i < 3; i++) {
      engine.select(PASS);
      engine.lock();
      if (i < 2) engine.next();
    }
    const record = engine.checkpoint();
    expect(record.trials.map((t) => t.index)).toEqual([0, 1, 2]);
    expect(record.trials.map((t) => t.targetId)).toEqual(['red', 'yellow', 'blue']);
    expect(record.startedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(record.trials.every((t) => t.lockedAt === '2026-01-01T00:00:00.000Z')).toBe(true);
    expect(record.endedAt).toBe('2026-01-01T00:00:00.000Z');
  });
});

describe('SessionEngine — Pass and confidence', () => {
  it('records a Pass as a pass, never as a non-match', () => {
    const engine = engineWith({ targets: [2], planned: 1 });
    engine.select(PASS);
    engine.lock();
    const trial = engine.checkpoint().trials[0];
    expect(trial?.choice).toEqual(PASS);
    expect(trial && outcomeOf(trial.choice, trial.targetId)).toBe('pass');
  });

  it('in Practice, a Pass still reveals the target after lock (decision 4)', () => {
    const engine = engineWith({ targets: [2, 0], planned: 2 });
    engine.select(PASS);
    engine.lock();
    const view = current(engine);
    expect(view.phase).toBe('revealed');
    if (view.phase === 'revealed') {
      expect(view.target.id).toBe('blue');
      expect(view.outcome).toBe('pass');
    }
  });

  it('confidence is optional, saved with the trial, and reset for the next trial', () => {
    const engine = engineWith({ targets: [0, 1], planned: 2 });
    engine.select(answer('red'));
    engine.setConfidence(4);
    engine.lock();
    engine.next();
    const next = current(engine);
    expect(next.phase === 'responding' && next.confidence).toBeNull();
    engine.select(answer('red'));
    engine.lock();
    expect(engine.checkpoint().trials.map((t) => t.confidence)).toEqual([4, null]);
  });

  it('a Pass carries no confidence: selecting Pass clears it and setting it is rejected', () => {
    const engine = engineWith({ targets: [0, 0], planned: 2 });
    engine.select(answer('red'));
    engine.setConfidence(4);
    engine.select(PASS);
    const view = current(engine);
    expect(view.phase === 'responding' && view.confidence).toBeNull();
    expect(() => {
      engine.setConfidence(3);
    }).toThrow(SessionStateError);
    engine.setConfidence(null); // clearing is always allowed

    // Switching back to an answer allows a rating again (the earlier one is not restored).
    engine.select(answer('blue'));
    const back = current(engine);
    expect(back.phase === 'responding' && back.confidence).toBeNull();
    engine.setConfidence(2);
    engine.select(PASS);
    engine.lock();
    expect(engine.checkpoint().trials[0]).toMatchObject({ choice: PASS, confidence: null });
  });

  it('confidence can be cleared before lock', () => {
    const engine = engineWith({ targets: [0], planned: 1 });
    engine.select(answer('red'));
    engine.setConfidence(2);
    engine.setConfidence(null);
    engine.lock();
    expect(engine.checkpoint().trials[0]?.confidence).toBeNull();
  });

  it.each([0, 6, 2.5, -1])('rejects confidence %s', (c) => {
    const engine = engineWith({ targets: [0] });
    expect(() => {
      engine.setConfidence(c as 1);
    }).toThrow(SessionConfigError);
  });

  it('confidence does not change scoring', () => {
    const run = (withConfidence: boolean) => {
      const engine = engineWith({ targets: [0, 1, 2, 0], planned: 4 });
      const picks: Choice[] = [answer('red'), answer('red'), PASS, answer('blue')];
      picks.forEach((choice, i) => {
        engine.select(choice);
        if (withConfidence && choice.kind === 'answer') engine.setConfidence(((i % 5) + 1) as 1);
        engine.lock();
        if (i < picks.length - 1) engine.next();
      });
      return summarize(engine.checkpoint());
    };
    expect(run(true)).toEqual(run(false));
  });
});

describe('SessionEngine — Practice protocol', () => {
  it('reveals the target and match result immediately after each lock', () => {
    const engine = engineWith({ targets: [0, 1], planned: 2 });
    expect(current(engine).phase).toBe('responding');

    engine.select(answer('red'));
    engine.lock();
    let view = current(engine);
    expect(view).toMatchObject({ phase: 'revealed', index: 0, outcome: 'match' });
    expect(view.phase === 'revealed' && view.target).toEqual({
      id: 'red',
      label: 'Red',
      hex: '#d32f2f',
    });
    expect(engine.view().revealed).toHaveLength(1);

    engine.next();
    expect(current(engine).phase).toBe('responding');
    engine.select(answer('blue'));
    engine.lock();
    view = current(engine);
    expect(view).toMatchObject({ phase: 'revealed', index: 1, outcome: 'non-match' });
    expect(view.phase === 'revealed' && view.target.id).toBe('yellow');
    expect(engine.view().status).toBe('complete');
  });
});

describe('SessionEngine — Blind evaluation protocol', () => {
  it('withholds every target and result until the planned block ends', () => {
    const planned = 4;
    const engine = engineWith({ protocol: 'blind', targets: [0, 1, 2, 0], planned });
    const picks = ['red', 'red', 'red', 'red'];

    for (let i = 0; i < planned; i++) {
      engine.select(answer(picks[i] ?? 'red'));
      engine.lock();
      const view = engine.view();
      if (i < planned - 1) {
        expect(view.status).toBe('in-progress');
        expect(view.current?.phase).toBe('locked-hidden');
        expect(view.current).not.toHaveProperty('target');
        expect(view.current).not.toHaveProperty('outcome');
        expect(view.revealed).toEqual([]);
        engine.next();
      } else {
        expect(view.status).toBe('complete');
        expect(view.current?.phase).toBe('revealed');
        expect(view.revealed.map((t) => t.target.id)).toEqual(['red', 'yellow', 'blue', 'red']);
        expect(view.revealed.map((t) => t.outcome)).toEqual([
          'match',
          'non-match',
          'non-match',
          'match',
        ]);
      }
    }
  });

  it('reveals the locked trials of a block that ended early (decision 5)', () => {
    const engine = engineWith({ protocol: 'blind', targets: [2, 1, 0], planned: 5 });
    engine.select(answer('blue'));
    engine.lock();
    engine.next();
    engine.select(PASS);
    engine.lock();
    engine.next();
    expect(engine.view().revealed).toEqual([]);

    engine.endEarly();
    const view = engine.view();
    expect(view.status).toBe('incomplete');
    expect(view.revealed.map((t) => [t.target.id, t.outcome])).toEqual([
      ['blue', 'match'],
      ['yellow', 'pass'],
    ]);
  });
});

describe('SessionEngine — ending early (also Pause; no resume in v1)', () => {
  it('produces an Incomplete record with locked trials only; the open trial is discarded', () => {
    const engine = engineWith({ targets: [0, 1, 2], planned: 10 });
    engine.select(answer('red'));
    engine.lock();
    engine.next();
    engine.select(answer('blue'));
    engine.lock();
    engine.next();
    engine.select(answer('blue')); // selected but never locked
    engine.setConfidence(5);

    const record = engine.endEarly();
    expect(record.status).toBe('incomplete');
    expect(record.plannedTrials).toBe(10);
    expect(record.trials).toHaveLength(2);
    expect(record.trials.map((t) => t.index)).toEqual([0, 1]);
    expect(engine.view().current).toBeNull();

    const summary = summarize(record);
    expect(summary).toMatchObject({ plannedTrials: 10, lockedTrials: 2, answered: 2, matches: 1 });
  });

  it('keeps a trial that was locked but not yet advanced past', () => {
    const engine = engineWith({ targets: [0], planned: 5 });
    engine.select(answer('red'));
    engine.lock();
    expect(engine.endEarly().trials).toHaveLength(1);
  });

  it('allows ending with zero locked trials', () => {
    const engine = engineWith({ targets: [0], planned: 5 });
    expect(engine.endEarly()).toMatchObject({ status: 'incomplete', trials: [] });
  });

  it('rejects every action once the session has ended', () => {
    const ended = engineWith({ targets: [0], planned: 5 });
    ended.endEarly();
    const complete = engineWith({ targets: [0], planned: 1 });
    complete.select(PASS);
    complete.lock();

    for (const engine of [ended, complete]) {
      expect(() => {
        engine.select(PASS);
      }).toThrow(SessionStateError);
      expect(() => {
        engine.setConfidence(1);
      }).toThrow(SessionStateError);
      expect(() => {
        engine.lock();
      }).toThrow(SessionStateError);
      expect(() => {
        engine.next();
      }).toThrow(SessionStateError);
      expect(() => engine.endEarly()).toThrow(SessionStateError);
    }
  });
});

describe('SessionEngine — configuration and snapshots', () => {
  const ok = { pool: COLORS_PRIMARY, protocol: 'practice' as const, plannedTrials: 3 };
  const deps = () => ({ rng: seededRandomSource(1), id: 's', now: FIXED_NOW });

  it.each([
    [
      'a pool of one',
      { ...ok, pool: { ...COLORS_PRIMARY, targets: [{ id: 'red', label: 'Red' }] } },
    ],
    [
      'duplicate ids',
      {
        ...ok,
        pool: {
          ...COLORS_PRIMARY,
          targets: [
            { id: 'a', label: 'A' },
            { id: 'a', label: 'B' },
          ],
        },
      },
    ],
    [
      'an empty label',
      {
        ...ok,
        pool: {
          ...COLORS_PRIMARY,
          targets: [
            { id: 'a', label: ' ' },
            { id: 'b', label: 'B' },
          ],
        },
      },
    ],
    ['zero trials', { ...ok, plannedTrials: 0 }],
    ['fractional trials', { ...ok, plannedTrials: 2.5 }],
    ['too many trials', { ...ok, plannedTrials: MAX_PLANNED_TRIALS + 1 }],
    ['an unknown protocol', { ...ok, protocol: 'adaptive' as 'blind' }],
  ])('rejects %s', (_name, config) => {
    expect(() => createSession(config, deps())).toThrow(SessionConfigError);
  });

  it('rejects an empty session id', () => {
    expect(() => createSession(ok, { ...deps(), id: '' })).toThrow(SessionConfigError);
  });

  it.each(ALL_POOLS.map((p) => [p.targets.length, p] as const))(
    'records the chance baseline 1/%i from the pool snapshot',
    (size, pool) => {
      const engine = engineWith({ pool, targets: [0] });
      expect(engine.view().baseline).toBe(1 / size);
      expect(engine.checkpoint().baseline).toBe(1 / size);
    },
  );

  it('snapshots the pool so later edits to mode data do not alter the session', () => {
    const mutablePool = {
      modeId: 'colors',
      levelId: 'primary',
      targets: [
        { id: 'red', label: 'Red', hex: '#f00' },
        { id: 'blue', label: 'Blue', hex: '#00f' },
      ],
    };
    const engine = createSession(
      { pool: mutablePool, protocol: 'practice', plannedTrials: 1 },
      { rng: scriptedRandomSource([0]), id: 's', now: FIXED_NOW },
    );
    mutablePool.targets[0] = { id: 'red', label: 'Scarlet', hex: '#c00' };
    mutablePool.targets.push({ id: 'green', label: 'Green', hex: '#0f0' });

    const record = engine.checkpoint();
    expect(record.pool.targets).toEqual([
      { id: 'red', label: 'Red', hex: '#f00' },
      { id: 'blue', label: 'Blue', hex: '#00f' },
    ]);
    expect(Object.isFrozen(record.pool.targets)).toBe(true);
    expect(record.baseline).toBe(1 / 2);
  });

  it('views and checkpoints cannot be used to mutate engine state', () => {
    const engine = engineWith({ targets: [0, 1], planned: 2 });
    engine.select(answer('red'));
    engine.lock();
    const view = engine.view();
    (view.revealed as unknown[]).length = 0;
    (engine.checkpoint().trials as unknown[]).push({ bogus: true });
    expect(() => {
      (engine.checkpoint().trials[0] as { targetId: string }).targetId = 'blue';
    }).toThrow(TypeError);
    expect(engine.view().revealed).toHaveLength(1);
    expect(engine.checkpoint().trials).toHaveLength(1);
    expect(engine.checkpoint().trials[0]?.targetId).toBe('red');
  });
});

describe('SessionEngine — randomness through the engine', () => {
  it('draws targets uniformly across many sessions (χ², seeded, all pool sizes)', () => {
    for (const pool of ALL_POOLS) {
      const n = pool.targets.length;
      const rng = seededRandomSource(n * 7919);
      const ids: string[] = [];
      for (let s = 0; s < 500; s++) {
        const engine = createSession(
          { pool, protocol: 'blind', plannedTrials: 20 },
          { rng, id: `s${String(s)}`, now: FIXED_NOW },
        );
        for (let i = 0; i < 20; i++) {
          engine.select(PASS);
          engine.lock();
          if (i < 19) engine.next();
        }
        ids.push(...engine.checkpoint().trials.map((t) => t.targetId));
      }
      const index = new Map(pool.targets.map((t, i) => [t.id, i]));
      const counts = tally(
        ids.map((id) => index.get(id) ?? -1),
        n,
      );
      expect(uniformityPValue(counts)).toBeGreaterThan(1e-3);
    }
  });

  it('does not balance targets within a block (unequal counts occur)', () => {
    const rng = seededRandomSource(42);
    let unbalanced = 0;
    for (let s = 0; s < 50; s++) {
      const engine = createSession(
        { pool: COLORS_PRIMARY, protocol: 'practice', plannedTrials: 9 },
        { rng, id: 's', now: FIXED_NOW },
      );
      for (let i = 0; i < 9; i++) {
        engine.select(PASS);
        engine.lock();
        if (i < 8) engine.next();
      }
      const counts = tally(
        engine.checkpoint().trials.map((t) => ['red', 'yellow', 'blue'].indexOf(t.targetId)),
        3,
      );
      if (!counts.every((c) => c === 3)) unbalanced += 1;
    }
    // A perfectly balanced 9-trial block has probability 9!/(3!^3)/3^9 ≈ 8.5%.
    expect(unbalanced).toBeGreaterThan(35);
  });

  it('never adapts: the target sequence is identical regardless of responses', () => {
    const strategies: Record<string, (i: number, pool: PoolSnapshot) => Choice> = {
      'always first': (_i, pool) => answer(pool.targets[0]?.id ?? ''),
      'always last': (_i, pool) => answer(pool.targets.at(-1)?.id ?? ''),
      'always pass': () => PASS,
      cycling: (i, pool) => answer(pool.targets[i % pool.targets.length]?.id ?? ''),
    };
    for (const pool of [COLORS_PRIMARY, ZENER, NUMBERS]) {
      for (const protocol of ['practice', 'blind'] as const) {
        const sequences = Object.values(strategies).map((pick) => {
          const engine = createSession(
            { pool, protocol, plannedTrials: 30 },
            { rng: seededRandomSource(99), id: 's', now: FIXED_NOW },
          );
          for (let i = 0; i < 30; i++) {
            const choice = pick(i, pool);
            engine.select(choice);
            if (choice.kind === 'answer') engine.setConfidence(((i % 5) + 1) as 1);
            engine.lock();
            if (i < 29) engine.next();
          }
          return engine.checkpoint().trials.map((t) => t.targetId);
        });
        for (const seq of sequences) expect(seq).toEqual(sequences[0]);
      }
    }
  });
});
