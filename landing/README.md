# TABAH! — marketing landing page

A zero-build, single-file landing page for TABAH! — plain HTML + CSS, no framework, no JS, no external dependencies. Deployed anywhere static, it links to the [GitHub repo](https://github.com/Abolfazlrwm/tabah), the [live preview demo](https://abolfazlrwm.github.io/tabah/) and the [releases](https://github.com/Abolfazlrwm/tabah/releases/latest).

## Deploy to Vercel (recommended way — no tokens, no CLI)

1. Push this repository to GitHub (or fork it).
2. Go to [vercel.com/new](https://vercel.com/new) and **import the `Abolfazlrwm/tabah` repository** (Vercel will ask to install its GitHub App — that is the official, token-free connection).
3. In *Root Directory*, choose **`landing`**. Framework preset: **Other**. Nothing else to configure — then **Deploy**.

Vercel now auto-deploys the landing page on every push to `main`. No Personal Access Token is ever involved, which is exactly why this flow is preferred: nothing can leak.

## CI auto-deploy (alternative)

The repo ships `.github/workflows/deploy-landing.yml`: it deploys `landing/` to the production of the `tabah-landing` project on every push that touches the folder, and skips itself until configured. Two ways to turn it on:

- **Actions secret** (works immediately): create a token at vercel.com → Account Settings → Tokens (create it in the dashboard — never paste tokens into chat), then add it in GitHub → repo → Settings → Secrets and variables → Actions → *New repository secret*, name `VERCEL_TOKEN`. `landing/.vercel/project.json` pins the target project (identifiers only, no secrets).
- **GitHub App** (zero tokens): install the [Vercel GitHub App](https://vercel.com/dashboard) on the account and connect this repository — the native integration then handles deploys itself and the workflow can be removed.

## Deploy anywhere else

The `landing/` folder is plain static files:

```bash
# any static host, e.g.:
npx serve landing
# or copy landing/ to Netlify / Cloudflare Pages / your nginx root
```

## Notes

- `vercel.json` adds security headers and asset caching; it is ignored by non-Vercel hosts.
- Screenshots and the banner live in `landing/assets/` — keep the folder together when copying. The screenshots, the Web Store frames (`assets/store/`, Persian set in `assets/store/fa/`) and the social preview are generated from the real build: `npm run build && npm run screenshots` in the repository root.
- After deploying, add the URL to the README's ecosystem links and to the repository homepage if you prefer it over the GitHub Pages demo.
