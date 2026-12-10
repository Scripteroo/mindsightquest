import { render } from 'preact';
import { createCryptoRandomSource, isCryptoRandomAvailable } from './rng/crypto-source';
import { randomId } from './rng/ids';
import type { RandomSource } from './rng/random-source';
import { App } from './ui/app/App';
import './ui/styles/tokens.css';
import './ui/styles/base.css';
import './ui/styles/components.css';

// Composition root: the only place production randomness is constructed.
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

const root = document.getElementById('app');
if (!root) {
  throw new Error('Missing #app root element');
}
render(<App rng={targetSource} newId={newId} />, root);
