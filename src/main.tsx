import { render } from 'preact';
import { App } from './ui/app/App';
import './ui/styles/tokens.css';
import './ui/styles/base.css';

// Composition root. Later phases construct the crypto RandomSource and the
// localStorage backend here and inject them into <App>.
const root = document.getElementById('app');
if (!root) {
  throw new Error('Missing #app root element');
}
render(<App />, root);
