import type { ComponentChildren } from 'preact';
import { routeHash, type Route } from '../app/routes';

interface Props {
  readonly to: Route;
  readonly navigate: (route: Route) => void;
  readonly class?: string;
  /** Marks the link for the page being shown (`aria-current="page"`). */
  readonly current?: boolean;
  readonly children: ComponentChildren;
}

/** In-app link: a real `href` (so it works as a link) routed through `navigate`. */
export function Link({ to, navigate, class: cls, current = false, children }: Props) {
  return (
    <a
      href={routeHash(to)}
      class={cls}
      aria-current={current ? 'page' : undefined}
      onClick={(e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}
