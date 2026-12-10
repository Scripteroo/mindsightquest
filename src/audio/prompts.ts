/**
 * Every string the app speaks. Before lock only PROMPT_TEXT is ever spoken, and it is the same
 * byte-for-byte on every trial; it never depends on the target. This module cannot import
 * `session/`, so it can only speak what the presentation layer passes in after a reveal.
 */

export const PROMPT_TEXT = 'What is your impression of the hidden target?';

/** Blind evaluation, after each lock (no target, no correctness). */
export const LOCKED_TEXT = 'Answer locked.';

/** Blind evaluation, after the final lock. Targets are revealed on the results screen. */
export const BLOCK_COMPLETE_TEXT = 'Answer locked. Block complete.';

/** Spoken "lock" with nothing selected. */
export const NEED_SELECTION_TEXT = 'Choose an answer or pass before locking.';

export type SpokenOutcome = 'match' | 'non-match' | 'pass';

const OUTCOME_WORDS: Readonly<Record<SpokenOutcome, string>> = {
  match: 'Match',
  'non-match': 'No match',
  pass: 'Passed',
};

/** Practice reveal, spoken only after the target is shown on screen. */
export function revealText(targetLabel: string, outcome: SpokenOutcome): string {
  return `Target: ${targetLabel}. ${OUTCOME_WORDS[outcome]}.`;
}

/** Voice echo: the user's own selection, never the target. */
export function selectedText(choiceLabel: string): string {
  return `Selected: ${choiceLabel}.`;
}
