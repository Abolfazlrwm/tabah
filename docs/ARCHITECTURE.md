# TABAH! — Architecture

A deep-dive for contributors. For the short version see the [README](../README.md#how-the-tracking-works-short-version); for setup and workflows see [DEVELOPMENT.md](DEVELOPMENT.md).

Everything in this document describes the code as it ships — it is written from the implementation, not from intentions.

---

## Design principles

1. **The service worker is a thin shell.** `src/background/index.ts` only translates Chrome events into calls on the tracking state machine and persists the results. It contains no time math and no game logic.
2. **The core is framework-free and chrome-free.** `src/core/` (types, storage, time, urls, aggregations, transfer, gamification, roast, mascot) imports neither React nor `chrome.*`. `src/background/tracker.ts` — the heart of the product — contains **zero** `chrome.*` calls, which is what makes the state machine 100% unit-testable.
3. **Persistence after every transition.** MV3 service workers are suspended at any moment, so the tracking state is written to `chrome.storage.local` after *every* segment transition. A freshly restarted worker recovers exactly where it left off; nothing depends on being resident.
4. **Gamification is injected, not imported.** The `Tracker` exposes `setPostFlushHook()`; the service worker wires it to `runGamification()`. The engine itself stays UI- and storage-agnostic.
5. **The schema is versioned.** Everything persisted flows through `TabahData` (`SCHEMA_VERSION = 2`); the storage layer validates and migrates on load.
6. **Writes are transactions; transitions are serialized.** Every read-modify-write holds the `tabah:data` lock (a Web Lock shared by the worker and every extension page), and every tracker transition runs through one queue and commits in a single storage write. See [Concurrency](#concurrency).

---

## Data flow

```mermaid
flowchart LR
    subgraph Events["Chrome events"]
        T["tabs.onActivated<br/>tabs.onUpdated / onRemoved"]
        W["windows.onFocusChanged"]
        I["idle.onStateChanged"]
        A["alarms heartbeat (30s)"]
        M["runtime.onMessage"]
    end

    T --> RC["coalesced resync<br/>(queueMicrotask, single-flight)"]
    W --> RC
    I --> RC
    RC --> TR

    A --> TR["Tracker.heartbeat(idleState)"]
    M --> TR["Tracker.flush('event')"]
    TR --> ST[("chrome.storage.local<br/>tabah:data · tracking state")]

    ST --> UI["Popup / Dashboard<br/>(read directly from storage)"]
    ST -.->|"settings.onChanged"| SET["settings cache in Tracker"]
    TR --> GAM["post-flush hook →<br/>runGamification → notifications"]
```

The popup and dashboard do **not** message the service worker to read data — they read `chrome.storage.local` directly and re-derive whenever the stored data changes (`storage.onChanged`, a burst of writes coalesced into one refresh) and once a minute, so midnight rolls over even while nothing is written. Refreshes are last-request-wins: an older read that finishes late never publishes over a newer one. The messaging protocol (`WorkerMessage`) carries only `flush` and `achievementSeen`; anything else is rejected.

---

## The accrual segment model

MV3 kills service workers constantly, so TABAH! never runs a resident timer. Instead, time is accounted in **accrual segments**:

```mermaid
stateDiagram-v2
    [*] --> Paused: browser startup (recover from storage)
    Paused --> Active: focus gained / tab change / idle active
    Active --> Active: heartbeat flush (same domain, evidence refreshed)
    Active --> Paused: focus lost / idle / locked / shutdown
    Paused --> [*]
```

A segment is the pair `(activeDomain, segmentStart)`. Three guards keep the numbers honest:

| Guard | Mechanism | Constant |
| --- | --- | --- |
| **Idempotent flush** | `flush()` always advances `segmentStart`, whether or not it credited anything — the same wall-clock window can never be booked twice, and paused periods can never leak in later. | — |
| **Evidence window** | Credit is capped at `lastEventAt + grace` — the last moment the worker had *proof* of activity. System sleep, closed laptops and dead browsers never leak into stats. | `EVENT_GRACE_MS = 90_000` |
| **Segment cap** | A single segment credits at most this much, bounding any missed-heartbeat pathology. | `SEGMENT_CAP_MS = 120_000` |
| **Idle back-dating** | `chrome.idle` reports `idle` one detection interval after the last input. An idle transition credits nothing past `now − 60s` and retracts time already booked inside that window (a short, persisted `recentCredits` log). `locked` is not back-dated. | `IDLE_DETECTION_MS = 60_000` |
| **Media counts as presence** | An active tab playing sound the user can hear keeps an `idle` user present (setting `countMedia`). A tab the user muted does not count, even though Chrome still reports it `audible` (`src/background/tabs.ts`). When heard sound stops or is muted, the moment is recorded as `lastPresenceAt`, and an idle pause is never back-dated before it. A locked screen always pauses. | `features-v19.test.ts` |
| **Idle is sticky** | `chrome.idle` fires only on transitions, so every resync and heartbeat passes the current `chrome.idle.queryState()`; while the system is not `active`, tab events (autoplay, auto-refresh) cannot resume accrual. | — |

Credit is computed as `min(now, lastEventAt + 90s) − segmentStart`, clamped to the cap, and only booked when tracking is enabled and the domain is not excluded. Time is then **split at local midnights** (`splitAcrossDays`), so an overnight session books each portion to its own day — the day key is a locale-independent `YYYY-MM-DD` local date.

---

## Storage schema (v2)

Two keys in `chrome.storage.local`:

- **`tabah:data`** — the full versioned document:

| Field | Shape | Purpose |
| --- | --- | --- |
| `version` | number | Schema version, migrated on load |
| `days` | `Record<YYYY-MM-DD, DayStats>` | `totalMs`, `visitCount`, `byDomain` |
| `days[].byDomain[]` | `DomainStats` | Bare hostname (never a full URL), `ms`, `visits`, `firstVisit`, `lastVisit`, optional `hours` |
| `days[].byDomain[].hours` | `Record<"0"…"23", number>` | Active ms per local hour, only hours with time (added in v1.12; older days have none). Kept per site so erasing a site erases its hours. The tracker keeps Σ`hours` = `ms`; on load, buckets that sum past `ms` are dropped whole. A DST fall-back hour can hold up to 2h |
| `profile` | `Profile` | XP, achievements (with `seen` flags), streak (`current`/`best`/`lastActiveDay`), daily challenges |
| `settings` | `Settings` | trackingEnabled, excludedSites, roastIntensity (`gentle`/`savage`/`nuclear`), achievementNotifications, theme |
| `meta` | `Meta` | installedAt, lastWriteAt, importedAt |

- **tracking state** — the small recovery document (`TrackingState`: `activeDomain`, `segmentStart`, `lastFlushAt`, `lastEventAt`, `paused`, optional `recentCredits`), kept separate so the service worker can restore it without parsing the whole dataset. It is written in the **same** `storage.set` call as the data it describes, so credited time and the advanced segment can never be split by a worker termination.

Domain keys must satisfy `isValidHostname()` (core/urls) — the same rule `extractDomain()` records with, so punycode/IDN and intranet hosts survive a reload. A day is capped at 25h (the DST fall-back day).

Aggregates (`PeriodAggregate`, `DomainUsage`, …) are **computed, never persisted** — `src/core/aggregations.ts` derives daily/weekly/monthly roll-ups from `days` on demand.

---

## Event wiring (service worker shell)

| Event | Action |
| --- | --- |
| `tabs.onActivated` / `tabs.onRemoved` | `scheduleResync()` |
| `tabs.onUpdated` (active tab, URL change or load complete) | `scheduleResync()` |
| `windows.onFocusChanged` (`WINDOW_ID_NONE`) | `tracker.handleFocusLost()` |
| `windows.onFocusChanged` (a window) | `scheduleResync()` |
| `idle.onStateChanged` | `active` → resync; `idle`/`locked` → `handleIdleChanged` (both refresh settings) |
| `alarms` heartbeat, every 30 s | `heartbeat(chrome.idle.queryState())` + achievement notifications |
| worker boot (any wake-up) | verify/re-create the heartbeat alarm, warm the settings cache |
| `storage.onChanged` (`tabah:data`) | apply settings from the change payload (no re-parse) |
| `runtime.onInstalled` | persist defaults, create heartbeat alarm, `idle.setDetectionInterval(60)`, open dashboard on install |
| `runtime.onStartup` | recover via `handleBrowserStartup()`, re-create alarm |
| `runtime.onMessage` (`WorkerMessage`) | own-extension senders only, shape-validated by `parseWorkerMessage`: `flush` / `achievementSeen` (catalogue ids only) |

`scheduleResync()` is single-flight: a burst of tab events produces one `chrome.tabs.query` + one state transition, not a thundering herd. The resync resolves the **focused window's active tab** and the current idle state and calls `tracker.syncActive(domain, idleState)`, which atomically switches segments, refreshes the evidence for an unchanged domain, or stays paused while the system is idle.

---

## Concurrency

Chrome runs event handlers concurrently: the heartbeat alarm, tab/window/idle events and popup messages interleave inside the worker, while the dashboard writes settings, imports and resets from another context.

- **Storage:** `TabahStore.mutate(fn)` loads, applies `fn` and saves while holding the `tabah:data` lock — `navigator.locks` in the browser (shared across the worker and pages of the extension origin), an in-process FIFO queue elsewhere. `save()` and `resetUsage()` take the same lock. Callbacks must not re-enter the store (the lock is not re-entrant).
- **Tracker:** every public transition (`setActive`, `syncActive`, `heartbeat`, `flush`, focus/idle/startup handlers) runs through one promise queue. A transition computes its credit from the current segment, then commits credited time, visit counting, gamification and the next tracking state in **one** write; the in-memory state advances only after that write succeeds.

Both guarantees are pinned by `tests/concurrency.test.ts` (overlapping mutations, alarm-vs-tab races, one write per heartbeat).

---

## Gamification pipeline

After every flush that commits time, the post-flush hook runs `runGamification(data, now)`:

1. Daily challenges are generated/advanced per local day.
2. Streak logic uses `continuesStreak(lastActiveDay, today)` — a streak survives *yesterday* being the last active day, but a ≥60 s tracked day is required (`MIN_TRACKED_DAY_MS`, defined with the rest of the rules in `src/core/gamification/engine.ts`).
3. Achievement checks are **pure functions** over an `AchievementContext` (today, yesterday, week aggregate, history, profile, settings).
4. Unlocked achievements trigger notifications (once — the `seen` flag is flipped by the UI celebration or lazily by the worker), then a roast line per achievement.

Definitions hold logic only. Display text — challenge titles and descriptions, achievement descriptions and Persian names — lives in `challengeText.ts` and `achievementText.ts`, so the service worker bundles none of the descriptions it never shows.

XP comes from challenges, streaks, achievements and a daily first-activity bonus — **never** from raw tracked minutes.

---

## Demo / preview mode

`isExtensionContext()` gates every `chrome.*` call. Outside an extension context (any static web server) the app boots with a deterministic sample-data fixture and a clear "preview mode" label. This single mechanism powers:

- the live demo on GitHub Pages (`abolfazlrwm.github.io/tabah`),
- every product image — README screenshots, landing assets, Web Store frames and the social preview — regenerated in English and Persian by `npm run screenshots`.

The product itself never generates fake usage data; the fixture lives only in the preview path (`src/store/demoData.ts`), loaded as a separate chunk on first use — the installed extension never downloads it.

---

## Languages (English · Persian)

The UI speaks English and Persian; the `language` setting is `auto` (follow the browser), `en` or `fa`.

- **Dictionaries.** `src/i18n/en.ts` is the source of truth for message keys; `src/i18n/fa.ts` is typed `Record<MessageKey, string>`, so a missing translation fails the build. Components call `t(key, params)` (numbers are formatted for the active language) and `tp(key, count)` for CLDR plurals (`_one` / `_other`); `tx()` places React elements inside a translated sentence, so word order can differ between languages.
- **Lazy language pack.** English ships in the main bundle. Persian text — the UI dictionary and the roast templates — is a separate chunk (`src/i18n/pack-fa.ts`) that `loadLocale('fa')` imports and registers. The store switches the locale only after the pack has loaded; if it fails to load, the UI stays coherently English rather than half-translated. English users never download Persian text.
- **Applying a language.** `applyLocale()` in the store resolves the setting, loads the pack, sets the active locale *before* publishing the snapshot, and mirrors it on `<html lang dir>`. Layout uses logical utilities (`ps-*`, `start-*`, `text-start`, `border-e`), so right-to-left mirrors without per-language CSS. Bar charts mirror too (time flows right to left, the value axis moves right) while their SVG stays `dir="ltr"`, because Recharts computes label anchors for a left-to-right box.
- **Formatting.** `src/i18n/format.ts` (dates, weekdays, durations for the active locale) and `src/i18n/units.ts` (pure, locale passed in — safe for the roast engine and the worker). Persian uses Persian digits, the Solar Hijri calendar (`fa-IR`) and Saturday-first weeks. `Intl` formatters are cached: building one costs far more than using it.
- **Roasts.** The engine computes every number from stored data and formats it for the language; wording lives in per-language pools (`src/core/roast/pools.en.ts`, `pools.fa.ts`). The Persian pool is written for Persian readers, with its own site groups (Aparat, Digikala, Divar, Telegram, Filimo, …), not translated line by line. Site keywords match whole hostname labels or suffixes, never substrings.
- **The worker.** Notifications and the toolbar tooltip use `src/background/workerText.ts`, which is dictionary-free; the worker bundles only achievement names and lines, never the UI tables.
- **Typography.** Vazirmatn (SIL OFL 1.1), Arabic-script subset only, is bundled with the extension; its `unicode-range` keeps Latin text on the regular stack, and only pages that render Persian fetch it. Persian text drops letter-spacing and synthetic italics, quotes use «», and the brand is isolated (U+2066/U+2069) so the bidi algorithm cannot turn `TABAH!` into `!TABAH`.

---

## Build & packaging

```
tsc -b                          # strict typecheck, project references
vite build                      # dashboard + popup (extension pages)
vite build --config vite.background.config.ts   # single-file service worker
node scripts/verify-build.mjs   # manifest ↔ assets ↔ self-contained SW validation
node scripts/pack-zip.mjs       # dist/ → release/tabah-v<version>.zip
```

CI (`ci.yml`) runs typecheck → lint → format check → `test:coverage` (scoped to `src/`, per-file floors enforced) → build → verify → runtime dependency audit → bundle budget, then a real-browser job: smoke (English, then Persian switched through the real Settings control) → axe audit (popup, dashboard, Settings and Insights with a seeded heatmap, in both themes, plus the Persian right-to-left surfaces) → end-to-end tracking (`scripts/e2e.mjs`). Pushing an annotated `vX.Y.Z` tag triggers `release.yml`: full quality gate → build → verify → ZIP → GitHub Release with notes extracted from the CHANGELOG.

---

## Testing map

Run `npm test` for the current Vitest totals. The unit and component suites in `tests/` are complemented by three real-browser scripts:

| Test file | Covers |
| --- | --- |
| `tracker.test.ts` | Segment transitions, recovery, caps, evidence window, idempotence |
| `concurrency.test.ts` | Transactional `mutate`, serialized transitions, one write per heartbeat |
| `idle-latency.test.ts` | Idle back-dating, retraction, idle-is-sticky, `syncActive`, `heartbeat` |
| `clock-stress.test.ts` | DST (America/New_York) and clock-jump abuse, DST-safe UI "yesterday" |
| `time.test.ts` · `properties.test.ts` | Local-day math, midnight splitting; fast-check invariants |
| `urls.test.ts` · `hostnames.test.ts` | Hostname extraction, exclusions, recording ↔ storage hostname agreement |
| `storage.test.ts` · `migrations.test.ts` | Load/validate/migrate, schema upgrades, fault isolation |
| `aggregations.test.ts` | Daily/weekly/monthly roll-ups |
| `hourly.test.ts` | Hour buckets: splitting at the hour, tracker credit and idle retraction, sanitizer, export/merge/erase, the weekday × hour rhythm, demo data |
| `gamification.test.ts` | XP, challenges, streaks, achievements |
| `roast.test.ts` · `roast-templates.test.ts` | Roast generation and honesty (numbers come from the data), every template rendered at every intensity in both languages |
| `i18n.test.tsx` | Dictionary completeness and placeholders, plurals, Persian digits, Solar Hijri dates, week order, `tx()` |
| `locale.test.ts` · `language-pack.test.ts` | Language switching (direction, derived text, messages), the lazy Persian pack and its failure path, worker notification text |
| `transfer.test.ts` · `merge-import.test.ts` | Export bundles, validated import, merge consistency |
| `privacy-and-store.test.ts` | Exclusion normalization, site purge, async store actions and failure paths |
| `messages.test.ts` | Worker message validation |
| `features-v19.test.ts` | Daily limits, toolbar badge format, media-aware presence |
| `perf.test.ts` | Latency budgets on 400 days × 100 domains |
| `ui.test.tsx` | Mascot, favicon fallback and store rendering (jsdom + testing-library) |
| `dashboard-tabs.test.tsx` | The real Websites and Settings tabs: daily-only roasts, period switcher state, re-picking and unreadable import files; the hour-by-hour heatmap and its empty state |
| `live-refresh.test.ts` | Live pages: coalesced storage-change refreshes, the minute tick, last-request-wins refreshes |

Real browser (`npm run build` first): `npm run smoke` (the artifact loads), `npm run a11y` (axe, WCAG 2.x A/AA), `npm run e2e` (browsing becomes stored stats; exclude & erase works). Set `PW_CHANNEL=msedge` to use an installed browser instead of Playwright's Chromium.

Coverage floors are enforced per file in `vite.config.ts`; `tracker.ts`, `messages.ts` and `privacy.ts` are pinned at 100%.
