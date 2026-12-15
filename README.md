# TABAH!

![TABAH! — your browser knows what you did today](docs/banner.svg)

**English** | [فارسی](README.fa.md)

[![CI](https://github.com/Abolfazlrwm/tabah/actions/workflows/ci.yml/badge.svg)](https://github.com/Abolfazlrwm/tabah/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Abolfazlrwm/tabah/actions/workflows/codeql.yml/badge.svg)](https://github.com/Abolfazlrwm/tabah/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/Abolfazlrwm/tabah?display_name=tag&label=release&logo=github)](https://github.com/Abolfazlrwm/tabah/releases/latest)
[![License](https://img.shields.io/github/license/Abolfazlrwm/tabah?color=blue)](LICENSE)
[![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/develop/concepts/mv3-overview)

A Chrome extension that tells you where your day online actually went — and has opinions about it.

TABAH! counts the time you spend on each site, shows it in a proper dashboard, and roasts you with your own numbers. There's a pixel owl, XP, achievements and daily challenges. There's no account and no server: everything stays in your browser.

**[Try the live demo](https://abolfazlrwm.github.io/tabah/)** (sample data, nothing to install) · [Download](https://github.com/Abolfazlrwm/tabah/releases/latest)

| Popup | Dashboard |
| --- | --- |
| ![Popup](docs/screenshots/popup.png) | ![Overview](docs/screenshots/dashboard-overview.png) |

<details>
<summary>More screenshots</summary>

| Websites | Insights |
| --- | --- |
| ![Websites](docs/screenshots/dashboard-websites.png) | ![Insights](docs/screenshots/dashboard-insights.png) |

| Achievements | Settings |
| --- | --- |
| ![Achievements](docs/screenshots/dashboard-achievements.png) | ![Settings](docs/screenshots/dashboard-settings.png) |

| In Persian (فارسی), right to left |
| --- |
| ![The dashboard in Persian](docs/screenshots/fa/dashboard-overview.png) |

Screenshots use the demo's sample data. The installed extension only ever shows your own browsing.
</details>

## What it does

**A day boundary in practice:** 30 minutes of focused activity from 23:45 to
00:15 counts as 15 minutes on each local day. An open but inactive tab does
not get the whole interval. [Midnight tests](tests/time.test.ts) · [Clock stress tests](tests/clock-stress.test.ts)

**Honest numbers.** Only the active tab in the focused window counts. Tracking pauses when you switch apps, lock the screen or walk away — but a video or a call you're actually watching keeps counting. Sleep, crashes and restarts never leak phantom hours into your stats.

**Daily limits.** Give a site a budget ("YouTube: 1 hour a day"). You get one heads-up when you cross it, and the popup shows how close you are. Nothing gets blocked; you're an adult.

**At a glance.** Today's total sits on the toolbar icon. The popup is a one-screen report card; the dashboard has daily history, per-site rankings, weekday rhythm, an hour-by-hour heatmap of when you're online, and streaks.

**Roasts from real data.** Every number in a joke comes from your stats. Pick gentle, savage or nuclear.

**A game that doesn't reward binging.** XP comes from challenges, streaks and achievements — never from minutes online. Using less internet than yesterday is an achievement.

**Yours, and only yours.** Only hostnames are stored — never full URLs, page content or anything you type. Exclude a site (paste a link or type a domain) and optionally erase its history. Export and import your data as JSON.

**English and Persian.** The interface follows your browser's language, or pick one in Settings. Persian gets a proper right-to-left layout, Persian digits, Solar Hijri dates, a Saturday-first week and roasts written for Persian readers — including the sites they actually use.

## Install

**From a release (no build):** download `tabah-v*.zip` from the [latest release](https://github.com/Abolfazlrwm/tabah/releases/latest), unzip it, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the unzipped folder.

**From source** (Node.js 20+):

```bash
npm install
npm run build        # → dist/
```

Then load `dist/` with **Load unpacked**. Works in Chrome, Edge, Brave and other Chromium browsers (110+).

## Privacy

| Stored | Never stored |
| --- | --- |
| Hostname, time and visit count per day | Full URLs, paths, query strings |
| Your settings, XP and achievements | Page content, form input, passwords |
| | Anything from incognito windows |

Data lives in `chrome.storage.local` on your device. No analytics, no crash reporting, no network requests. **Settings → Your data** lets you export everything, import it elsewhere, or delete it.

### Permissions

| Permission | Used for |
| --- | --- |
| `tabs` | Reading the active tab's hostname, and whether it's playing audio |
| `storage` | Keeping your stats on this device |
| `alarms` | A 30-second heartbeat, so time is counted correctly while Chrome suspends the extension |
| `idle` | Pausing when you're away or the screen is locked |
| `notifications` | Daily-limit and achievement alerts (achievement alerts can be turned off) |
| `favicon` | Site icons from Chrome's local cache |

No host permissions, no content scripts, no remote code.

## FAQ

**Does it slow the browser down?** No. The background worker sleeps between events; the dashboard only loads when you open it.

**What about watching videos without touching the mouse?** That counts — as long as the tab is playing sound you can hear (a muted tab doesn't count). You can switch this off in Settings.

**Can I trust the numbers after my laptop slept?** Yes. Time is only credited up to the last sign of activity, and the tracking engine is covered by tests for sleep, clock changes, daylight saving and racing events.

**How do I delete everything?** Settings → *Reset all usage data*, or remove the extension.

**How do I switch the language?** Settings → *Appearance* → *Language*. *Automatic* follows the browser.

## Development

```bash
npm install
npm run dev          # rebuild dist/ on change, then reload the extension
npm test             # unit tests (vitest)
npm run lint && npm run typecheck
npm run build && npm run smoke && npm run a11y && npm run e2e   # real-browser checks
```

Opening `dist/src/dashboard/index.html` from any static server runs the UI in preview mode with sample data — handy for UI work. More in [DEVELOPMENT.md](docs/DEVELOPMENT.md); how the tracking engine works is in [ARCHITECTURE.md](docs/ARCHITECTURE.md).

Built with React 18, TypeScript, Tailwind CSS, Zustand, Recharts and Vite. Tested with Vitest, fast-check, Playwright and axe-core.

## Roadmap

- [x] Persian UI, right to left
- [ ] More languages
- [x] Hour-by-hour heatmap
- [ ] Focus sessions with a timer
- [ ] Firefox version

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Please report security problems privately ([SECURITY.md](SECURITY.md)).

## License

[MIT](LICENSE)
