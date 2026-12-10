import type { Durability } from '../persistence/durability';
import type { StorageHealth, StoreNotice, WriteResult } from '../persistence/store';
import { plural } from './format';

/** A standing problem with device storage, or null when writes are working. */
export function healthMessage(health: StorageHealth): string | null {
  switch (health.kind) {
    case 'ok':
      return null;
    case 'unavailable':
      return "This browser isn't letting MindSightQuest store data, so sessions aren't kept after you close the app. Export anything you want to keep.";
    case 'full':
      return "Storage on this device is full, so recent changes weren't saved. Export your history, then delete sessions you no longer need.";
    case 'read-only':
      switch (health.reason) {
        case 'newer-version':
          return `This history was saved by a newer version of MindSightQuest (data version ${String(health.version)}). This version shows it read-only and won't change it, so new sessions aren't saved here.`;
        case 'unreadable':
          return "Saved history couldn't be read, and there wasn't room to keep a backup copy, so it's left untouched. New sessions aren't saved.";
        case 'not-migrated':
          return "History from an earlier version is shown read-only: there wasn't room to keep a backup copy before converting it, so it's left untouched. New sessions aren't saved. Export it to keep a copy.";
      }
  }
}

export function noticeMessage(notice: StoreNotice): string {
  switch (notice.kind) {
    case 'recovered':
      return "Saved history couldn't be read. An exact copy was kept on this device and is included in JSON exports; history starts fresh.";
    case 'migrated':
      return "History from an earlier version was converted. Sessions that don't match a current mode are kept read-only under their original names.";
    case 'unreadable-sessions':
      return `${plural(notice.count, 'saved session', 'saved sessions')} couldn't be read. ${notice.count === 1 ? "It's" : "They're"} kept as stored and included in JSON exports.`;
    case 'finalized':
      return `${plural(notice.count, 'session', 'sessions')} left in progress ${notice.count === 1 ? 'was' : 'were'} kept as Incomplete, with locked answers only.`;
  }
}

/** Why a write failed, in a sentence that never implies anything was kept. */
export function writeFailure(result: Exclude<WriteResult, { ok: true }>): string {
  switch (result.reason) {
    case 'full':
      return 'Storage on this device is full.';
    case 'read-only':
      return 'This history is read-only in this version of the app.';
    case 'unavailable':
      return "This browser isn't letting the app store data.";
  }
}

/** What the browser has promised about keeping data (never more than it granted). */
export function durabilityMessage(durability: Durability): string {
  return durability === 'persistent'
    ? 'Your browser has agreed to keep this data until you delete it.'
    : 'Browsers can clear site data when space runs low, and Safari may clear it after a few weeks without use. Export a copy to keep it safe.';
}
