import { describe, expect, it } from 'vitest';
import type { PoolSnapshot } from '../../../src/modes/types';
import { createSession, type SessionEngine } from '../../../src/session/engine';
import type { Choice, Protocol } from '../../../src/session/types';
import { ALL_POOLS, FIXED_NOW } from '../../support/pools';
import { scriptedRandomSource } from '../../support/seeded-rng';

/**
 * Concealment invariant: everything observable from outside the engine before a reveal is
 * permitted (view(), checkpoint(), JSON/enumerable state) must be byte-identical whichever
 * target was drawn. If it were not, it would leak information about the target.
 */

const PROTOCOLS: readonly Protocol[] = ['practice', 'blind'];
const PASS: Choice = { kind: 'pass' };

function observe(engine: SessionEngine) {
  return {
    view: JSON.stringify(engine.view()),
    checkpoint: JSON.stringify(engine.checkpoint()),
    engineJson: JSON.stringify(engine),
    engineKeys: JSON.stringify(Object.keys(engine)),
  };
}

function build(pool: PoolSnapshot, protocol: Protocol, targets: number[], planned: number) {
  return createSession(
    { pool, protocol, plannedTrials: planned },
    { rng: scriptedRandomSource(targets), id: 'concealment', now: FIXED_NOW },
  );
}

const firstAnswer = (pool: PoolSnapshot): Choice => ({
  kind: 'answer',
  targetId: pool.targets[0]?.id ?? '',
});

describe.each(ALL_POOLS.map((p) => [`${p.modeId}/${String(p.levelId)}`, p] as const))(
  'pre-lock concealment — %s',
  (_name, pool) => {
    const n = pool.targets.length;
    const forced = Array.from({ length: n }, (_, k) => k);

    it.each(PROTOCOLS)(
      '%s: view, checkpoint and engine state are identical across every possible current target',
      (protocol) => {
        // Two earlier trials with fixed targets are locked first, so the check also covers
        // the state carried over from previous trials.
        const snapshots = forced.map((k) => {
          const engine = build(pool, protocol, [0, 1, k], 5);
          engine.select(firstAnswer(pool));
          engine.lock();
          engine.next();
          engine.select(PASS);
          engine.lock();
          engine.next();

          const stages = [observe(engine)];
          engine.select(firstAnswer(pool));
          stages.push(observe(engine));
          engine.setConfidence(3);
          stages.push(observe(engine));
          engine.select(PASS);
          stages.push(observe(engine));
          return stages;
        });
        for (const s of snapshots) expect(s).toEqual(snapshots[0]);
      },
    );

    it.each(PROTOCOLS)('%s: checkpoint never contains the unlocked trial', (protocol) => {
      const engine = build(pool, protocol, [0, 1, 2 % n], 5);
      engine.select(PASS);
      engine.lock();
      engine.next();
      engine.select(firstAnswer(pool));
      engine.setConfidence(2);
      const record = engine.checkpoint();
      expect(record.trials).toHaveLength(1);
      expect(record.trials.some((t) => t.index === 1)).toBe(false);
      expect(engine.view().current).not.toHaveProperty('target');
      expect(engine.view().current).not.toHaveProperty('outcome');
    });

    it('blind: views stay identical for every target sequence until the block ends', () => {
      const planned = 4;
      const sequences = [
        ...forced.map((k) => Array.from({ length: planned }, () => k)),
        Array.from({ length: planned }, (_, i) => i % n),
        Array.from({ length: planned }, (_, i) => (n - 1 - i + n) % n),
      ];
      const traces = sequences.map((seq) => {
        const engine = build(pool, 'blind', seq, planned);
        const trace: string[] = [];
        for (let i = 0; i < planned; i++) {
          trace.push(JSON.stringify(engine.view()));
          engine.select(firstAnswer(pool));
          engine.setConfidence(4);
          trace.push(JSON.stringify(engine.view()));
          if (i === planned - 1) break; // locking the last trial ends the block → reveal allowed
          engine.lock();
          trace.push(JSON.stringify(engine.view()));
          engine.next();
        }
        return trace;
      });
      for (const t of traces) expect(t).toEqual(traces[0]);
    });
  },
);
