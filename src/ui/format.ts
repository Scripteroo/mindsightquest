import { findLevel, findMode } from '../modes/registry';
import type { PoolSnapshot, TargetDef, TargetDisplay } from '../modes/types';
import type { Choice, Outcome, Protocol, SessionStatus } from '../session/types';

const PERCENT = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 });

/** 0.3333 → "33.3%", 0.2 → "20%". */
export function percent(value: number): string {
  return PERCENT.format(value);
}

/** Chance baseline for a pool size, e.g. 3 → "33.3% (1 in 3)". */
export function baselineText(poolSize: number): string {
  return `${percent(1 / poolSize)} (1 in ${String(poolSize)})`;
}

/** Human title for a pool snapshot, e.g. "Colors · Level 1 — Primary colors" or "Zener". */
export function poolTitle(pool: PoolSnapshot): string {
  const mode = findMode(pool.modeId);
  if (mode === undefined) {
    return pool.levelId === null ? pool.modeId : `${pool.modeId} · ${pool.levelId}`;
  }
  if (mode.levels.length === 1) return mode.name;
  const level = findLevel(mode, pool.levelId);
  if (level === undefined) return `${mode.name} · ${String(pool.levelId)}`;
  return `${mode.name} · ${level.name} — ${level.description}`;
}

/** How to draw targets of a stored pool; unknown (e.g. legacy) modes fall back to text. */
export function displayFor(pool: PoolSnapshot): TargetDisplay | 'text' {
  return findMode(pool.modeId)?.display ?? 'text';
}

export function protocolLabel(protocol: Protocol): string {
  return protocol === 'practice' ? 'Practice' : 'Blind evaluation';
}

export function statusLabel(status: SessionStatus): string {
  switch (status) {
    case 'complete':
      return 'Complete';
    case 'incomplete':
      return 'Incomplete';
    case 'in-progress':
      return 'In progress';
  }
}

export function outcomeLabel(outcome: Outcome): string {
  switch (outcome) {
    case 'match':
      return 'Match';
    case 'non-match':
      return 'No match';
    case 'pass':
      return 'Passed';
  }
}

export function targetById(pool: PoolSnapshot, id: string): TargetDef | undefined {
  return pool.targets.find((t) => t.id === id);
}

/** The user's response as text: the answer's label, or "Pass". */
export function choiceLabel(choice: Choice, pool: PoolSnapshot): string {
  if (choice.kind === 'pass') return 'Pass';
  return targetById(pool, choice.targetId)?.label ?? choice.targetId;
}

const DATE_TIME = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

export function dateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : DATE_TIME.format(date);
}

export function plural(n: number, one: string, many: string): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

/** Title for a stored session: its legacy label, or the current mode/level name. */
export function sessionTitle(session: {
  readonly pool: PoolSnapshot;
  readonly legacy?: { readonly label: string };
}): string {
  return session.legacy?.label ?? poolTitle(session.pool);
}

/** YYYY-MM-DD in local time, for export file names. */
export function dateStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
