# TABAH!

![TABAH! — your browser knows what you did today](docs/banner.svg)

**English** | [فارسی](README.fa.md)

[![CI](https://github.com/Abolfazlrwm/tabah/actions/workflows/ci.yml/badge.svg)](https://github.com/Abolfazlrwm/tabah/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Abolfazlrwm/tabah?display_name=tag&label=release&logo=github)](https://github.com/Abolfazlrwm/tabah/releases/latest)
[![Tests](https://img.shields.io/badge/tests-205%20passing-brightgreen)](https://github.com/Abolfazlrwm/tabah/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/Abolfazlrwm/tabah?color=blue)](LICENSE)
[![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/develop/concepts/mv3-overview)
[![Privacy](https://img.shields.io/badge/privacy-100%25%20local-success)](#privacy)

**[Live demo](https://abolfazlrwm.github.io/tabah/)** · [Latest release](https://github.com/Abolfazlrwm/tabah/releases/latest)

**Your browser knows what you did today.**

TABAH! is a humorous, privacy-first internet usage tracker for Chrome. It measures how much time you actually spend on the websites you visit — and then roasts you about it with real numbers, a tiny pixel-art mascot, XP, levels, achievements and daily challenges.

A full analytics dashboard with a game layer on top. Everything stays on your machine.

| Popup | Dashboard |
| --- | --- |
| ![Popup](docs/screenshots/popup.png) | ![Overview](docs/screenshots/dashboard-overview.png) |

| Websites & Insights | Achievements & Settings |
| --- | --- |
| ![Websites](docs/screenshots/dashboard-websites.png) ![Insights](docs/screenshots/dashboard-insights.png) | ![Achievements](docs/screenshots/dashboard-achievements.png) ![Settings](docs/screenshots/dashboard-settings.png) |

> The screenshots above were taken in the built-in **preview mode** (sample data, clearly labelled). The installed extension only ever shows your own, locally tracked usage.

---

## Features

### Tracking you can trust
- Counts **only** the active tab in the focused Chrome window.
- Pauses automatically when Chrome loses focus, you go idle, or the machine is locked.
- Survives Manifest V3 reality: a 30-second alarm heartbeat plus persisted accrual segments mean time is accounted correctly across service-worker suspensions, tab switches and restarts — and sleep/hibernation never leaks into your stats.
- Midnight rollover is handled properly: time is booked to the day it belongs to.
- Visit counting, first/last visit timestamps, daily history, weekly & monthly aggregates.

### Roasts, from your real numbers
- Daily, weekly and per-site roasts generated **from your real stored data only** — if a number appears in a joke, it came from your stats.
- Three intensity levels: Gentle, Savage and Nuclear.
- Achievement celebrations, rotating one-liners, and a mascot that reacts to your day.

### Gamification that doesn't reward binging
- XP and levels — earned via challenges, streaks and achievements, **never** per-minute of browsing.
- 12 achievements from *First Steps* to *Touch Grass* (yes, using less internet than yesterday is worth XP).
- 3 daily challenges whose targets are computed from your own yesterday.
- Streaks with a 7-day rhythm heatmap.

### Privacy by design
- Hostnames only — paths, query strings, page content, form data and passwords are never read or stored.
- Everything lives in `chrome.storage.local` on your device. No server, no account, no analytics, no third-party requests.
- Excluded sites (including wildcard subdomains) produce zero stats. Paste a link or type a domain; optionally erase that site's stored history at the same time.
- See [Privacy](#privacy) below and the in-app Settings → Privacy panel.

---

## Technology stack

| Layer | Choice |
| --- | --- |
| Platform | Chrome Extension, Manifest V3 (module service worker) |
| UI | React 18, TypeScript (strict), Tailwind CSS, Lucide icons |
| Charts | Recharts (dashboard), lightweight CSS charts (popup) |
| State | Zustand |
| Build | Vite (pages + separate self-contained service-worker build) |
| Testing | Vitest + React Testing Library (jsdom) · real-browser smoke test (Playwright + Chromium) · axe-core a11y audit (WCAG 2.x A/AA) |
| Quality | ESLint 9 (flat config), Prettier, `tsc -b` strict |

### Test coverage

316 tests — example-based, **property-based** (fast-check: ~2,700 randomized cases per run over the time/aggregation/XP/roast cores), **clock-abuse pins** (the stress suite runs pinned to America/New_York with real DST transitions: 23h and 25h days, sleep, backward and one-year clock jumps), **schema-migration pins** (the whole upgrade path: a real v1 store in chrome.storage loads as v2, old exports migrate on import, and a missing or throwing migration step can never wipe history) and **perf budgets** (algorithmic latency floors on 400 days × 100 domains — an accidental O(n²) fails the build) — run on every push (see the [CI](https://github.com/Abolfazlrwm/tabah/actions/workflows/ci.yml) workflow, which also produces the coverage report). Coverage is scoped to `src/` and **enforced**: every engine file carries a per-file threshold at its measured floor, so any drop in core coverage fails the build. CI also runs a **real-browser smoke test**: the built extension is loaded into headless Chromium, and the run fails unless the MV3 service worker registers, the popup and dashboard open without throwing **and within their load-time budgets**, and `chrome.storage` is reachable — so the artifact itself, not just the units, is verified on every push. The same job then runs an **axe-core accessibility audit** (WCAG 2.x A/AA) against the popup, the dashboard and the Settings tab in both themes, and an **end-to-end test** that browses a real host and asserts the time lands in storage (and that exclude & erase works); critical or serious contrast/semantics violations fail the build. A **bundle budget** (gzip ceilings per chunk) and a runtime **dependency audit** close the loop.

| Module | Lines |
| --- | --- |
| `src/background/tracker.ts` — the tracking engine | **100%** |
| `src/core/time.ts` · `src/core/aggregations.ts` · `src/core/types.ts` | **100%** |
| `src/core/roast/` — the roast engine | 99.2% |
| `src/core/gamification/` — XP, achievements, challenges | 95.1% |
| `src/core/storage.ts` — versioned storage & migrations | 91.9% |
| `src/core/transfer.ts` — export/import validation | 91.5% |
| `src/core/mascot/` | 89.4% |
| `src/core/urls.ts` — the privacy choke point | 83.0% |
| All `src/` (incl. large UI components jsdom covers only partially) | 48.5% lines · 84.9% branches |

The MV3 service-worker shell (`src/background/index.ts`) is pure chrome event wiring — it is exercised through integration with a real browser, not unit tests.

---

## Installation (from this repo)

**Load unpacked (Chrome / Edge / Brave):**

1. Install Node.js 18+ (built with Node 20+).
2. `npm install`
3. `npm run build` — outputs the production build to `dist/`.
4. Open `chrome://extensions`, enable **Developer mode**.
5. Click **Load unpacked** and select the `dist/` directory.
6. Pin TABAH! to the toolbar and browse like you normally do. The dashboard opens on first install; afterwards use the popup → *Open full dashboard*.

**Install from the release ZIP (no build step):** download the latest `tabah-v*.zip` from the [releases page](https://github.com/Abolfazlrwm/tabah/releases/latest), unzip it, and load the unzipped folder via *Load unpacked* (the ZIP's root contains `manifest.json`). Not sure yet? Try the [live demo](https://abolfazlrwm.github.io/tabah/) first — no install needed.

---

## Development

```bash
npm install          # install dependencies
npm run dev          # rebuild dist/ on every source change (then reload the extension)
npm run build        # typecheck + production build (pages + service worker)
npm run typecheck    # strict TypeScript, no emit
npm run lint         # eslint (flat config)
npm run format       # prettier
npm run test         # run the full vitest suite once
npm run test:watch   # watch mode
npm run verify       # validate dist/ (manifest ↔ assets ↔ self-contained SW)
npm run zip          # package dist/ into release/tabah-v<version>.zip
```

**Preview without a browser session:** open `dist/src/dashboard/index.html` from any static server (e.g. `python3 -m http.server 4173` inside `dist/`). Outside an extension context the app runs in a clearly-labelled preview mode with deterministic sample data — this is how the screenshots were produced. The product itself never generates fake usage.

### Project structure

```
src/
  background/        MV3 service worker
    index.ts         chrome event wiring (tabs/windows/idle/alarms/messaging)
    tracker.ts       the tracking engine — accrual segments, recovery, caps
  core/              framework-free domain logic (shared by SW + UI)
    types.ts         persisted schema + view types
    storage.ts       versioned storage layer, validation, migrations
    time.ts          local-day math, midnight splitting, formatting
    urls.ts          THE privacy choke point: hostname extraction, exclusions
    aggregations.ts  daily / weekly / monthly roll-ups
    transfer.ts      export bundles + strictly validated imports
    gamification/    xp, achievements, daily challenges, engine
    roast/           the roast engine (real data → jokes)
    mascot/          mood derivation from real stats
  chrome/            typed chrome API wrappers + demo detection
  store/             zustand app store + demo fixture
  components/        design-system components, charts, pixel mascot
  popup/             popup entry
  dashboard/         dashboard entry (Overview/Websites/Insights/Achievements/Settings)
  styles/            design tokens (CSS variables) + tailwind layers
public/              manifest.json + icons
scripts/             icon generator, build verifier, zip packager
tests/               vitest suite (205 tests: 27 property-based + 15 clock-stress + 17 migration + 9 perf-budget)
```

### How the tracking works (short version)

The MV3 service worker is event-driven and gets suspended at any time, so TABAH! never relies on being resident. Every event (tab switch, URL change, window focus change, idle transition) flushes the current **accrual segment** — the `(domain, startedAt)` pair persisted in storage — and starts a new one. A `chrome.alarms` heartbeat wakes the worker every 30 seconds and flushes too, so silent stretches (watching a video, reading) are still credited. Three guards keep the numbers honest:

1. **Idempotent flush** — every flush consumes the segment (`segmentStart` always advances), so the same wall-clock window can never be credited twice.
2. **Evidence window** — credit cannot extend past `lastEventAt + 90s`, the last moment the worker had proof of activity.
3. **Segment cap** — a single segment credits at most 120s, bounding any missed-heartbeat pathology.

Time is split at local midnights and each portion is booked to its own day, so overnight sessions roll over correctly.

---

## Permissions — and why each one exists

| Permission | Why |
| --- | --- |
| `tabs` | Read the **active tab's URL** to learn the hostname; never page content. |
| `storage` | Keep stats and settings in your local browser profile. |
| `alarms` | The 30s heartbeat so suspended time is accounted correctly. |
| `idle` | Pause tracking when you're away or the machine is locked. |
| `favicon` | Show site icons from Chrome's local cache. |
| `notifications` | Optional achievement toasts (off by default in Settings). |

No `host_permissions`, no content scripts, no remote code.

## Privacy

- **What is stored:** hostname → `{milliseconds, visit count, first/last visit}` per local day, plus your profile (XP/achievements/settings). That is the entire dataset.
- **What is never stored:** full URLs, paths, query strings, page content, form inputs, incognito activity (not tracked by default), or anything typed.
- **Who sees it:** nobody. No analytics SDK, no crash reporting, no server. The extension works fully offline; exporting data produces a local JSON file you choose where to put.
- **Delete it:** Settings → *Reset all usage data* (with confirmation), or remove the extension.

---

## FAQ

**Does it slow Chrome down?** No — the service worker sleeps most of the time (MV3 suspension is a feature here), a 30-second alarm is the only wake-up, and the dashboard only loads when you open it.

**Is my data uploaded anywhere?** No. There is no server, no account, no analytics — the extension requests no network permissions at all. Export/import is a local JSON file you choose where to keep.

**Can I trust the numbers after my laptop slept?** Yes — credit cannot extend past the last event + 90s, a single segment is capped at 120s, and every flush is idempotent. That honesty guarantee is exactly what the 100%-covered tracker tests pin down.

**Why "active tab only"?** Counting background tabs would inflate your stats with time you were not actually spending. When the window loses focus (or you go idle / lock the machine), tracking pauses.

**Does it track incognito?** Chrome does not run extensions in incognito unless you explicitly allow it — TABAH! does not ask.

**How do I delete everything?** Settings → *Reset all usage data* (with confirmation), or remove the extension — the data dies with it.

---

## Ecosystem

| | |
| --- | --- |
| Live demo | [abolfazlrwm.github.io/tabah](https://abolfazlrwm.github.io/tabah/) — the full dashboard in preview mode, no install |
| Landing page | [tabah-landing.vercel.app](https://tabah-landing.vercel.app) — live on Vercel; the zero-build page lives in [`landing/`](landing/) ([deploy guide](landing/README.md)) |
| Releases | [latest ZIP](https://github.com/Abolfazlrwm/tabah/releases/latest) — install without building |
| Security | [private vulnerability reporting](https://github.com/Abolfazlrwm/tabah/security) — see [SECURITY.md](SECURITY.md) |
| Docs | [ARCHITECTURE.md](docs/ARCHITECTURE.md) · [DEVELOPMENT.md](docs/DEVELOPMENT.md) · [STORE-LISTING.md](docs/STORE-LISTING.md) — deep-dive, contributor guide and the store launch kit |
| فارسی | [README.fa.md](README.fa.md) — same document in Persian |

---

## Roadmap

- [ ] Full internationalization (all UI strings are already centralized in one module)
- [ ] Optional session-level "focus timer" with mascot encouragement
- [ ] Hour-of-day heatmap (requires per-hour buckets in the schema)
- [ ] Import/export to encrypted archives
- [ ] Firefox (MV3) port

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bugs and roasts-that-hit-too-hard can be filed as issues; PRs are welcome.

Found a security issue? Please report it privately via the repository's **Security → Report a vulnerability** — see [SECURITY.md](SECURITY.md).

## License

MIT — see [LICENSE](LICENSE).

## Star history

[![Star History Chart](https://api.star-history.com/svg?repos=Abolfazlrwm/tabah&type=Date)](https://www.star-history.com/#Abolfazlrwm/tabah&Date)
