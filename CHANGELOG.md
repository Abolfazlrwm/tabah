# Changelog

All notable changes to TABAH! are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project versions with [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.12.0] — 2026-12-07

### Added
- **Hour by hour.** A heatmap on the Insights tab shows when you are online: average active time for every weekday and hour over the last four weeks, with your prime time called out. Time is now recorded per local hour for each site; days recorded before this version have no hourly data and are left out of the averages rather than counted as empty. Persian reads the hours right to left.

### Fixed
- Demo data listed a site called "stack overflow" — not a hostname, so it would not have survived a real import.

### Internal
- Hour buckets follow the same rules as the rest of a day: never more than the site's time (the tracker keeps them equal, idle retraction shrinks both, the sanitizer drops buckets that do not fit), the repeated DST fall-back hour is one bucket, a merge import takes the hours of whichever side's time it keeps, and erasing a site erases its hours.
- The accessibility audit now covers the Insights tab with a drawn heatmap, in English and Persian.
- Bundle budgets raised with measurements: service worker 12 → 13 KB (11.9 → 12.2 KB gz), shared chunk 75 → 76 KB (74.3 → 74.9 KB gz).

## [1.11.0] — 2026-12-07

A careful review of the whole product: every fix below was reproduced first and is pinned by a test that fails without it.

### Fixed
- **"Why Are You Awake" (🌅 up before 6 AM) unlocked for night owls.** Any site first seen before 6 AM counted, so a session running past midnight earned the sunrise badge at 00:10. It now looks at the day's first activity, between 4 and 6 AM.
- **Time crossing midnight was stamped with the wrong times.** Both days got the flush time as their visit time, so yesterday's "last visit" fell after midnight. Each day now keeps times inside itself.
- **A muted tab kept the clock running.** Chrome reports a muted tab as audible, so a muted video left playing counted as you being there. Only sound you can hear counts now.
- **Raising a daily limit you had already passed never alerted again that day.** Alerts now remember the budget too.
- **Challenge progress showed the wrong number.** "Keep every site under 2h 45m" compared the cap with today's *total* and turned red while the top site was well under it; count challenges showed no progress at all. Each card now shows exactly what its challenge measures.
- **"Today vs your usual day" included today in the average**, understating every difference (early in the day, badly). The baseline is now the seven days before today.
- **Weekly and monthly rankings roasted sites from today's numbers**, telling a weekly favourite it "got no tracked time today". Roasts are offered in the daily ranking only.
- **Re-picking an import file did nothing** after Cancel or a rejected file, and a file that could not be read failed silently.
- **Pages fell behind.** The popup never refreshed while open and the dashboard polled once a minute; both now follow the stored data live. An older refresh can no longer publish over a newer one.
- **Hand-edited or foreign imports could make a day total less than its own sites** (shares above 100%), and an unknown first-visit time could erase a known one.

