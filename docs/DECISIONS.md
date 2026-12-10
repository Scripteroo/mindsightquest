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
    _Superseded by decisions 44–58 (Phase 4): history and settings persist; there is no
    separate Settings screen._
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

## Phase 3b (2026-12-10)

33. **Audio defaults on; voice answering defaults off.** Setup shows "Read the prompt aloud"
    (checked) only when the browser can speak. If it can't, Setup says the prompt is text only.
    "Answer by voice (optional)" is shown only when `SpeechRecognition` (or
    `webkitSpeechRecognition`) exists, and starts unchecked. The prompt is always shown as text.
34. **One fixed prompt.** Every trial speaks the identical string "What is your impression of
    the hidden target?", and the screen shows it too. Speech is triggered after render, keyed on
    the trial index, so a re-render (such as a selection) never repeats it.
35. **What is spoken after lock.** In Practice the app speaks "Target: <label>. Match." /
    "No match." / "Passed." only once the reveal is on screen. In Blind it speaks only
    "Answer locked." after each lock and "Answer locked. Block complete." after the last one.
    Targets are revealed only visually, on the results screen. Nothing is spoken there.
36. **The audio toggle covers all app speech**: the prompt, reveals, the voice echo and hints.
    Turning it off cancels anything playing. **Replay** repeats the latest announcement (the
    prompt before lock, the reveal or "Answer locked." after) and works even with audio off,
    because it is an explicit request. Replay is disabled, with a note, while the device reports
    no voices. It re-enables when voices load (`voiceschanged`).
