# MindSightQuest — working notes for Claude

## Source of truth

- `docs/SPEC.md` is authoritative. If code, tests, or these notes conflict with it, SPEC wins.
  Record any interpretation or decision in `docs/DECISIONS.md`.

## Stack

- Vite + TypeScript (strict) + Preact; vite-plugin-pwa (Workbox, `registerType: 'prompt'`)
- Vitest + jsdom + @testing-library/preact for unit/component tests
- Playwright (Chromium, WebKit, mobile emulation) for e2e; @axe-core/playwright for a11y (Phase 6)
- ESLint 9 (typescript-eslint strictTypeChecked, jsx-a11y) + Prettier
- Node 24 (see `.nvmrc`). No backend, accounts, analytics, external fonts, or network services.
- Dependencies are pinned to exact versions. TypeScript stays on 6.0.x and ESLint on 9.x until
  typescript-eslint and eslint-plugin-jsx-a11y support newer majors.
- Use the locally installed npm (from Node 24). Never run npx npm@<version> or other npm
  versions — lockfile must be written by the project's npm.

## npm scripts

| Script                  | Purpose                                                                        |
| ----------------------- | ------------------------------------------------------------------------------ |
| `npm run dev`           | Vite dev server                                                                |
| `npm run build`         | Production build to `dist/` (includes service worker + manifest)               |
| `npm run preview`       | Serve `dist/` on port 4173 (used by Playwright)                                |
| `npm run lint`          | ESLint (zero warnings) + Prettier check                                        |
| `npm run format`        | Prettier write                                                                 |
| `npm run typecheck`     | `tsc --noEmit`                                                                 |
| `npm test`              | Vitest, single run                                                             |
| `npm run test:watch`    | Vitest watch mode                                                              |
| `npm run test:coverage` | Vitest with coverage                                                           |
| `npm run test:e2e`      | Playwright (requires `npm run build` first)                                    |
| `npm run icons`         | Regenerate PWA icons in `public/` from `public/icon-source.svg`                |
| `npm run screenshots`   | Build first; saves 375 px review screenshots to `test-results/screenshots/`    |
| `npm run check`         | lint → typecheck → test → build → test:e2e (run before reporting a phase done) |

## Architecture rules

- Modules: `rng`, `modes`, `session`, `scoring`, `persistence`, `audio`, `pwa`, `ui`.
  Import boundaries are enforced by ESLint and `tests/arch/boundaries.test.ts` — do not weaken them.
- Mode definitions are data. The engine is mode-agnostic; never special-case a mode inside `session/`.
- RNG: production uses `createCryptoRandomSource()` (crypto.getRandomValues) + `uniformIndex`
  rejection sampling. Never use `Math.random` or `% n` on raw draws. One independent draw per
  trial, with replacement; never balance, de-duplicate, or adapt to the user's score.
- The seeded RNG lives in `tests/support/` and must never be imported from `src/`.
  Inject RNG at the composition root (`src/main.tsx` / `<App rng>`).
- Stored sessions carry a full snapshot (pool, labels, baseline). Bump `schemaVersion` and add a
  migration for any stored-shape change; never drop or overwrite data you cannot parse.
- Stats: hit rate = matches / answered (passes excluded, shown separately); 95% Wilson interval;
  "unavailable" when nothing answered. Use neutral terms (matches, hit rate, chance baseline) —
  never "psychic", "proof", or "ESP ability". Never compare rates across different pool sizes.

## Concealment (non-negotiable)

- **Never place target state in the DOM or ARIA before lock** (and, in Blind evaluation, before
  the block ends). This includes text, attributes, `data-*`, class names, CSS, `aria-*`,
  live-region announcements, `document.title`, URL/hash, console output, and audio prompts.
- Never write the current (unlocked) trial's target to storage. Checkpoints hold locked trials only.
- Voice echo speaks only the user's selection ("Selected: <label>"). Spoken "lock" requires an
  existing selection and never selects-and-locks in one utterance.
- v1 has no resume: Pause = End early → Incomplete record with locked trials only.
- UI components receive only `SessionView`; the target exists only in the engine's private state.
- Any change to session UI must keep the "pre-lock DOM is identical across forced targets" tests green.

## Git rules

- Each build phase runs on its own branch (`phase-N-…`) created before any file is written,
  and gets its own PR.
- **Never `git add .` or `git add -A`** (or `git commit -a`). Stage files explicitly by path.
- **Halt and report before every commit**: show the staged file list, diffstat, and check results,
  then wait for explicit approval.
- Never push, deploy, or publish without explicit instruction.
