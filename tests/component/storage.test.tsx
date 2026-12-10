import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, STORAGE_KEY, parseEnvelope } from '../../src/persistence/schema';
import type { StorageBackend } from '../../src/persistence/backend';
import type { ExportFile } from '../../src/ui/export-file';
import {
  answer,
  clickButton,
  endEarly,
  inDialog,
  lock,
  openProgress,
  renderApp,
  startSession,
  type AppServices,
  type StartOptions,
} from '../support/app';
import { FakeSpeech } from '../support/audio';
import { FullBackend, MemoryBackend, blockedBackend } from '../support/storage';
import { PROTOTYPE_DATA } from '../unit/persistence/fixtures';

type Store = StorageBackend | null;

const L1: StartOptions = { modeId: 'colors', level: 'Level 1', protocol: 'practice', trials: 10 };
const fill = (k: number) => Array.from({ length: 50 }, () => k);
const heading1 = () => screen.getByRole('heading', { level: 1 });

/** Plays all 10 trials (answering Red each time) and opens the results. */
function playBlock(storage: Store, services: AppServices = {}) {
  startSession(fill(0), L1, { ...services, storage });
  for (let i = 0; i < 10; i += 1) {
    answer('Red');
    lock();
    clickButton(i === 9 ? 'See results' : 'Next trial');
  }
}

/** Closes the app (as a tab close or reload would) and opens it again on the same device. */
function reopen(storage: Store, hash = '#/progress', services: AppServices = {}) {
  cleanup();
  renderApp({ hash, storage, ...services });
}

const historyItems = () =>
  screen.queryAllByRole('link').filter((l) => l.classList.contains('history-item'));

function must<T>(value: T | null | undefined, what: string): T {
  if (value == null) throw new Error(`missing ${what}`);
  return value;
}

describe('history on the device', () => {
  it('a finished block survives a reload and says it was saved', () => {
    const storage = new MemoryBackend();
    playBlock(storage);
    expect(screen.getByText('Saved on this device.')).toBeInTheDocument();
    reopen(storage);
    expect(heading1()).toHaveTextContent('Progress');
    expect(historyItems()).toHaveLength(1);
    expect(historyItems()[0]).toHaveTextContent('10 matches / 10 answered (100%)');
    fireEvent.click(must(historyItems()[0], 'history item'));
    expect(heading1()).toHaveTextContent('Results');
    expect(screen.getByText('Saved on this device.')).toBeInTheDocument();
  });

  it('closing mid-session keeps an Incomplete record with locked trials only', () => {
    const storage = new MemoryBackend();
    startSession(fill(1), L1, { storage });
    answer('Red');
    lock();
    clickButton('Next trial');
    answer('Yellow');
    lock();
    clickButton('Next trial');
    answer('Blue'); // selected, never locked
    reopen(storage);
    expect(
      screen.getByText(/1 session left in progress was kept as Incomplete/),
    ).toBeInTheDocument();
    expect(historyItems()).toHaveLength(1);
    expect(historyItems()[0]).toHaveTextContent('Incomplete');
    expect(historyItems()[0]).toHaveTextContent('1 match / 2 answered');
    fireEvent.click(must(historyItems()[0], 'history item'));
    expect(screen.getByText(/ended after 2 of 10 planned trials/)).toBeInTheDocument();
    const rows = within(screen.getByRole('region', { name: 'Trial by trial' })).getAllByRole('row');
    expect(rows).toHaveLength(1 + 2);
  });

  it('remembers setup choices between visits', () => {
    const storage = new MemoryBackend();
    startSession(
      fill(0),
      {
        modeId: 'colors',
        level: 'Level 3',
        protocol: 'blind',
        trials: 50,
        audio: false,
      },
      { storage, speech: new FakeSpeech() },
    );
    endEarly();
    reopen(storage, '#/setup/colors');
    expect(screen.getByRole('radio', { name: /^Level 3/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /^Blind evaluation/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: '50' })).toBeChecked();
    const settings = parseEnvelope(storage.json(STORAGE_KEY))?.settings;
    expect(settings).toEqual({
      ...DEFAULT_SETTINGS,
      protocol: 'blind',
      plannedTrials: 50,
      levelByMode: { colors: 'eight' },
      audioPrompt: false,
    });
  });

  it('shows stored labels, not today’s definitions (snapshot)', () => {
    const storage = new MemoryBackend();
    playBlock(storage);
    // Rewrite the stored pool as if an older palette had used other names.
    const data = storage.json(STORAGE_KEY) as {
      sessions: { pool: { targets: { id: string; label: string }[] } }[];
    };
    const target = data.sessions[0]?.pool.targets[0];
    if (target !== undefined) target.label = 'Crimson';
    storage.data.set(STORAGE_KEY, JSON.stringify(data));
    reopen(storage);
    fireEvent.click(must(historyItems()[0], 'history item'));
    const review = screen.getByRole('region', { name: 'Trial by trial' });
    expect(within(review).getAllByText('Crimson').length).toBeGreaterThan(0);
    expect(within(review).queryByText('Red')).toBeNull();
  });
});