37. **Microphone timing.** Ticking the Setup option requests nothing. Recognition (and with it
    the browser's microphone prompt) starts when the session starts with voice on, or when the
    user turns on the in-session "Voice answering" toggle. It stops when the toggle is turned
    off, when the block ends and when the session screen is left.
38. **Disclosure and placement.** Setup shows the full disclosure as the voice checkbox's
    description: "Uses your browser's speech recognition, which may send your voice to a remote
    service and needs an internet connection. It doesn't work offline or while the screen is
    locked. The microphone is used only while voice answering is on." On the session screen,
    the "Voice answering: On/Off" toggle is described by one short line, "Uses your browser's
    speech service; may need internet.", followed by a native `<details>` ("Details") holding
    the full text. While voice is on, the status line takes that spot. Audio prompt and Replay
    sit in one row above the prompt; the voice block sits below the answer form. Together with
    a four-column grid for the eight-color pool and tighter spacing, this keeps "Lock answer"
    on screen without scrolling at 375 × 812 for Colors Level 3 and Numbers (checked in e2e).
39. **Recognition grammar.** Only the active pool's labels, "pass" and "lock" are recognized, as
    whole words, case- and punctuation-insensitive. Single-digit labels also match their English
    word ("seven" → 7). An utterance with exactly one answer (or "pass") selects it, even if
    "lock" is also heard, so one utterance never both selects and locks. "lock" alone locks only
    when a selection exists. Otherwise the app says "Choose an answer or pass before locking."
    Two different answers, or nothing recognized, change nothing; the status line says so.
    Selecting by voice is idempotent (it never toggles off) and replaces any earlier selection.
    The echo speaks only the user's own choice: "Selected: <label>."
40. **When voice is ignored.** Transcripts are ignored outside the answering phase (after lock),
    while a confirmation dialog is open, and while the app is speaking or within 600 ms after
    (an echo guard, so the app never acts on its own voice).
41. **Recognition lifecycle.** Continuous, final results only, `en-US`. It restarts after the
    browser ends a run, and gives up after three runs that end within a second. "not-allowed",
    "network" and other errors turn voice answering off with a plain message
    ("Microphone access was blocked…", "…needs an internet connection…"). "no-speech" is ignored.
42. **E2E speech fakes.** `installSpeechFakes` replaces `speechSynthesis`,
    `SpeechSynthesisUtterance` and `SpeechRecognition` through `page.addInitScript`. Like
    decision 29, it touches only platform APIs. Headless browsers have no usable voices or
    microphone, so e2e runs are deterministic and silent. Concealment e2e now also compares
    everything spoken across forced targets.
43. **The selected-answer check mark is not announced.** It is a real `<span aria-hidden="true">`
    rather than CSS `::before` content, which Chromium and WebKit include in accessible names.
    A selected button's accessible name is just its label ("Wavy lines"), and `aria-pressed`
    conveys the state (refines decision 26). In answer tiles the mark sits in the top corner so
    selecting never re-wraps a label; the Pass button keeps it inline. The audio and voice
    toggles state "On"/"Off" in their text; their ●/○ dot is likewise `aria-hidden`.

## Phase 4 (2026-12-10)

44. **One envelope, rewritten whole.** Everything lives under one `localStorage` key,
    `mindsightquest:data`, as `{schemaVersion: 1, sessions, settings, unreadable}`. Each change
    writes the whole envelope, so a failed write leaves the previous copy intact. Access goes
    through `StorageBackend` (`getItem`/`setItem`/`removeItem`/`keys`), and `localStorage` is
    touched lazily on every call, so a browser that blocks storage fails at the call, not at
    startup.
45. **Stored session = engine record + `schemaVersion`, `appVersion`, `notes`** (and `legacy`
    for migrated prototype sessions). The pool, labels, colors and baseline are the session's
    own snapshot; loading never consults today's mode definitions. Loading validates strictly
    (baseline = 1 / pool size, trials indexed in order, responses in the pool, no confidence on
    a Pass). A session that fails validation is kept verbatim in `unreadable`, exported with the
    JSON, and never dropped. `appVersion` comes from `package.json` through a Vite `define`
    (`__APP_VERSION__`), because production code may not import outside `src/`.
46. **Settings** persist: protocol, trial count (default 20; 10/20/50 only), the last level per
    mode, audio prompt (default on) and voice answering (default off). Invalid stored fields fall
    back to their defaults one by one instead of discarding the rest.
47. **Checkpoints (decision 10).** Starting a block and every lock write
    `engine.checkpoint()`: locked trials only, never the open trial's target. A component test
    drives sessions through a spy backend that records the full storage contents after every
    write. Runs that differ only in trial k's target must produce byte-identical storage until
    trial k locks, across all modes × both protocols × several k, including a settings write
    and End early while trial k is open. A deliberate leak fails it.
48. **Reload or close mid-block.** v1 has no resume (decision 9). On load, any stored session
    still `in-progress` is finalized as Incomplete with its locked trials. Its end time is the
    last lock (or its start), and Progress shows "N session(s) left in progress was/were kept as
    Incomplete". The `#/session` route after a reload says there is no session in progress.
49. **Version handling.** A missing `schemaVersion` with a `sessions` array is the prototype
    shape (v0). Older versions run through the migrator chain (`0 → 1`). The original text is
    first copied to `mindsightquest:backup:pre-migration:<time>`. If that copy fails, the
    converted data is shown read-only for the visit, nothing is written, and JSON export
    returns the original text. A _newer_ `schemaVersion` opens read-only: it is shown as far as
    it parses, every write is refused, and JSON export returns the stored text unchanged.
    Unparseable data is copied to `mindsightquest:backup:unreadable:<time>` before starting
    fresh. If that copy can't be made, the app stays read-only rather than overwrite it.
50. **Prototype (v0) sessions** (fixtures built from the SPEC; no real prototype data exists):
    - Each session keeps its own option list as its pool, with baseline 1 / its size and
      pool id `legacy-<level>`.
    - Four colors become "Colors — earlier version (4 colors)" with a 25% baseline. They are
      never relabeled Level 1, even though three of the colors match.
    - Zener-as-level becomes the Zener mode only when the options are exactly the five Zener
      symbols (case-insensitive); otherwise, and for Shapes, the session gets
      "<Level> — earlier version".
    - Ids fall back to `prototype-<n>` and `appVersion` is `prototype`.
    - A `null` or `"pass"` guess is a Pass, and its confidence is dropped (decision 31).
    - Sessions that can't be converted go to `unreadable`.
51. **Legacy sessions are read-only** (no notes edits, no "New session", since the pool isn't
    playable) but can be deleted. Progress groups them after current modes and never pools
    them with current levels.
52. **Write failures.** With storage blocked (access throws) or full (`QuotaExceededError` or
    equivalent), the app says so in plain words. The UI never says "saved" unless the write
    succeeded:
    - A finished block is still shown, marked "Not saved on this device" with the reason.
    - Notes edits, delete and clear-all are not applied in memory when the write fails, so
      nothing pretends to be gone or kept.
    - When storage could not be read at all, the app never writes, so it can't overwrite
      history it couldn't see.
53. **Durability.** `navigator.storage.persisted()` is checked on load. `persist()` is
    requested once, after the first finished block is saved, rather than on first visit when
    there is nothing to keep. Progress says "Your browser has agreed to keep this data…" only
    when `persisted()`/`persist()` returned true. Otherwise it explains that browsers may clear
    site data and suggests export.
54. **Delete and clear all.**
    - Deleting one session asks first, from its Results page ("Delete this session?",
      "Delete session" / "Keep it").
    - "Delete all history" names the count in the dialog and on the confirm button
      ("Delete all 2 sessions"). It removes sessions, unreadable entries and backup copies, and
      keeps settings.
    - The page behind a modal is `inert`.
55. **CSV export.** Columns are fixed (`session_id … app_version`): one row per trial, with
    session fields repeated, and one row with blank trial fields for a session with no trials.
    Fields follow RFC 4180: quoted when they contain a comma, quote, CR or LF, with quotes
    doubled. Line endings are CRLF. Values are raw (ids and labels, outcome, confidence, ISO
    times); there are no computed rates or intervals. Files are named
    `mindsightquest-YYYY-MM-DD` in local time.
56. **JSON export** is the stored envelope (pretty-printed) plus any backup copies. It parses
    back to the same envelope.
57. **How files are handed over.** In an installed app (`navigator.standalone` or
    `display-mode: standalone`) where `navigator.canShare({files})` is true, export opens the
    share sheet, because downloads from iOS home-screen apps are unreliable. Everywhere else it
    downloads a Blob through a temporary link. Cancelling the share sheet is not an error. This
    is narrower than "share where available": in a normal browser tab, downloading is the
    expected behavior and avoids a share sheet on desktop.
58. **Privacy copy.** No separate Settings screen. Progress has a "Your data" section saying
    where data is stored (this browser, this device; no server, account or sync), plus the
    durability note, export and delete. The Home footer says results stay on the device, can be
    exported or deleted from Progress, and that only optional voice answering uses the
    browser's speech service.
59. **CI runs in the Playwright container.** The single `check` job runs in
    `mcr.microsoft.com/playwright:v<version>-noble`, with browsers and OS dependencies
    preinstalled, so CI never runs apt (a slow Ubuntu mirror once hit the 20-minute timeout).
    The tag must equal the locked `@playwright/test` version. `tests/arch/ci-playwright-version.test.ts`
    enforces this rather than Dependabot: Dependabot does not bump workflow `container:` images,
    and separate npm and image PRs would each break e2e on their own. When a Dependabot PR bumps
    `@playwright/test`, update the tag in `.github/workflows/ci.yml` on that branch.

## Phase 5 (2026-12-10)

60. **Offline cache.** The service worker (vite-plugin-pwa `generateSW`, Workbox) precaches the
    app shell (`index.html`), the JS bundle (which holds the mode and target definitions), CSS,
    the manifest and every icon. It has a navigation fallback to `index.html`, so Colors,
    Zener and Numbers sessions run offline after one successful load. `clientsClaim` lets
    that first load work offline without a reload. **Versioning:** every precache entry
    carries a content revision (hash), so any build that changes a file produces a
    byte-different `sw.js`. That installs as a new worker, and on activation its entries
    replace the old ones (`cleanupOutdatedCaches` also removes caches from older Workbox
    formats). The cache prefix is `mindsightquest`.
61. **Deferred updates** (`src/pwa/update-controller.ts`, registered with workbox-window in
    `src/pwa/register.ts`).
    - A new worker waits; `skipWaiting` is sent only by `apply()`.
    - `apply()` refuses while a session screen is open: in progress, or finished but its
      results not yet opened.
    - "Update ready. Your history stays on this device." with **Update now** appears only on
      Home, Progress and Results. It is never shown on Setup or the session screen.
    - When the new worker takes control, the page reloads. If a session started in between,
      the reload waits for the next tap.
    - On the next launch, a worker that was already waiting applies at once; no session can
      be open yet (v1 has no resume).
    - Ending a session never reloads by itself.
    - A worker activated from another tab marks this page stale; it reloads only on tap.
    - When the app returns to the foreground it checks for an update, at most every 30
      minutes.
62. **Offline detection** (`src/pwa/connectivity.ts`). `navigator.onLine === false` and the
    `offline` event switch to offline at once. `true` is not trusted alone: a small
    same-origin `HEAD` request for the manifest (unique query, `no-store`, so neither the
    precache nor the HTTP cache answers) confirms it. Probes run at start, on `online`, when
    the page becomes visible and after a failed update check. While a probe fails but the
    browser still claims to be online, it re-probes every 30 s. **Hidden pages make no
    requests:** while `visibilityState` is `hidden`, retries stop, `online` events and failure
    reports don't probe, and a probe in flight is ignored. One probe runs immediately when the
    page becomes visible again. The `offline` event still applies, as it needs no request.
    **Limits:** between checks
    the banner can lag reality by up to 30 s. A captive portal that answers every request
    looks online. The probe is the app's only network request of its own, and it carries
    no data.
63. **Offline wording.** The banner says exactly "No network — using cached content." It is
    in-flow below the header (not an overlay) and sits in a polite live region that is always
    present. While offline, voice answering says "Needs a connection — you can still answer
    with the buttons.", in Setup and next to the session toggle (part of its accessible
    description). The toggle is not disabled: some browsers recognize speech on the device,
    and a `network` error already turns voice off (decision 41). The prompt is always shown
    as text.
