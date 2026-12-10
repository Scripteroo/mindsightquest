import { describe, expect, it, vi } from 'vitest';
import { createUpdateController } from '../../../src/pwa/update-controller';

function setup() {
  const host = { skipWaiting: vi.fn(), reload: vi.fn() };
  const updates = createUpdateController(host);
  const changes = vi.fn();
  updates.subscribe(changes);
  return { host, updates, changes };
}

describe('update controller', () => {
  it('does nothing until an update is waiting', () => {
    const { host, updates } = setup();
    expect(updates.state()).toBe('none');
    expect(updates.apply()).toBe(false);
    expect(host.skipWaiting).not.toHaveBeenCalled();
  });

  it('applies on tap when idle: activate the waiting worker, then reload once it controls', () => {
    const { host, updates, changes } = setup();
    updates.waiting();
    expect(updates.state()).toBe('ready');
    expect(changes).toHaveBeenCalledTimes(1);
    expect(host.skipWaiting).not.toHaveBeenCalled(); // waiting alone never activates

    expect(updates.apply()).toBe(true);
    expect(updates.state()).toBe('applying');
    expect(host.skipWaiting).toHaveBeenCalledTimes(1);
    expect(host.reload).not.toHaveBeenCalled();

    updates.controlling();
    expect(host.reload).toHaveBeenCalledTimes(1);
  });

  it('never activates or reloads mid-session (mid-trial included)', () => {
    const { host, updates } = setup();
    updates.setBusy(true);
    updates.waiting();
    updates.waiting({ atLaunch: true });
    expect(updates.apply()).toBe(false);
    updates.controlling(); // even if a worker takes over from another tab
    expect(host.skipWaiting).not.toHaveBeenCalled();
    expect(host.reload).not.toHaveBeenCalled();
    expect(updates.state()).toBe('ready');
  });

  it('applies after the session ends, on tap', () => {
    const { host, updates } = setup();
    updates.setBusy(true);
    updates.waiting();
    expect(updates.apply()).toBe(false);

    updates.setBusy(false);
    expect(host.skipWaiting).not.toHaveBeenCalled(); // ending a session doesn't auto-reload
    expect(updates.apply()).toBe(true);
    expect(host.skipWaiting).toHaveBeenCalledTimes(1);
    updates.controlling();
    expect(host.reload).toHaveBeenCalledTimes(1);
  });

  it('applies on the next launch when idle', () => {
    const { host, updates } = setup();
    updates.waiting({ atLaunch: true });
    expect(host.skipWaiting).toHaveBeenCalledTimes(1);
    updates.controlling();
    expect(host.reload).toHaveBeenCalledTimes(1);
  });

  it('a session started between the tap and the takeover defers the reload to the next tap', () => {
    const { host, updates } = setup();
    updates.waiting();
    updates.apply();
    updates.setBusy(true);
    updates.controlling();
    expect(host.reload).not.toHaveBeenCalled();
    expect(updates.state()).toBe('ready');
    expect(updates.apply()).toBe(false);

    updates.setBusy(false);
    expect(updates.apply()).toBe(true);
    expect(host.reload).toHaveBeenCalledTimes(1);
    expect(host.skipWaiting).toHaveBeenCalledTimes(1); // the new worker is already active
  });

  it('ignores the first install claiming an uncontrolled page (same build)', () => {
    const { host, updates } = setup();
    updates.controlling({ initialClaim: true });
    expect(updates.state()).toBe('none');
    expect(host.reload).not.toHaveBeenCalled();
  });

  it('a worker activated from another tab marks this page stale; it reloads only on tap', () => {
    const { host, updates } = setup();
    updates.controlling();
    expect(updates.state()).toBe('ready');
    expect(host.reload).not.toHaveBeenCalled();
    expect(updates.apply()).toBe(true);
    expect(host.reload).toHaveBeenCalledTimes(1);
    expect(host.skipWaiting).not.toHaveBeenCalled();
  });

  it('extra waiting events while applying change nothing', () => {
    const { host, updates } = setup();
    updates.waiting();
    updates.apply();
    updates.waiting();
    expect(updates.state()).toBe('applying');
    expect(host.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('unsubscribe stops notifications', () => {
    const { updates } = setup();
    const listener = vi.fn();
    const off = updates.subscribe(listener);
    off();
    updates.waiting();
    expect(listener).not.toHaveBeenCalled();
  });
});
