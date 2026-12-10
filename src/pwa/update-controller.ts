/**
 * Deferred updates. A new service worker that finishes installing waits; this controller decides
 * when it may take over. It never activates one (or reloads the page) while a session is
 * active: only on the user's tap when no session is active, or on the next launch.
 *
 * States:
 * - `none`: nothing to do.
 * - `ready`: an update is waiting, or a newer worker already controls this page (activated
 *   from another tab), so this page runs old code until it reloads. The UI may offer
 *   "Update ready" while no session is active.
 * - `applying`: the user tapped; the waiting worker was told to activate and the page reloads
 *   as soon as it takes control, unless a session has started meanwhile (then back to `ready`).
 */

export type UpdateState = 'none' | 'ready' | 'applying';

export interface UpdateHost {
  /** Ask the waiting service worker to activate (workbox-window `messageSkipWaiting`). */
  readonly skipWaiting: () => void;
  /** Load the new version (`location.reload`). */
  readonly reload: () => void;
}

export interface UpdateController {
  readonly state: () => UpdateState;
  readonly subscribe: (listener: () => void) => () => void;
  /** True while a session screen is open (in progress, or finished but not yet left). */
  readonly setBusy: (busy: boolean) => void;
  /**
   * A new worker is installed and waiting. `atLaunch`: it was already waiting when this page
   * registered, i.e. it is the next launch after the update arrived, so it applies at once
   * when no session is active.
   */
  readonly waiting: (options?: { readonly atLaunch?: boolean }) => void;
  /**
   * A worker took control of this page. `initialClaim`: the page had no controller when it
   * loaded, so this is the first install claiming it (same build; nothing to reload).
   */
  readonly controlling: (options?: { readonly initialClaim?: boolean }) => void;
  /** The user tapped "Update". Returns false (and does nothing) while busy or with no update. */
  readonly apply: () => boolean;
}

export function createUpdateController(host: UpdateHost): UpdateController {
  let state: UpdateState = 'none';
  let busy = false;
  /** A newer worker already controls the page: applying means reloading only. */
  let reloadOnly = false;
  const listeners = new Set<() => void>();

  const set = (next: UpdateState) => {
    if (next === state) return;
    state = next;
    for (const listener of [...listeners]) listener();
  };

  const apply = (): boolean => {
    if (busy || state !== 'ready') return false;
    if (reloadOnly) {
      host.reload();
      return true;
    }
    set('applying');
    host.skipWaiting();
    return true;
  };

  return {
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setBusy: (next) => {
      busy = next;
    },
    waiting: (options) => {
      if (state === 'applying') return;
      set('ready');
      if (options?.atLaunch === true) apply();
    },
    controlling: (options) => {
      if (state === 'applying') {
        reloadOnly = true;
        if (busy) set('ready');
        else host.reload();
        return;
      }
      if (options?.initialClaim === true) return;
      // Activated elsewhere (another tab): this page is now stale; reload on the next tap.
      reloadOnly = true;
      set('ready');
    },
    apply,
  };
}
