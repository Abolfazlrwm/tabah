# Contributing to TABAH!

Thanks for wanting to make the internet's most honest usage tracker better. A few ground rules keep it that way.

## Ground rules

1. **Privacy is non-negotiable.** No new permissions without an overwhelming reason and a written justification in the README. Never read page content, full URLs, form data or anything typed. Never add network calls, telemetry or remote code.
2. **Roasts use real data only.** Any number shown to the user must come from stored statistics. The test suite enforces this (`tests/roast.test.ts` — the honesty invariant). Keep it passing.
3. **Gamification must not reward binging.** XP comes from challenges, streaks, achievements and healthy behaviour — never per-minute of browsing.
4. **The tracking engine stays chrome-free.** `src/background/tracker.ts` and everything in `src/core/` must not import `chrome.*` directly; the service-worker shell translates events into plain calls. This keeps the state machine unit-testable.
5. **No placeholder functionality.** Buttons work, charts are fed real aggregates, empty states explain themselves.
6. **Every word on screen is translatable.** User-facing text goes through `src/i18n` in English *and* Persian — no string literals in components, no "day(s)". See [Text and translations](docs/DEVELOPMENT.md#text-and-translations).

## Development workflow

```bash
npm install
npm run dev        # watch build → reload the unpacked extension in Chrome
npm run test       # vitest suite (must pass before every commit)
npm run lint       # eslint
npm run typecheck  # strict tsc
npm run build && npm run verify   # production build + dist validation
```

- Branch from `main`, keep PRs focused, and follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat(tracking): …`, `fix(storage): …`, `test(roast): …`).
- Tests are mandatory for anything touching `src/core/` or `src/background/`. A new persisted field that the sanitizers can default (a new setting, say) needs no migration. Changing the meaning or shape of stored data does: bump the schema version and add a migration in `src/core/storage.ts` — plus a test.
- New UI should reuse the design tokens in `src/styles/tokens.css` / `tailwind.config.ts` rather than raw hex values, and must have loading, empty and error states.
- CI runs on every PR and push to `main` (typecheck · lint · format check · tests with coverage floors · build · verify · real-browser smoke, a11y and e2e). Run `npm run format` before committing. A green checkmark is required to merge.
- Please note that this project is released with a [Code of Conduct](CODE_OF_CONDUCT.md) — by participating you agree to uphold it.

## Releases

Maintainers bump the version in `package.json` + `public/manifest.json`, add the `CHANGELOG.md` section, then push an annotated tag `vX.Y.Z`. The **Release workflow** takes it from there: it runs the full quality gate, builds, verifies, packages the ZIP (`npm run zip`) and publishes the GitHub release with the extracted CHANGELOG notes — no manual uploads.
