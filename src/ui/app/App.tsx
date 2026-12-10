import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { findMode, poolFor } from '../../modes/registry';
import type { SpeechOutput } from '../../audio/speech';
import type { RecognitionCtor } from '../../audio/voice';
import type { StorageBackend } from '../../persistence/backend';
import {
  currentDurability,
  requestDurability,
  type Durability,
  type StorageManagerLike,
} from '../../persistence/durability';
import { sessionsToCsv } from '../../persistence/export';
import type { PwaServices } from '../../pwa/register';
import type { UpdateState } from '../../pwa/update-controller';
import { SessionStore, type StoreSnapshot, type WriteResult } from '../../persistence/store';
import type { RandomSource } from '../../rng/random-source';
import { createSession, type SessionEngine } from '../../session/engine';
import type { SessionRecord, SessionView } from '../../session/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Link } from '../components/Link';
import { saveFile, type ExportFn, type ExportOutcome } from '../export-file';
import { dateStamp, dateTime, plural, sessionTitle } from '../format';
import { Home } from '../screens/Home';
import { Progress, clearAllSummary, type Flash } from '../screens/Progress';
import { Results } from '../screens/Results';
import { Session, type SessionActions } from '../screens/Session';
import { Setup } from '../screens/Setup';
import { healthMessage, writeFailure } from '../storage-text';
import { HOME, parseRoute, routeHash, type Route } from './routes';
import type { Settings, SetupChoices } from './settings';

export interface AppProps {
  /** Target source (crypto in production). Null when no secure source exists: fail closed. */
  readonly rng: RandomSource | null;
  /** Session id factory; must not draw from `rng`. */
  readonly newId: () => string;
  readonly now?: () => Date;
  /** Device storage; null when the browser offers none (nothing is kept after the visit). */
  readonly storage?: StorageBackend | null;
  /** `navigator.storage`, for persistent-storage requests; null/omitted when unsupported. */
  readonly storageManager?: StorageManagerLike | null;
  /** Stamped on stored sessions. */
  readonly appVersion?: string;
  /** Delivers export files (download or share sheet); injectable for tests. */
  readonly exportFile?: ExportFn;
  /** Speech synthesis; null/omitted when unavailable (the prompt stays text-only). */
  readonly speech?: SpeechOutput | null;
  /** SpeechRecognition constructor; null/omitted hides voice answering. */
  readonly recognition?: RecognitionCtor | null;
  /** Ignore recognition results while (and this long after) the app speaks. */
  readonly echoGuardMs?: number;
  /** Service worker updates, connectivity and display mode; null/omitted outside a browser PWA. */
  readonly pwa?: PwaServices | null;
}

const DEFAULT_ECHO_GUARD_MS = 600;

export const OFFLINE_BANNER = 'No network — using cached content.';

/** Screens where no session is open, so an update may be offered (and applied on tap). */
const UPDATE_ROUTES: ReadonlySet<Route['name']> = new Set(['home', 'progress', 'results']);

/** Re-renders when an external store (connectivity, update controller) changes. */
function useExternal<T>(
  source: { readonly subscribe: (listener: () => void) => () => void } | undefined,
  read: () => T,
  fallback: T,
): T {
  const [value, setValue] = useState<T>(() => (source === undefined ? fallback : read()));
  useEffect(() => {
    if (source === undefined) return undefined;
    setValue(read());
    return source.subscribe(() => {
      setValue(read());
    });
    // `read` only reads `source`, so `source` alone decides when to resubscribe.
  }, [source]);
  return value;
}

interface Active {
  readonly engine: SessionEngine;
  readonly view: SessionView;
}

type DataDialog = { readonly kind: 'delete'; readonly id: string } | { readonly kind: 'clear-all' };

