import { useState } from 'preact/hooks';
import { MODES, defaultLevel, findLevel, findMode } from '../../modes/registry';
import type { Protocol } from '../../session/types';
import { TRIAL_COUNT_OPTIONS, type Settings, type SetupChoices } from '../app/settings';
import { TargetFace } from '../components/TargetFace';
import { baselineText } from '../format';

interface Props {
  readonly initialModeId: string;
  readonly settings: Settings;
  /** False when the browser has no secure random source (sessions fail closed). */
  readonly canStart: boolean;
  readonly onStart: (choices: SetupChoices) => void;
}

const PROTOCOLS: readonly { id: Protocol; name: string; description: string }[] = [
  {
    id: 'practice',
    name: 'Practice',
    description: 'See the target and whether it matched right after you lock each answer.',
  },
  {
    id: 'blind',
    name: 'Blind evaluation',
    description: 'Targets and matches stay hidden until every planned trial is done.',
  },
];

function levelFor(modeId: string, settings: Settings): string | null {
  const mode = findMode(modeId);
  if (mode === undefined) return null;
  const saved = settings.levelByMode[modeId];
  if (saved !== undefined && findLevel(mode, saved) !== undefined) return saved;
  return defaultLevel(mode).id;
}

export function Setup({ initialModeId, settings, canStart, onStart }: Props) {
  const [modeId, setModeId] = useState(initialModeId);
  const [levelId, setLevelId] = useState(() => levelFor(initialModeId, settings));
  const [protocol, setProtocol] = useState<Protocol>(settings.protocol);
  const [plannedTrials, setPlannedTrials] = useState(settings.plannedTrials);

  const mode = findMode(modeId) ?? MODES[0];
  if (mode === undefined) return null;
  const level = findLevel(mode, levelId) ?? defaultLevel(mode);

  const chooseMode = (id: string) => {
    setModeId(id);
    setLevelId(levelFor(id, settings));
  };

  return (
    <>
      <h1>Set up a session</h1>
      <form
        class="setup"
        onSubmit={(e) => {
          e.preventDefault();
          if (canStart) onStart({ modeId: mode.id, levelId: level.id, protocol, plannedTrials });
        }}
      >
        <fieldset class="choice-group">
          <legend>Mode</legend>
          <div class="choice-row">
            {MODES.map((m) => (
              <label key={m.id} class="choice">
                <input
                  type="radio"
                  name="mode"
                  value={m.id}
                  checked={m.id === mode.id}
                  onChange={() => {
                    chooseMode(m.id);
                  }}
                />
                <span class="choice__name">{m.name}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {mode.levels.length > 1 && (
          <fieldset class="choice-group">
            <legend>Level</legend>
            <div class="choice-stack">
              {mode.levels.map((l) => (
                <label key={String(l.id)} class="choice">
                  <input
                    type="radio"
                    name="level"
                    value={String(l.id)}
                    checked={l.id === level.id}
                    onChange={() => {
                      setLevelId(l.id);
                    }}
                  />
                  <span class="choice__name">
                    {l.name} — {l.description}
                  </span>
                  <span class="choice__detail">{String(l.targets.length)} colors</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <section class="pool" aria-labelledby="pool-heading">
          <h2 id="pool-heading">Target pool</h2>
          <ul class="pool-list">
            {level.targets.map((t) => (
              <li key={t.id} class="pool-item">
                {mode.display !== 'numeral' && (
                  <TargetFace target={t} display={mode.display} size="sm" />
                )}
                <span>{t.label}</span>
              </li>
            ))}
          </ul>
          <p class="pool-baseline">
            Chance baseline: <strong>{baselineText(level.targets.length)}</strong>
          </p>
          <p class="hint">
            Each trial draws one target at random, independently, with every target equally likely.
            Repeats can happen.
          </p>
        </section>

        <fieldset class="choice-group">
          <legend>Feedback</legend>
          <div class="choice-stack">
            {PROTOCOLS.map((p) => (
              <label key={p.id} class="choice">
                <input
                  type="radio"
                  name="protocol"
                  value={p.id}
                  checked={p.id === protocol}
                  onChange={() => {
                    setProtocol(p.id);
                  }}
                />
                <span class="choice__name">{p.name}</span>
                <span class="choice__detail">{p.description}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset class="choice-group">
          <legend>Trials</legend>
          <div class="choice-row">
            {TRIAL_COUNT_OPTIONS.map((n) => (
              <label key={n} class="choice">
                <input
                  type="radio"
                  name="trials"
                  value={String(n)}
                  checked={n === plannedTrials}
                  onChange={() => {
                    setPlannedTrials(n);
                  }}
                />
                <span class="choice__name">{String(n)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <p class="hint">
          Optional: practice with a blindfold or with the phone face down. The app can't check
          either, so treat it as a personal practice setup.
        </p>

        {!canStart && (
          <p class="notice notice--error" role="alert">
            This browser has no secure random number source, so sessions can't start here.
          </p>
        )}

        <button type="submit" class="button button--primary button--block" disabled={!canStart}>
          Start session
        </button>
      </form>
    </>
  );
}
