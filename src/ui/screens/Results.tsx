import { useState } from 'preact/hooks';
import type { StoredSession } from '../../persistence/schema';
import type { WriteResult } from '../../persistence/store';
import { confidenceSummary } from '../../scoring/confidence';
import { summarize, type SessionSummary } from '../../scoring/summary';
import { outcomeOf } from '../../session/engine';
import type { SessionRecord } from '../../session/types';
import type { Route } from '../app/routes';
import { Link } from '../components/Link';
import { ScrollRegion } from '../components/ScrollRegion';
import { StatusMessage, type Flash } from '../components/StatusMessage';
import { TargetFace } from '../components/TargetFace';
import {
  baselineText,
  choiceLabel,
  dateTime,
  displayFor,
  outcomeLabel,
  percent,
  plural,
  protocolLabel,
  sessionTitle,
  statusLabel,
  targetById,
} from '../format';
import { writeFailure } from '../storage-text';

interface Props {
  /** An ended session (complete or incomplete); its targets may be shown. */
  readonly record: StoredSession;
  /** Whether this session is written to the device, and if not, why. */
  readonly storage: { readonly saved: true } | { readonly saved: false; readonly reason: string };
  /** Notes and deletion are unavailable while stored data is read-only. */
  readonly writable: boolean;
  readonly flash: Flash | null;
  readonly navigate: (route: Route) => void;
  readonly onNewSession: (record: SessionRecord) => void;
  readonly onSaveNotes: (notes: string) => WriteResult;
  readonly onDelete: () => void;
}

export function Results(props: Props) {
  const { record, navigate, onNewSession } = props;
  const summary = summarize(record);
  const legacy = record.legacy !== undefined;
  return (
    <>
      <h1 tabIndex={-1}>Results</h1>
      <p class="meta">
        {sessionTitle(record)} · {protocolLabel(record.protocol)}
        <br />
        {dateTime(record.startedAt)}
      </p>
      <StatusMessage message={props.flash} />
      {/* An unsaved block is an error worth interrupting for; "Saved" is read in turn. */}
      <p
        class={props.storage.saved ? 'save-state' : 'notice notice--error'}
        role={props.storage.saved ? undefined : 'alert'}
      >
        {props.storage.saved
          ? 'Saved on this device.'
          : `Not saved on this device. ${props.storage.reason}`}
        {legacy && ' From an earlier version of the app; kept read-only under its original name.'}
      </p>
      <p class={`status status--${record.status}`}>
        {statusLabel(record.status)}
        {record.status === 'incomplete' &&
          ` — ended after ${String(summary.lockedTrials)} of ${plural(record.plannedTrials, 'planned trial', 'planned trials')}`}
      </p>

      <Stats summary={summary} />

      <p class="hint">
        Short blocks vary a lot by chance alone. The 95% interval shows the range of hit rates
        consistent with this block. Compare only with sessions that use the same target pool.
      </p>

      <ConfidenceSection record={record} />
      <TrialReview record={record} />
      <Notes
        key={record.id}
        notes={record.notes}
        editable={props.writable && !legacy}
        onSave={props.onSaveNotes}
      />

      <div class="actions actions--stack">
        {!legacy && (
          <button
            type="button"
            class="button button--primary button--block"
            onClick={() => {
              onNewSession(record);
            }}
          >
            New session
          </button>
        )}
        <Link to={{ name: 'progress' }} navigate={navigate} class="button button--secondary">
          Progress
        </Link>
        <Link to={{ name: 'home' }} navigate={navigate} class="button button--secondary">
          Home
        </Link>
      </div>

      {props.writable && (
        <section class="danger-zone" aria-labelledby="delete-heading">
          <h2 id="delete-heading">Delete</h2>
          <p class="hint">Permanently removes this session and its notes from this device.</p>
          <button type="button" class="button button--danger" onClick={props.onDelete}>
            Delete session
          </button>
        </section>
      )}
    </>
  );
}

const NOTES_MAX = 2000;

/** Optional free-text notes. "Saved" is shown only after the device accepted the write. */
function Notes({
  notes,
  editable,
  onSave,
}: {
  notes: string;
  editable: boolean;
  onSave: (notes: string) => WriteResult;
}) {
  const [draft, setDraft] = useState(notes);
  const [status, setStatus] = useState<Flash | null>(null);
  return (
    <section class="notes" aria-labelledby="notes-heading">
      <h2 id="notes-heading">Notes</h2>
      {editable ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const result = onSave(draft);
            setStatus(
              result.ok
                ? { tone: 'ok', text: 'Notes saved on this device.' }
                : { tone: 'error', text: `Notes not saved. ${writeFailure(result)}` },
            );
          }}
        >
          <label class="notes__label">
            Your notes on this session (optional)
            <textarea
              class="notes__input"
              rows={4}
              maxLength={NOTES_MAX}
              value={draft}
              onInput={(e) => {
                setDraft(e.currentTarget.value);
                setStatus(null);
              }}
            />
          </label>
          <div class="notes__actions">
            <button type="submit" class="button button--secondary" disabled={draft === notes}>
              Save notes
            </button>
            <StatusMessage message={status} okClass="notes__saved" />
          </div>
        </form>
      ) : (
        <p class={notes === '' ? 'hint' : 'notes__text'}>{notes === '' ? 'No notes.' : notes}</p>
      )}
    </section>
  );
}

