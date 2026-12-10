import { MODES } from '../../modes/registry';
import type { ModeDefinition } from '../../modes/types';
import type { Route } from '../app/routes';
import { Link } from '../components/Link';
import { TargetFace } from '../components/TargetFace';
import { percent } from '../format';

interface Props {
  readonly navigate: (route: Route) => void;
  /** False when already running as an installed app. */
  readonly showInstallHelp?: boolean;
}

/** "A → B", read by screen readers as "A, then B". */
function Steps({ steps }: { steps: readonly string[] }) {
  return (
    <>
      {steps.map((step, i) => (
        <span key={step}>
          {i > 0 && (
            <>
              <span aria-hidden="true"> → </span>
              <span class="visually-hidden">, then </span>
            </>
          )}
          {step}
        </span>
      ))}
    </>
  );
}

function baselineSummary(mode: ModeDefinition): string {
  const sizes = mode.levels.map((l) => l.targets.length);
  if (sizes.length === 1) return `Chance baseline ${percent(1 / (sizes[0] ?? 1))}`;
  return `Chance baseline ${sizes.map((n) => percent(1 / n)).join(', ')} by level`;
}

/**
 * A glimpse of the mode's (default level's) targets. Digits show the full range as
 * "0 1 2 … 9" so the row never suggests a smaller pool; other modes show every target.
 */
function FacePreview({ mode }: { mode: ModeDefinition }) {
  const targets = mode.levels[0]?.targets ?? [];
  const first = targets[0];
  const last = targets.at(-1);
  if (mode.display === 'numeral' && first !== undefined && last !== undefined) {
    return (
      <span
        class="mode-card__faces"
        role="img"
        aria-label={`Digits ${first.label} to ${last.label}`}
      >
        {targets.slice(0, 3).map((t) => (
          <TargetFace key={t.id} target={t} display="numeral" size="sm" />
        ))}
        <span class="mode-card__ellipsis">…</span>
        <TargetFace target={last} display="numeral" size="sm" />
      </span>
    );
  }
  return (
    <span class="mode-card__faces" aria-hidden="true">
      {targets.map((t) => (
        <TargetFace key={t.id} target={t} display={mode.display} size="sm" />
      ))}
    </span>
  );
}

export function Home({ navigate, showInstallHelp = true }: Props) {
  return (
    <>
      {/* <wbr>: at very large text sizes the name wraps between its two words. */}
      <h1 class="home-title" tabIndex={-1}>
        MindSight
        <wbr />
        Quest
      </h1>
      <p class="lede">
        Solo perception practice. A target is hidden at random; you record your impression, lock it,
        and compare your matches with chance.
      </p>

      <nav aria-label="Modes">
        <ul class="mode-list">
          {MODES.map((mode) => (
            <li key={mode.id}>
              <Link to={{ name: 'setup', modeId: mode.id }} navigate={navigate} class="mode-card">
                <FacePreview mode={mode} />
                <span class="mode-card__name">{mode.name}</span>
                <span class="mode-card__summary">{mode.summary}</span>
                <span class="mode-card__baseline">{baselineSummary(mode)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {showInstallHelp && (
        <section class="install-help" aria-labelledby="install-heading">
          <h2 id="install-heading">Install</h2>
          <p>Add MindSightQuest to your home screen from your browser:</p>
          <ul>
            <li>
              <strong>iPhone or iPad (Safari):</strong>{' '}
              <Steps steps={['Share', 'Add to Home Screen']} />
            </li>
            <li>
              <strong>Android:</strong> <Steps steps={['browser menu', 'Install']} /> (or Add to
              Home screen)
            </li>
          </ul>
          <p class="hint">Menu names vary by browser and version.</p>
        </section>
      )}

      <section class="privacy" aria-labelledby="privacy-heading">
        <h2 id="privacy-heading">Privacy</h2>
        <p>
          No account, analytics or ads. Results stay on this device, where you can export or delete
          them from Progress. The app sends nothing to a server; only optional voice answering uses
          your browser's speech service.
        </p>
      </section>
    </>
  );
}
