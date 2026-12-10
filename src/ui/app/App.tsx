import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { findMode, poolFor } from '../../modes/registry';
import type { SpeechOutput } from '../../audio/speech';
import type { RecognitionCtor } from '../../audio/voice';
import type { RandomSource } from '../../rng/random-source';
import { createSession, type SessionEngine } from '../../session/engine';
import type { SessionRecord, SessionView } from '../../session/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Link } from '../components/Link';
import { Home } from '../screens/Home';
import { Progress } from '../screens/Progress';
import { Results } from '../screens/Results';
import { Session, type SessionActions } from '../screens/Session';
import { Setup } from '../screens/Setup';
import { plural } from '../format';
import { HOME, parseRoute, routeHash, type Route } from './routes';
import { DEFAULT_SETTINGS, type Settings, type SetupChoices } from './settings';

export interface AppProps {
  /** Target source (crypto in production). Null when no secure source exists: fail closed. */
  readonly rng: RandomSource | null;
  /** Session id factory; must not draw from `rng`. */
  readonly newId: () => string;
  readonly now?: () => Date;
  /** Speech synthesis; null/omitted when unavailable (the prompt stays text-only). */
  readonly speech?: SpeechOutput | null;
  /** SpeechRecognition constructor; null/omitted hides voice answering. */
  readonly recognition?: RecognitionCtor | null;
  /** Ignore recognition results while (and this long after) the app speaks. */
  readonly echoGuardMs?: number;
}

const DEFAULT_ECHO_GUARD_MS = 600;

interface Active {
  readonly engine: SessionEngine;
  readonly view: SessionView;
}

const TITLES: Record<Route['name'], string> = {
  home: 'MindSightQuest',
  setup: 'Set up — MindSightQuest',
  session: 'Session — MindSightQuest',
  results: 'Results — MindSightQuest',
  progress: 'Progress — MindSightQuest',
};

export function App({
  rng,
  newId,
  now,
  speech = null,
  recognition = null,
  echoGuardMs = DEFAULT_ECHO_GUARD_MS,
}: AppProps) {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));
  const [active, setActive] = useState<Active | null>(null);
  const [sessions, setSessions] = useState<readonly SessionRecord[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [confirmingEnd, setConfirmingEnd] = useState(false);

  // Latest values for event listeners registered once.
  const activeRef = useRef(active);
  activeRef.current = active;

  const inProgress = active?.view.status === 'in-progress';

  const navigate = useCallback((to: Route, options?: { replace?: boolean }) => {
    const hash = routeHash(to);
    if (options?.replace === true) window.history.replaceState(null, '', hash);
    else window.history.pushState(null, '', hash);
    setRoute(to);
    document.documentElement.scrollTop = 0;
  }, []);

  // Back/forward: never leave an in-progress session without confirmation.
  useEffect(() => {
    const onPopState = () => {
      const to = parseRoute(window.location.hash);
      if (activeRef.current?.view.status === 'in-progress' && to.name !== 'session') {
        window.history.pushState(null, '', routeHash({ name: 'session' }));
        setConfirmingEnd(true);
        return;
      }
      setRoute(to);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  // Reload / close tab during a session: ask the browser to confirm.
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

  useEffect(() => {
    document.title = TITLES[route.name];
  }, [route.name]);

  const saveRecord = (record: SessionRecord) => {
    setSessions((list) => [...list.filter((s) => s.id !== record.id), record]);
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
    setSettings((s) => ({
      protocol: choices.protocol,
      plannedTrials: choices.plannedTrials,
      levelByMode: { ...s.levelByMode, [choices.modeId]: choices.levelId },
      audioPrompt: choices.audioPrompt,
      voiceAnswering: choices.voiceAnswering,
    }));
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
    saveRecord(record);
    setActive(null);
    setConfirmingEnd(false);
    navigate({ name: 'results', sessionId: record.id }, { replace: true });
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
        // The last lock ends the block; keep the record even if the user never taps "results".
        if (e.view().status === 'complete') saveRecord(e.checkpoint());
      });
    },
    next: () => {
      act((e) => {
        e.next();
      });
    },
    requestEnd: () => {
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

  let screen: preact.JSX.Element;
  switch (route.name) {
    case 'home':
      screen = <Home navigate={navigate} />;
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
                setSettings((s) => ({ ...s, audioPrompt: on }));
              },
              setVoiceOn: (on) => {
                setSettings((s) => ({ ...s, voiceAnswering: on }));
              },
              paused: confirmingEnd,
              echoGuardMs,
            }}
          />
        );
      break;
    case 'results': {
      const record = sessions.find((s) => s.id === route.sessionId);
      screen =
        record === undefined ? (
          <NotFound
            navigate={navigate}
            message="That session isn't available. History isn't saved between visits yet."
          />
        ) : (
          <Results record={record} navigate={navigate} onNewSession={newSessionLike} />
        );
      break;
    }
    case 'progress':
      screen = <Progress sessions={sessions} navigate={navigate} />;
      break;
  }

  const lockedCount = active?.view.lockedCount ?? 0;

  return (
    <>
      <a class="skip-link" href="#main">
        Skip to content
      </a>
      <header class="site-header" inert={confirmingEnd}>
        {route.name === 'session' && inProgress ? (
          <span class="site-header__brand">MindSightQuest</span>
        ) : (
          <>
            <Link to={HOME} navigate={navigate} class="site-header__brand">
              MindSightQuest
            </Link>
            <Link to={{ name: 'progress' }} navigate={navigate} class="site-header__link">
              Progress
            </Link>
          </>
        )}
      </header>
      <main id="main" class="page" tabIndex={-1} inert={confirmingEnd}>
        {screen}
      </main>
      {confirmingEnd && inProgress && (
        <ConfirmDialog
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
    </>
  );
}

function NotFound({ navigate, message }: { navigate: (r: Route) => void; message: string }) {
  return (
    <>
      <h1>Nothing here</h1>
      <p>{message}</p>
      <p>
        <Link to={HOME} navigate={navigate} class="button button--secondary">
          Home
        </Link>
      </p>
    </>
  );
}
