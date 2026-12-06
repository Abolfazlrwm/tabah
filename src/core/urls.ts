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
    // `example.com.` (fully-qualified) is the same site as `example.com`.
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (!host || host === 'localhost' || isIpHost(host) || !isValidHostname(host)) return null;
    return stripWww(host);
  } catch {
    return null;
  }
}

/** One DNS label: 1–63 chars, alphanumeric edges (underscore tolerated, as browsers do). */
const HOST_LABEL = /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/;

/**
 * The single definition of a storable hostname, shared by the tracker's
 * extraction path and the storage sanitizer — they must never disagree, or
 * recorded time is silently dropped on the next load. Accepts punycode
 * (`xn--…`, i.e. every internationalized domain/TLD) and single-label
 * intranet hosts; expects lower-case input.
 */
export function isValidHostname(host: string): boolean {
  if (host.length === 0 || host.length > 253) return false;
  return host.split('.').every((label) => HOST_LABEL.test(label));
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

/**
 * Normalize what a user typed or pasted into the exclusion box.
 * Accepts `example.com`, `*.example.com`, full URLs (`https://www.x.com/a?b`),
 * hosts with ports or paths, and internationalized names (`пример.рф` →
 * punycode, the form the tracker records). Returns the canonical pattern, or
 * null when it cannot name a host.
 */
export function normalizeExclusionPattern(input: string): string | null {
  let value = input.trim().toLowerCase();
  if (!value) return null;
  const wildcard = value.startsWith('*.');
  if (wildcard) value = value.slice(2);
  if (value.includes('*')) return null;
  let host: string;
  try {
    host = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(value) ? value : `http://${value}`).hostname;
  } catch {
    return null;
  }
  host = stripWww(host.replace(/\.$/, ''));
  if (!host || isIpHost(host) || !isValidHostname(host)) return null;
  return wildcard ? `*.${host}` : host;
}
