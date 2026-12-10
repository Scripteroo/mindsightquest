import { Workbox } from 'workbox-window';
import { createConnectivity, type Connectivity } from './connectivity';
import { isStandalone } from './display';
import { createUpdateController, type UpdateController } from './update-controller';

/** What the UI needs from the PWA layer. */
export interface PwaServices {
  readonly updates: UpdateController;
  readonly connectivity: Connectivity;
  /** Running as an installed app (home screen), so install help is not shown. */
  readonly standalone: boolean;
}

/** Re-check for a new version when the app returns to the foreground, at most this often. */
const UPDATE_CHECK_INTERVAL_MS = 30 * 60_000;
const PROBE_TIMEOUT_MS = 8_000;

/**
 * A HEAD request for the manifest with a unique query string: the service worker's precache
 * doesn't match it and `no-store` skips the HTTP cache, so only a real server answer counts.
 */
async function probe(): Promise<boolean> {
  const url = new URL('manifest.webmanifest', document.baseURI);
  url.searchParams.set('connectivity', String(Date.now()));
  try {
    await fetch(url, {
      method: 'HEAD',
      cache: 'no-store',
      ...(typeof AbortSignal.timeout === 'function'
        ? { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }
        : {}),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Composition-root wiring: connectivity monitoring, plus (in production builds) registration
 * of the generated service worker (`sw.js`, emitted next to index.html by vite-plugin-pwa)
 * feeding its lifecycle into the update controller. URLs are resolved against the document,
 * so the app works from any origin or sub-path (SPEC: no hard-coded domain).
 */
export function startPwa(options: { readonly registerWorker: boolean }): PwaServices {
  const connectivity = createConnectivity({
    browserOnline: () => navigator.onLine,
    probe,
    events: window,
    visibility: document,
  });

  let wb: Workbox | null = null;
  const updates = createUpdateController({
    skipWaiting: () => {
      wb?.messageSkipWaiting();
    },
    reload: () => {
      window.location.reload();
    },
  });

  if (options.registerWorker && 'serviceWorker' in navigator) {
    const worker = new Workbox(new URL('sw.js', document.baseURI).href, {
      scope: new URL('./', document.baseURI).href,
    });
    wb = worker;
    // A page that loaded without a controller is claimed by the first install (clientsClaim).
    // It already runs that build, so it must not reload.
    let uncontrolledAtLoad = navigator.serviceWorker.controller === null;

    worker.addEventListener('waiting', (event) => {
      updates.waiting({ atLaunch: event.wasWaitingBeforeRegister === true });
    });
    worker.addEventListener('controlling', () => {
      const initialClaim = uncontrolledAtLoad;
      uncontrolledAtLoad = false;
      updates.controlling({ initialClaim });
    });

    let lastCheck = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastCheck < UPDATE_CHECK_INTERVAL_MS) return;
      lastCheck = Date.now();
      worker.update().catch(() => {
        connectivity.reportFailure();
      });
    });

    worker.register().catch(() => {
      // No worker (e.g. storage blocked): the app still runs, just not offline.
    });
  }

  return { updates, connectivity, standalone: isStandalone() };
}
