# MindSightQuest — release report (initial release, v0.1.0)

This report closes the initial release described in [`SPEC.md`](SPEC.md). It lists what was
built, how to run and check it, the platform limits we know about, and the decisions made
along the way ([`DECISIONS.md`](DECISIONS.md) has the full text). Nothing has been deployed.

MindSightQuest is a practice and self-experimentation tool. It makes no claim of scientific
validity, and its results are not evidence of any ability. Compatibility with particular phones
or browsers has not been verified on real devices (see [Known limits](#known-platform-limits)).

## What was built

- **Three modes from Home:** Colors (Level 1: Red, Yellow, Blue; Level 2: six colors; Level 3:
  eight colors), Zener (circle, cross, wavy lines, square, star) and Numbers (0–9). Each color
  answer shows its name as well as its swatch.
- **Setup:** mode, color level, feedback protocol (Practice or Blind evaluation), 10/20/50
  trials (20 by default), audio prompt, and optional voice answering. Setup shows the target
  pool and its chance baseline (1 / pool size). The last choices are remembered on the device.
- **Randomness:** one target per trial, drawn with `crypto.getRandomValues` and rejection
  sampling (no modulo bias), independently and with replacement. Draws are never balanced or
  adapted to the score. Without a secure source, sessions refuse to start.
- **Session:** a fixed neutral prompt (shown, and spoken when audio is on, with Replay). Answer
  buttons, Pass, optional confidence 1–5, then an explicit **Lock answer**. Practice reveals the
  target and outcome after each lock. Blind evaluation reveals nothing until the block ends.
  Ending early asks for confirmation and keeps an **Incomplete** record of locked trials only.
- **Concealment:** before lock, the target is not in the DOM, the accessibility tree, ARIA,
  live regions, the title, the URL, storage, the console or anything spoken. Tests compare all
  of these across forced targets for every mode and protocol (see the scope limit below).
- **Results:** planned, answered, matches, non-matches and passes. Hit rate uses answered
  trials only ("unavailable" when everything was passed). Also shown: chance baseline, a 95%
  Wilson interval, a note that short blocks vary by chance, a confidence-vs-matches table when
  there is enough data, and a trial-by-trial review.
- **Progress:** sessions grouped by target pool (rates are never compared across pools),
  notes, CSV and JSON export, single delete and delete all (with confirmation). A clear
  message appears when storage is unavailable or full, and "saved" is never claimed unless it
  was.
- **Persistence:** versioned `localStorage` data with snapshot pools, so later palette changes
  don't rewrite old results. A migration path converts prototype data (four colors,
  Shapes/Zener as levels), and backups are made before migrating. Nothing is ever dropped.
- **PWA:** manifest, icons and service worker. The app works offline after the first load,
  shows the banner "No network — using cached content." when offline, and applies updates only
  when no session is open. Install help is shown for iOS and Android.
- **Accessibility (Phase 6):** axe reports no violations on any screen or state. The layout
  holds at 320 px and at 200% text size, tap targets are at least 44 px, sessions work by
  keyboard only, focus is managed, and every state change reaches screen readers. Reduced
  motion and forced colors (high contrast) are supported, and WCAG AA contrast is tested on
  every color token.
- **Privacy:** no backend, accounts, analytics, ads, external fonts or location. The only
  network request of the app's own is a tiny same-origin connectivity check. Voice answering is
  off by default, and it discloses that the browser's speech recognition may use a remote
  service.

## Commands

Requires Node 24 (`.nvmrc`) and the npm that comes with it.

| Command               | What it does                                                         |
| --------------------- | -------------------------------------------------------------------- |
| `npm ci`              | Install the pinned dependencies                                      |
| `npm run dev`         | Development server                                                   |
| `npm run build`       | Production build to `dist/` (service worker and manifest included)   |
| `npm run preview`     | Serve `dist/` at http://localhost:4173                               |
| `npm run lint`        | ESLint (zero warnings) and Prettier check                            |
| `npm run typecheck`   | TypeScript, no emit                                                  |
| `npm test`            | Unit and component tests (Vitest)                                    |
| `npm run test:e2e`    | End-to-end tests (Playwright; run `npm run build` first)             |
| `npm run check`       | lint → typecheck → test → build → test:e2e                           |
| `npm run screenshots` | Build first; saves review screenshots to `test-results/screenshots/` |
| `npm run icons`       | Regenerate the PWA icons from `public/icon-source.svg`               |

The end-to-end tests run in Playwright's Chromium and WebKit, each as a desktop browser and
with phone emulation (Pixel 7, iPhone 14). See the [README](../README.md) for deployment.

## Known platform limits

- **Storage can be cleared by the browser.** History lives in `localStorage` on one device.
  Browsers may clear site data under storage pressure or after a period without use. WebKit
  (Safari, and every browser on iOS) can delete a site's script-written storage when it hasn't
  been used for a while, unless the app was added to the Home Screen. The app asks for
  persistent storage once, after the first saved block, and says "kept" only if the browser
  agreed. Export is the only reliable backup.
- **Speech recognition availability.** Voice answering appears only where the browser exposes
  `SpeechRecognition` or `webkitSpeechRecognition`, and many browsers don't. Where it exists,
  the browser may send audio to a remote service, it usually needs a connection, and it won't
  run offline or with the screen locked. The answer buttons always remain. Spoken prompts
  depend on the device having a speech voice; without one, the prompt is text only.
- **`navigator.onLine` is unreliable.** A `false` value is trusted at once. A `true` value is
  confirmed with a small same-origin request. The offline banner can lag reality by up to about
  30 seconds, and a captive portal that answers every request looks online.
- **No real-device or real-browser verification.** All automated runs use Playwright's
  Chromium and WebKit builds, desktop and with phone emulation. They are not Safari on iOS,
  Chrome on Android or any real phone. Installing to the Home Screen, iOS storage behavior,
  speech voices, microphone prompts, safe areas and real touch input have not been tested on a
  device. Nothing here should be read as a compatibility claim.
- **Assistive technology tested by automation only.** axe, keyboard-only runs,
  accessibility-tree snapshots, forced-colors emulation (Chromium only) and 200% text
  (emulated via the root font size) are automated. Chromium's forced-colors emulation also renders only part of the system palette. No real screen reader (VoiceOver, TalkBack,
  NVDA, JAWS), Windows High Contrast setting or browser text-size setting was used.
