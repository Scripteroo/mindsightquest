import { useEffect, useState } from 'preact/hooks';

export interface Flash {
  readonly text: string;
  readonly tone: 'ok' | 'error';
}

interface Props {
  readonly message: Flash | null;
  /** Class for an ok message; errors always use the error notice style. */
  readonly okClass?: string;
}

/**
 * A polite live region that is always rendered, so screen readers announce a message that
 * appears later (export done, notes saved, session deleted). The message is shown one render
 * after the region mounts: a region inserted together with its text is often not announced,
 * for example when a delete opens Progress with "Session deleted.".
 */
export function StatusMessage({ message, okClass = 'notice notice--ok' }: Props) {
  const [shown, setShown] = useState<Flash | null>(null);
  useEffect(() => {
    setShown(message);
  }, [message]);
  return (
    <div class="status-region" role="status">
      {shown !== null && (
        <p class={shown.tone === 'error' ? 'notice notice--error' : okClass}>{shown.text}</p>
      )}
    </div>
  );
}