describe('notes', () => {
  it('saves notes on the device and shows them after a reload', () => {
    const storage = new MemoryBackend();
    playBlock(storage);
    const box = screen.getByRole('textbox', { name: /Your notes/ });
    const save = screen.getByRole('button', { name: 'Save notes' });
    expect(save).toBeDisabled();
    fireEvent.input(box, { target: { value: 'Tired, 10 pm, "fuzzy"' } });
    fireEvent.click(save);
    expect(screen.getByText('Notes saved on this device.')).toBeInTheDocument();
    expect(save).toBeDisabled();

    reopen(storage);
    expect(historyItems()[0]).toHaveTextContent('Notes');
    fireEvent.click(must(historyItems()[0], 'history item'));
    expect(screen.getByRole('textbox', { name: /Your notes/ })).toHaveValue(
      'Tired, 10 pm, "fuzzy"',
    );
  });
});

describe('deleting', () => {
  it('deletes one session after confirmation', () => {
    const storage = new MemoryBackend();
    playBlock(storage);
    clickButton('New session');
    clickButton('Start session');
    endEarly();
    clickButton('Delete session');
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this session?' });
    expect(dialog).toHaveTextContent(
      /permanently deletes the Colors · Level 1 — Primary colors session/,
    );
    inDialog('Keep it');
    expect(heading1()).toHaveTextContent('Results');

    clickButton('Delete session');
    inDialog('Delete session');
    expect(heading1()).toHaveTextContent('Progress');
    expect(screen.getByRole('status')).toHaveTextContent('Session deleted.');
    expect(historyItems()).toHaveLength(1);
    reopen(storage);
    expect(historyItems()).toHaveLength(1);
    expect(historyItems()[0]).toHaveTextContent('Complete');
  });

  it('clears all history only after a confirmation that names the count', () => {
    const storage = new MemoryBackend();
    playBlock(storage);
    clickButton('New session');
    clickButton('Start session');
    endEarly();
    openProgress();
    expect(historyItems()).toHaveLength(2);

    clickButton('Delete all history');
    const dialog = screen.getByRole('alertdialog', { name: 'Delete all history?' });
    expect(dialog).toHaveTextContent('This permanently deletes all 2 sessions from this device');
    expect(within(dialog).getByRole('button', { name: 'Delete all 2 sessions' })).toBeVisible();
    inDialog('Keep history');
    expect(historyItems()).toHaveLength(2);

    clickButton('Delete all history');
    inDialog('Delete all 2 sessions');
    expect(screen.getByRole('status')).toHaveTextContent('Deleted 2 sessions.');
    expect(screen.getByText(/No sessions yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete all history' })).toBeDisabled();
    reopen(storage);
    expect(historyItems()).toHaveLength(0);
    // Settings are kept.
    expect(parseEnvelope(storage.json(STORAGE_KEY))?.settings.plannedTrials).toBe(10);
  });
});

describe('full or unavailable storage', () => {
  it('quota exceeded: results say "not saved", never "saved"', () => {
    const storage = new FullBackend();
    playBlock(storage);
    expect(screen.queryByText(/^Saved on this device/)).toBeNull();
    expect(
      screen.getByText(/Not saved on this device\. Storage on this device is full/),
    ).toBeVisible();
    fireEvent.input(screen.getByRole('textbox', { name: /Your notes/ }), {
      target: { value: 'x' },
    });
    clickButton('Save notes');
    expect(screen.getByText(/Notes not saved\. Storage on this device is full/)).toBeVisible();
    expect(document.body.textContent).not.toMatch(/(?<!not )saved on this device/i);
    openProgress();
    expect(historyItems()[0]).toHaveTextContent('Not saved on this device');
    expect(storage.data.size).toBe(0);
  });

  it.each([
    ['blocked', blockedBackend],
    ['missing', null],
  ])('%s storage: a clear message, and nothing claims history was kept', (_name, storage) => {
    playBlock(storage);
    expect(screen.getByText(/Not saved on this device\. This browser isn't letting/)).toBeVisible();
    expect(screen.queryByText('Saved on this device.')).toBeNull();
    openProgress();
    expect(screen.getByText(/sessions aren't kept after you close the app/)).toBeVisible();
    reopen(storage);
    expect(historyItems()).toHaveLength(0);
  });
});

describe('export', () => {
  it('exports raw CSV and the full JSON envelope', async () => {
    const files: ExportFile[] = [];
    const exportFile = vi.fn((file: ExportFile) => {
      files.push(file);
      return Promise.resolve('downloaded' as const);
    });
    const storage = new MemoryBackend();
    playBlock(storage, { exportFile });
    openProgress();
    clickButton('Export CSV');
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /^Exported mindsightquest-\d{4}-\d{2}-\d{2}\.csv\.$/,
      );
    });
    clickButton('Export JSON');
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /^Exported mindsightquest-\d{4}-\d{2}-\d{2}\.json\.$/,
      );
    });
    const [csv, json] = files;
    expect(csv?.type).toBe('text/csv;charset=utf-8');
    expect(csv?.text.split('\r\n')).toHaveLength(1 + 10 + 1);
    expect(json?.type).toBe('application/json');
    expect(parseEnvelope(JSON.parse(json?.text ?? ''))).toEqual(
      parseEnvelope(storage.json(STORAGE_KEY)),
    );
  });

  it('reports a cancelled share or a failed export truthfully', async () => {
    const outcomes = ['cancelled', 'failed'] as const;
    let call = 0;
    const exportFile = () => Promise.resolve(outcomes[call++] ?? 'failed');
    playBlock(new MemoryBackend(), { exportFile });
    openProgress();
    clickButton('Export CSV');
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Export cancelled.');
    });
    clickButton('Export CSV');
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent("Couldn't create the export file");
    });
  });
});