64. **Manifest and icons.** Fields:
    - `id`, `start_url` and `scope` are `./`; display is `standalone`.
    - `theme_color` and `background_color` are read from `tokens.css` at build time.
    - Icons: 64, 192 and 512 px (`any`) and 512 px maskable.
    - `index.html` keeps `viewport-fit=cover` and an apple-touch-icon. The body already pads
      by the safe-area insets.
    - The 180 px apple-touch icon is full bleed: an opaque forest-green square with no alpha
      channel and no rounded corners of its own, because iOS applies its own mask. The PWA
      e2e checks that its four corner pixels are opaque forest green.

    The source icon is a calm horizon: an ivory half disc on a horizon line over a forest-green
    field. It has no eyes, brains, crystal balls or mystical imagery. `npm run icons`
    regenerates all sizes from it.

65. **Install help** on Home: iPhone/iPad Safari: Share → Add to Home Screen; Android: browser
    menu → Install (or Add to Home screen). It adds "Menu names vary by browser and version."
    and claims no verified support. Screen readers hear "then" instead of the arrow. It is
    hidden when the app already runs standalone.
66. **Phase 4 polish.** Progress cards say "N matches / M answered (rate)" (plural-aware;
    passes excluded and listed as "· N passed"), matching Results. The header Progress link
    has `aria-current="page"` on Progress, shown by a heavier underline.
