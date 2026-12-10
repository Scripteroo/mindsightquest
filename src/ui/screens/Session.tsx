import { useEffect, useRef } from 'preact/hooks';
import type { PoolSnapshot } from '../../modes/types';
import type {
  Choice,
  Confidence,
  RevealedTrial,
  SessionView,
  TrialView,
} from '../../session/types';
import { TargetFace } from '../components/TargetFace';
import {
  baselineText,
  choiceLabel,
  displayFor,
  outcomeLabel,
  poolTitle,
  protocolLabel,
} from '../format';

export interface SessionActions {
  readonly select: (choice: Choice | null) => void;
  readonly setConfidence: (confidence: Confidence | null) => void;
  readonly lock: () => void;
  readonly next: () => void;
  readonly requestEnd: () => void;
  readonly showResults: () => void;
}

interface Props {
  /** The only session state this screen ever receives; it has no target before reveal. */
  readonly view: SessionView;
  readonly actions: SessionActions;
}

export const PROMPT = 'What is your impression of the hidden target?';

const CONFIDENCE_LEVELS: readonly Confidence[] = [1, 2, 3, 4, 5];

export function Session({ view, actions }: Props) {
  const current = view.current;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const blockDone = view.status === 'complete';
  const trialNumber = current === null ? view.lockedCount : current.index + 1;
  const phase = current?.phase ?? null;

  // Move focus to the trial heading when a new trial starts, and to the result after lock.
  useEffect(() => {
    const target =
      phase === 'responding' ? headingRef.current : document.getElementById('trial-result-heading');
    target?.focus();
  }, [phase, trialNumber]);

  return (
    <section class="session" aria-labelledby="trial-heading">
      <div class="session-bar">
        <p class="session-meta">
          {poolTitle(view.pool)} · {protocolLabel(view.protocol)}
          <br />
          Chance baseline {baselineText(view.pool.targets.length)}
        </p>
        {view.status === 'in-progress' && (
          <button type="button" class="button button--quiet" onClick={actions.requestEnd}>
            End session
          </button>
        )}
      </div>

      <h1 id="trial-heading" ref={headingRef} tabIndex={-1}>
        Trial {String(trialNumber)} of {String(view.plannedTrials)}
      </h1>
      <progress
        class="session-progress"
        max={view.plannedTrials}
        value={view.lockedCount}
        aria-label={`${String(view.lockedCount)} of ${String(view.plannedTrials)} trials locked`}
      />

      {current !== null && (
        <TrialPanel view={view} current={current} blockDone={blockDone} actions={actions} />
      )}
    </section>
  );
}

function TrialPanel({
  view,
  current,
  blockDone,
  actions,
}: {
  view: SessionView;
  current: TrialView;
  blockDone: boolean;
  actions: SessionActions;
}) {
  if (current.phase === 'responding') {
    return (
      <ResponseForm
        pool={view.pool}
        selection={current.selection}
        confidence={current.confidence}
        actions={actions}
      />
    );
  }
  if (view.protocol === 'blind') {
    // Blind evaluation: nothing about the target until the block ends, and even then the
    // reveal happens on the results screen.
    return blockDone ? (
      <div class="trial-result">
        <h2 id="trial-result-heading" tabIndex={-1}>
          Block complete
        </h2>
        <p>
          All {String(view.plannedTrials)} trials are locked. Targets are revealed in the results.
        </p>
        <button
          type="button"
          class="button button--primary button--block"
          onClick={actions.showResults}
        >
          See results
        </button>
      </div>
    ) : (
      <div class="trial-result">
        <h2 id="trial-result-heading" tabIndex={-1}>
          Answer locked
        </h2>
        {current.phase === 'locked-hidden' && (
          <p>Your answer: {choiceLabel(current.choice, view.pool)}</p>
        )}
        <p class="hint">Targets stay hidden until the block ends.</p>
        <button type="button" class="button button--primary button--block" onClick={actions.next}>
          Next trial
        </button>
      </div>
    );
  }
  if (current.phase !== 'revealed') return null;
  return (
    <Reveal
      pool={view.pool}
      trial={current}
      onContinue={blockDone ? actions.showResults : actions.next}
      continueLabel={blockDone ? 'See results' : 'Next trial'}
    />
  );
}

function ResponseForm({
  pool,
  selection,
  confidence,
  actions,
}: {
  pool: PoolSnapshot;
  selection: Choice | null;
  confidence: Confidence | null;
  actions: SessionActions;
}) {
  const display = displayFor(pool);
  const isSelected = (id: string) => selection?.kind === 'answer' && selection.targetId === id;
  const passSelected = selection?.kind === 'pass';

  return (
    <div class="response">
      <p class="prompt">{PROMPT}</p>

      <fieldset class="answer-group">
        <legend>Your answer</legend>
        <div class={`answer-grid answer-grid--${display}`}>
          {pool.targets.map((t) => {
            const selected = isSelected(t.id);
            return (
              <button
                key={t.id}
                type="button"
                class="answer"
                aria-pressed={selected}
                onClick={() => {
                  actions.select(selected ? null : { kind: 'answer', targetId: t.id });
                }}
              >
                {display !== 'numeral' && <TargetFace target={t} display={display} />}
                <span class="answer__label">{t.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          class="answer answer--pass"
          aria-pressed={passSelected}
          onClick={() => {
            actions.select(passSelected ? null : { kind: 'pass' });
          }}
        >
          <span class="answer__label">Pass</span>
        </button>
      </fieldset>

      {/* A Pass carries no confidence: the picker stays visible and focusable but inert. */}
      <fieldset
        class="confidence"
        aria-describedby={passSelected ? 'confidence-pass-note' : undefined}
      >
        <legend>
          Confidence <span class="legend-note">(optional, 1 = low, 5 = high)</span>
        </legend>
        <div class="confidence-row">
          {CONFIDENCE_LEVELS.map((c) => (
            <button
              key={c}
              type="button"
              class="confidence__option"
              aria-label={`Confidence ${String(c)}`}
              aria-pressed={confidence === c}
              aria-disabled={passSelected}
              onClick={() => {
                if (passSelected) return;
                actions.setConfidence(confidence === c ? null : c);
              }}
            >
              {String(c)}
            </button>
          ))}
        </div>
        {passSelected && (
          <p id="confidence-pass-note" class="hint confidence__note">
            Confidence isn't recorded for a Pass.
          </p>
        )}
      </fieldset>

      <button
        type="button"
        class="button button--primary button--block"
        disabled={selection === null}
        onClick={actions.lock}
      >
        Lock answer
      </button>
      <p class="hint">
        {selection === null
          ? 'Choose an answer or Pass, then lock it.'
          : `Selected: ${choiceLabel(selection, pool)}. A locked answer can't be changed.`}
      </p>
    </div>
  );
}

function Reveal({
  pool,
  trial,
  onContinue,
  continueLabel,
}: {
  pool: PoolSnapshot;
  trial: RevealedTrial;
  onContinue: () => void;
  continueLabel: string;
}) {
  return (
    <div class={`trial-result reveal reveal--${trial.outcome}`}>
      <h2 id="trial-result-heading" tabIndex={-1}>
        Target: {trial.target.label}
      </h2>
      <div class="reveal__target">
        <TargetFace target={trial.target} display={displayFor(pool)} size="lg" />
      </div>
      <p>Your answer: {choiceLabel(trial.choice, pool)}</p>
      <p class={`outcome outcome--${trial.outcome}`}>{outcomeLabel(trial.outcome)}</p>
      <button type="button" class="button button--primary button--block" onClick={onContinue}>
        {continueLabel}
      </button>
    </div>
  );
}