describe('persistent storage request', () => {
  it('asks only after a session is saved, and reports only what the browser granted', async () => {
    let granted = false;
    const persist = vi.fn(() => {
      return Promise.resolve(granted);
    });
    const storageManager = { persisted: () => Promise.resolve(granted), persist };
    const storage = new MemoryBackend();
    renderApp({ hash: '#/progress', storage, storageManager });
    await waitFor(() => {
      expect(screen.getByText(/Browsers can clear site data/)).toBeInTheDocument();
    });
    expect(persist).not.toHaveBeenCalled();
    cleanup();

    playBlock(storage, { storageManager });
    await waitFor(() => {
      expect(persist).toHaveBeenCalledTimes(1);
    });
    openProgress();
    // Declined: no promise of persistence is shown.
    expect(screen.queryByText(/agreed to keep this data/)).toBeNull();
    cleanup();

    granted = true;
    renderApp({ hash: '#/progress', storage, storageManager });
    await waitFor(() => {
      expect(screen.getByText(/Your browser has agreed to keep this data/)).toBeInTheDocument();
    });
  });
});

describe('older and newer data', () => {
  it('shows migrated prototype sessions under their own read-only labels', () => {
    const storage = new MemoryBackend({ [STORAGE_KEY]: JSON.stringify(PROTOTYPE_DATA) });
    renderApp({ hash: '#/progress', storage });
    expect(screen.getByText(/History from an earlier version was converted/)).toBeVisible();
    expect(screen.getByText(/1 saved session couldn't be read/)).toBeVisible();
    const headings = screen
      .getAllByRole('region')
      .filter((r) => r.classList.contains('history-group'))
      .map((g) => within(g).getByRole('heading', { level: 2 }).textContent);
    expect(headings).toEqual([
      'Zener',
      'Colors — earlier version (4 colors)',
      'Zener — earlier version',
      'Shapes — earlier version',
    ]);
    expect(screen.queryByText(/Level 1/)).toBeNull();

    const legacyGroup = must(
      screen.getAllByRole('region').find((g) => g.textContent.includes('Colors — earlier version')),
      'legacy group',
    );
    fireEvent.click(within(legacyGroup).getByRole('link'));
    expect(screen.getByText(/kept read-only under its original name/)).toBeVisible();
    expect(screen.queryByRole('textbox', { name: /Your notes/ })).toBeNull();
    expect(screen.getByText('Evening, quiet room, "felt warm"')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'New session' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete session' })).toBeVisible();
    expect(screen.getByTestId('baseline')).toHaveTextContent('25% (1 in 4)');
  });

  it('opens data from a newer version read-only and writes nothing', () => {
    const raw = JSON.stringify({ schemaVersion: 2, sessions: [], settings: {} });
    const storage = new MemoryBackend({ [STORAGE_KEY]: raw });
    renderApp({ hash: '#/progress', storage });
    expect(screen.getByText(/saved by a newer version of MindSightQuest/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Delete all history' })).toBeDisabled();
    cleanup();
    playBlock(storage);
    expect(
      screen.getByText(/Not saved on this device\. This history was saved by a newer/),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Delete session' })).toBeNull();
    expect(storage.writes).toEqual([]);
    expect(storage.data.get(STORAGE_KEY)).toBe(raw);
  });

  it('keeps unreadable data in a backup and says so', () => {
    const storage = new MemoryBackend({ [STORAGE_KEY]: '{"schemaVersion":1,"sess' });
    renderApp({ hash: '#/progress', storage });
    expect(screen.getByText(/An exact copy was kept on this device/)).toBeVisible();
    expect(storage.keys().filter((k) => k.includes('backup'))).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Export JSON' })).toBeEnabled();
  });
});
