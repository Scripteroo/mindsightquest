import { cleanup } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { poolFor } from '../../src/modes/registry';
import { STORAGE_KEY } from '../../src/persistence/schema';
import type { Protocol } from '../../src/session/types';
import {
  answer,
  clickButton,
  endEarly,
  lock,
  setConfidence,
  startSession,
  type StartOptions,
} from '../support/app';
import { FakeSpeech } from '../support/audio';
import { MemoryBackend } from '../support/storage';

/**
 * Decision 10 (Phase 4 requirement): drive a session through every phase with a spy
 * StorageBackend. After every write, the stored payload must be byte-identical across forced
 * targets while a trial is unlocked, and must contain nothing in that trial's slot.
 *
 * For an unlocked trial k, runs differ only in trial k's forced target (earlier trials share
 * their targets and answers). The spy records the whole storage after every write; those
 * records must match run for run until trial k is locked. Changing the audio setting while
 * trial k is unlocked forces writes inside that window. Ending early at an unlocked trial
 * must leave identical storage too: its target is discarded, never stored.
 */

const PLANNED = 10;
const SLOW = { timeout: 60_000 };
const CONFIGS: readonly (Omit<StartOptions, 'protocol'> & { levelId: string | null })[] = [
  { modeId: 'colors', level: 'Level 1', levelId: 'primary' },
  { modeId: 'colors', level: 'Level 2', levelId: 'six' },
  { modeId: 'colors', level: 'Level 3', levelId: 'eight' },
  { modeId: 'zener', levelId: null },
  { modeId: 'numbers', levelId: null },
];
const PROTOCOLS: readonly Protocol[] = ['practice', 'blind'];
/** First trial, a middle trial (where we also end early), and the last trial. */
const SLOTS = [0, 4, PLANNED - 1] as const;

interface Run {
  /** Storage after every write while trial k was unlocked (and everything before it). */
  readonly beforeLock: readonly string[];
  /** Storage after ending early at trial k (middle slot only). */
  readonly afterEndEarly: readonly string[] | null;
}

function drive(
  c: StartOptions,
  labels: readonly string[],
  k: number,
  targetAtK: number,
): { run: Run; spy: MemoryBackend } {
  const spy = new MemoryBackend();
  const targets = Array.from({ length: PLANNED }, (_, i) =>
    i === k ? targetAtK : i % labels.length,
  );
  startSession(targets, { ...c, trials: PLANNED }, { storage: spy, speech: new FakeSpeech() });

  // Earlier trials: identical in every run (same targets, same answers).
  for (let i = 0; i < k; i += 1) {
    answer(labels[(i + 1) % labels.length] ?? '');
    lock();
    clickButton('Next trial');
  }

  // Trial k is unlocked: select, rate, change to Pass, and write settings twice.
  answer(labels[0] ?? '');
  setConfidence(3);
  answer(labels[labels.length - 1] ?? '');
  answer('Pass');
  clickButton(/^Audio prompt:/);
  clickButton(/^Audio prompt:/);
  const beforeLock = [...spy.states];

  let afterEndEarly: string[] | null = null;
  if (k === SLOTS[1]) {
    endEarly();
    afterEndEarly = [...spy.states];
  } else {
    lock(); // after this, trial k's target may be stored: it is locked
  }
  return { run: { beforeLock, afterEndEarly }, spy };
}

/** The stored session's trials, as last written. */
function storedTrials(spy: MemoryBackend): { index: number }[] {
  const data = spy.json(STORAGE_KEY) as { sessions: { trials: { index: number }[] }[] };
  return data.sessions[0]?.trials ?? [];
}

describe.each(PROTOCOLS)('stored data while a trial is unlocked (%s)', (protocol) => {
  describe.each(CONFIGS.map((c) => [`${c.modeId} ${String(c.levelId)}`, c] as const))(
    '%s',
    (_name, config) => {
      const c: StartOptions = { ...config, protocol };
      const labels = poolFor(config.modeId, config.levelId).targets.map((t) => t.label);

      it.each(SLOTS)('trial %i: every write is identical whichever target is drawn', SLOW, (k) => {
        const runs = labels.map((_, target) => {
          const { run, spy } = drive(c, labels, k, target);
          const writesInWindow = run.beforeLock.length;
          // Writes happened, including while trial k was unlocked (settings + checkpoints).
          expect(writesInWindow).toBeGreaterThan(k + 2);
          // Nothing in trial k's slot: only the k locked trials are stored...
          for (const state of run.beforeLock) {
            const entries = JSON.parse(state) as [string, string][];
            const data = JSON.parse(entries.find(([key]) => key === STORAGE_KEY)?.[1] ?? '{}') as {
              sessions: { trials: { index: number }[] }[];
            };
            const indices = data.sessions[0]?.trials.map((t) => t.index) ?? [];
            expect(indices.every((i) => i < k)).toBe(true);
          }
          // ...and once locked, the slot appears (sanity check that the spy sees the data).
          if (run.afterEndEarly === null)
            expect(storedTrials(spy).map((t) => t.index)).toContain(k);
          else expect(storedTrials(spy)).toHaveLength(k);
          cleanup();
          return run;
        });
        for (const run of runs.slice(1)) {
          expect(run.beforeLock).toEqual(runs[0]?.beforeLock);
          expect(run.afterEndEarly).toEqual(runs[0]?.afterEndEarly);
        }
      });
    },
  );
});
