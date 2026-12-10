# MindSightQuest

A small, offline-capable web app for solo perception practice. A target is drawn at random
and kept hidden. You record your impression, lock it, and compare your matches with chance.
There are three modes:

- **Colors:** three levels of 3, 6 and 8 colors.
- **Zener:** five symbols.
- **Numbers:** digits 0–9.

You can choose a Practice protocol, which reveals the target after each answer, or Blind
evaluation, which reveals everything when the block ends.

It is a practice and self-experimentation tool. It is not a scientific, clinical or diagnostic
instrument, and its results are not evidence of any ability.

## Privacy

- No account, server, analytics, ads or external fonts.
- Sessions, notes and settings are stored only in this browser on this device. You can export
  them (CSV or JSON) or delete them from **Progress**.
- Browsers can clear site data, so export anything you want to keep.
- Voice answering is optional and off by default. Where a browser offers it, its speech
  recognition may send audio to a remote service. The app never sends anything itself.

## Run it locally

You need Node 24 (see `.nvmrc`).

```sh
npm ci
npm run dev        # development server
npm run build      # production build in dist/
npm run preview    # serve dist/ at http://localhost:4173
npm run check      # lint, typecheck, unit/component tests, build, end-to-end tests
```

The end-to-end tests use Playwright. Install its browsers once with
`npx playwright install`.

## Deploy

The production build is static files. You need no server code, and no rewrites because routes
are hash-based.

1. Run `npm run build`.
2. Upload the contents of `dist/` to any static host, at any path. Asset URLs are relative.
3. Serve the site over **HTTPS**. Service workers and installation require it; only
   `localhost` is exempt.
4. Use these cache headers, so updates are found:
   - `sw.js` and `index.html`: `Cache-Control: no-cache`
   - `assets/*`: can be cached long-term, because the file names contain content hashes
5. Serve `manifest.webmanifest` as `application/manifest+json`.

After the first visit, the app works offline. A new deployment is picked up in the background
and applied only when no session is open.

## More

- [`docs/SPEC.md`](docs/SPEC.md): the product specification (authoritative)
- [`docs/DECISIONS.md`](docs/DECISIONS.md): interpretations and design decisions
- [`docs/RELEASE.md`](docs/RELEASE.md): release report and known platform limits

Device and browser compatibility has not been verified on real phones; see the release
report.