67. **Update e2e.** Playwright cannot intercept the browser's fetch of `sw.js`, and changing
    `dist/` would disturb parallel tests. So the update test serves its own copy of the build
    on a separate origin and "deploys" a byte-different `sw.js` there
    (`e2e/support/static-server.ts`). PWA e2e runs in desktop Chromium only.

## Phase 6 (2026-12-10)

68. **How accessibility is checked** (`e2e/a11y.spec.ts`, `e2e/keyboard.spec.ts`,
    `e2e/support/tour.ts`). One tour visits every screen and state: Home, Setup for each mode,
    Practice and Blind sessions before and after lock, block end, Results (complete,
    Incomplete, all passes, opened from Progress with notes saved), Progress (with history and
    empty), the three dialogs, the not-found page, voice answering on and off, the offline
    banner and the update notice. At each stop:
    - **axe** (`@axe-core/playwright`, WCAG 2.0–2.2 A/AA plus best practice) must report no
      serious or critical violations. Moderate and minor findings are attached to the test
      report; after this phase there are none.
    - **320 px wide:** no sideways scrolling, every tap target at least 44 × 44 CSS px (a
      wrapped input is measured by its label), no clipped or overlapping text.
    - **200% text at 375 px:** no sideways scrolling and no clipped or overlapping text, and
      "Lock answer" can be scrolled to and is not covered. 200% text is emulated by doubling
      the root font size, which is what browser text-size settings do to `rem` sizes.
      Whole-page zoom is not emulated.

    axe runs in all four Playwright projects. The layout checks run in the two desktop
    projects at explicit sizes, because the mobile projects would repeat the same engines.
    Offline and update states run in desktop Chromium only, as in decision 67. Forced colors
    can be emulated only in Chromium. Keyboard tests press Option+Tab in WebKit, because
    Safari's default Tab skips links.

