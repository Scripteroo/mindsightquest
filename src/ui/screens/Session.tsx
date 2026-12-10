import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { NEED_SELECTION_TEXT, PROMPT_TEXT, selectedText } from '../../audio/prompts';
import type { SpeechOutput } from '../../audio/speech';
import { parseVoiceCommand, type RecognitionCtor } from '../../audio/voice';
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
import {
  VOICE_DISCLOSURE,
  VOICE_HOW_TO,
  VOICE_OFFLINE_NOTE,
  VOICE_SHORT_NOTE,
  useSessionSpeech,
  useVoiceListener,
  voiceErrorText,
} from '../session-audio';

export interface SessionActions {
  readonly select: (choice: Choice | null) => void;
  readonly setConfidence: (confidence: Confidence | null) => void;
  readonly lock: () => void;
  readonly next: () => void;
  readonly requestEnd: () => void;
  readonly showResults: () => void;
}

export interface SessionAudio {
  /** Speech synthesis, or null when the browser can't speak. */
  readonly speech: SpeechOutput | null;
  /** SpeechRecognition constructor, or null when unsupported (voice option hidden). */
  readonly recognition: RecognitionCtor | null;
  readonly audioOn: boolean;
  readonly voiceOn: boolean;
  readonly setAudioOn: (on: boolean) => void;
  readonly setVoiceOn: (on: boolean) => void;
  /** True while a dialog is open: voice commands are ignored. */
  readonly paused: boolean;
  /** Ignore recognition results while (and this long after) the app is speaking. */
  readonly echoGuardMs: number;
  /** False while offline: the voice control says it needs a connection. Default true. */
  readonly online?: boolean;
}

interface Props {
  /** The only session state this screen ever receives; it has no target before reveal. */
  readonly view: SessionView;
  readonly actions: SessionActions;
  readonly audio: SessionAudio;
}

export const PROMPT = PROMPT_TEXT;

const CONFIDENCE_LEVELS: readonly Confidence[] = [1, 2, 3, 4, 5];

