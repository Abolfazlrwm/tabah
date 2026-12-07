## Summary

<!-- What does this PR change and why? One or two sentences. -->

## Type of change

- [ ] 🐛 Bug fix (non-breaking, fixes an issue)
- [ ] ✨ New feature (non-breaking)
- [ ] 💥 Breaking change (fix or feature that changes existing behavior)
- [ ] 📝 Documentation
- [ ] 🔧 Build / tooling / CI

## Checklist

- [ ] `npm run typecheck` passes (strict, no emit)
- [ ] `npm run lint` passes
- [ ] `npm run test` passes (and `npm run test:coverage` keeps every per-file floor)
- [ ] `npm run build && npm run verify` passes (dist/ is valid and self-contained)
- [ ] New user-facing text is in `src/i18n/en.ts` **and** `src/i18n/fa.ts` (no literals in components)
- [ ] UI changes checked in both languages (Persian is right-to-left) and both themes
- [ ] Privacy unchanged: hostnames only, everything stays in `chrome.storage.local`,
      no new permissions, no remote code

## Screenshots

<!-- If the PR touches UI, attach before/after screenshots (preview mode is fine). -->
