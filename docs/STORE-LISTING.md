# Chrome Web Store listing — TABAH!

Everything the Web Store dashboard asks for, in one place, prepared from the real implementation (source files, not guesses). The official ZIP is already store-ready: `manifest.json` at the archive root, 17 files, no dev artifacts, no source maps.

## 1. Item identity

| Field | Value |
| --- | --- |
| Name | `TABAH!` — must stay identical to `manifest.json` → `"name": "TABAH!"` |
| Version | comes from the manifest (`1.3.0`); update via the release pipeline, never by hand |
| Category | Productivity |
| Languages | English, فارسی — in-app language switch, RTL-aware (no `_locales/` bundles; the manifest intentionally carries no `default_locale`) |
| Manifest key limits | `minimum_chrome_version: 110` → store minimum OS support is unaffected |

## 2. Summary (≤ 132 characters — currently 117)

```
Your browser knows what you did today. A funny, privacy-first time tracker with roasts, XP and a mascot. 100% local.
```

## 3. Description (the long listing text)

```
Your browser knows what you did today — and now it will tell you, with jokes.

TABAH! is a local-first time tracker for Chrome. It quietly measures how much
time you give to each site, then shows up once a day with your report card:
site totals, a daily verdict, and the occasional roast you probably deserved.

• Report card in the popup — today's sites, time per site, a verdict
• Full dashboard — day switcher, site rankings, charts, achievements
• Roasts & verdicts — honest, funny, occasionally painful
• XP, levels and achievements — watching memes is now "grinding", technically
• A tiny mascot who watches you procrastinate (and judges, softly)
• Light & dark themes, English & فارسی, RTL-aware
• Works fully offline — no account, no server, no analytics, ever

Privacy, for real this time:
TABAH! has no host permissions — it cannot read any page's content. All data
lives in Chrome's local storage on your machine. Uninstall and it is gone.
There is no backend, no account and nothing to leak.

Manifest V3 · MIT licensed · source code on GitHub.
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
| `tabs` | Reads the URL and title of the *active, last-focused* tab to attribute browsing time per site, and opens the dashboard. Tab content is never read, and no tab data is transmitted anywhere. |
| `alarms` | A 30-second heartbeat alarm (`tabah-heartbeat`) wakes the MV3 service worker so usage segments are flushed even after Chrome suspends it. |
| `idle` | Detects when the user is away or no Chrome window is focused, so unattended time is never credited to any site. |
| `favicon` | Renders site icons in the dashboard through Chrome's own local `_favicon` API — icons are served by the browser itself, not fetched by the extension. |
| `notifications` | Shows a lightweight notification when an achievement is unlocked. |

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