### Security
- Extension pages run under a strict Content-Security-Policy (`object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `frame-ancestors 'none'`), enforced by the build verifier and the browser smoke test.
- The favicon fallback no longer injects HTML; ESLint now bans HTML sinks in product code.
- CodeQL scans the code and the workflows on every pull request and weekly. Actions are pinned to commit SHAs with read-only tokens and no persisted credentials, and the landing deploy no longer runs an unpinned CLI with its production token. Dependabot alerts and security updates are on.
- The service worker accepts exactly the two messages the pages send; two that nothing used were removed.

### Accessibility
- The sidebar marks the current section (`aria-current`), and segmented controls are labelled groups that say which option is selected.

## [1.10.0] — 2026-12-07

TABAH! now speaks Persian, with a real right-to-left layout, and the work to get there fixed several places where the roasts and stats were not telling the whole truth. No schema change: existing data loads unchanged.

### Added
- **Persian (فارسی) interface.** The popup, the dashboard, notifications and the toolbar tooltip all speak Persian, with a real right-to-left layout, Persian digits, Solar Hijri dates and Saturday-first weeks. Charts mirror too, so time reads right to left. The language follows the browser; Settings → Appearance → Language overrides it.
- **Roasts written for Persian readers**, not translated line by line, with their own jokes for the sites Persian users actually open: Aparat, Digikala, Divar, Torob, Telegram, Eitaa, Filimo, Namava, Varzesh3 and more. The mascot, achievements and daily challenges speak Persian too.
- **A bundled Persian typeface** (Vazirmatn, SIL Open Font License): works offline, ships only the Arabic-script subset, and is fetched only by pages that show Persian.
- Chrome itself shows the extension's description and toolbar tooltip in Persian on Persian browsers (`_locales/`).
- English roasts for shopping sites (Amazon, eBay, AliExpress, Etsy).

### Changed
- English users download nothing extra: Persian text is a separate chunk loaded only in Persian sessions, and the sample data behind the web preview has left the extension's main bundle.
- Headline durations set their units small (6h 43m), so long values stay on one line in either language.
- Import errors, export results and every status message are translated, and counts use real plurals ("1 day", "3 days") instead of "day(s)".
- Toolchain: Vite 8, Vitest 5 and React plugin 6; ESLint 10 and globals 17; `npm audit` reports 0 vulnerabilities (was 11). Development needs Node 20.19+.
- Screenshots, Web Store frames and the social preview are now generated from the real build (`npm run screenshots`), in English and Persian. The old ones predated several fixes; the landing page also lists daily limits and the Persian interface. All images together shrank from 9.95 MB to 2.61 MB.

### Fixed
- **The weekly roast quoted today's total as the week's**, and named today's top site as the week's. It now uses the trailing week's own total and top site.
- **Netflix was roasted as X/Twitter.** Any host containing "x.com" (`netflix.com`, `dropbox.com`) matched the X jokes; site matching now compares whole hostname labels.
- A difference from yesterday lost its minus sign — in the popup ("15m vs yesterday" when you were under) and in the roast.
- The week-average tile took its arrow and sign from the comparison with *yesterday* while showing the difference from the week average.
- The mascot quoted fixed numbers ("It is 3 AM", "Six hours?!") whatever the real hour or total; it now uses the real ones.
- With the toolbar count turned off, the icon's tooltip froze at the first time it showed.
- English plural slips such as "1 visits" and "1 times".

### Performance
- `Intl` number, date and plural formatters are created once and reused. Rendering every roast template in both languages went from 10.1 s to 1.1 s; dashboard renders, which format hundreds of numbers, benefit the same way.

### Internal
- Challenge and achievement definitions now hold only logic; their display text lives next to its translation, so the service worker no longer bundles descriptions it never shows.
- Gamification no longer imports from the background tracker, and the store hands components a fully typed roast context.
- Removed dead code: an import error that could never fire, unused re-exports, a superseded display helper and an unused, misleading achievement helper. ESLint 10's `no-useless-assignment` rule found two dead stores.
- Recharts stays on 2.x: version 3 adds 17 KB gzipped (+15%) to the dashboard for nothing this product uses, and 2.15 has no known vulnerabilities. Dependabot now skips Recharts majors, with the reason recorded in its config.
- New tests cover dictionary completeness, Persian roasts (including the no-invented-numbers rule), the lazy language pack and its failure path, and a regression test for each fix above. The real-browser smoke test switches the UI to Persian through Settings, and the accessibility audit covers the Persian right-to-left screens.

## [1.9.0] — 2026-12-06

### Added
- Daily limits. Give a site a time budget in Settings; you get one notification per day when you pass it, and the popup shows your progress. Nothing is blocked.
- Today's total on the toolbar icon (e.g. `2:05`), with the full time in its tooltip. Can be turned off in Settings.
- Videos and calls count. When the active tab is playing sound, you stay "present" even without touching the mouse, so a 20-minute video is no longer cut off after one minute. When the video ends, tracking pauses from that moment rather than a minute earlier. Can be turned off in Settings; a locked screen always pauses.
- Clicking a TABAH! notification opens the dashboard.

### Changed
- Site names read like products: `mail.google.com` is Gmail, `chat.openai.com` is ChatGPT, `news.ycombinator.com` is Hacker News. Unknown sites put the brand first ("Example Docs"), and internationalized domains are shown in their own script instead of `xn--…`.
- The overview's roast card also comments on your top site; the desktop header no longer repeats the logo.
- Charts respect the system's reduce-motion setting.
- README rewritten (English and Persian); store listing corrected to match what the extension actually does.

### Fixed
- Incognito windows could be tracked if you allowed the extension there. The extension is now disallowed in incognito, and incognito tabs are ignored.


## [1.8.0] — 2026-12-06

An engineering-audit release: tracking accuracy and data-integrity fixes found by reproducing real race conditions, a new privacy control, and a real-browser end-to-end gate. No schema change; existing data loads unchanged.

### Added
- **Erase a site's history** (Settings → Excluded websites): an opt-in "Also erase this site's past data" checkbox, behind a confirmation dialog, removes every stored entry for the host and its subdomains and reduces day totals to match. Previously exclusions only stopped future tracking, and the only way to remove a sensitive site from history was to wipe everything.
- **Paste a link to exclude it**: the exclusion box accepts full URLs, hosts with ports/paths, `www.` prefixes and internationalized names (normalized to the punycode form the tracker records). "Invalid" and "already excluded" get distinct messages; results are announced to screen readers.
- **End-to-end test in a real browser** (`npm run e2e`, in CI): browses a real host, asserts the time lands in `chrome.storage.local` with no path/query stored, checks idle behavior, and drives exclude & erase through the UI.
- **Accessibility audit covers the Settings tab** in both themes, and is now deterministic (see Fixed).
- `PW_CHANNEL=msedge` lets `smoke`/`a11y`/`e2e` run against an installed Chromium-based browser where Playwright's download is unavailable.

### Fixed
- **Lost updates between the worker and the dashboard**: `TabahStore.mutate()` was a plain load/modify/save, so overlapping writers (heartbeat, tab events, settings, import, reset) silently dropped each other's changes — 10 concurrent mutations kept 1. All read-modify-writes now hold a Web Lock shared by every extension context.
- **Double-counted time**: an alarm racing a tab event could book the same window repeatedly (3 overlapping flushes credited 90 s for a 30 s window). Tracker transitions are serialized, and each commits time, gamification and tracking state in one write (previously three), so a worker termination between writes can no longer re-credit a window.
- **Tracking resumed while you were away**: once paused for idle, tab events (autoplay, auto-refreshing pages) resumed accrual because `chrome.idle` only fires on transitions — a video left playing overnight could accrue hours. The current idle state is now checked on every resync and heartbeat.
- **Idle periods over-counted up to 60 s**: `idle` arrives a full detection interval after the last input; idle transitions are now back-dated and retract time already booked in that window.
- **Sites with internationalized or intranet hostnames lost their time on reload**: the storage sanitizer only accepted letter-only TLDs (`xn--p1ai` for `.рф` failed), leaving day totals larger than the sum of their sites. Recording and loading now share one hostname rule.
- **Merge-import inconsistency**: merged days could have a total smaller than the sum of their sites.
- **Import reported success before (and regardless of whether) the data was saved**; export failures were unhandled; oversized files were read fully before being rejected.
- **"Yesterday" was wrong after a 23-hour DST day** (it used `now − 24h`); the demo fixture skipped a day across DST.
- A genuine 25-hour DST day was truncated to 24 h on load.
- **WCAG AA contrast**: danger-colored text (e.g. "Reset all usage data") was 3.4:1 in dark and 4.4:1 in light; the danger tokens are retuned within the same hue family to ≥ 4.6:1. The axe audit sampled mid-animation colors and could fail or pass by machine speed; it now emulates reduced motion.
- A property test asserted that a day holds ≤ 24 h, which fails intermittently on DST-observing machines (CI runs in UTC).

### Security
- Worker messages are shape-validated, accepted only from this extension, and achievement ids must exist in the catalogue; imported files can no longer use `__proto__`-style keys for achievements or challenges.

### Changed
- Worker boot re-creates the heartbeat alarm if Chrome cleared it; settings changes are applied from the storage-change payload instead of re-parsing the whole store on every heartbeat write.
- Prettier is enforced in CI; the repository is LF-only via `.gitattributes`.

### Known limitations
- Dev-only advisories remain in the Vite 5 / Vitest 2 toolchain (`npm audit`: 11, none in runtime dependencies; nothing from them ships in the extension). Fixing them requires the Vite 6+/Vitest 4+ major migration, tracked separately.

Suite is now **316 tests** across 20 files, plus smoke, a11y and e2e in real Chromium.

## [1.7.0] — 2026-12-05

### Added
- **Schema migrations upgraded from mechanism to contract** (`SCHEMA_VERSION = 2`):
  - v1 → v2 step: the profile gains the explicit `dailyBonusDay` stamp (v1 stores default to null);
  - **fault isolation in the migration loop**: a MISSING step now passes through instead of silently wiping the store (the old `defaultData` fallback could have erased a year of history on a dev mistake), and a THROWING step is skipped with a loud console error — `load()` never rejects, history never dies;
  - `tests/migrations.test.ts` (17 tests): a realistic ≤1.6.x store through v1→v2 byte-faithfully, idempotency, pre-versioned stores, the documented future-version downgrade contract (clamp + sanitize), fault injection for both failure modes, the live end-to-end path (a real v1 store in chrome.storage loading as v2 — the actual "user just updated the extension" event), and the import path (old exports migrate on the way in; hostile profiles repaired before touching live data; merge semantics preserved on existing days).
- **Perf budget gate** (`tests/perf.test.ts`, 9 budgets): algorithmic latency floors on 400 days × 100 domains (~40k records, the retention ceiling) — `migrateData` 34ms/600, `validateData` 14ms/400, a full-year `aggregateRange` 16ms/120, trailing windows 0.3ms/25, prune 0.2ms/60, 20k `dayKey` + 5k `splitAcrossDays` 8ms/200, `runGamification` on full history 0.4ms/250, a 300-day import preview 11ms/900. Ceilings sit 15–30× above observed cost so slow CI runners never flake, while an accidental O(n²) (which costs 100×+) fails the build. Observed times are printed in the CI log.
- **Load-time budgets in the real-browser smoke** (popup 8s / dashboard 12s ceilings): a slow page is a broken page.
- **Hardened import path** (`sanitizeExportBundle`): `applyImport` re-runs the full validate + migrate chain, and `useAppStore.importStats` no longer blind-casts the parsed file — old-schema exports are upgraded on the way in and hand-edited files are repaired instead of trusted.

### Fixed
- **`profile.dailyBonusDay` round-trip**: the gamification engine wrote it but `sanitizeProfile` dropped it on every read, resetting any engine state it carried on every restart. It is now persisted, defaulted (`null`), carried through the migration, and pinned by a save/load round-trip test.
- Stale literal pins in older tests moved to the `SCHEMA_VERSION` constant (they broke exactly as designed when the schema moved to 2).

Suite is now **205 tests** — 27 property-based (≈2,700 randomized cases) + 15 clock-stress + 17 migration pins + 9 perf budgets — plus enforced per-file coverage floors (transfer branches rose to 70.7% with the new path fully covered).

## [1.6.0] — 2026-12-05

### Added
- **Enforced coverage thresholds** (`vite.config.ts`): 13 per-file trip-wires pin every engine file at (or just under) its measured v1.5.0 floor — `tracker.ts` 100% lines / 95% branches, `time.ts` and `aggregations.ts` 100% lines, and so on. Any drop in core coverage now fails CI. UI surfaces, the SW shell and the roast template pools stay ungated **by design** (they are covered by the real-browser smoke and a11y gates, and by the property-based totality suite — the reasoning is documented in the config).
- **Clock-stress suite** (`tests/clock-stress.test.ts`, 15 tests), pinned to `America/New_York` with real DST transitions (spring-forward 2026-03-08 = 23h day, fall-back 2026-11-01 = 25h day):
  - regression pins for the v1.5.0 calendar-stepping fix *inside a real DST zone* — exact trailing windows across both transitions, exact 60s/30s midnight splits, each day selected exactly once in `aggregateRange`;
  - the tracker's abuse contract, proven: an 8h sleep credits nothing beyond the evidence window and an immediate re-flush books zero (idempotent); a backward clock jump credits nothing negative; a one-year jump books only the 90s evidence window on the correct day; the repeated fall-back hour books exactly once;
  - the suite **self-verifies the timezone** (23h/25h day-length pins), so if tzdata ever disappears from CI it fails loudly instead of silently degrading to UTC and passing vacuously.

Suite is now **179 tests** — 27 property-based (≈2,700 randomized cases) + 15 clock-stress pins — plus enforced per-file coverage floors.

## [1.5.0] — 2026-12-05

### Added
- **Property-based suite** (`tests/properties.test.ts`, fast-check): 27 properties × ~100 randomized cases each run against the pure core on every test run — time conservation across midnights, DST-proof calendar stepping, order-independent aggregation, bounded shares, monotone/banded levels, clamped XP, and a roast engine that is total (any input → non-empty, deterministic). Suite is now **164 tests ≈ 2,700+ cases per push**.
- **Bundle budget gate** (`npm run budget`): the v1.4.0 measurements are now hard gzip ceilings in CI — popup 8 KB, shared chunk 75 KB, dashboard 140 KB, service worker 12 KB, 250 KB total. Bloat fails the build.
- **Dependency audit gate**: `npm audit --omit=dev --audit-level=high` runs in CI (currently 0 vulnerabilities in runtime deps).

### Fixed
- **DST day-stepping bug (real, found by the property suite)**: `nextDayKey`/`prevDayKey` stepped by epoch `+24h` instead of calendar dates, and `trailingDayKeys`/`aggregateRange` stepped cursors the same way. On a 25-hour fall-back day (any DST timezone, ~2 days a year), "next day" resolved back to the same day and trailing ranges repeated a day — double-counting it in the dashboard's windows and the weekly aggregate. All stepping is now calendar-based; UTC behavior is unchanged and all pre-existing tests still pass.
- `pct()` now clamps to its documented 0–100 contract — a malformed `part > whole` could previously emit `>100%` into UI copy.

## [1.4.0] — 2026-12-04

### Added
- **Accessibility audit** (`npm run a11y`): axe-core runs against the real built extension in headless Chromium — the popup and the dashboard in **both** themes — enforcing WCAG 2.x A/AA. Wired into the CI smoke job. Result: zero critical/serious violations on any surface.

### Fixed
- **Light theme contrast (WCAG AA)**: the light-theme muted gray (`#7a7062`) and pale-clay text (`#b25e1a`) failed the 4.5:1 minimum on cream and primary washes (4.39:1 and 3.42:1 — both at 11–12px). Muted is now `#665e4f` (≥5.8:1 on every light surface) and primary-soft `#8a4312` (≥4.9:1 on cream and washes). Dark theme is untouched.

### Measured
- Bundle audit: the popup entry ships **2.7 KB gzipped** with zero chart code — recharts lives only in the dashboard chunk (120 KB gz); the service worker is self-contained at 7.1 KB gz. No restructuring needed; numbers pinned here for future regressions.

## [1.3.4] — 2026-12-04

### Added
- **Real-browser smoke test** (`npm run smoke`): the built extension is loaded into headless Chromium (Playwright, full build — the headless shell cannot load extensions) and the run fails unless the MV3 service worker registers, the popup and dashboard open and render without throwing, and `chrome.storage.local` is reachable. Wired into CI as a job that gates on the quality job — the artifact itself is now verified on every push, not just its units.

### Changed
- All six README screenshots regenerated from the current "warm paper & ink" UI at the original dimensions (they still showed the retired violet palette).

## [1.3.3] — 2026-12-04

### Changed
- **Landing page rebranded to the v2 "warm paper & ink" identity** — the public site now speaks the same visual language as the extension (warm espresso canvas, lamp-amber primary, terracotta accent), plus keyboard focus rings and a 1px top light-catch on cards. The social preview card was regenerated in the new palette.
- **Dashboard polish**: a 1px inset top highlight on cards (depth without gloss) and dashed horizontal gridlines on the usage charts for a more credible analytics read. Store screenshots and UI captures regenerated from the polished UI.

## [1.3.2] — 2026-12-04

Visual identity release — no behaviour, storage or permission changes; it just looks like a product someone loved building.

### Changed
- **Visual identity v2 — "warm paper & ink"**: the violet/neon palette is replaced by a natural, earthy design system — warm charcoal surfaces, lamp-amber primary, terracotta accent, sage success and a cream-paper light theme. Adds a film-grain texture, staggered entrance animations, hover lifts on cards/buttons/stat tiles, press feedback on buttons, an `on-primary`/`on-accent` contrast token and `prefers-reduced-motion` support. All token names are unchanged; functionality, themes, RTL and the 137 tests are untouched.

## [1.3.1] — 2026-12-03

Store-readiness & packaging fix release — caught by the first real-world install of v1.3.0.

### Added
- `deploy-landing.yml`: optional CI auto-deploy of `landing/` to the Vercel production of `tabah-landing` on every push that touches the folder; it skips itself until configured (`VERCEL_TOKEN` Actions secret, or the native Git integration). `landing/.vercel/project.json` pins the deploy target — project identifiers only, no secrets.
- Branded social preview card (`landing/assets/social-preview.png`, 1280×640) and complete Open Graph / Twitter meta tags on the landing page — link sharing now renders a real preview card instead of an unrenderable SVG.
- `engines` field and `.nvmrc` pinning the toolchain to CI's Node.
- **Chrome Web Store launch kit**: `docs/STORE-LISTING.md` — listing copy, single-purpose statement, per-permission justifications sourced from the implementation, data-disclosure answers and the upload checklist — plus store-ready 1280×800 screenshots composed from the real UI (`landing/assets/store/`).

### Changed
- The manifest now carries `homepage_url`, pointing at the live landing page.
- CI cancels superseded in-progress runs of the same branch (`concurrency.cancel-in-progress`).

### Fixed
- **Install blocker**: the manifest declared `default_locale` without any `_locales/` subtree, so Chrome refused to load the v1.3.0 ZIP ("Default locale was specified, but _locales subtree is missing"). The vestigial key is removed — localization is fully in-app (English/فارسی, RTL) — and `verify-build` now enforces the `default_locale` ⇔ `_locales` invariant so this class of bug can never ship again.

## [1.3.0] — 2026-12-02

Accessibility & documentation release. Tracking behaviour and the storage schema are unchanged. ♿

### Added
- **Architecture deep-dive** (`docs/ARCHITECTURE.md`): the accrual-segment model with its three correctness guarantees, the service-worker event map, the storage schema, the gamification pipeline and the test map — written from the implementation, with Mermaid diagrams.
- **Contributor guide** (`docs/DEVELOPMENT.md`): setup, full script reference, preview mode, testing patterns, MV3 debugging tips and the release process.
- Documentation row in the ecosystem tables of both READMEs; footer links to the developer docs and a real FAQ section on the landing page.

### Changed
- **Repository hygiene**: session tooling that an automated snapshot had swept into git (vendored pptx-converter copies, one-off deck/auth helpers) is no longer tracked — the repo now ships only product code and asset sources. ESLint ignores are scoped accordingly, so a local `npm run lint` matches CI exactly.

### Fixed
- **Accessibility**: keyboard focus is now visible on every interactive element via a global on-brand `:focus-visible` indicator, and the popup's roast region is announced to screen readers (`aria-live="polite"`). Tracking behaviour and the storage schema are unchanged.

## [1.2.0] — 2026-11-29

Visibility & ecosystem release. Tracking behaviour, storage schema and UI are unchanged. 🌍

### Added
- **Marketing landing page** (`landing/`): zero-build, single-file, responsive HTML/CSS with a token-free Vercel deploy guide — connect the repo once in the Vercel dashboard and every push redeploys it.
- **Persian README** (`README.fa.md`): the full documentation in Persian, with bilingual language navigation in both READMEs.
- **Social preview card** (`docs/social-preview.png`): a 1280×640 share image generated from the pixel-art banner — upload once in Settings → Social preview.
- **README upgrades**: FAQ, an ecosystem table (demo, landing, releases, security) and a star-history chart.
- **Security policy**: explicit in-scope/out-of-scope areas, supported-versions table and response-time targets.

### Fixed
- README no longer pins the old v1.0.0 ZIP name — ZIP install instructions always point to the latest release.

[1.2.0]: tagged as `v1.2.0` in this repository

## [1.1.0] — 2026-11-28

Repository & release-engineering release. The extension's tracking behaviour, schema and UI are unchanged from 1.0.0. 🛠️

### Added
- **Live demo**: the preview-mode dashboard is published to GitHub Pages on every push — explore the full dashboard without installing anything, via a responsive landing page.
- **CI with coverage**: GitHub Actions runs typecheck · lint · the full test suite with v8 coverage scoped to `src/` · build · dist verification on every push and PR (`npm run test:coverage` locally).
- **Automated releases**: pushing an annotated `vX.Y.Z` tag triggers the Release workflow — full quality gate, build, verify, ZIP packaging and a GitHub Release with notes extracted from this CHANGELOG. This release is the first one produced by that pipeline.
- **Community tooling**: Code of Conduct (Contributor Covenant 2.1), structured bug/feature issue templates, pull-request template, security policy with private vulnerability reporting enabled, CODEOWNERS, and Dependabot (npm weekly with grouped minor/patch updates, GitHub Actions monthly).
- **Branding & docs**: original pixel-art SVG banner, live-demo links, and a per-module test-coverage table in the README.

### Security
- `.env` (a development `DATABASE_URL`) is no longer tracked: it was removed from the entire git history and added to `.gitignore`. If you cloned early history, rotate any exposed credentials regardless.

[1.1.0]: tagged as `v1.1.0` in this repository

## [1.0.0] — 2026-11-27

First stable release. 🎉

### Added
- **Tracking engine** (Manifest V3): active-tab, focused-window time accounting with a 30s alarm heartbeat; persisted accrual segments for service-worker suspension recovery; evidence window + segment cap guarding against sleep/crash over-counting; idempotent flushes (no double counting); local-midnight rollover; idle/locked/unfocused pausing; visit counting with first/last visit timestamps; incognito and non-trackable pages excluded.
- **Storage layer**: schema-versioned `chrome.storage.local` persistence with strict read validation, repair, a migration table for future schema changes, and 400-day history pruning.
- **Dashboard**: Overview (stat tiles vs yesterday/week, 14-day usage chart, distribution donut, top sites, recent activity, comparisons), Websites (daily/weekly/monthly ranking with favicons, shares, visits and per-site roasts), Insights (weekly roast, streak heatmap, weekday rhythm, focus profile, daily challenges), Achievements (12 badges, XP levels, celebration overlay), Settings.
- **Roast engine**: daily / weekly / per-site / achievement roasts and hourly one-liners generated exclusively from real stored statistics, with Gentle / Savage / Nuclear intensity pools and deterministic per-day selection.
- **Gamification**: XP + quadratic level curve (never awarded for raw browsing time), 12 achievements unlocked from real stats, 3 deterministic daily challenges whose targets derive from the user's own yesterday (certified evenings or at day rollover), daily streaks with best-streak tracking.
- **Mascot**: original 16×16 pixel-art character rendered as crisp SVG with 8 moods derived from real daily stats (happy, judging, shocked, sleepy, celebrate, …) plus blinking/bobbing animations.
- **Popup**: today's hero stat with delta, mascot line, roast of the moment (rotating), top-3 sites, CSS mini week chart, XP bar, dashboard shortcut.
- **Settings**: tracking master switch, achievement notifications, website exclusions with wildcard subdomains, roast intensity, dark/light theme, JSON export, strictly validated import (merge/replace with preview + confirmation), reset-all with confirmation, and an in-app privacy/permissions explainer.
- **Privacy posture**: hostname-only tracking, `chrome.storage.local` only, no host permissions, no content scripts, no analytics, no external requests; extension pages work offline; demo preview mode clearly labelled.
- **Tooling**: Vite multi-entry build with a separate fully self-contained service-worker bundle; build verifier (`npm run verify`) checking manifest↔asset consistency, permission allow-list and SW self-containment; release packager (`npm run zip`); pixel icon generator.
- **Tests**: 137 vitest tests across time math, privacy URL handling, storage validation/migrations/persistence, the full tracking state machine, aggregation, gamification, roast honesty invariants, import/export validation and UI store/mascot behavior.

[1.0.0]: tagged as `v1.0.0` in this repository
