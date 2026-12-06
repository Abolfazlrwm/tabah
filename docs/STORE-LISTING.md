# Chrome Web Store listing — TABAH!

Everything the Web Store dashboard asks for, in one place, prepared from the real implementation (source files, not guesses). The official ZIP is already store-ready: `manifest.json` at the archive root, no dev artifacts, no source maps.

## 1. Item identity

| Field | Value |
| --- | --- |
| Name | `TABAH!` — must stay identical to `manifest.json` → `"name": "TABAH!"` |
| Version | comes from the manifest; set by the release pipeline, never by hand |
| Category | Productivity |
| Languages | English (the UI is English-only for now; no `_locales/` bundles, so the manifest carries no `default_locale`) |
| Manifest key limits | `minimum_chrome_version: 110` → store minimum OS support is unaffected |

## 2. Summary (≤ 132 characters — currently 117)

```
Your browser knows what you did today. A funny, privacy-first time tracker with roasts, XP and a mascot. 100% local.
```

## 3. Description (the long listing text)

```
Your browser knows what you did today — and now it will tell you.

TABAH! measures how much time you spend on each site and shows it back to
you: a one-screen report card in the popup, a full dashboard with history
and rankings, and a roast written from your own numbers.

• Honest tracking — only the tab you're looking at counts; it pauses when
  you're away, keeps counting a video you're actually watching, and never
  books sleep or restarts as browsing
• Daily limits — give a site a budget and get one heads-up when you pass it
• Today's total on the toolbar icon
• Dashboard — daily history, site rankings, weekday rhythm, streaks
• Roasts in three strengths, a tiny pixel owl, XP and achievements that
  reward balance, not binging
• Exclude any site and erase its history; export or import your data
• Light and dark themes

Private by design: TABAH! stores only hostnames and times, never page
content or full URLs. It has no host permissions, makes no network
requests and has no account or server. Uninstall it and the data is gone.

Manifest V3 · open source (MIT) · github.com/Abolfazlrwm/tabah
```

## 4. Screenshots (1280×800 — the store's required size)

Ready-made, brand-consistent, generated from the real UI:

| File | Shows |
| --- | --- |
| `landing/assets/store/shot-popup.png` | popup report card |
| `landing/assets/store/shot-dashboard.png` | full dashboard, day at a glance |
| `landing/assets/store/shot-achievements.png` | achievements panel |

Upload all three (the store accepts up to 5; these three cover the core loop).
The 128×128 listing icon is `icons/icon128.png` from the same ZIP.

## 5. Privacy tab answers (the part reviewers actually check)

**Single purpose (≤ 475 chars):**

```
TABAH! tracks how much time you spend in each browser tab and turns it into a
local, gamified report card — daily totals, verdicts, XP and achievements.
It runs entirely on your device.
```

**Permission justifications:**

| Permission | Truthful justification (source-verified) |
| --- | --- |
| `storage` | Stores all usage data, settings and gamification state locally in `chrome.storage`. Nothing is written outside the browser profile and nothing leaves the device. |
| `tabs` | Reads the URL of the *active, last-focused* tab (reduced to its hostname immediately) and whether that tab is playing audio, to attribute browsing time per site; also opens the dashboard. Page content is never read, and no tab data is transmitted anywhere. |
| `alarms` | A 30-second heartbeat alarm (`tabah-heartbeat`) wakes the MV3 service worker so usage segments are flushed even after Chrome suspends it. |
| `idle` | Detects when the user is away or no Chrome window is focused, so unattended time is never credited to any site. |
| `favicon` | Renders site icons in the dashboard through Chrome's own local `_favicon` API — icons are served by the browser itself, not fetched by the extension. |
| `notifications` | Shows a notification when a user-set daily site limit is reached, and (optionally) when an achievement is unlocked. |

**Data-disclosure questionnaire:**

- Does this item collect or use user data? → **No.** All tracking data stays in local `chrome.storage`; there is no transmission, no remote storage, no analytics and no third-party sharing — ever.
- Certified compliance statements (sale of data, ads-related use, etc.) → all **No**.

This is the extension's strongest review position: no host permissions, no
remote code, no network access at all — the review scope is minimal.

## 6. Upload checklist

1. [ ] Register a Chrome Web Store developer account (one-time $5 fee, Google).
2. [ ] Download the release ZIP: `github.com/Abolfazlrwm/tabah/releases/latest` → `tabah-vX.Y.Z.zip` (already verified store-ready).
3. [ ] *Store listing*: paste name / summary / description from §1–3, upload the three screenshots from §4 and `icon128.png`.
4. [ ] *Privacy tab*: paste the single purpose and the six justifications from §5; answer the data questionnaire with **No** everywhere.
5. [ ] *Distribution*: Public. Visibility can start as staged ("Public → changes need approval") for the first version.
6. [ ] Submit for review. Expect a light review (no host permissions, no remote code).
7. [ ] After approval: never hand-edit the ZIP. Bump the version in the repo (`CHANGELOG.md` + `package.json` + `manifest.json`), push the annotated tag — the release pipeline builds and verifies the store-ready ZIP automatically.

## 7. Version updates in the store

Every published tag produces a fresh store-ready ZIP. Store-side, "Upload new package → replace" with that ZIP and re-use the screenshots unless the UI changed. Keep the store description in sync with the CHANGELOG entries of the shipped version.
