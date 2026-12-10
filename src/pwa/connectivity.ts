/**
 * Online/offline state for the "No network — using cached content." banner.
 *
 * `navigator.onLine === false` is reliable (no network interface), but `true` only means some
 * interface is up: Wi-Fi without internet or a captive portal still reports online. So the
 * monitor also checks for real: a tiny same-origin request (`probe`) that bypasses the service
 * worker and HTTP cache. It probes at start, on the `online` event, when the page becomes
 * visible again, and when something else reports a failed fetch (`reportFailure`). While a
 * probe has failed but the browser still claims to be online, it re-probes every
 * `retryMs`. Between checks the state can be stale; the banner may lag a real change by
 * up to one retry interval.
 *
 * Probing pauses while the page is hidden (`visibilityState === 'hidden'`): a backgrounded
 * app makes no requests at all, periodic or otherwise. Any check due meanwhile is replaced by
 * one probe the moment the page is visible again. The `offline` event still applies at once,
 * because it needs no request.
 */

export interface ConnectivityHost {
  /** `navigator.onLine`. */
  readonly browserOnline: () => boolean;
  /** Resolves true when the server answered (any status), false when the request failed. */
  readonly probe: () => Promise<boolean>;
  /** Receives `online` / `offline` (window). */
  readonly events: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
  /** Receives `visibilitychange` (document). */
  readonly visibility: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> & {
    readonly visibilityState: DocumentVisibilityState;
  };
  readonly retryMs?: number;
}

export interface Connectivity {
  readonly online: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
  /** A request failed in a way that suggests no network (e.g. a service-worker update check). */
  readonly reportFailure: () => void;
  readonly stop: () => void;
}

const DEFAULT_RETRY_MS = 30_000;

export function createConnectivity(host: ConnectivityHost): Connectivity {
  const retryMs = host.retryMs ?? DEFAULT_RETRY_MS;
  let online = host.browserOnline();
  let retry: ReturnType<typeof setTimeout> | undefined;
  /** Only the latest probe may change the state. */
  let probeId = 0;
  let stopped = false;
  const listeners = new Set<() => void>();

  const set = (next: boolean) => {
    if (next === online) return;
    online = next;
    for (const listener of [...listeners]) listener();
  };

  const clearRetry = () => {
    if (retry !== undefined) clearTimeout(retry);
    retry = undefined;
  };

  const hidden = () => host.visibility.visibilityState === 'hidden';

  const check = () => {
    clearRetry();
    if (stopped) return;
    if (!host.browserOnline()) {
      probeId += 1;
      set(false);
      return; // the `online` event will trigger the next check
    }
    // Hidden: no request now; becoming visible runs one check immediately.
    if (hidden()) return;
    probeId += 1;
    const id = probeId;
    void host
      .probe()
      .catch(() => false)
      .then((ok) => {
        if (stopped || id !== probeId) return;
        set(ok);
        if (!ok && !hidden()) retry = setTimeout(check, retryMs);
      });
  };

  const onOffline = () => {
    clearRetry();
    probeId += 1;
    set(false);
  };
  const onVisibilityChange = () => {
    if (hidden()) {
      clearRetry(); // no periodic requests in the background
      probeId += 1; // a probe in flight no longer decides; the next visible check does
      return;
    }
    check();
  };

  host.events.addEventListener('online', check);
  host.events.addEventListener('offline', onOffline);
  host.visibility.addEventListener('visibilitychange', onVisibilityChange);
  check();

  return {
    online: () => online,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reportFailure: check,
    stop: () => {
      stopped = true;
      clearRetry();
      host.events.removeEventListener('online', check);
      host.events.removeEventListener('offline', onOffline);
      host.visibility.removeEventListener('visibilitychange', onVisibilityChange);
    },
  };
}
