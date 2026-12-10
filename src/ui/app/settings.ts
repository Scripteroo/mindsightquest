import type { Protocol } from '../../session/types';

export const TRIAL_COUNT_OPTIONS = [10, 20, 50] as const;

/** Setup defaults. Kept in memory for now; Phase 4 persists them on the device. */
export interface Settings {
  readonly protocol: Protocol;
  readonly plannedTrials: number;
  /** Last chosen level per mode (only Colors has more than one). */
  readonly levelByMode: Readonly<Record<string, string | null>>;
  /** Read the prompt (and reveals) aloud when speech synthesis is available. */
  readonly audioPrompt: boolean;
  /** Optional voice answering. Off by default; the microphone is used only while on. */
  readonly voiceAnswering: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  protocol: 'practice',
  plannedTrials: 20,
  levelByMode: {},
  audioPrompt: true,
  voiceAnswering: false,
};

export interface SetupChoices {
  readonly modeId: string;
  readonly levelId: string | null;
  readonly protocol: Protocol;
  readonly plannedTrials: number;
  readonly audioPrompt: boolean;
  readonly voiceAnswering: boolean;
}
