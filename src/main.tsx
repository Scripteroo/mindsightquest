import { render } from 'preact';
import { createSpeechOutput } from './audio/speech';
import { asRecognitionCtor } from './audio/voice';
import { webStorageBackend } from './persistence/backend';
import { startPwa } from './pwa/register';
import { createCryptoRandomSource, isCryptoRandomAvailable } from './rng/crypto-source';
import { randomId } from './rng/ids';
import type { RandomSource } from './rng/random-source';
import { App } from './ui/app/App';
import './ui/styles/tokens.css';
import './ui/styles/base.css';
import './ui/styles/components.css';

// Composition root: the only place production randomness and browser speech APIs are wired.
// Targets get their own crypto source; session ids never draw from it.
const targetSource: RandomSource | null = isCryptoRandomAvailable()
  ? createCryptoRandomSource()
  : null;

let idSource: RandomSource | null = null;
function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  idSource ??= createCryptoRandomSource();
  return randomId(idSource);
}

const speechGlobals = window as unknown as Record<string, unknown>;
const speech =
  'speechSynthesis' in window && typeof SpeechSynthesisUtterance === 'function'
    ? createSpeechOutput(window.speechSynthesis, SpeechSynthesisUtterance)
    : null;
// Feature detection only: nothing is started (and no microphone is requested) here.
const recognition = asRecognitionCtor(
  speechGlobals['SpeechRecognition'] ?? speechGlobals['webkitSpeechRecognition'],
);

// Storage is reached lazily: reading `window.localStorage` itself throws where it is blocked,
// and the store turns that into a clear "not saved" state instead of a crash.
const storage = webStorageBackend(() => window.localStorage);
const storageManager = 'storage' in navigator ? navigator.storage : null;

// Offline banner and deferred updates. The service worker exists only in production builds.
const pwa = startPwa({ registerWorker: import.meta.env.PROD });

const root = document.getElementById('app');
if (!root) {
  throw new Error('Missing #app root element');
}
render(
  <App
    rng={targetSource}
    newId={newId}
    storage={storage}
    storageManager={storageManager}
    appVersion={__APP_VERSION__}
    speech={speech}
    recognition={recognition}
    pwa={pwa}
  />,
  root,
);