69. **Contrast.** `tests/unit/ui/contrast.test.ts` reads `tokens.css` and checks WCAG AA for
    every token in its role: text 4.5:1 on every background token, button text on its fill,
    and boundaries (focus ring, control borders, selected borders) 3:1 on every background.
    Every color token must have a role, so a new token can't skip the check. Two fixes:
    - `--color-forest-muted` (muted text) is darker, #4d6b58 → #46634f. On chartreuse it
      measured 4.39:1 and now measures 4.95:1.
    - Control boundaries (answer tiles, choices, chips, confidence buttons, the notes field)
      used `--color-line`, 1.3–1.5:1. They now use a new `--color-control-line` #6f8174,
      at least 3.08:1. `--color-line` stays for decorative dividers only.

    The swatch colors (decision 30) are not checked, because every swatch has its name
    next to it.

70. **Reflow at large text sizes.**
    - Page gutters are 16 px, not `rem`, so 200% text keeps a usable line length.
    - Answer grids use `auto-fill` with `rem` minimums, so the column count follows the
      text size. Eight colors: 4 columns at 375 px, 3 at 320 px, 2 at 200% text. Digits:
      5 / 4 / 2.
    - The header and the session bar wrap. Long words break (`overflow-wrap`), and the Home
      title breaks between "MindSight" and "Quest" (`<wbr>`).
    - Decision 38 still holds at normal text size: "Lock answer" is on screen without
      scrolling at 375 × 812 for Colors Level 3 and Numbers. At 320 px or with large text,
      Lock is reached by scrolling.
    - A results table too wide for the screen scrolls sideways in its own box
      (`ScrollRegion`), not the page. Only while it overflows is that box a focusable group
      named after the table, so keyboard users can scroll it; at normal sizes it adds no
      Tab stop.
71. **Decision 27 reviewed: focus still moves; the focused heading now carries the whole
    result.** Moving focus gives one announcement per step, and adding a live region as well
    would make screen readers say it twice. But the focused heading used to hold only part of
    the result ("Target: Red"), and the outcome came only if the user read on. After lock,
    the heading's accessible name now includes visually hidden text that repeats only what is
    shown below it:
    - Practice: "Target: Red. Your answer: Blue. No match."
    - Blind: "Answer locked. Your answer: Star." and "Block complete. Your answer: Pass."

    Nothing target-related is added before lock in Practice or before the block ends in
    Blind; the pre-lock concealment suites are unchanged and pass. Other state changes:
    - Selecting is announced by `aria-pressed` on the focused toggle. Lock is described by
      the hint below it ("Choose an answer or Pass…" / "Selected: Blue…").
    - Live regions are now always rendered before their text changes. The voice status
      used to be removed exactly when an error turned voice off, so the error was never read.
    - Notes saved / not saved, export and delete messages use `StatusMessage`, which shows
      its text one render after the region exists. This covers a delete that opens Progress
      with "Session deleted.".
    - The offline banner's region is no longer `display: none` while empty.
    - A finished block that wasn't saved is a `role="alert"`. "Saved on this device." is
      plain text right after the Results heading.

72. **Focus on navigation; skip link; dialogs.**
    - In-app navigation (links, Back/forward, hash changes) focuses the new page's `h1`
      (`tabindex="-1"`, no focus ring). This does not happen on first load.
    - The skip link used to follow `#main`, which the hash router read as a route to Home.
      In the middle of a session that opened the End-session dialog. It now focuses `<main>`
      without changing the URL.
    - Opening a dialog makes the page `inert`, which took focus from the opening button
      before the dialog could record it, so Escape returned focus to `<body>`. The app now
      records the opener when the dialog is requested, and focus returns there.
