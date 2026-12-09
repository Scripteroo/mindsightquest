// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

/**
 * Module boundaries (see CLAUDE.md and tests/arch/boundaries.test.ts).
 * In flat config a later `no-restricted-imports` entry replaces an earlier one,
 * so every per-module entry repeats the global "never import test code" rule.
 */
const TEST_CODE = {
  group: ['**/tests/**', '**/e2e/**', '**/seeded-rng*'],
  message:
    'Production code must never import test code (e.g. the seeded RNG). Inject at the composition root.',
};

/** @param {string} mod @param {string[]} forbidden */
const forbid = (mod, forbidden) => ({
  group: forbidden.flatMap((f) => [`**/${f}`, `**/${f}/**`]),
  message: `src/${mod} must not import from: ${forbidden.join(', ')} (module boundary).`,
});

/** @param {string} mod @param {string[]} forbidden */
const boundary = (mod, forbidden) => ({
  files: [`src/${mod}/**/*.{ts,tsx}`],
  rules: {
    'no-restricted-imports': [
      'error',
      { patterns: forbidden.length ? [TEST_CODE, forbid(mod, forbidden)] : [TEST_CODE] },
    ],
  },
});

const ALL = ['rng', 'modes', 'session', 'scoring', 'persistence', 'audio', 'pwa', 'ui'];
const others = (/** @type {string[]} */ ...allowed) => ALL.filter((m) => !allowed.includes(m));

/** Pure modules must not touch the DOM or browser storage. */
const DOM_GLOBALS = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'location',
].map((name) => ({
  name,
  message: 'This module is DOM-free; inject browser APIs from the composition root.',
}));

export default tseslint.config(
  {
    ignores: [
      'dist/',
      'dev-dist/',
      'coverage/',
      'playwright-report/',
      'test-results/',
      'blob-report/',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[object.name='Math'][property.name='random']",
          message:
            'Use the injected RandomSource (crypto + rejection sampling), never Math.random.',
        },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    rules: { 'no-restricted-imports': ['error', { patterns: [TEST_CODE] }] },
  },
  {
    files: ['src/**/*.tsx', 'tests/**/*.tsx'],
    ...jsxA11y.flatConfigs.recommended,
  },
  // Per-module import boundaries.
  boundary('rng', others('rng')),
  boundary('modes', others('modes')),
  boundary('session', others('session', 'rng', 'modes')),
  boundary('scoring', others('scoring', 'modes', 'session')),
  boundary('persistence', others('persistence', 'modes', 'session', 'scoring')),
  boundary('audio', others('audio', 'modes')),
  boundary('pwa', others('pwa')),
  boundary('ui', []),
  {
    files: ['src/{rng,modes,session,scoring}/**/*.ts'],
    rules: { 'no-restricted-globals': ['error', ...DOM_GLOBALS] },
  },
  {
    files: ['tests/**/*.{ts,tsx}', 'e2e/**/*.ts', '*.config.ts'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: globals.node,
    },
  },
  prettier,
);
