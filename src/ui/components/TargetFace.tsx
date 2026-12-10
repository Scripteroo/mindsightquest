import type { TargetDef, TargetDisplay } from '../../modes/types';

/** Line drawings for the Zener symbols, keyed by target id. */
const ZENER_GLYPHS: Readonly<Record<string, preact.JSX.Element>> = {
  circle: <circle cx="24" cy="24" r="16" />,
  cross: <path d="M24 7v34M7 24h34" />,
  'wavy-lines': (
    <path d="M6 14q4.5-6 9 0t9 0t9 0t9 0M6 24q4.5-6 9 0t9 0t9 0t9 0M6 34q4.5-6 9 0t9 0t9 0t9 0" />
  ),
  square: <rect x="9" y="9" width="30" height="30" />,
  star: (
    <polygon points="24,7 28.11,19.34 40.17,19.75 30.66,27.16 33.99,38.75 24,32 14.01,38.75 17.34,27.16 7.83,19.75 19.89,19.34" />
  ),
};

interface Props {
  readonly target: TargetDef;
  readonly display: TargetDisplay | 'text';
  readonly size?: 'sm' | 'md' | 'lg';
}

/**
 * Decorative face for a target (swatch, symbol or numeral). Always aria-hidden: the
 * accessible name comes from the visible text label next to it.
 */
export function TargetFace({ target, display, size = 'md' }: Props) {
  const cls = `face face--${size}`;
  if (display === 'swatch' && target.hex !== undefined) {
    return (
      <span
        class={`${cls} face--swatch`}
        style={{ backgroundColor: target.hex }}
        aria-hidden="true"
      />
    );
  }
  if (display === 'symbol') {
    const glyph = ZENER_GLYPHS[target.id];
    if (glyph === undefined) return null;
    return (
      <svg class={`${cls} face--symbol`} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        {glyph}
      </svg>
    );
  }
  if (display === 'numeral') {
    return (
      <span class={`${cls} face--numeral`} aria-hidden="true">
        {target.label}
      </span>
    );
  }
  return null;
}
