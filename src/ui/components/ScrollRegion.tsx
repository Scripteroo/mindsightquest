import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

interface Props {
  /** Id of the heading that names the content (also used to name the region while it scrolls). */
  readonly labelledBy: string;
  readonly children: ComponentChildren;
}

/**
 * Wraps a table that may be wider than the screen at large text sizes. It then scrolls
 * sideways on its own instead of the page, and becomes a named, focusable group so keyboard
 * users can scroll it too. At normal sizes the table fits and the wrapper is a plain box with
 * no extra Tab stop.
 */
export function ScrollRegion({ labelledBy, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const check = () => {
      setScrolls(el.scrollWidth > el.clientWidth + 1);
    };
    check();
    if (typeof ResizeObserver === 'undefined') return undefined;
    // The box resizes with the window; the table inside also resizes with the text size.
    const observer = new ResizeObserver(check);
    observer.observe(el);
    if (el.firstElementChild !== null) observer.observe(el.firstElementChild);
    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <div
      ref={ref}
      class="table-scroll"
      role={scrolls ? 'group' : undefined}
      aria-labelledby={scrolls ? labelledBy : undefined}
      tabIndex={scrolls ? 0 : undefined}
    >
      {children}
    </div>
  );
}
