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

The app is hosted on **Cloudflare Workers** as static assets, with no Worker script.
[Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/) deploys every push to
`main`:

| Setting        | Value                                                                |
| -------------- | -------------------------------------------------------------------- |
| Build command  | `npm run build`                                                      |
| Deploy command | `npx wrangler deploy` (runs the `wrangler` pinned in `package.json`) |
| Node version   | 24, from `.nvmrc`                                                    |

`wrangler.jsonc` names the Worker `mindsightquest` and serves `./dist`. Routes are hash-based
(`#/…`), so every page loads from `/`. The app needs no SPA fallback, and unknown paths
return 404. To check the configuration without logging in, run `npm run build`, then
`npx wrangler deploy --dry-run`.

`public/_headers` is copied into `dist/`. Cloudflare applies it to responses and does not serve
the file itself:

- `/`, `/index.html`, `/sw.js` and `/manifest.webmanifest` get `Cache-Control: no-cache`, so a
  new deployment is found.
- `/assets/*` gets `Cache-Control: public, max-age=31536000, immutable`. Those file names
  contain content hashes.
- Every response gets `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, a
  `Permissions-Policy` that allows only the microphone (for voice answering), and a Content
  Security Policy that allows only the site's own origin (`'self'`). The build has no inline
  scripts or styles.

`e2e/deploy.spec.ts` checks these rules against the build and runs the whole app under them.

The build also works on any other static host, at any path, because asset URLs are relative.
Serve it over **HTTPS**, because service workers and installation require it (only `localhost`
is exempt). Use the same cache headers, and serve `manifest.webmanifest` as
`application/manifest+json`.

After the first visit, the app works offline. A new deployment is picked up in the background
and applied only when no session is open.

## More

- [`docs/SPEC.md`](docs/SPEC.md): the product specification (authoritative)
- [`docs/DECISIONS.md`](docs/DECISIONS.md): interpretations and design decisions
- [`docs/RELEASE.md`](docs/RELEASE.md): release report and known platform limits

Device and browser compatibility has not been verified on real phones; see the release
report.
