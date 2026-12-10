import { MODES } from '../../modes/registry';
import type { Durability } from '../../persistence/durability';
import type { StoredSession } from '../../persistence/schema';
import type { StorageHealth, StoreNotice } from '../../persistence/store';
import { summarize } from '../../scoring/summary';
import type { Route } from '../app/routes';
import { Link } from '../components/Link';
import {
  baselineText,
  dateTime,
  percent,
  plural,
  protocolLabel,
  sessionTitle,
  statusLabel,
} from '../format';
import { durabilityMessage, healthMessage, noticeMessage } from '../storage-text';

export interface Flash {
  readonly text: string;
  readonly tone: 'ok' | 'error';
}

interface Props {
  readonly sessions: readonly StoredSession[];
  readonly unsaved: ReadonlySet<string>;
  readonly health: StorageHealth;
  readonly notices: readonly StoreNotice[];
  readonly durability: Durability;
  readonly flash: Flash | null;
  readonly navigate: (route: Route) => void;
  readonly onExport: (format: 'csv' | 'json') => void;
  readonly onClearAll: () => void;
  /** Something to delete: sessions, unreadable entries or backup copies. */
  readonly hasData: boolean;
}

/** Groups never mix pools: same mode, level and (for legacy data) the same original label. */
const groupKey = (s: StoredSession) =>
  [s.pool.modeId, String(s.pool.levelId), s.legacy?.label ?? ''].join('\u0000');

/** Known modes and levels in definition order; legacy and unknown pools after. */
function rank(s: StoredSession): number {
  let r = 0;
  for (const mode of MODES) {
    for (const level of mode.levels) {
      if (s.legacy === undefined && mode.id === s.pool.modeId && level.id === s.pool.levelId) {
        return r;
      }
      r += 1;
    }
  }
  return r;
}

/**
 * Sessions grouped by target pool, newest first, plus the data controls: export, clear all
 * and privacy copy. Rates are never combined or compared across pools.
 */
export function Progress(props: Props) {
  const { sessions, unsaved, navigate } = props;
  const groups = new Map<string, StoredSession[]>();
  for (const s of sessions) groups.set(groupKey(s), [...(groups.get(groupKey(s)) ?? []), s]);
  const ordered = [...groups.values()]
    .map((list) => [...list].sort((a, b) => b.startedAt.localeCompare(a.startedAt)))
    .sort((a, b) => (a[0] === undefined || b[0] === undefined ? 0 : rank(a[0]) - rank(b[0])));
  const problem = healthMessage(props.health);

  return (
    <>
      <h1>Progress</h1>
      {props.flash !== null && (
        <p
          class={props.flash.tone === 'error' ? 'notice notice--error' : 'notice notice--ok'}
          role="status"
        >
          {props.flash.text}
        </p>
      )}
      {problem !== null && <p class="notice notice--error">{problem}</p>}
      {props.notices.map((n) => (
        <p key={n.kind} class="notice">
          {noticeMessage(n)}
        </p>
      ))}

      {ordered.length === 0 ? (
        <p>No sessions yet. Finished and ended-early blocks will appear here.</p>
      ) : (
        ordered.map((list, i) => {
          const first = list[0];
          if (first === undefined) return null;
          const headingId = `history-group-${String(i)}`;
          return (
            <section key={groupKey(first)} class="history-group" aria-labelledby={headingId}>
              <h2 id={headingId}>{sessionTitle(first)}</h2>
              <p class="hint">
                Chance baseline {baselineText(first.pool.targets.length)}
                {first.legacy !== undefined && ' · From an earlier version (read-only)'}
              </p>
              <ul class="history-list">
                {list.map((s) => {
                  const summary = summarize(s);
                  return (
                    <li key={s.id}>
                      <Link
                        to={{ name: 'results', sessionId: s.id }}
                        navigate={navigate}
                        class="history-item"
                      >
                        <span class="history-item__date">{dateTime(s.startedAt)}</span>
                        <span class="history-item__meta">
                          {protocolLabel(s.protocol)} · {statusLabel(s.status)}
                          {s.notes.trim() !== '' && ' · Notes'}
                          {unsaved.has(s.id) && ' · Not saved on this device'}
                        </span>
                        <span class="history-item__score">
                          {summary.hitRate === null
                            ? 'Hit rate unavailable'
                            : `${plural(summary.matches, 'match', 'matches')} / ${String(summary.answered)} answered (${percent(summary.hitRate)})`}
                          {summary.passes > 0 && ` · ${String(summary.passes)} passed`}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}

      <section class="data-panel" aria-labelledby="data-heading">
        <h2 id="data-heading">Your data</h2>
        <p>
          Sessions, notes and settings are stored only in this browser on this device. Nothing is
          sent to a server, and there is no account or sync.
        </p>
        <p class="hint">{durabilityMessage(props.durability)}</p>

        <h3>Export</h3>
        <p class="hint">
          Raw data only: CSV has one row per trial; JSON has everything, including notes and
          settings.
        </p>
        <div class="actions">
          <button
            type="button"
            class="button button--secondary"
            disabled={sessions.length === 0}
            onClick={() => {
              props.onExport('csv');
            }}
          >
            Export CSV
          </button>
          <button
            type="button"
            class="button button--secondary"
            disabled={!props.hasData}
            onClick={() => {
              props.onExport('json');
            }}
          >
            Export JSON
          </button>
        </div>

        <h3>Delete</h3>
        <p class="hint">
          Delete a single session from its results page, or everything here. Deleting can't be
          undone.
        </p>
        <button
          type="button"
          class="button button--danger"
          disabled={!props.hasData || props.health.kind === 'read-only'}
          onClick={props.onClearAll}
        >
          Delete all history
        </button>
      </section>

      <p>
        <Link to={{ name: 'home' }} navigate={navigate} class="button button--secondary">
          Home
        </Link>
      </p>
    </>
  );
}

/** Body text for the clear-all confirmation, naming exactly what will go. */
export function clearAllSummary(sessionCount: number, extraCount: number): string {
  const what = sessionCount === 1 ? 'the 1 session' : `all ${String(sessionCount)} sessions`;
  const extra =
    extraCount > 0
      ? `, plus ${plural(extraCount, 'unreadable entry or backup copy', 'unreadable entries or backup copies')}`
      : '';
  return `This permanently deletes ${what}${extra} from this device, including notes. Settings are kept. Export first if you want a copy.`;
}
