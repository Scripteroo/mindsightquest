import { outcomeOf } from '../session/engine';
import type { Envelope, StoredSession } from './schema';

/**
 * Raw-data exports. CSV has one row per locked trial (a session with no locked trials gets one
 * row with empty trial fields, so it is never silently missing). No hit rates or intervals:
 * those are derived, and can be recomputed from these rows.
 */

export const CSV_COLUMNS = [
  'session_id',
  'mode',
  'level',
  'legacy_label',
  'pool',
  'pool_size',
  'chance_baseline',
  'protocol',
  'planned_trials',
  'status',
  'started_at',
  'ended_at',
  'notes',
  'trial',
  'target_id',
  'target_label',
  'response_id',
  'response_label',
  'outcome',
  'confidence',
  'locked_at',
  'app_version',
] as const;

/** RFC 4180: quote fields containing a comma, double quote, CR or LF; double inner quotes. */
export function csvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const csvRow = (fields: readonly string[]) => fields.map(csvField).join(',');

function sessionRows(s: StoredSession): string[][] {
  const labelOf = (id: string) => s.pool.targets.find((t) => t.id === id)?.label ?? id;
  const base = [
    s.id,
    s.pool.modeId,
    s.pool.levelId ?? '',
    s.legacy?.label ?? '',
    s.pool.targets.map((t) => t.label).join('|'),
    String(s.pool.targets.length),
    String(s.baseline),
    s.protocol,
    String(s.plannedTrials),
    s.status,
    s.startedAt,
    s.endedAt ?? '',
    s.notes,
  ];
  if (s.trials.length === 0) return [[...base, '', '', '', '', '', '', '', '', s.appVersion]];
  return s.trials.map((t) => {
    const responseId = t.choice.kind === 'pass' ? 'pass' : t.choice.targetId;
    return [
      ...base,
      String(t.index + 1),
      t.targetId,
      labelOf(t.targetId),
      responseId,
      t.choice.kind === 'pass' ? 'Pass' : labelOf(t.choice.targetId),
      outcomeOf(t.choice, t.targetId),
      t.confidence === null ? '' : String(t.confidence),
      t.lockedAt,
      s.appVersion,
    ];
  });
}

/** CSV with a header row, CRLF line endings (RFC 4180), sessions in the given order. */
export function sessionsToCsv(sessions: readonly StoredSession[]): string {
  const lines = [csvRow(CSV_COLUMNS), ...sessions.flatMap(sessionRows).map(csvRow)];
  return `${lines.join('\r\n')}\r\n`;
}

export interface BackupCopy {
  readonly key: string;
  readonly raw: string;
}

/**
 * The whole envelope (sessions, settings, unreadable entries) as pretty JSON. Copies of data
 * that couldn't be read are included under `backups` so nothing on the device is out of reach.
 */
export function envelopeToJson(envelope: Envelope, backups: readonly BackupCopy[] = []): string {
  const data = backups.length === 0 ? envelope : { ...envelope, backups };
  return `${JSON.stringify(data, null, 2)}\n`;
}
