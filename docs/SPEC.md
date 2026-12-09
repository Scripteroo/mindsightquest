# MindSightQuest — Claude Code master prompt

Copy the prompt below into Claude Code from the root of the MindSightQuest repository. The current decisions in this prompt replace older drafts that placed Shapes and Zener together under Mindsight or started Colors with four choices.

---

## Prompt

You are the lead product engineer implementing **MindSightQuest**, a mobile-first progressive web app for solo perception practice and self-experimentation. Work in the current repository. Start by inspecting its files, framework, scripts, tests, current git status, and existing design. Preserve useful existing work and adapt it. Do not replace the project wholesale or discard uncommitted user changes. If the repository is empty, choose a small, well-supported web stack that fits a static, offline-capable PWA. Do not add a backend, account system, paid API, or external service unless the owner explicitly requests one.

Implement the initial release, not just a plan. Keep the code modular. Run the available checks and tests. Do not publish or deploy the site. At the end, report what changed, commands run, any known platform limits, and any decisions you had to make.

### Product and initial modes

The app is called **MindSightQuest**. The initial release has three playable launch modes:

1. **Mindsight / Colors** — the first color level contains exactly three targets: **Red, Yellow, Blue**. This is the simplest level. Later color levels add more possible target colors.
2. **Zener** — a separate mode using the five traditional symbols: circle, cross, wavy lines, square, and star.
3. **Numbers** — a separate mode using the digits **0 through 9** as ten possible targets.

Make these three modes easy to launch from the home screen. Do not include Shapes as a playable mode in this release. Do not put Zener inside the color-level progression. The latest mode structure supersedes any older prototype or brief that shows four basic colors or treats Colors, Shapes, and Zener as levels of one mode.

For color progression, implement these default palettes:

- **Level 1 — Primary colors:** Red, Yellow, Blue.
- **Level 2 — Six colors:** Red, Orange, Yellow, Green, Blue, Purple.
- **Level 3 — Eight colors:** the six-color set plus Cyan and Magenta.

Keep the target pool visible in setup. Every color in the selected pool must have equal selection probability. Store separate results for each color level. Let users choose any level; do not make a high score a gate for advanced levels. Use clear labels as well as swatches so answers never depend on color vision alone. Reveal the target swatch and its name only after the response is locked.

The Zener mode has five equally likely symbols, so its forced-choice baseline is 20%. Numbers has ten equally likely digits, so its baseline is 10%. Color baselines depend on the chosen pool: one divided by the number of colors. Display the correct baseline for every session and results view.

### Shared session flow

Each session starts with a setup screen. Let the user choose the mode, color level when applicable, feedback protocol, trial count, audio prompt, and optional voice answering. Use 20 trials as the default and offer a short selection such as 10, 20, or 50. Keep these defaults in settings and make them easy to change.

For every scored trial, choose one target uniformly from that mode’s active pool before the response. Use a cryptographically secure browser random source when available, such as `crypto.getRandomValues`, and avoid modulo bias. Sample independently with replacement; do not force equal target counts or suppress repeated targets, because that makes sequences more predictable. Never adapt target difficulty or weighting based on a user’s recent score.

The screen and audio prompt must not reveal which target was selected before the user locks an answer. Do not put the target, its label, or the correctness result into visible text, assistive labels, accessibility announcements, prompts, or other rendered UI before the reveal. Keep these cues hidden in the interface, including on face-down or blindfold-oriented sessions. The app cannot verify that a user is blindfolded or that a phone is face down, so describe this as an optional practice setup rather than verified sensory isolation.

Always require an explicit **Lock answer** step before revealing a target. Include a **Pass** option. A locked answer cannot be changed. Collect an optional confidence rating from 1 to 5 before lock and save it with that trial. Keep confidence optional and do not use it to change scoring.

Provide two feedback protocols:

- **Practice:** reveal target and whether the answer matched only after the answer is locked. Then allow the user to continue.
- **Blind evaluation:** keep every target and correctness result hidden until all planned trials are complete. After the last trial, reveal the block results and trial-by-trial review.

If a session is paused or ended early, save only locked responses and label the block **Incomplete**. Do not quietly score unanswered trials. Confirm before discarding or leaving an active session.

### Audio and accessible answering

Read a neutral prompt such as “What is your impression of the hidden target?” Include a replay control and an audio toggle. The answer screen must work without audio.

Offer voice answering only where the browser supports it. Ask for microphone access only when the user chooses voice answering. Disclose that browser speech recognition may rely on a remote provider or internet access. Never promise that voice recognition works offline or while the screen is locked. Voice answering must be optional, and visible, keyboard-accessible answer controls must always remain available. Use words and labels, not color alone, for all answer buttons. Support screen readers, visible keyboard focus, reduced motion, large tap targets, and mobile safe areas.

### Results and progress

Use neutral terms such as **matches**, **hit rate**, and **chance baseline**. Do not label a result “psychic,” “proof,” or “ESP ability.” Present raw outcomes clearly:

