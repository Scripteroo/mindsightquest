import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConnectivity } from '../../../src/pwa/connectivity';

function setup(
  options: { browserOnline?: boolean; probe?: boolean; visibility?: DocumentVisibilityState } = {},
) {
  let browserOnline = options.browserOnline ?? true;
  let probeResult = options.probe ?? true;
  const probe = vi.fn(() => Promise.resolve(probeResult));
  const events = new EventTarget();
  const state: { visibilityState: DocumentVisibilityState } = {
    visibilityState: options.visibility ?? 'visible',
  };
  const visibility = Object.assign(new EventTarget(), state);
  const net = createConnectivity({
    browserOnline: () => browserOnline,
    probe,
    events,
    visibility,
    retryMs: 1000,
  });
  const changes = vi.fn();
  net.subscribe(changes);
  return {
    net,
    probe,
    changes,
    events,
    visibility,
    goOffline() {
      browserOnline = false;
      events.dispatchEvent(new Event('offline'));
    },
    goOnline() {
      browserOnline = true;
      events.dispatchEvent(new Event('online'));
    },
    setProbe(ok: boolean) {
      probeResult = ok;
    },
    setVisibility(next: DocumentVisibilityState) {
      visibility.visibilityState = next;
      visibility.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

describe('connectivity', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts from navigator.onLine and confirms with a probe', async () => {
    const t = setup();
    expect(t.net.online()).toBe(true);
    await settle();
    expect(t.probe).toHaveBeenCalledTimes(1);
    expect(t.net.online()).toBe(true);
  });

  it('starts offline without probing when the browser reports offline', async () => {
    const t = setup({ browserOnline: false });
    await settle();
    expect(t.net.online()).toBe(false);
    expect(t.probe).not.toHaveBeenCalled();
  });

  it("doesn't trust navigator.onLine alone: a failed probe means offline", async () => {
    const t = setup({ probe: false });
    await settle();
    expect(t.net.online()).toBe(false);
    expect(t.changes).toHaveBeenCalledTimes(1);
  });

  it('re-probes while the browser claims online but requests fail, and recovers', async () => {
    const t = setup({ probe: false });
    await settle();
    expect(t.net.online()).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.probe).toHaveBeenCalledTimes(2);
    expect(t.net.online()).toBe(false);
    t.setProbe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.net.online()).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.probe).toHaveBeenCalledTimes(3); // no polling once online
  });

  it('the offline event switches at once; the online event is confirmed by a probe', async () => {
    const t = setup();
    await settle();
    t.goOffline();
    expect(t.net.online()).toBe(false);

    t.setProbe(false);
    t.goOnline();
    await settle();
    expect(t.net.online()).toBe(false); // interface up, but no answer

    t.setProbe(true);
    t.goOnline();
    await settle();
    expect(t.net.online()).toBe(true);
  });

  it('a reported failure (e.g. an update check) triggers a probe', async () => {
    const t = setup();
    await settle();
    t.setProbe(false);
    t.net.reportFailure();
    await settle();
    expect(t.net.online()).toBe(false);
  });

  it('re-checks when the page becomes visible', async () => {
    const t = setup();
    await settle();
    t.setProbe(false);
    t.visibility.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(t.net.online()).toBe(false);
  });

  it('makes no requests while hidden, then probes once immediately when visible', async () => {
    const t = setup({ probe: false });
    await settle();
    expect(t.probe).toHaveBeenCalledTimes(1);
    expect(t.net.online()).toBe(false);

    t.setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(10_000); // ten retry intervals
    t.goOnline(); // an `online` event in the background doesn't probe either
    t.net.reportFailure();
    await settle();
    expect(t.probe).toHaveBeenCalledTimes(1);

    t.setProbe(true);
    t.setVisibility('visible');
    expect(t.probe).toHaveBeenCalledTimes(2); // at once, not after a delay
    await settle();
    expect(t.net.online()).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.probe).toHaveBeenCalledTimes(2);
  });

  it('a page that starts hidden waits until it is visible to probe', async () => {
    const t = setup({ visibility: 'hidden', probe: false });
    await vi.advanceTimersByTimeAsync(5000);
    expect(t.probe).not.toHaveBeenCalled();
    expect(t.net.online()).toBe(true); // navigator.onLine until a probe says otherwise
    t.setVisibility('visible');
    await settle();
    expect(t.probe).toHaveBeenCalledTimes(1);
    expect(t.net.online()).toBe(false);
  });

  it('a probe in flight when the page hides is ignored and not retried', async () => {
    let resolve: (ok: boolean) => void = () => undefined;
    const t = setup();
    await settle();
    t.probe.mockImplementationOnce(
      () =>
        new Promise<boolean>((r) => {
          resolve = r;
        }),
    );
    t.net.reportFailure();
    t.setVisibility('hidden');
    resolve(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.net.online()).toBe(true);
    expect(t.probe).toHaveBeenCalledTimes(2);
  });

  it('the offline event still applies while hidden (it needs no request)', async () => {
    const t = setup();
    await settle();
    t.setVisibility('hidden');
    t.goOffline();
    expect(t.net.online()).toBe(false);
    expect(t.probe).toHaveBeenCalledTimes(1);
  });

  it('a late probe result never overrides a newer offline event', async () => {
    let resolve: (ok: boolean) => void = () => undefined;
    const t = setup();
    t.probe.mockImplementationOnce(
      () =>
        new Promise<boolean>((r) => {
          resolve = r;
        }),
    );
    t.net.reportFailure();
    t.goOffline();
    resolve(true);
    await settle();
    expect(t.net.online()).toBe(false);
  });

  it('a rejected probe counts as offline', async () => {
    const t = setup();
    await settle();
    t.probe.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')));
    t.net.reportFailure();
    await settle();
    expect(t.net.online()).toBe(false);
  });

  it('stop removes listeners and timers', async () => {
    const t = setup({ probe: false });
    await settle();
    t.net.stop();
    await vi.advanceTimersByTimeAsync(5000);
    t.goOnline();
    await settle();
    expect(t.probe).toHaveBeenCalledTimes(1);
  });
});
