import { useEffect, useRef, useState } from 'preact/hooks';
import { BLOCK_COMPLETE_TEXT, LOCKED_TEXT, PROMPT_TEXT, revealText } from '../audio/prompts';
import type { SpeechOutput } from '../audio/speech';
import { createVoiceListener, type RecognitionCtor, type VoiceErrorCode } from '../audio/voice';
import type { SessionView } from '../session/types';

/** Shown next to every voice-answering control (SPEC: disclose remote processing; no offline promise). */
export const VOICE_DISCLOSURE =
  "Uses your browser's speech recognition, which may send your voice to a remote service and " +
  "needs an internet connection. It doesn't work offline or while the screen is locked. The " +
  'microphone is used only while voice answering is on.';

/** Short form shown beside the in-session toggle; the full text sits in a "Details" disclosure. */
export const VOICE_SHORT_NOTE = "Uses your browser's speech service; may need internet.";

/** Next to voice controls while the device is offline; manual answers keep working. */
export const VOICE_OFFLINE_NOTE = 'Needs a connection — you can still answer with the buttons.';

export const VOICE_HOW_TO = 'Say an answer or "pass", then say "lock".';

export interface Announcement {
  /** Changes exactly when something new should be spoken; never contains target state. */
  readonly key: string;
  readonly text: string;
}

/**
 * What to say for the current view. Before lock: the fixed prompt, identical on every trial.
 * Practice: the reveal, only once the view itself is revealed. Blind: "Answer locked." until
 * the block ends (targets are revealed on the results screen, never spoken here).
 */
export function announcementFor(view: SessionView): Announcement | null {
  const current = view.current;
  if (current === null) return null;
  if (current.phase === 'responding') {
    return { key: `prompt-${String(current.index)}`, text: PROMPT_TEXT };
  }
  if (view.protocol === 'blind') {
    return view.status === 'complete'
      ? { key: 'block-complete', text: BLOCK_COMPLETE_TEXT }
      : { key: `locked-${String(current.index)}`, text: LOCKED_TEXT };
  }
  if (current.phase === 'revealed') {
    return {
      key: `reveal-${String(current.index)}`,
      text: revealText(current.target.label, current.outcome),
    };
  }
  return null;
}

export interface SessionSpeech {
  readonly hasVoice: boolean;
  /** Speak the latest announcement again (explicit request, so it ignores the audio toggle). */
  readonly replay: () => void;
  /** Speak a short response (e.g. the voice echo) if audio is on. */
  readonly say: (text: string) => void;
  /** True while the app is speaking, or within `echoGuardMs` after, so it can't hear itself. */
  readonly isBusy: () => boolean;
}

export function useSessionSpeech(
  view: SessionView,
  speech: SpeechOutput | null,
  audioOn: boolean,
  echoGuardMs: number,
): SessionSpeech {
  const [hasVoice, setHasVoice] = useState(() => speech?.hasVoice() ?? false);
  const lastText = useRef<string | null>(null);
  const speaking = useRef(false);
  const lastEnded = useRef(Number.NEGATIVE_INFINITY);

  useEffect(() => {
    if (speech === null) return undefined;
    setHasVoice(speech.hasVoice());
    return speech.onVoicesChanged(() => {
      setHasVoice(speech.hasVoice());
    });
  }, [speech]);

  const speak = (text: string) => {
    if (speech === null) return;
    speaking.current = true;
    speech.speak(text, () => {
      speaking.current = false;
      lastEnded.current = Date.now();
    });
  };

  const announcement = announcementFor(view);
  const key = announcement?.key ?? null;
  // Speak after render, so a reveal is never heard before it is on screen.
  useEffect(() => {
    if (announcement === null) return;
    lastText.current = announcement.text;
    if (audioOn) speak(announcement.text);
    // Keyed on the announcement only: a re-render (e.g. a selection) must not speak again.
  }, [key]);

  useEffect(() => {
    if (!audioOn) speech?.cancel();
  }, [audioOn, speech]);

  useEffect(
    () => () => {
      speech?.cancel();
    },
    [speech],
  );

  return {
    hasVoice,
    replay: () => {
      if (lastText.current !== null) speak(lastText.current);
    },
    say: (text) => {
      if (audioOn) speak(text);
    },
    isBusy: () => speaking.current || Date.now() - lastEnded.current < echoGuardMs,
  };
}

/** Starts recognition only while `enabled` (the user's explicit opt-in); stops on unmount. */
export function useVoiceListener(
  recognition: RecognitionCtor | null,
  enabled: boolean,
  onTranscript: (transcript: string) => void,
  onFatalError: (code: VoiceErrorCode) => void,
): void {
  const handlers = useRef({ onTranscript, onFatalError });
  handlers.current = { onTranscript, onFatalError };

  useEffect(() => {
    if (recognition === null || !enabled) return undefined;
    const listener = createVoiceListener(recognition, {
      onTranscript: (t) => {
        handlers.current.onTranscript(t);
      },
      onFatalError: (code) => {
        handlers.current.onFatalError(code);
      },
    });
    listener.start();
    return () => {
      listener.stop();
    };
  }, [recognition, enabled]);
}

export function voiceErrorText(code: VoiceErrorCode): string {
  switch (code) {
    case 'not-allowed':
      return 'Microphone access was blocked, so voice answering is off.';
    case 'network':
      return 'Voice answering needs an internet connection, so it is off.';
    case 'unavailable':
      return 'Voice answering stopped working in this browser, so it is off.';
  }
}