- Planned trials, answered trials, matches, non-matches, and passes.
- Observed match rate, calculated from answered trials only. Show passes separately, not as incorrect answers.
- The chance baseline for the chosen target pool.
- A suitable uncertainty interval and plain-language note that short blocks vary by chance.
- Optional confidence-versus-accuracy summary when there is enough data.

If the user passes every trial, show the match rate as unavailable rather than zero. Do not compare raw percentages across modes or color levels with different numbers of possible targets. Keep trial-by-trial review unavailable until the answer is locked; for blind evaluation, wait until the block ends.

Create a local **Progress** area that lists sessions by mode and date. Let users review results, save optional session notes, export raw sessions as CSV or JSON, delete a single session, and clear all history with confirmation. Store data locally on the device by default. Do not add login or cloud sync. Handle unavailable or full local storage with a clear message and do not claim that unsaved history was preserved.

### PWA, offline behavior, and privacy

Make the app installable from an HTTPS website on Android and iOS using a valid web app manifest, suitable icons, mobile layouts, and a service worker. Cache the app shell, target definitions, and required local assets. Core Color, Zener, and Number sessions must work offline after the first successful cache. Keep prompts usable offline as text even if the device has no speech voice available.

When offline, display a clear, non-intrusive banner: **“No network — using cached content.”** If voice recognition or another optional feature needs a connection, say so next to that control and leave manual answering available. Version the service-worker cache when application files change. Do not interrupt a session with an update; activate updates safely when the user is not mid-trial or after the session ends.

Use no analytics, advertising, location access, or microphone capture unless a user enables a related feature. Provide concise privacy copy, data export, and deletion controls. Do not send responses or voice recordings to a server in this release.

### Visual direction

Use a calm, clear, mobile-first visual style. Favor warm ivory backgrounds, deep forest-green text and controls, soft chartreuse highlights, and restrained terracotta accents. Use an editorial serif for headings and a highly readable sans serif for interface text if those assets already exist in the repository. Prefer clear spacing, large touch targets, and low visual noise over mystical clichés. Avoid glowing brains, crystal balls, neon purple space backgrounds, and imagery that implies the app proves paranormal ability.

The home screen should make the three playable modes the primary actions. It can also show a brief privacy statement and a small “Progress” entry. If future modes appear as teasers, label them **Planned** and do not make them interactive or imply they are implemented.

### Architecture and code quality

Keep the mode definitions data-driven so the same session engine can support Colors, Zener, and Numbers without mixing their target pools or baselines. Separate target generation, session state, scoring, persistence, audio, and presentation. Keep target state out of the rendered DOM until reveal. Store an explicit session snapshot so later changes to a color palette do not rewrite old results. Version stored data and provide a safe migration path if a prior prototype used four colors or treated Shapes/Zener as levels.

Do not hard-code the eventual domain. Do not call this app a clinical, diagnostic, or scientifically validated training tool. Do not present the Sidereal Clock as an evidence-based optimal meditation schedule.

### Future roadmap — do not implement now

Keep the code easy to extend, but do not build these in the initial release:

- A separate **Shapes** mode.
- A four-state feedback mode with **Target** as a provisional working name. Do not call it “Puthoff Machine” or “Targ-Hurt,” and do not use the historical researchers’ names as an endorsement or marketing claim. Check any proposed public name before release.
- Remote Viewing with randomized eligible public map locations. In a later version, the user must lock a written description or sketch before seeing any map or Street View. Prefer a vetted target pool with usable imagery and shuffled decoys for blind ranking; do not reveal a target during the response phase.
- A Sidereal Clock. If added later, show the astronomical time as a clock and optional session annotation. Do not call any time window “optimal” for meditation or ESP training.

### Acceptance criteria

The release is complete only when all of these behaviors work:

- The app launches into a home screen with separate Color, Zener, and Numbers actions.
- Beginner Colors uses only Red, Yellow, and Blue. Intermediate and Advanced levels use their specified six- and eight-color pools.
- Zener has exactly five symbols and Numbers has digits 0–9. Each mode shows the correct chance baseline.
- Targets are independently and uniformly randomized within the active pool. No target is exposed before answer lock in visual or assistive UI.
- Practice reveals each locked target immediately. Blind evaluation withholds all targets until the planned block ends.
- Passes, incomplete sessions, confidence ratings, history review, export, and deletion behave as specified.
- Core sessions function offline after caching. The offline banner appears when disconnected, and manual answers remain available when speech recognition is unavailable.
- Layout and controls remain usable on narrow phone screens and with keyboard or screen-reader navigation.
- Automated checks cover random target selection, pre-lock concealment, answer locking, per-mode scoring baselines, pass handling, evaluation reveal timing, local persistence, and export.
- Run the repository’s available lint, typecheck, test, and production-build commands. Fix failures you introduce. Do not claim Android/iOS browser compatibility without testing on those devices.
