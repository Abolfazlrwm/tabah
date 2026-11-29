# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| latest tagged release (v1.2.x and later) | ✅ |
| older tagged releases | ❌ — please update |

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
