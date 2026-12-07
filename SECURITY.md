# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| the latest release | ✅ |
| older releases | ❌ — please update first |

## Reporting a vulnerability

TABAH! is a local-only Chrome extension: it has no server, no account system and no
network code beyond reading the active tab's URL in your own browser. Still, if you
found a real vulnerability (for example a way the extension could read more than the
hostname, exfiltrate data, or a supply-chain issue in the build), please report it
**privately** — do not open a public issue:

1. Go to the repository's **Security** tab and use
   **“Report a vulnerability”** (GitHub private vulnerability reporting), or
2. contact the maintainer [@Abolfazlrwm](https://github.com/Abolfazlrwm) directly.

You will get a response within a few days. If the report is confirmed, a patched
version is released and you are credited (unless you prefer to stay anonymous).

## How the extension is hardened

- **No network, no host permissions.** The manifest asks for no host access and the
  code makes no requests; fonts and icons ship inside the package.
- **A strict page policy.** Extension pages run under
  `script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`.
  `npm run verify` fails a build that loosens it, and the browser smoke test fails on any
  policy violation a page reports.
- **No HTML sinks.** Everything renders through React; ESLint rejects `innerHTML`,
  `outerHTML`, `insertAdjacentHTML` and `dangerouslySetInnerHTML` in `src/`.
- **Untrusted input is validated at the edge.** Stored data, imported files and messages
  to the service worker pass strict sanitizers (prototype-shaped keys, hostnames, number
  ranges, sizes) before anything is stored or acted on — see `tests/hostnames.test.ts`,
  `tests/messages.test.ts`, `tests/transfer.test.ts` and the property tests.
- **Supply chain.** CodeQL (security-extended queries) scans the TypeScript and the
  workflows on every pull request and weekly; GitHub Actions are pinned to commit SHAs
  with least-privilege tokens and no persisted credentials; `npm audit` gates CI;
  Dependabot alerts, security updates and version updates are on; secret scanning with
  push protection is enabled.

## What is in scope

- Anything that lets the extension read or store more than hostnames per local day
- `chrome.storage.local` data being sent anywhere (there is no network code, so any
  path that introduces one is critical)
- Manifest V3 permission or CSP issues, remote-code execution, supply-chain attacks
  through npm dependencies or the build scripts

## What is not in scope

- "The extension tracks my browsing" — it does, locally, and it's the whole point;
  see the README's [Privacy](README.md#privacy) section and the Settings → Privacy panel.
- Exclusions or tracking-accuracy questions — those are regular issues.