const TITLES: Record<Route['name'], string> = {
  home: 'MindSightQuest',
  setup: 'Set up — MindSightQuest',
  session: 'Session — MindSightQuest',
  results: 'Results — MindSightQuest',
  progress: 'Progress — MindSightQuest',
};
const NOT_FOUND_TITLE = 'Nothing here — MindSightQuest';

const exportMessage = (outcome: ExportOutcome, name: string): Flash => {
  switch (outcome) {
    case 'downloaded':
      return { tone: 'ok', text: `Exported ${name}.` };
    case 'shared':
      return { tone: 'ok', text: `Shared ${name}.` };
    case 'cancelled':
      return { tone: 'ok', text: 'Export cancelled.' };
    case 'failed':
      return { tone: 'error', text: "Couldn't create the export file in this browser." };
  }
};

export function App({
  rng,
  newId,
  now,
  storage = null,
  storageManager = null,
  appVersion = 'dev',
  exportFile = saveFile,
  speech = null,
  recognition = null,
  echoGuardMs = DEFAULT_ECHO_GUARD_MS,
  pwa = null,
}: AppProps) {
  const [store] = useState(
    () => new SessionStore(storage, { appVersion, now: now ?? (() => new Date()) }),
  );
  const [data, setData] = useState<StoreSnapshot>(() => store.snapshot());
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  const [active, setActive] = useState<Active | null>(null);
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [dialog, setDialog] = useState<DataDialog | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [durability, setDurability] = useState<Durability>('unknown');
  const askedDurability = useRef(false);
  /** The control that opened the current dialog; focus returns there when it closes. */
  const dialogOpener = useRef<HTMLElement | null>(null);
  const rememberOpener = () => {
    const el = document.activeElement;
    dialogOpener.current = el instanceof HTMLElement && el !== document.body ? el : null;
  };

  const refresh = () => {
    setData(store.snapshot());
  };
  const settings = data.settings;

  // Latest values for event listeners registered once.
  const activeRef = useRef(active);
  activeRef.current = active;

  const inProgress = active?.view.status === 'in-progress';
  // A session screen is open (in progress, or finished but its results not yet opened).
  const sessionOpen = active !== null;

  const connectivity = pwa?.connectivity;
  const updates = pwa?.updates;
  const online = useExternal(connectivity, () => connectivity?.online() ?? true, true);
  const updateState = useExternal<UpdateState>(updates, () => updates?.state() ?? 'none', 'none');

  // Updates never activate (or reload the page) while a session is open.
  useEffect(() => {
    updates?.setBusy(sessionOpen);
  }, [updates, sessionOpen]);

  const navigate = useCallback((to: Route, options?: { replace?: boolean }) => {
    const hash = routeHash(to);
    if (options?.replace === true) window.history.replaceState(null, '', hash);
    else window.history.pushState(null, '', hash);
    setRoute(to);
    setFlash(null);
    document.documentElement.scrollTop = 0;
  }, []);

  // What the browser currently promises about keeping data (asks nothing).
  useEffect(() => {
    let live = true;
    void currentDurability(storageManager).then((d) => {
      if (live) setDurability(d);
    });
    return () => {
      live = false;
    };
  }, [storageManager]);

  // Back/forward: never leave an in-progress session without confirmation.
  useEffect(() => {
    const onPopState = () => {
      const to = parseRoute(window.location.hash);
      if (activeRef.current?.view.status === 'in-progress' && to.name !== 'session') {
        window.history.pushState(null, '', routeHash({ name: 'session' }));
        rememberOpener();
        setConfirmingEnd(true);
        return;
      }
      setRoute(to);
      setFlash(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  // Reload / close tab during a session: ask the browser to confirm. If the page goes anyway,
  // the stored checkpoint (locked trials only) becomes an Incomplete record on the next load.
  useEffect(() => {
    if (!inProgress) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [inProgress]);

  // A route that can't be shown (unknown mode or session, no session in progress) says so.
  const found =
    route.name === 'setup'
      ? findMode(route.modeId) !== undefined
      : route.name === 'session'
        ? active !== null
        : route.name === 'results'
          ? data.sessions.some((s) => s.id === route.sessionId && s.status !== 'in-progress')
          : true;
  const title = found ? TITLES[route.name] : NOT_FOUND_TITLE;
  useEffect(() => {
    document.title = title;
  }, [title]);

  // After in-app navigation, focus the new page's heading so screen readers announce it and
  // the next Tab starts from the top of the page. Not on first load.
  const firstRoute = useRef(true);
  useEffect(() => {
    if (firstRoute.current) {
      firstRoute.current = false;
      return;
    }
    document.querySelector<HTMLElement>('main h1')?.focus();
  }, [route]);

  /** Writes an engine checkpoint: locked trials only, never the unlocked trial (decision 10). */
  const saveRecord = (record: SessionRecord): WriteResult => {
    const result = store.saveSession(record);
    refresh();
    return result;
  };

  const updateSettings = (change: (s: Settings) => Settings) => {
    store.saveSettings(change(store.snapshot().settings));
    refresh();
  };

  const startSession = (choices: SetupChoices) => {
    if (rng === null) return;
    const engine = createSession(
      {
        pool: poolFor(choices.modeId, choices.levelId),
        protocol: choices.protocol,
        plannedTrials: choices.plannedTrials,
      },
      now === undefined ? { rng, id: newId() } : { rng, id: newId(), now },
    );
    updateSettings((s) => ({
      protocol: choices.protocol,
      plannedTrials: choices.plannedTrials,
      levelByMode: { ...s.levelByMode, [choices.modeId]: choices.levelId },
      audioPrompt: choices.audioPrompt,
      voiceAnswering: choices.voiceAnswering,
    }));
    // Checkpoint from the start, so closing the tab still leaves an Incomplete record.
    saveRecord(engine.checkpoint());
    setActive({ engine, view: engine.view() });
    navigate({ name: 'session' });
  };

  /** Runs an engine action and publishes the new view (the only state screens receive). */
  const act = (fn: (engine: SessionEngine) => void) => {
    if (active === null) return;
    fn(active.engine);
    setActive({ engine: active.engine, view: active.engine.view() });
  };

  const finish = (record: SessionRecord) => {
    const result = saveRecord(record);
    setActive(null);
    setConfirmingEnd(false);
    navigate({ name: 'results', sessionId: record.id }, { replace: true });
    // Ask once, after something worth keeping was saved (some browsers prompt).
    if (result.ok && !askedDurability.current && storageManager !== null) {
      askedDurability.current = true;
      void requestDurability(storageManager).then(setDurability);
    }
  };

  const actions: SessionActions = {
    select: (choice) => {
      act((e) => {
        e.select(choice);
      });
    },
    setConfidence: (c) => {
      act((e) => {
        e.setConfidence(c);
      });
    },
    lock: () => {
      act((e) => {
        e.lock();
        saveRecord(e.checkpoint());
      });
    },
    next: () => {
      act((e) => {
        e.next();
      });
    },
    requestEnd: () => {
      rememberOpener();
      setConfirmingEnd(true);
    },
    showResults: () => {
      if (active !== null) finish(active.engine.checkpoint());
    },
  };

  const confirmEnd = () => {
    if (active?.view.status !== 'in-progress') {
      setConfirmingEnd(false);
      return;
    }
    finish(active.engine.endEarly());
  };

  const newSessionLike = (record: SessionRecord) => {
    const modeId = findMode(record.pool.modeId) === undefined ? 'colors' : record.pool.modeId;
    navigate({ name: 'setup', modeId });
  };

  // History excludes the session being played (its checkpoint is stored, not listed).
  const history = data.sessions.filter((s) => s.status !== 'in-progress');
  const extraCount =
    data.backupKeys.length +
    (data.notices.find((n) => n.kind === 'unreadable-sessions')?.count ?? 0);
  const writable = data.health.kind !== 'read-only';

  const runExport = (format: 'csv' | 'json') => {
    const name = `mindsightquest-${dateStamp((now ?? (() => new Date()))())}.${format}`;
    const file =
      format === 'csv'
        ? { name, type: 'text/csv;charset=utf-8', text: sessionsToCsv(history) }
        : { name, type: 'application/json', text: store.exportJson() };
    void exportFile(file).then((outcome) => {
      setFlash(exportMessage(outcome, name));
    });
  };

  const confirmDialog = () => {
    if (dialog === null) return;
    if (dialog.kind === 'delete') {
      const result = store.deleteSession(dialog.id);
      refresh();
      setDialog(null);
      if (result.ok) {
        navigate({ name: 'progress' }, { replace: true });
        setFlash({ tone: 'ok', text: 'Session deleted.' });
      } else {
        setFlash({ tone: 'error', text: `Couldn't delete the session. ${writeFailure(result)}` });
      }
      return;
    }
    const count = history.length;
    const result = store.clearAll();
    refresh();
    setDialog(null);
    setFlash(
      result.ok
        ? { tone: 'ok', text: `Deleted ${plural(count, 'session', 'sessions')}.` }
        : { tone: 'error', text: `Nothing was deleted. ${writeFailure(result)}` },
    );
  };

  let screen: preact.JSX.Element;
  switch (route.name) {
    case 'home':
      screen = <Home navigate={navigate} showInstallHelp={pwa?.standalone !== true} />;
      break;
    case 'setup':
      screen =
        findMode(route.modeId) === undefined ? (
          <NotFound navigate={navigate} message="That mode isn't available." />
        ) : (
          <Setup
            key={route.modeId}
            initialModeId={route.modeId}
            settings={settings}
            canStart={rng !== null}
            speechSupported={speech !== null}
            voiceSupported={recognition !== null}
            online={online}
            onStart={startSession}
          />
        );
      break;
    case 'session':
      screen =
        active === null ? (
          <NotFound navigate={navigate} message="There is no session in progress." />
        ) : (
          <Session
            view={active.view}
            actions={actions}
            audio={{
              speech,
              recognition,
              audioOn: speech !== null && settings.audioPrompt,
              voiceOn: recognition !== null && settings.voiceAnswering,
              setAudioOn: (on) => {
                updateSettings((s) => ({ ...s, audioPrompt: on }));
              },
              setVoiceOn: (on) => {
                updateSettings((s) => ({ ...s, voiceAnswering: on }));
              },
              paused: confirmingEnd,
              echoGuardMs,
              online,
            }}
          />
        );
      break;
    case 'results': {
      const record = history.find((s) => s.id === route.sessionId);
      const problem = healthMessage(data.health);
      screen =
        record === undefined ? (
          <NotFound
            navigate={navigate}
            message="That session isn't available. It may have been deleted."
          />
        ) : (
          <Results
            record={record}
            storage={
              data.unsaved.has(record.id) || data.health.kind !== 'ok'
                ? { saved: false, reason: problem ?? '' }
                : { saved: true }
            }
            writable={writable}
            flash={flash}
            navigate={navigate}
            onNewSession={newSessionLike}
            onSaveNotes={(notes) => {
              const result = store.setNotes(record.id, notes);
              refresh();
              return result;
            }}
            onDelete={() => {
              rememberOpener();
              setDialog({ kind: 'delete', id: record.id });
            }}
          />
        );
      break;
    }
    case 'progress':
      screen = (
        <Progress
          sessions={history}
          unsaved={data.unsaved}
          health={data.health}
          notices={data.notices}
          durability={durability}
          flash={flash}
          navigate={navigate}
          hasData={history.length + extraCount > 0}
          onExport={runExport}
          onClearAll={() => {
            rememberOpener();
            setDialog({ kind: 'clear-all' });
          }}
        />
      );
      break;
  }

  const lockedCount = active?.view.lockedCount ?? 0;
  const modal = confirmingEnd || dialog !== null;
  const deleting = dialog?.kind === 'delete' ? history.find((s) => s.id === dialog.id) : undefined;

  return (
    <>
      {/* Focuses <main> without following the "#main" fragment, which the hash router would
          read as a route (and, mid-session, as leaving the session). */}
      <a
        class="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Skip to content
      </a>
      <header class="site-header" inert={modal}>
        {route.name === 'session' && inProgress ? (
          <span class="site-header__brand">MindSightQuest</span>
        ) : (
          <>
            <Link to={HOME} navigate={navigate} class="site-header__brand">
              MindSightQuest
            </Link>
            <Link
              to={{ name: 'progress' }}
              navigate={navigate}
              class="site-header__link"
              current={route.name === 'progress'}
            >
              Progress
            </Link>
          </>
        )}
      </header>
      <main id="main" class="page" tabIndex={-1} inert={modal}>
        {/* Always present, so the banner is announced when it appears. */}
        <div class="net-status" aria-live="polite">
          {!online && <p class="offline-banner">{OFFLINE_BANNER}</p>}
        </div>
        {updates !== undefined &&
          updateState === 'ready' &&
          !sessionOpen &&
          UPDATE_ROUTES.has(route.name) && (
            <div class="update-notice">
              <p class="update-notice__text">
                <strong>Update ready.</strong> Your history stays on this device.
              </p>
              <button
                type="button"
                class="button button--secondary update-notice__button"
                onClick={() => {
                  updates.apply();
                }}
              >
                Update now
              </button>
            </div>
          )}
        {screen}
      </main>
      {confirmingEnd && inProgress && (
        <ConfirmDialog
          returnFocusTo={dialogOpener.current}
          title="End this session?"
          confirmLabel="End session"
          cancelLabel="Keep going"
          onConfirm={confirmEnd}
          onCancel={() => {
            setConfirmingEnd(false);
          }}
        >
          <p>
            {lockedCount === 0
              ? 'No answers are locked yet, so the block will be kept as Incomplete with no trials.'
              : `Your ${plural(lockedCount, 'locked answer', 'locked answers')} will be kept as an Incomplete block.`}{' '}
            The current trial isn't scored, and a block can't be resumed.
          </p>
        </ConfirmDialog>
      )}
      {dialog?.kind === 'delete' && deleting !== undefined && (
        <ConfirmDialog
          returnFocusTo={dialogOpener.current}
          title="Delete this session?"
          confirmLabel="Delete session"
          cancelLabel="Keep it"
          onConfirm={confirmDialog}
          onCancel={() => {
            setDialog(null);
          }}
        >
          <p>
            This permanently deletes the {sessionTitle(deleting)} session from{' '}
            {dateTime(deleting.startedAt)}, including its notes, from this device.
          </p>
        </ConfirmDialog>
      )}
      {dialog?.kind === 'clear-all' && (
        <ConfirmDialog
          returnFocusTo={dialogOpener.current}
          title="Delete all history?"
          confirmLabel={
            history.length === 1
              ? 'Delete 1 session'
              : `Delete all ${String(history.length)} sessions`
          }
          cancelLabel="Keep history"
          onConfirm={confirmDialog}
          onCancel={() => {
            setDialog(null);
          }}
        >
          <p>{clearAllSummary(history.length, extraCount)}</p>
        </ConfirmDialog>
      )}
    </>
  );
}

function NotFound({ navigate, message }: { navigate: (r: Route) => void; message: string }) {
  return (
    <>
      <h1 tabIndex={-1}>Nothing here</h1>
      <p>{message}</p>
      <p>
        <Link to={HOME} navigate={navigate} class="button button--secondary">
          Home
        </Link>
      </p>
    </>
  );
}
