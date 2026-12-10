/**
 * Hash routes. A route never carries target state: only mode ids and session ids.
 */
export type Route =
  | { readonly name: 'home' }
  | { readonly name: 'setup'; readonly modeId: string }
  | { readonly name: 'session' }
  | { readonly name: 'results'; readonly sessionId: string }
  | { readonly name: 'progress' };

export const HOME: Route = { name: 'home' };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const [head, arg] = parts;
  switch (head) {
    case 'setup':
      return arg === undefined ? HOME : { name: 'setup', modeId: arg };
    case 'session':
      return { name: 'session' };
    case 'results':
      return arg === undefined ? HOME : { name: 'results', sessionId: arg };
    case 'progress':
      return { name: 'progress' };
    default:
      return HOME;
  }
}

export function routeHash(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'setup':
      return `#/setup/${encodeURIComponent(route.modeId)}`;
    case 'session':
      return '#/session';
    case 'results':
      return `#/results/${encodeURIComponent(route.sessionId)}`;
    case 'progress':
      return '#/progress';
  }
}
