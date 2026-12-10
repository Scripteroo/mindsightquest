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
    trials only. Phase 2 covers the engine side: `checkpoint()` output never includes the
    unlocked trial and is byte-identical across forced targets
    (`tests/unit/session/concealment.test.ts`). **Phase 4 requirement:** a persistence test
    drives a session through every phase with a spy `StorageBackend`. After every write, the
    stored payload must be byte-identical across forced targets while a trial is unlocked, and
    must contain no target id or label in that trial's slot.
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

## Phase 2 (2026-12-09)

15. **Locking the last planned trial ends the block immediately.** Status becomes `complete`
    and (in either protocol) all targets may be revealed; there is no separate "finish" step.
16. **The engine throws on invalid actions** (`SessionStateError` for wrong state, such as
    changing a locked answer; `SessionConfigError` for bad input). The UI must only offer
    valid actions, so a throw indicates a bug, never a user path.
17. **Session ids are supplied by the caller.** The engine has exactly one random source (the
    injected `RandomSource`, used only for targets); the composition root generates ids.
18. **Limits:** a pool needs at least 2 targets with unique ids and non-empty labels; a block
    has 1–500 planned trials. The pool is deep-copied and frozen at session start.
19. **Pass is a `Choice` (`{ kind: 'pass' }`), not a sentinel id**, so it cannot collide with
    a target id.
20. **Wilson endpoints are exact:** with 0 matches the lower bound is 0 and with all matches
    the upper bound is 1, so floating-point error never excludes the observed rate.
21. **Statistical test thresholds:** seeded-RNG χ² tests use α = 0.001 (deterministic, cannot
    flake); tests against the real crypto source use α = 1e-6 (≈ one spurious failure per
    million runs per test).

## Phase 3a (2026-12-10)

22. **Hash routing with a guarded Back button.** Routes carry only mode and session ids. While a
    block is in progress, Back (or End session) opens a confirmation; confirming ends the block
    early (Incomplete, locked trials only) and opens its results. The header has no navigation
    links during an in-progress block, and `beforeunload` asks before a reload or close.
23. **In-memory history and settings until Phase 4.** Progress says plainly that history is not
    saved yet. Setup remembers the last mode level, protocol and trial count as defaults for the
    visit. Notes, export, delete, clear-all and a Settings screen arrive with persistence.
24. **Setup also offers mode selection** (SPEC: setup lets the user choose the mode), pre-filled
    from the Home action.
25. **Blind block end.** After the final lock the session screen shows only "Block complete";
    targets appear on the results screen.
26. **Answer controls.** Answers and Pass are toggle buttons (`aria-pressed`); tapping the
    selected one clears it. Lock is disabled until something is selected. The selected state uses
    a heavier border and a check mark as well as color. Confidence buttons are named
    "Confidence 1"–"Confidence 5" so they never collide with Numbers answers.
27. **Focus, not a live region.** Focus moves to the trial heading when a trial starts and to the
    result heading after lock, so screen readers announce each step once. Phase 6 reviews this.
28. **Session ids** come from `crypto.randomUUID()`, falling back to `randomId()` over a separate
    crypto source. They never draw from the target source.
29. **E2E target forcing** replaces `crypto.getRandomValues` with `page.addInitScript`. It touches
    only the platform API, not app imports.
30. **Color values** are Red #c62828, Orange #ef6c00, Yellow #f6c90e, Green #2e7d32,
    Blue #1565c0, Purple #6a1b9a, Cyan #00acc1, Magenta #d81b60. Every answer also has its name
    shown.
31. **A Pass carries no confidence.** While Pass is selected the confidence picker stays visible
    but is marked `aria-disabled` and ignores taps, with the note "Confidence isn't recorded for a
    Pass." Selecting Pass clears any rating; switching back to an answer re-enables the picker
    without restoring the earlier rating. The engine enforces this too: selecting Pass sets
    confidence to null, and setting a rating while Pass is selected throws (decision 16), so a
    locked Pass always has `confidence: null`.
32. **The Numbers card on Home previews "0 1 2 … 9"** (accessible name "Digits 0 to 9") so the
    row never suggests a smaller pool.
