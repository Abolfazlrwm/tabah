/**
 * TABAH! — URL & domain utilities.
 *
 * PRIVACY RULE (enforced here, the single choke point for domains):
 *   - Only bare hostnames are ever extracted and stored.
 *   - Paths, query strings, fragments and credentials are discarded.
 *   - Excluded domains (including `*.sub` wildcards) never produce stats.
 */

const SPECIAL_SCHEMES = new Set([
  'chrome',
  'chrome-extension',
  'about',
  'edge',
  'brave',
  'opera',
  'devtools',
  'view-source',
  'file',
]);

/** Non-trackable destinations: new tab, chrome internals, extension pages, files. */
export function isTrackableUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl) return false;
  if (rawUrl.startsWith('chrome://newtab') || rawUrl.startsWith('chrome://new-tab-page'))
    return false;
  const scheme = rawUrl.split(':')[0]?.toLowerCase() ?? '';
  if (SPECIAL_SCHEMES.has(scheme)) return false;
  return scheme === 'http' || scheme === 'https';
}

/**
 * Extract the bare hostname from a URL.
 * Returns lowercase hostname without `www.`, or null when not trackable.
 * Anything that fails to parse is not tracked.
 */
export function extractDomain(rawUrl: string | undefined | null): string | null {
  if (!rawUrl || !isTrackableUrl(rawUrl)) return null;
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase();
    if (!host || host === 'localhost' || isIpHost(host)) return null;
    return stripWww(host);
  } catch {
    return null;
  }
}

function isIpHost(host: string): boolean {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.startsWith('[');
}

function stripWww(host: string): string {
  return host.startsWith('www.') ? host.slice(4) : host;
}

/** A friendly display name: `mail.google.com` -> `Google Mail`, fallback to host. */
export function domainDisplayName(domain: string): string {
  const base = domain.split('.').slice(0, -1).join(' ') || domain;
  const known: Record<string, string> = {
    youtube: 'YouTube',
    github: 'GitHub',
    'stack overflow': 'Stack Overflow',
    linkedin: 'LinkedIn',
    instagram: 'Instagram',
    facebook: 'Facebook',
    twitter: 'X / Twitter',
    x: 'X / Twitter',
    reddit: 'Reddit',
    tiktok: 'TikTok',
    netflix: 'Netflix',
    twitch: 'Twitch',
    gmail: 'Gmail',
    whatsapp: 'WhatsApp',
    discord: 'Discord',
    spotify: 'Spotify',
    chatgpt: 'ChatGPT',
    openai: 'OpenAI',
    amazon: 'Amazon',
    notion: 'Notion',
    figma: 'Figma',
    'amazon web services': 'AWS',
  };
  if (known[base]) return known[base];
  if (base) {
    return base
      .split(' ')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  return domain;
}

/**
 * Match a domain against the exclusion list.
 * Patterns: exact host (`youtube.com`) or wildcard subdomains (`*.google.com`
 * matches `mail.google.com` but not `google.com` itself). Matching is on the
 * full host including subdomains: `mail.google.com` matches `google.com` too
 * (subdomains of an excluded host are excluded).
 */
export function isExcluded(domain: string | null, excludedSites: string[]): boolean {
  if (!domain) return false;
  const host = stripWww(domain.toLowerCase());
  for (const raw of excludedSites) {
    const pattern = stripWww(raw.trim().toLowerCase());
    if (!pattern) continue;
    if (pattern.startsWith('*.')) {
      const base = pattern.slice(2);
      if (host === base || host.endsWith(`.${base}`)) return true;
    } else if (host === pattern || host.endsWith(`.${pattern}`)) {
      return true;
    }
  }
  return false;
}

/** Colour used for letter avatars / charts when a favicon is unavailable. */
export function domainColor(domain: string): string {
  const palette = [
    '#c46d22',
    '#8fb573',
    '#4e988c',
    '#df7a56',
    '#dfb64f',
    '#9c6b8e',
    '#6b8f71',
    '#c9a26b',
    '#a84e32',
    '#6a8ea8',
  ];
  let h = 0;
  for (let i = 0; i < domain.length; i++) h = (h * 31 + domain.charCodeAt(i)) >>> 0;
  return palette[h % palette.length] as string;
}

/**
 * URL for the site favicon using Chrome's local `_favicon` API.
 * Only hostnames are embedded — no path/query data is exposed to the page.
 * Returns null in demo mode (no extension context) so callers can fall back
 * to a letter avatar.
 */
export function faviconUrl(domain: string, size = 32): string | null {
  if (typeof chrome === 'undefined' || !chrome.runtime?.getURL) return null;
  return `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(`https://${domain}`)}&size=${size}`;
}
