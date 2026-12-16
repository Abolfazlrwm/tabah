# TABAH! — Development Guide

Everything you need to build, test, debug and release the extension locally. For architecture see [ARCHITECTURE.md](ARCHITECTURE.md).

---

## Prerequisites

- **Node.js 20.19+** (the Vite 8 toolchain's floor; CI and releases run on Node 24)
- npm (the project uses `package-lock.json`; there is no yarn/pnpm/bun lockfile)
- Chrome / Edge / Brave for manual testing (Manifest V3, Chrome 110+)

## Getting started

```bash
git clone https://github.com/Abolfazlrwm/tabah.git
cd tabah
npm ci            # exact, lockfile-driven install
npm run build     # → dist/ (production build)
```

Then load it:

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. **Load unpacked** → select `dist/`
4. The dashboard opens on first install; afterwards use the popup → *Open full dashboard*

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Rebuild `dist/` on every source change (reload the extension after each rebuild) |
| `npm run build` | `tsc -b` + production build (extension pages + single-file service worker) |
| `npm run typecheck` | Strict TypeScript, no emit (`tsc -b --force`) |
| `npm run lint` | ESLint (flat config) |
| `npm run format` | Prettier over `src/**` and top-level JSON/MD |
| `npm run format:check` | Prettier check only |
| `npm test` | Run the complete Vitest suite once |
| `npm run test:watch` | Vitest watch mode |
| `npm run test:coverage` | Coverage run (v8 provider, scoped to `src/`) |
| `npm run smoke` / `a11y` / `e2e` | Real-browser checks on the built `dist/` (run `npm run build` first). `PW_CHANNEL=msedge` uses an installed Chromium-based browser where Playwright's download is unavailable |
| `npm run screenshots` | Regenerate every product image from the built `dist/` in English and Persian: README screenshots, landing assets, Web Store frames and the social preview |
| `npm run verify` | Validate `dist/`: manifest ↔ assets ↔ self-contained service worker, localized manifest messages |
| `npm run budget` | Test the budget checker and measure every production JS file, including on-demand chunks |
| `npm run zip` | Package `dist/` into `release/tabah-v<version>.zip` |

## Text and translations

Every user-facing string lives in `src/i18n/en.ts` (the source of truth for keys) and `src/i18n/fa.ts`, which is typed against it — a key missing from either file fails `tsc`.

- Add the key to both files; use `{name}` placeholders and pass values to `t()`. Numbers passed as numbers are formatted for the language (Persian digits).
- Counts take `_one` / `_other` keys and `tp(key, count)` — never write "day(s)".
- A sentence that embeds markup uses `tx(key, { name: <b>…</b> })`, so each language can order words freely.
- Persian copy is written, not machine-translated: UI text in standard written Persian, roasts and the mascot in conversational Persian. Wrap the brand as `\u2066TABAH!\u2069` inside Persian strings (bidi isolation).
- Roast wording is in `src/core/roast/pools.en.ts` and `pools.fa.ts`. Templates may only interpolate params — never a literal number — and `tests/roast-templates.test.ts` renders all of them in both languages.
- `tests/i18n.test.tsx` checks completeness, placeholders, plural pairs and Persian digits; `npm run smoke` switches the real UI to Persian and fails on any raw key, `undefined` or `NaN` on screen.

## Preview without a browser session

The dashboard and popup run outside the extension context in a clearly-labelled **preview mode** with deterministic sample data:

```bash
npm run build
cd dist && python3 -m http.server 4173
# open http://localhost:4173/src/dashboard/index.html
```

This is how the live demo (GitHub Pages) works, and what `npm run screenshots` captures. The extension itself never generates fake usage data — the fixture lives only in the preview path.

## Testing

- Suite: vitest + jsdom + Testing Library; run `npm test` for current counts (see the testing map in [ARCHITECTURE.md](ARCHITECTURE.md#testing-map)).
- The tracking engine and all of `src/core` are deliberately free of `chrome.*` calls — test them as pure modules (see `tests/tracker.test.ts` for the pattern: inject `now`, drive transitions, assert on the store).
- UI tests render real components against the demo fixture.
- Coverage report is scoped to `src/` (the vendored/public asset globs are excluded in `vitest` config).

When you fix a bug: add a failing test first, then fix. When you add a feature: cover the pure logic in `core/` and the UI interaction separately.

## Conventions

- **TypeScript strict** — no `any` leaks; types for the persisted schema live in `src/core/types.ts`.
- **ESLint flat config** (`eslint.config.js`) + **Prettier** (`.prettierrc.json`).
- **Commits** follow the Conventional Commits style used throughout the history (`feat:`, `fix:`, `docs:`, `chore:`, `test:`, `ci:`).
- One logical change per commit; the repo history is release-notes material.
- **Privacy rule**: no full URLs, no page content, no network calls — anywhere. The hostname extraction/exclusion module (`src/core/urls.ts`) is the single choke point.

## Debugging the service worker

- Inspect: `chrome://extensions` → TABAH! → *service worker* link (opens a DevTools console for the SW).
- MV3 suspends the worker aggressively — logs vanish on suspension. Use the heartbeat alarm logs (every 30 s) or `flush` via the popup.
- Storage: DevTools console on any extension page → `chrome.storage.local.get(null, console.table)`.
- Simulating suspension: close DevTools, wait ~30 s (worker idles out), then interact — recovery from persisted state is the code path to watch (`handleBrowserStartup`, `setActive`).

## Releasing

The release pipeline is automated; you only touch the repo:

1. Update `CHANGELOG.md` (Keep-a-Changelog format; release notes are extracted from it).
2. Bump the version in **both** `package.json` and `public/manifest.json`.
3. Commit (`chore(release): prepare vX.Y.Z`).
4. Push an **annotated tag**: `git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z`.
5. `release.yml` runs the full quality gate (typecheck · lint · tests · build · verify), builds the ZIP and publishes the GitHub Release with the CHANGELOG section for that version. Do not edit releases by hand.

## CI

On every PR and push to `main`, `ci.yml` runs: typecheck (strict) → lint → format check → `test:coverage` (per-file floors) → build → verify → dependency audit → bundle budget, then smoke → a11y → e2e in real Chromium. A red main is a bug; keep it green. Dependabot updates npm dependencies weekly (grouped minor/patch) and GitHub Actions monthly.

### React upgrade checklist

Keep `react`, `react-dom` and both corresponding `@types` packages on the same major. Dependabot groups their minor and patch updates. Review major changes as a single migration before each release rather than merging separate runtime and renderer bumps.

1. Change all four versions together. Recreate the lockfile, then run `npm ci --strict-peer-deps`. Do not override peer conflicts.
2. Run `npm run typecheck`, `npm run lint`, `npm run test:coverage`, `npm run build`, `npm run verify` and `npm run budget`. Compare against the same checkout on the supported major. Count lazy chunks in total JS.
3. Run `npm run smoke`, `npm run a11y` and `npm run e2e` with full Chromium. Check the popup and dashboard in both languages.
4. Revisit the version-update rules in the same PR once the new major passes those gates. The paired React 19.3.1 trial produced a 97.0 KiB gzip shared chunk against a 76 KiB limit. The limit is not a migration target to raise.

## Where to look first

| Task | Start here |
| --- | --- |
| Time-accounting behaviour | `src/background/tracker.ts` (+ its test file) |
| Privacy/exclusions | `src/core/urls.ts` |
| Persisted schema | `src/core/types.ts` |
| Roast engine | `src/core/roast/engine.ts` (wording: `pools.en.ts`, `pools.fa.ts`) |
| UI text, languages, formatting | `src/i18n/` |
| XP/achievements | `src/core/gamification/` |
| Dashboard UI | `src/dashboard/tabs/` |
| Design-system components | `src/components/ui.tsx` |