export function Session({ view, actions, audio }: Props) {
  const current = view.current;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const blockDone = view.status === 'complete';
  const trialNumber = current === null ? view.lockedCount : current.index + 1;
  const phase = current?.phase ?? null;

  const speech = useSessionSpeech(view, audio.speech, audio.audioOn, audio.echoGuardMs);
  const [voiceStatus, setVoiceStatus] = useState(VOICE_HOW_TO);
  const voiceActive = audio.recognition !== null && audio.voiceOn && view.status === 'in-progress';

  // Latest view for the recognition callback, which outlives renders.
  const viewRef = useRef(view);
  viewRef.current = view;

  const onTranscript = (transcript: string) => {
    const latest = viewRef.current.current;
    // Only while answering, never while a dialog is open or while the app is speaking.
    if (latest?.phase !== 'responding' || audio.paused || speech.isBusy()) return;
    const command = parseVoiceCommand(transcript, viewRef.current.pool.targets);
    switch (command.kind) {
      case 'select':
      case 'pass': {
        const choice =
          command.kind === 'pass'
            ? ({ kind: 'pass' } as const)
            : ({ kind: 'answer', targetId: command.targetId } as const);
        const label = choiceLabel(choice, viewRef.current.pool);
        actions.select(choice);
        speech.say(selectedText(label));
        setVoiceStatus(`Selected: ${label}. Say "lock" to lock it.`);
        return;
      }
      case 'lock':
        if (latest.selection === null) {
          speech.say(NEED_SELECTION_TEXT);
          setVoiceStatus('Nothing is selected yet. ' + VOICE_HOW_TO);
          return;
        }
        actions.lock();
        return;
      case 'none':
        setVoiceStatus(`Didn't recognize an answer. ${VOICE_HOW_TO}`);
        return;
    }
  };

  useVoiceListener(audio.recognition, voiceActive, onTranscript, (code) => {
    audio.setVoiceOn(false);
    setVoiceStatus(voiceErrorText(code));
  });

  // Each new trial starts with the instructions, not the previous trial's feedback.
  useEffect(() => {
    if (phase === 'responding') setVoiceStatus(VOICE_HOW_TO);
  }, [phase, trialNumber]);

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

      {view.status === 'in-progress' && audio.speech !== null && (
        <AudioControls audio={audio} hasVoice={speech.hasVoice} onReplay={speech.replay} />
      )}

      {current !== null && (
        <TrialPanel view={view} current={current} blockDone={blockDone} actions={actions} />
      )}

      {/* Below the answer form, so "Lock answer" stays on a small screen without scrolling. */}
      {view.status === 'in-progress' && audio.recognition !== null && (
        <VoiceControls
          on={audio.voiceOn}
          online={audio.online ?? true}
          status={voiceStatus}
          onToggle={(on) => {
            setVoiceStatus(VOICE_HOW_TO);
            audio.setVoiceOn(on);
          }}
        />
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
          <FocusDetail>{yourAnswer(current, view.pool)}</FocusDetail>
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
          <FocusDetail>{yourAnswer(current, view.pool)}</FocusDetail>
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
      <p class="prompt">{PROMPT_TEXT}</p>

      <fieldset class="answer-group">
        <legend>Your answer</legend>
        <div
          class={`answer-grid answer-grid--${display} answer-grid--n${String(pool.targets.length)}`}
        >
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
                <span class="answer__label">
                  {selected && <CheckMark />}
                  {t.label}
                </span>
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
          <span class="answer__label">
            {passSelected && <CheckMark />}
            Pass
          </span>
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
        aria-describedby="lock-hint"
        onClick={actions.lock}
      >
        Lock answer
      </button>
      <p id="lock-hint" class="hint">
        {selection === null
          ? 'Choose an answer or Pass, then lock it.'
          : `Selected: ${choiceLabel(selection, pool)}. A locked answer can't be changed.`}
      </p>
    </div>
  );
}

/**
 * Visual "selected" mark. Hidden from assistive tech so the button's accessible name stays the
 * bare label ("Wavy lines"); aria-pressed already conveys the state.
 */
function CheckMark() {
  return (
    <span class="answer__check" aria-hidden="true">
      ✓{' '}
    </span>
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
        <FocusDetail>
          Your answer: {choiceLabel(trial.choice, pool)}. {outcomeLabel(trial.outcome)}.
        </FocusDetail>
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

/**
 * Text added to a result heading for screen readers only. Focus moves to that heading after
 * each lock (decision 27), so the one announcement carries the whole result: the reveal and
 * outcome in Practice, the user's own answer in Blind. It never holds anything the screen
 * doesn't already show below the heading.
 */
function FocusDetail({ children }: { children: ComponentChildren }) {
  return <span class="visually-hidden">. {children}</span>;
}

function yourAnswer(trial: TrialView, pool: PoolSnapshot): string {
  return trial.phase === 'responding' ? '' : `Your answer: ${choiceLabel(trial.choice, pool)}.`;
}

/** Visual on/off mark; hidden from assistive tech, which gets the state from the text and aria-pressed. */
function ToggleDot({ on }: { on: boolean }) {
  return (
    <span class="chip__dot" aria-hidden="true">
      {on ? '●' : '○'}
    </span>
  );
}

/** Audio prompt on/off and Replay. Shown only when the browser can speak. */
function AudioControls({
  audio,
  hasVoice,
  onReplay,
}: {
  audio: SessionAudio;
  hasVoice: boolean;
  onReplay: () => void;
}) {
  return (
    <div class="audio-controls">
      <div class="audio-controls__row" role="group" aria-label="Audio">
        <button
          type="button"
          class="chip"
          aria-pressed={audio.audioOn}
          onClick={() => {
            audio.setAudioOn(!audio.audioOn);
          }}
        >
          <ToggleDot on={audio.audioOn} />
          Audio prompt: {audio.audioOn ? 'On' : 'Off'}
        </button>
        <button type="button" class="chip" disabled={!hasVoice} onClick={onReplay}>
          Replay
        </button>
      </div>
      {!hasVoice && (
        <p class="hint">No speech voice is available on this device, so the prompt is text only.</p>
      )}
    </div>
  );
}

/**
 * Voice answering on/off. Off: a one-line note plus the full disclosure under "Details".
 * On: the voice status line (a live region).
 */
function VoiceControls({
  on,
  online,
  status,
  onToggle,
}: {
  on: boolean;
  online: boolean;
  status: string;
  onToggle: (on: boolean) => void;
}) {
  // While off, only a message worth reading (such as an error that turned voice off) shows.
  const message = on || status !== VOICE_HOW_TO ? status : '';
  const described = [online ? null : 'voice-offline', on ? 'voice-status' : 'voice-note'];
  return (
    <div class="voice-controls">
      <button
        type="button"
        class="chip"
        aria-pressed={on}
        aria-describedby={described.filter((id) => id !== null).join(' ')}
        onClick={() => {
          onToggle(!on);
        }}
      >
        <ToggleDot on={on} />
        Voice answering: {on ? 'On' : 'Off'}
      </button>
      {!online && (
        <p id="voice-offline" class="hint voice-offline">
          {VOICE_OFFLINE_NOTE}
        </p>
      )}
      {/* Always rendered, so a status that changes (or an error after voice turns off) is read. */}
      <div role="status">
        {message !== '' && (
          <p id="voice-status" class={on ? 'voice-status' : 'hint'}>
            {message}
          </p>
        )}
      </div>
      {!on && (
        <>
          <p id="voice-note" class="hint">
            {VOICE_SHORT_NOTE}
          </p>
          <details class="voice-details">
            <summary>Details</summary>
            <p class="hint">{VOICE_DISCLOSURE}</p>
          </details>
        </>
      )}
    </div>
  );
}
