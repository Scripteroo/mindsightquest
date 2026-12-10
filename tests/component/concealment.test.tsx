import { cleanup, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { poolFor } from '../../src/modes/registry';
import type { Protocol } from '../../src/session/types';
import {
  answer,
  clickButton,
  lock,
  observable,
  setConfidence,
  startSession,
  type StartOptions,
} from '../support/app';

/**
 * Rendered-UI concealment (SPEC: no target in visible text, assistive labels, announcements,
 * prompts or other rendered UI before reveal). For every mode × protocol, everything
 * observable — full DOM including ARIA and attributes, document.title and URL — must be
 * byte-identical whichever target the RNG forced.
 */

const PLANNED = 10;
/** Each test renders the app many times; CI runners are several times slower than local. */
const SLOW = { timeout: 30_000 };

const CASES: readonly (StartOptions & { name: string; levelId: string | null })[] = [
  {
    name: 'Colors L1',
    modeId: 'colors',
    level: 'Level 1',
    levelId: 'primary',
    protocol: 'practice',
  },
  { name: 'Colors L2', modeId: 'colors', level: 'Level 2', levelId: 'six', protocol: 'practice' },
  { name: 'Colors L3', modeId: 'colors', level: 'Level 3', levelId: 'eight', protocol: 'practice' },
  { name: 'Zener', modeId: 'zener', levelId: null, protocol: 'practice' },
  { name: 'Numbers', modeId: 'numbers', levelId: null, protocol: 'practice' },
];

const PROTOCOLS: readonly Protocol[] = ['practice', 'blind'];

const labelsOf = (c: (typeof CASES)[number]) =>
  poolFor(c.modeId, c.levelId).targets.map((t) => t.label);

/** Forced sequence: `first` on trial 1, then fixed filler targets. */
const forced = (first: number) => [first, ...Array.from({ length: PLANNED - 1 }, () => 0)];

/** Snapshots of the first trial before lock: fresh, after selecting, after confidence, after Pass. */
function preLockTrace(c: StartOptions, first: number, labels: readonly string[]): string[] {
  startSession(forced(first), c);
  const trace = [observable()];
  answer(labels[0] ?? '');
  trace.push(observable());
  setConfidence(4);
  trace.push(observable());
  answer(labels[labels.length - 1] ?? '');
  trace.push(observable());
  answer('Pass');
  trace.push(observable());
  return trace;
}

describe.each(PROTOCOLS)('pre-lock concealment (%s)', (protocol) => {
  describe.each(CASES.map((c) => [c.name, { ...c, protocol }] as const))('%s', (_name, c) => {
    const labels = labelsOf(c);

    it('renders an identical first trial whichever target is drawn', SLOW, () => {
      const traces = labels.map((_, k) => {
        const trace = preLockTrace(c, k, labels);
        cleanup();
        return trace;
      });
      // Sanity: the session screen really rendered (with every answer and the prompt).
      expect(traces[0]?.[0]).toContain('What is your impression of the hidden target?');
      for (const label of labels) expect(traces[0]?.[0]).toContain(label);
      for (const trace of traces.slice(1)) expect(trace).toEqual(traces[0]);
    });

    it('renders an identical second trial whichever target is drawn next', SLOW, () => {
      const snapshots = labels.map((_, k) => {
        startSession([0, k, ...Array.from({ length: PLANNED - 2 }, () => 0)], c);
        answer(labels[1] ?? '');
        lock();
        clickButton('Next trial');
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Trial 2 of 10');
        const snapshot = observable();
        cleanup();
        return snapshot;
      });
      for (const s of snapshots.slice(1)) expect(s).toBe(snapshots[0]);
    });
  });
});

describe('blind evaluation conceals every target until the block ends', () => {
  describe.each(CASES.map((c) => [c.name, { ...c, protocol: 'blind' as const }] as const))(
    '%s',
    (_name, c) => {
      const labels = labelsOf(c);
      const n = labels.length;
      const sequences = [
        ...labels.map((_, k) => Array.from({ length: PLANNED }, () => k)),
        Array.from({ length: PLANNED }, (_, i) => i % n),
        Array.from({ length: PLANNED }, (_, i) => (n - 1 - (i % n) + n) % n),
      ];

      it('produces the same observable trace for any target sequence', SLOW, () => {
        const traces = sequences.map((sequence) => {
          startSession(sequence, c);
          const trace: string[] = [];
          for (let i = 0; i < PLANNED; i += 1) {
            if (i % 3 === 2) answer('Pass');
            else answer(labels[i % n] ?? '');
            if (i % 2 === 0) setConfidence(((i % 5) + 1) as 1 | 2 | 3 | 4 | 5);
            trace.push(observable());
            lock();
            trace.push(observable());
            if (i < PLANNED - 1) clickButton('Next trial');
          }
          // After the final lock: "Block complete", still nothing about targets.
          expect(screen.getByRole('heading', { name: /^Block complete\./ })).toBeInTheDocument();
          cleanup();
          return trace;
        });
        for (const trace of traces.slice(1)) expect(trace).toEqual(traces[0]);
      });
    },
  );
});