- **Concealment scope.** The target never reaches the page, the accessibility tree, storage,
  the URL, the title, the console or speech before it is revealed. It does exist in the app's
  JavaScript memory from the start of each trial. Anyone using the browser's developer tools,
  a debugger or an extension that reads page memory can find it. The app cannot prevent that
  and does not try. Likewise, it cannot verify that a user is blindfolded or that the phone is
  face down. Those are optional practice setups, not verified conditions.
- **No resume.** Reloading, closing or pausing a session ends it as Incomplete with its locked
  trials (decisions 9 and 48).

## Decisions

Full text in [`DECISIONS.md`](DECISIONS.md). Accepted entries are never rewritten; later
entries refine or supersede them.

**[Phase 0](DECISIONS.md#accepted-in-phase-0-2026-12-09)**

1. Preact rather than vanilla TypeScript
2. `localStorage` behind a storage interface
3. System font stacks only
4. In Practice, a Pass still reveals the target
5. Blind blocks that end early reveal their locked trials
6. Fail closed without a secure random source
7. When the confidence-vs-accuracy summary is shown
8. Voice answering selects, echoes "Selected: …", and never selects and locks in one utterance
9. No resume in v1
10. The unlocked trial's target is never written to storage
11. Wilson interval; injectable random source
12. Prototype data: fixtures built from the SPEC

**[Phase 1](DECISIONS.md#phase-1-2026-12-09)**

13. Toolchain versions held for lint-plugin support
14. PWA plugin configured, registration deferred to Phase 5

**[Phase 2](DECISIONS.md#phase-2-2026-12-09)**

15. Locking the last trial ends the block
16. The engine throws on invalid actions
17. Session ids are supplied by the caller
18. Limits on pool and block size
19. Pass is a choice, not a sentinel id
20. Exact Wilson endpoints
21. Statistical test thresholds

**[Phase 3a](DECISIONS.md#phase-3a-2026-12-10)**

22. Hash routing with a guarded Back button
23. In-memory history until Phase 4 (superseded by 44–58)
24. Setup also offers mode selection
25. Blind block end screen
26. Answer controls are toggle buttons
27. Focus moves instead of a live region (reviewed in 71)
28. Session ids
29. E2E target forcing via the platform API
30. Color values
31. A Pass carries no confidence
32. Numbers card preview

**[Phase 3b](DECISIONS.md#phase-3b-2026-12-10)**

33. Audio on and voice off by default
34. One fixed prompt
35. What is spoken after lock
36. The audio toggle covers all speech; Replay
37. Microphone timing
38. Voice disclosure and placement; Lock visible at 375 × 812
39. Recognition grammar
40. When voice input is ignored
41. Recognition lifecycle and errors
42. E2E speech fakes
43. The check mark is not announced

**[Phase 4](DECISIONS.md#phase-4-2026-12-10)**

44. One stored envelope, rewritten whole
45. Stored session shape and strict validation
46. Persisted settings
47. Checkpoints hold locked trials only
48. Reload or close mid-block → Incomplete
49. Version handling, backups and read-only modes
50. Prototype (v0) session conversion
51. Legacy sessions are read-only
52. Write failures are reported, never hidden
53. Durability request
54. Delete and clear all
55. CSV export format
56. JSON export
57. Share sheet in installed apps, download elsewhere
58. Privacy copy
59. CI in the Playwright container

**[Phase 5](DECISIONS.md#phase-5-2026-12-10)**

60. Offline cache and versioning
61. Deferred updates
62. Offline detection
63. Offline wording
64. Manifest and icons
65. Install help
66. Phase 4 polish
67. Update e2e

**[Phase 6](DECISIONS.md#phase-6-2026-12-10)**

68. How accessibility is checked
69. Contrast: darker muted text, new control-boundary token
70. Reflow at large text sizes
71. Decision 27 reviewed: the focused heading carries the whole result
72. Focus on navigation, the skip link and dialog focus return
73. Page titles
74. Tables
75. Reduced motion and forced colors
76. Tap targets
77. Test support (`@axe-core/playwright`; automated verification only)
