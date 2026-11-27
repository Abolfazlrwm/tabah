# Changelog

All notable changes to TABAH! are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project versions with [Semantic Versioning](https://semver.org/).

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