73. **Page titles.** A route that can't be shown (unknown mode or session, or `#/session`
    with no session) is titled "Nothing here — MindSightQuest". The session title stays
    "Session — MindSightQuest" and never includes a trial number or a target.
74. **Tables.** Both results tables are named by their section headings. Screen readers hear
    "Trial", "Confidence" and "None" where the screen shows "#", "Conf." and "–".
75. **Motion and forced colors.**
    - With `prefers-reduced-motion`, transitions and animations are `none`; previously they
      were set to 0.01 ms.
    - In forced colors, the system palette removes the fills that showed state, so state is
      restated with system colors:
      - selected answers, pressed toggles and ratings, and checked choices use `Highlight`;
      - disabled controls use `GrayText` with a dashed border;
      - the focus ring is `Highlight`.
    - Color swatches and the results scale keep their own colors
      (`forced-color-adjust: none`).
    - The check mark and the On/Off text were already there and still work.
76. **Tap targets.** The header brand link and the skip link are now at least 48 px tall.
    The app has no inline text links.
77. **Test support.**
    - New dev dependency `@axe-core/playwright` 4.14.1, pinned. It uses axe-core 4.14.1,
      the same version eslint-plugin-jsx-a11y resolves.
    - The e2e `startSession` helper now waits until the trial heading has focus, so a test
      that moves focus itself can't race the app.
    - Forced colors are checked through computed styles: selected, pressed, disabled and
      focused controls must differ from their plain state. Headless Chromium's emulation
      switches the media query and the computed colors, but its screenshots repaint only
      part of the page (the page background stays ivory). The forced-colors screenshot is
      therefore an approximation, not a picture of Windows High Contrast.
    - Verification was automated only. No session was run with a real screen reader
      (VoiceOver, TalkBack, NVDA, JAWS), with Windows High Contrast, or with real browser
      text-size settings on a device.

## Cloudflare deployment (2026-12-10)

78. **Hosting: Cloudflare Workers static assets.** Workers Builds deploys `main` with build
    command `npm run build` and deploy command `npx wrangler deploy`. `wrangler.jsonc` serves
    `./dist` and has no Worker script. `wrangler` is a pinned dev dependency (4.173.1), so
    `npx` runs the locked version. This change adds configuration only. Nothing was
    deployed from this repository (SPEC: "Do not publish or deploy the site").
79. **No SPA fallback.** Routes are hash-based, so every navigation requests `/`. Unknown paths
    return 404 (`not_found_handling` stays at its default, `none`). Cloudflare's default
    `html_handling` redirects `/index.html` to `/` (307). The service worker's precache
    fetch of `index.html` follows that redirect and stores the page. A check against
    `wrangler dev` confirmed it: the worker installed, and an offline reload served the app.
80. **Headers in `public/_headers`.**
    - `/`, `/index.html`, `/sw.js` and `/manifest.webmanifest` are `no-cache`.
    - `/assets/*` is cached for a year as `immutable`.
    - Other files keep Cloudflare's default, `public, max-age=0, must-revalidate`.
    - There is no `/registerSW.js` rule: `injectRegister: false` means the file is never
      built (an e2e test asserts this).
    - The Permissions-Policy allows the microphone for this origin only, for voice answering.
81. **CSP: only the site's own origin.**
    - The policy is `default-src 'self'` plus `object-src 'none'`, `base-uri 'self'`,
      `form-action 'self'` and `frame-ancestors 'none'`. It has no `'unsafe-inline'` and no
      `'unsafe-eval'`, because the build needs neither.
    - `index.html` has no inline script or style.
    - Preact writes inline styles through the CSSOM (`element.style`), which CSP does not
      restrict.
    - The bundle has no `eval` or `new Function`.
    - Its only fetches are same-origin: the modulepreload polyfill and the connectivity HEAD
      request.
    - Speech recognition's audio path belongs to the browser and is outside page CSP.
    - `e2e/deploy.spec.ts` runs every tour segment in Chromium and WebKit under the built
      headers and fails on any violation.
    - If a Cloudflare zone feature that injects scripts is enabled later (Web Analytics,
      Rocket Loader, email obfuscation), the CSP will block it. That is intended: the app has
      no analytics.
