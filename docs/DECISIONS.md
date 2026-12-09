# Decision log

`docs/SPEC.md` is authoritative. This file records interpretations and choices the SPEC leaves
open. Each entry states the decision and why. Add new entries at the bottom; do not rewrite
accepted ones. Supersede them with a new entry instead.

## Accepted in Phase 0 (2026-12-09)

1. **UI framework: Preact rather than vanilla TS.** About 7 screens, forms, dialogs and live
   regions; Preact is ~4 KB with typed JSX and testing-library support. Components receive only a
   typed `SessionView` projection, so concealment is structural.
2. **Persistence: `localStorage`** behind a `StorageBackend` interface. Sessions are small (~5 KB
   per 50 trials); synchronous errors (unavailable, quota) are easy to surface. IndexedDB can be
   swapped in later without touching callers.
3. **Fonts: system font stacks only.** The SPEC allows custom fonts only "if those assets already
   exist in the repository"; none do, and a font CDN would add a network and privacy dependency.
4. **In Practice, a Pass still reveals the target** after lock (outcome `pass`; not counted as a
   non-match).
5. **Blind blocks that end early reveal their locked trials** once the block has ended.
6. **Fail closed without a CSPRNG.** If `crypto.getRandomValues` is unavailable, sessions refuse
   to start with a clear message. There is no `Math.random` fallback.
7. **Confidence-vs-accuracy summary** is shown only with ≥10 answered trials that have a rating
   and ≥2 distinct ratings; it shows per-rating hit rate with n.
8. **Voice answering** selects an answer and speaks back "Selected: <label>" (the user's
   response, never the target). The spoken word "lock" works only when a selection already
   exists; one utterance never both selects and locks.
9. **No resume in v1.** Pause is the same as End early: it produces an Incomplete record with
   locked trials only. Reloading mid-session does the same. The unlocked in-progress trial is
   discarded and never scored.
10. **The unlocked trial's target is never written to storage.** Checkpoints contain locked
    trials only.
11. **Statistics and randomness.** Uncertainty is a 95% Wilson score interval
    (z = 1.959963984540054) on answered trials. RNG is an injectable `RandomSource` interface:
    production uses `crypto.getRandomValues` with rejection sampling (no modulo bias); tests may
    inject a seeded RNG from `tests/support/`, which production code cannot import (ESLint +
    `tests/arch/boundaries.test.ts`).
12. **Prior prototype data.** None exists in this repository. Migration tests will use fixtures
    built from the SPEC's description (four basic colors; Shapes/Zener as levels). If a real
    prototype export exists, it should be supplied before Phase 4.

## Phase 1 (2026-12-09)

13. **Toolchain versions.** TypeScript is held at 6.0.x (typescript-eslint supports `<6.1`) and
    ESLint at 9.x (eslint-plugin-jsx-a11y supports ESLint ≤9). jsdom is held at 29.x because
    30+ requires Node ≥24.15. Dependencies are pinned exactly, preferring releases at least two
    weeks old.
14. **PWA plugin configured, not registered.** vite-plugin-pwa emits the manifest and service
    worker from Phase 1 (`injectRegister: false`), but nothing registers the worker until
    Phase 5 adds the deferred-update controller.
