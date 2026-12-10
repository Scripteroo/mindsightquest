import { act, fireEvent, screen, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import type { Connectivity } from '../../src/pwa/connectivity';
import type { PwaServices } from '../../src/pwa/register';
import { createUpdateController } from '../../src/pwa/update-controller';
import { OFFLINE_BANNER } from '../../src/ui/app/App';
import { VOICE_OFFLINE_NOTE } from '../../src/ui/session-audio';
import { FakeSpeech, fakeRecognition } from '../support/audio';
import {
  answer,
  clickButton,
  endEarly,
  lock,
  openProgress,
  renderApp,
  startSession,
} from '../support/app';

/** A connectivity store the test flips by hand. */
function fakeConnectivity(initial = true) {
  let online = initial;
  const listeners = new Set<() => void>();
  const connectivity: Connectivity = {
    online: () => online,
    subscribe: (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    reportFailure: () => undefined,
    stop: () => undefined,
  };
  const set = (next: boolean) => {
    void act(() => {
      online = next;
      for (const l of listeners) l();
    });
  };
  return { connectivity, set };
}

function pwaServices(options: { online?: boolean; standalone?: boolean } = {}) {
  const host = { skipWaiting: vi.fn(), reload: vi.fn() };
  const updates = createUpdateController(host);
  const net = fakeConnectivity(options.online ?? true);
  const pwa: PwaServices = {
    updates,
    connectivity: net.connectivity,
    standalone: options.standalone ?? false,
  };
  return { pwa, host, updates, net };
}

const COLORS_L1 = { modeId: 'colors', level: 'Level 1', protocol: 'practice' } as const;
const banner = () => screen.queryByText(OFFLINE_BANNER);
const updateButton = () => screen.queryByRole('button', { name: 'Update now' });

describe('offline banner', () => {
  it('shows the exact text while offline and clears when back online', () => {
    const { pwa, net } = pwaServices();
    renderApp({ pwa });
    expect(banner()).toBeNull();

    net.set(false);
    expect(banner()).toHaveTextContent(/^No network — using cached content\.$/);
    expect(banner()?.closest('[aria-live="polite"]')).not.toBeNull();

    net.set(true);
    expect(banner()).toBeNull();
  });

  it('stays visible during a session, which keeps working offline', () => {
    const { pwa } = pwaServices({ online: false });
    startSession([0, 1], COLORS_L1, { pwa });
    expect(banner()).toBeInTheDocument();
    answer('Red');
    lock();
    expect(screen.getByRole('heading', { name: /^Target: Red\./ })).toBeInTheDocument();
  });
});

describe('voice answering offline', () => {
  const services = (online: boolean) => {
    const { pwa } = pwaServices({ online });
    return { pwa, speech: new FakeSpeech({}), recognition: fakeRecognition().Ctor };
  };

  it('the session voice control says it needs a connection; manual answers still lock', () => {
    startSession([2], { ...COLORS_L1, voice: false }, services(false));
    const toggle = screen.getByRole('button', { name: /^Voice answering:/ });
    expect(screen.getByText(VOICE_OFFLINE_NOTE)).toBeInTheDocument();
    expect(toggle).toHaveAccessibleDescription(/Needs a connection/);
    answer('Blue');
    lock();
    expect(screen.getByRole('heading', { name: /^Target: Blue\./ })).toBeInTheDocument();
  });

  it('the Setup voice option says it needs a connection offline, and not online', () => {
    renderApp({ hash: '#/setup/colors', ...services(false) });
    expect(screen.getByRole('checkbox', { name: /Answer by voice/ })).toHaveAccessibleDescription(
      /Needs a connection/,
    );
  });

  it('says nothing about a connection while online', () => {
    startSession([2], { ...COLORS_L1, voice: false }, services(true));
    expect(screen.queryByText(VOICE_OFFLINE_NOTE)).toBeNull();
  });
});

describe('update notice', () => {
  it('appears on Home, Progress and Results when an update is waiting, and applies on tap', () => {
    const { pwa, host, updates } = pwaServices();
    renderApp({ pwa });
    expect(updateButton()).toBeNull();

    void act(() => {
      updates.waiting();
    });
    expect(screen.getByText('Update ready.')).toBeInTheDocument();
    openProgress();
    expect(updateButton()).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Update now' }));
    expect(host.skipWaiting).toHaveBeenCalledTimes(1);
    expect(host.reload).not.toHaveBeenCalled();
    void act(() => {
      updates.controlling();
    });
    expect(host.reload).toHaveBeenCalledTimes(1);
  });

  it('is never shown and never applied during a session; it returns on Results', () => {
    const { pwa, host, updates } = pwaServices();
    startSession([0, 1, 2], COLORS_L1, { pwa });
    void act(() => {
      updates.waiting();
    });
    expect(updateButton()).toBeNull();
    expect(updates.apply()).toBe(false);
    expect(host.skipWaiting).not.toHaveBeenCalled();

    // Locked, mid-block: still no notice.
    answer('Red');
    lock();
    expect(updateButton()).toBeNull();

    endEarly();
    expect(screen.getByRole('heading', { level: 1, name: 'Results' })).toBeInTheDocument();
    expect(updateButton()).toBeInTheDocument();
    expect(host.skipWaiting).not.toHaveBeenCalled();
  });

  it('is not offered on Setup', () => {
    const { pwa, updates } = pwaServices();
    renderApp({ pwa, hash: '#/setup/zener' });
    void act(() => {
      updates.waiting();
    });
    expect(updateButton()).toBeNull();
  });

  it('a waiting update at launch applies at once (no session can be open yet)', () => {
    const { pwa, host, updates } = pwaServices();
    renderApp({ pwa });
    void act(() => {
      updates.waiting({ atLaunch: true });
    });
    expect(host.skipWaiting).toHaveBeenCalledTimes(1);
  });
});

describe('install help', () => {
  it('Home explains how to install on iOS and Android, without claiming support', () => {
    const { pwa } = pwaServices();
    renderApp({ pwa });
    const section = screen.getByRole('region', { name: 'Install' });
    // Visually "A → B"; screen readers get "A, then B" (the arrow is aria-hidden).
    expect(section).toHaveTextContent('Share → , then Add to Home Screen');
    expect(section).toHaveTextContent('browser menu → , then Install');
    expect(section.textContent).not.toMatch(/verified|tested|supported|works on/i);
  });

  it('is hidden in the installed app', () => {
    const { pwa } = pwaServices({ standalone: true });
    renderApp({ pwa });
    expect(screen.queryByRole('region', { name: 'Install' })).toBeNull();
  });
});

describe('header Progress link', () => {
  it('has aria-current="page" only on Progress', () => {
    renderApp();
    const link = () => within(screen.getByRole('banner')).getByRole('link', { name: 'Progress' });
    expect(link()).not.toHaveAttribute('aria-current');
    openProgress();
    expect(link()).toHaveAttribute('aria-current', 'page');
    fireEvent.click(
      within(screen.getByRole('banner')).getByRole('link', { name: 'MindSightQuest' }),
    );
    expect(link()).not.toHaveAttribute('aria-current');
  });
});

describe('Progress cards', () => {
  it('say "N matches / M answered" like Results, excluding passes', () => {
    // Targets Red, Yellow, Blue, Red: Red matches, Blue misses, then a Pass.
    startSession([0, 1, 2, 0], COLORS_L1);
    answer('Red');
    lock();
    clickButton('Next trial');
    answer('Blue');
    lock();
    clickButton('Next trial');
    answer('Pass');
    lock();
    clickButton('Next trial');
    endEarly();
    expect(screen.getByText('1 match out of 2 answered')).toBeInTheDocument();

    openProgress();
    const item = screen.getAllByRole('link').find((l) => l.classList.contains('history-item'));
    expect(item).toHaveTextContent('1 match / 2 answered (50%) · 1 passed');
  });
});
