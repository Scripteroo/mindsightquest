import type { LevelDefinition, ModeDefinition, TargetDef } from './types';

/**
 * Launch modes (SPEC "Product and initial modes"). Shapes is not a playable mode in this
 * release, and Zener is its own mode, never a color level.
 */

const RED: TargetDef = { id: 'red', label: 'Red', hex: '#c62828' };
const ORANGE: TargetDef = { id: 'orange', label: 'Orange', hex: '#ef6c00' };
const YELLOW: TargetDef = { id: 'yellow', label: 'Yellow', hex: '#f6c90e' };
const GREEN: TargetDef = { id: 'green', label: 'Green', hex: '#2e7d32' };
const BLUE: TargetDef = { id: 'blue', label: 'Blue', hex: '#1565c0' };
const PURPLE: TargetDef = { id: 'purple', label: 'Purple', hex: '#6a1b9a' };
const CYAN: TargetDef = { id: 'cyan', label: 'Cyan', hex: '#00acc1' };
const MAGENTA: TargetDef = { id: 'magenta', label: 'Magenta', hex: '#d81b60' };

const SIX_COLORS = [RED, ORANGE, YELLOW, GREEN, BLUE, PURPLE] as const;

const COLOR_LEVELS: readonly LevelDefinition[] = [
  {
    id: 'primary',
    name: 'Level 1',
    description: 'Primary colors',
    targets: [RED, YELLOW, BLUE],
  },
  { id: 'six', name: 'Level 2', description: 'Six colors', targets: SIX_COLORS },
  {
    id: 'eight',
    name: 'Level 3',
    description: 'Eight colors',
    targets: [...SIX_COLORS, CYAN, MAGENTA],
  },
];

export const COLORS: ModeDefinition = {
  id: 'colors',
  name: 'Colors',
  summary: 'Mindsight colors in three levels: 3, 6 or 8 colors.',
  display: 'swatch',
  levels: COLOR_LEVELS,
};

export const ZENER: ModeDefinition = {
  id: 'zener',
  name: 'Zener',
  summary: 'The five traditional symbols.',
  display: 'symbol',
  levels: [
    {
      id: null,
      name: '',
      description: 'Five symbols',
      targets: [
        { id: 'circle', label: 'Circle' },
        { id: 'cross', label: 'Cross' },
        { id: 'wavy-lines', label: 'Wavy lines' },
        { id: 'square', label: 'Square' },
        { id: 'star', label: 'Star' },
      ],
    },
  ],
};

export const NUMBERS: ModeDefinition = {
  id: 'numbers',
  name: 'Numbers',
  summary: 'The digits 0 through 9.',
  display: 'numeral',
  levels: [
    {
      id: null,
      name: '',
      description: 'Ten digits',
      targets: Array.from({ length: 10 }, (_, i) => ({ id: String(i), label: String(i) })),
    },
  ],
};