function Stats({ summary }: { summary: SessionSummary }) {
  const { hitRate, interval } = summary;
  return (
    <section class="stats" aria-labelledby="stats-heading">
      <h2 id="stats-heading" class="visually-hidden">
        Summary
      </h2>
      <div class="headline">
        <p class="headline__label">Hit rate</p>
        <p class="headline__value" data-testid="hit-rate">
          {hitRate === null ? 'Unavailable' : percent(hitRate)}
        </p>
        <p class="headline__detail">
          {hitRate === null
            ? 'No answered trials, so there is no hit rate. Passes are not counted as misses.'
            : `${plural(summary.matches, 'match', 'matches')} out of ${String(summary.answered)} answered`}
        </p>
      </div>

      {hitRate !== null && interval !== null && (
        <Scale
          hitRate={hitRate}
          lower={interval.lower}
          upper={interval.upper}
          baseline={summary.baseline}
        />
      )}

      <dl class="stat-list">
        <div>
          <dt>Chance baseline</dt>
          <dd data-testid="baseline">{baselineText(summary.poolSize)}</dd>
        </div>
        <div>
          <dt>95% interval</dt>
          <dd data-testid="interval">
            {interval === null
              ? 'Unavailable'
              : `${percent(interval.lower)} – ${percent(interval.upper)}`}
          </dd>
        </div>
        <div>
          <dt>Planned trials</dt>
          <dd data-testid="planned">{String(summary.plannedTrials)}</dd>
        </div>
        <div>
          <dt>Answered</dt>
          <dd data-testid="answered">{String(summary.answered)}</dd>
        </div>
        <div>
          <dt>Matches</dt>
          <dd data-testid="matches">{String(summary.matches)}</dd>
        </div>
        <div>
          <dt>Non-matches</dt>
          <dd data-testid="non-matches">{String(summary.nonMatches)}</dd>
        </div>
        <div>
          <dt>Passes</dt>
          <dd data-testid="passes">{String(summary.passes)}</dd>
        </div>
      </dl>
    </section>
  );
}

/** Decorative 0–100% scale: interval band, observed rate and chance baseline (text above). */
function Scale(props: { hitRate: number; lower: number; upper: number; baseline: number }) {
  const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
  return (
    <figure class="scale" aria-hidden="true">
      <div class="scale__track">
        <span
          class="scale__band"
          style={{ left: pct(props.lower), width: pct(props.upper - props.lower) }}
        />
        <span class="scale__baseline" style={{ left: pct(props.baseline) }} />
        <span class="scale__point" style={{ left: pct(props.hitRate) }} />
      </div>
      <figcaption class="scale__legend">
        <span class="legend legend--point">Hit rate</span>
        <span class="legend legend--band">95% interval</span>
        <span class="legend legend--baseline">Chance</span>
      </figcaption>
    </figure>
  );
}

function ConfidenceSection({ record }: { record: SessionRecord }) {
  const summary = confidenceSummary(record.trials);
  return (
    <section class="confidence-summary" aria-labelledby="confidence-heading">
      <h2 id="confidence-heading">Confidence and matches</h2>
      {summary.available ? (
        <ScrollRegion labelledBy="confidence-heading">
          <table class="table" aria-labelledby="confidence-heading">
            <thead>
              <tr>
                <th scope="col">Confidence</th>
                <th scope="col">Answered</th>
                <th scope="col">Matches</th>
                <th scope="col">Hit rate</th>
              </tr>
            </thead>
            <tbody>
              {summary.buckets.map((b) => (
                <tr key={b.rating}>
                  <th scope="row">{String(b.rating)}</th>
                  <td>{String(b.answered)}</td>
                  <td>{String(b.matches)}</td>
                  <td>{percent(b.hitRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      ) : (
        <p class="hint">
          Shown once a block has at least 10 rated answers using two or more different ratings.
          Confidence never changes the score.
        </p>
      )}
    </section>
  );
}

function TrialReview({ record }: { record: SessionRecord }) {
  const display = displayFor(record.pool);
  return (
    <section aria-labelledby="review-heading">
      <h2 id="review-heading">Trial by trial</h2>
      {record.trials.length === 0 ? (
        <p class="hint">No trials were locked.</p>
      ) : (
        <ScrollRegion labelledBy="review-heading">
          <table class="table review" aria-labelledby="review-heading">
            <thead>
              <tr>
                <th scope="col">
                  <Abbrev short="#" full="Trial" />
                </th>
                <th scope="col">Target</th>
                <th scope="col">Answer</th>
                <th scope="col">
                  <Abbrev short="Conf." full="Confidence" />
                </th>
                <th scope="col">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {record.trials.map((trial) => {
                const target = targetById(record.pool, trial.targetId);
                const outcome = outcomeOf(trial.choice, trial.targetId);
                return (
                  <tr key={trial.index} class={`review__row review__row--${outcome}`}>
                    <th scope="row">{String(trial.index + 1)}</th>
                    <td>
                      <span class="review__target">
                        {target !== undefined && display !== 'numeral' && (
                          <TargetFace target={target} display={display} size="sm" />
                        )}
                        {target?.label ?? trial.targetId}
                      </span>
                    </td>
                    <td>{choiceLabel(trial.choice, record.pool)}</td>
                    <td>
                      {trial.confidence === null ? (
                        <Abbrev short="–" full="None" />
                      ) : (
                        String(trial.confidence)
                      )}
                    </td>
                    <td>{outcomeLabel(outcome)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </section>
  );
}

/** Short text on screen, the full word for screen readers ("#" → "Trial"). */
function Abbrev({ short, full }: { short: string; full: string }) {
  return (
    <>
      <span aria-hidden="true">{short}</span>
      <span class="visually-hidden">{full}</span>
    </>
  );
}
