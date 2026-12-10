import type { Protocol } from '../../session/types';

// Settings are stored on the device with the rest of the data (src/persistence/schema.ts).
export {
  DEFAULT_SETTINGS,
  TRIAL_COUNT_OPTIONS,
  type StoredSettings as Settings,
} from '../../persistence/schema';

export interface SetupChoices {
  readonly modeId: string;
  readonly levelId: string | null;
  readonly protocol: Protocol;
  readonly plannedTrials: number;
  readonly audioPrompt: boolean;
  readonly voiceAnswering: boolean;
}
