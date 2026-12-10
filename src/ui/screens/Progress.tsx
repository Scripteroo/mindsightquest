import { MODES } from '../../modes/registry';
import type { PoolSnapshot } from '../../modes/types';
import { summarize } from '../../scoring/summary';
import type { SessionRecord } from '../../session/types';
import type { Route } from '../app/routes';
import { Link } from '../components/Link';
import { baselineText, dateTime, percent, poolTitle, protocolLabel, statusLabel } from '../format';

interface Props {
  readonly sessions: readonly SessionRecord[];
  readonly navigate: (route: Route) => void;
}

const poolKey = (pool: PoolSnapshot) => `${pool.modeId}\u0000${String(pool.levelId)}`;

/** Sort order: known modes and levels in definition order, anything else (legacy) after. */
function poolRank(pool: PoolSnapshot): number {
  let rank = 0;
  for (const mode of MODES) {
    for (const level of mode.levels) {
      if (mode.id === pool.modeId && level.id === pool.levelId) return rank;
      rank += 1;
    }
  }
  return rank;
}

/**
 * Sessions grouped by target pool (mode + level), newest first. Rates are never combined or
 * compared across pools of different sizes.
 */
export function Progress({ sessions, navigate }: Props) {
  const groups = new Map<string, SessionRecord[]>();
  for (const s of sessions) {
    const key = poolKey(s.pool);
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const ordered = [...groups.values()]
    .map((list) => [...list].sort((a, b) => b.startedAt.localeCompare(a.startedAt)))
    .sort((a, b) => poolRank(a[0]?.pool ?? EMPTY_POOL) - poolRank(b[0]?.pool ?? EMPTY_POOL));

  return (
    <>
      <h1>Progress</h1>
      <p class="notice">
        History isn't saved yet: sessions listed here are lost when you close or reload the app.
      </p>
      {ordered.length === 0 ? (
        <p>No sessions yet. Finished and ended-early blocks will appear here.</p>
      ) : (
        ordered.map((list) => {
          const pool = list[0]?.pool ?? EMPTY_POOL;
          const headingId = `pool-${poolKey(pool).replace(/[^a-z0-9]+/gi, '-')}`;
          return (
            <section key={poolKey(pool)} class="history-group" aria-labelledby={headingId}>
              <h2 id={headingId}>{poolTitle(pool)}</h2>
              <p class="hint">Chance baseline {baselineText(pool.targets.length)}</p>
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
                        </span>
                        <span class="history-item__score">
                          {summary.hitRate === null
                            ? 'Hit rate unavailable'
                            : `${String(summary.matches)} of ${String(summary.answered)} matched (${percent(summary.hitRate)})`}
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
      <p>
        <Link to={{ name: 'home' }} navigate={navigate} class="button button--secondary">
          Home
        </Link>
      </p>
    </>
  );
}

const EMPTY_POOL: PoolSnapshot = { modeId: '', levelId: null, targets: [] };
