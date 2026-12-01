# TABAH! — Architecture

A deep-dive for contributors. For the short version see the [README](../README.md#how-the-tracking-works-short-version); for setup and workflows see [DEVELOPMENT.md](DEVELOPMENT.md).

Everything in this document describes the code as it ships — it is written from the implementation, not from intentions.

---

## Design principles

1. **The service worker is a thin shell.** `src/background/index.ts` only translates Chrome events into calls on the tracking state machine and persists the results. It contains no time math and no game logic.
2. **The core is framework-free and chrome-free.** `src/core/` (types, storage, time, urls, aggregations, transfer, gamification, roast, mascot) imports neither React nor `chrome.*`. `src/background/tracker.ts` — the heart of the product — contains **zero** `chrome.*` calls, which is what makes the state machine 100% unit-testable.
3. **Persistence after every transition.** MV3 service workers are suspended at any moment, so the tracking state is written to `chrome.storage.local` after *every* segment transition. A freshly restarted worker recovers exactly where it left off; nothing depends on being resident.
4. **Gamification is injected, not imported.** The `Tracker` exposes `setPostFlushHook()`; the service worker wires it to `runGamification()`. The engine itself stays UI- and storage-agnostic.
5. **The schema is versioned.** Everything persisted flows through `TabahData` (`SCHEMA_VERSION = 1`); the storage layer validates and migrates on load.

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

    A --> TR["Tracker.flush('alarm')"]
    M --> TR["Tracker.flush('event')"]
    TR --> ST[("chrome.storage.local<br/>tabah:data · tracking state")]

    ST --> UI["Popup / Dashboard<br/>(read directly from storage)"]
    ST -.->|"settings.onChanged"| SET["settings cache in Tracker"]
    TR --> GAM["post-flush hook →<br/>runGamification → notifications"]
```

The popup and dashboard do **not** message the service worker to read data — they read `chrome.storage.local` directly and subscribe to `storage.onChanged`. The messaging protocol (`PopupQuery`) only covers `flush`, `achievementSeen` and readiness acks.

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

Credit is computed as `min(now, lastEventAt + 90s) − segmentStart`, clamped to the cap, and only booked when tracking is enabled and the domain is not excluded. Time is then **split at local midnights** (`splitAcrossDays`), so an overnight session books each portion to its own day — the day key is a locale-independent `YYYY-MM-DD` local date.

---

## Storage schema (v1)

Two keys in `chrome.storage.local`:

- **`tabah:data`** — the full versioned document:

| Field | Shape | Purpose |
| --- | --- | --- |
| `version` | number | Schema version, migrated on load |
| `days` | `Record<YYYY-MM-DD, DayStats>` | `totalMs`, `visitCount`, `byDomain` |
| `days[].byDomain[]` | `DomainStats` | Bare hostname (never a full URL), `ms`, `visits`, `firstVisit`, `lastVisit` |
| `profile` | `Profile` | XP, achievements (with `seen` flags), streak (`current`/`best`/`lastActiveDay`), daily challenges |
| `settings` | `Settings` | trackingEnabled, excludedSites, roastIntensity (`gentle`/`savage`/`nuclear`), achievementNotifications, theme |
| `meta` | `Meta` | installedAt, lastWriteAt, importedAt |

- **tracking state** — the small recovery document (`TrackingState`: `activeDomain`, `segmentStart`, `lastFlushAt`, `lastEventAt`, `paused`), kept separate so the service worker can restore it without parsing the whole dataset.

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
| `alarms` heartbeat, every 30 s | `flush('alarm')` + achievement notifications |
| `runtime.onInstalled` | persist defaults, create heartbeat alarm, `idle.setDetectionInterval(60)`, open dashboard on install |
| `runtime.onStartup` | recover via `handleBrowserStartup()`, re-create alarm |
| `runtime.onMessage` (`PopupQuery`) | `flush` / `achievementSeen` / readiness acks |

`scheduleResync()` is single-flight: a burst of tab events produces one `chrome.tabs.query` + one state transition, not a thundering herd. The resync resolves the **focused window's active tab**, hands the domain to the tracker and refreshes the activity evidence when the domain is unchanged.

---

## Gamification pipeline

After every flush that commits time, the post-flush hook runs `runGamification(data, now)`:

1. Daily challenges are generated/advanced per local day.
2. Streak logic uses `continuesStreak(lastActiveDay, today)` — a streak survives *yesterday* being the last active day, but a ≥60 s tracked day is required (`MIN_TRACKED_DAY_MS`).
3. Achievement checks are **pure functions** over an `AchievementContext` (today, yesterday, week aggregate, history, profile, settings).
4. Unlocked achievements trigger notifications (once — the `seen` flag is flipped by the UI celebration or lazily by the worker), then a roast line per achievement.

XP comes from challenges, streaks, achievements and a daily first-activity bonus — **never** from raw tracked minutes.

---

## Demo / preview mode

`isExtensionContext()` gates every `chrome.*` call. Outside an extension context (any static web server) the app boots with a deterministic sample-data fixture and a clear "preview mode" label. This single mechanism powers:

- the live demo on GitHub Pages (`abolfazlrwm.github.io/tabah`),
- all product screenshots in `docs/screenshots/`.

The product itself never generates fake usage data; the fixture lives only in the preview path (`src/store` demo fixture).

---

## Build & packaging

```
tsc -b                          # strict typecheck, project references
vite build                      # dashboard + popup (extension pages)
vite build --config vite.background.config.ts   # single-file service worker
node scripts/verify-build.mjs   # manifest ↔ assets ↔ self-contained SW validation
node scripts/pack-zip.mjs       # dist/ → release/tabah-v<version>.zip
```

CI (`ci.yml`) runs typecheck → lint → `test:coverage` (scoped to `src/`) → build → verify on every push and PR. Pushing an annotated `vX.Y.Z` tag triggers `release.yml`: full quality gate → build → verify → ZIP → GitHub Release with notes extracted from the CHANGELOG.

---

## Testing map

The suite is 137 tests across 9 files (`tests/`), mirroring the core's module boundaries:

| Test file | Covers |
| --- | --- |
| `tracker.test.ts` | Segment transitions, recovery, caps, evidence window, idempotence |
| `time.test.ts` | Local-day math, midnight splitting, formatting |
| `urls.test.ts` | Hostname extraction, exclusion lists (the privacy choke point) |
| `storage.test.ts` | Load/validate/migrate, mutation helpers |
| `aggregations.test.ts` | Daily/weekly/monthly roll-ups |
| `gamification.test.ts` | XP, challenges, streaks, achievements |
| `roast.test.ts` | Roast generation from real stats, intensity levels |
| `transfer.test.ts` | Export bundles, strictly-validated import (replace/merge) |
| `ui.test.tsx` | Dashboard/popup rendering (jsdom + testing-library) |

The engine's 100% line coverage claim covers `src/core` tracking logic; `npm run test:coverage` reports the per-module table reproduced in the README.
