export interface ExportFile {
  readonly name: string;
  readonly type: string;
  readonly text: string;
}

export type ExportOutcome = 'shared' | 'downloaded' | 'cancelled' | 'failed';

export type ExportFn = (file: ExportFile) => Promise<ExportOutcome>;

interface ShareNavigator {
  canShare?: (data: { files: File[] }) => boolean;
  share?: (data: { files: File[]; title: string }) => Promise<void>;
  standalone?: boolean;
}

/** Installed to the home screen (iOS sets navigator.standalone; others use display-mode). */
function isStandalone(): boolean {
  const nav = navigator as ShareNavigator;
  return (
    nav.standalone === true ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches)
  );
}

const isAbort = (e: unknown) =>
  typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError';

/**
 * Hands an export to the user. In an installed (standalone) app, where downloads are awkward
 * (iOS), it opens the share sheet with the file when the browser can share files; otherwise,
 * or if sharing fails, it downloads the file from a Blob URL (decision 48).
 */
export const saveFile: ExportFn = async (file) => {
  const blob = new Blob([file.text], { type: file.type });
  const nav = navigator as ShareNavigator;
  if (isStandalone() && typeof nav.canShare === 'function' && typeof nav.share === 'function') {
    const shared = new File([blob], file.name, { type: file.type });
    if (nav.canShare({ files: [shared] })) {
      try {
        await nav.share({ files: [shared], title: file.name });
        return 'shared';
      } catch (error) {
        if (isAbort(error)) return 'cancelled';
        // Fall through to a download.
      }
    }
  }
  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.rel = 'noopener';
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 60_000);
    return 'downloaded';
  } catch {
    return 'failed';
  }
};
