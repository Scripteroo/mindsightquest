import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

interface Props {
  readonly title: string;
  readonly children: ComponentChildren;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  /**
   * Where focus goes back to when the dialog closes: the control that opened it. The caller
   * records it when the dialog is requested, because making the page `inert` for the modal
   * takes focus away from that control before this component mounts.
   */
  readonly returnFocusTo?: HTMLElement | null;
}

/** Escape cancels; Tab and Shift+Tab cycle within the dialog's buttons. */
function handleKey(e: KeyboardEvent, dialog: HTMLElement | null, cancel: () => void): void {
  if (e.key === 'Escape') {
    e.preventDefault();
    cancel();
    return;
  }
  if (e.key !== 'Tab' || dialog === null) return;
  const focusable = [...dialog.querySelectorAll<HTMLElement>('button')];
  const first = focusable[0];
  const last = focusable.at(-1);
  if (first === undefined || last === undefined) return;
  const inside = dialog.contains(document.activeElement);
  if (e.shiftKey && (!inside || document.activeElement === first)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (!inside || document.activeElement === last)) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * Modal confirmation. Focus starts on the safe (cancel) action, Tab stays inside the dialog,
 * Escape cancels, and focus returns to where it was when the dialog closes. The rest of the
 * page is made `inert` by the caller while this is open.
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  returnFocusTo = null,
}: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const cancelLatest = useRef(onCancel);
  cancelLatest.current = onCancel;

  useEffect(() => {
    const previous = returnFocusTo ?? document.activeElement;
    cancelRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      handleKey(e, dialogRef.current, () => {
        cancelLatest.current();
      });
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  return (
    <div class="dialog-backdrop">
      <div
        ref={dialogRef}
        class="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        aria-describedby="dialog-body"
      >
        <h2 id="dialog-title">{title}</h2>
        <div id="dialog-body">{children}</div>
        <div class="actions">
          <button ref={cancelRef} type="button" class="button button--primary" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" class="button button--danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
