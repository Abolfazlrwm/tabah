/**
 * Human-readable names for hostnames.
 *
 * `mail.google.com` should read "Gmail", not "Mail Google"; an IDN like
 * `xn--mgbaam7a8h.xn--mgberp4a5d4ar` should read in its own script. Display
 * only: stored data always keeps the raw hostname.
 */

/** Exact hosts whose product name differs from their domain. */
const HOSTS: Record<string, string> = {
  'mail.google.com': 'Gmail',
  'docs.google.com': 'Google Docs',
  'drive.google.com': 'Google Drive',
  'calendar.google.com': 'Google Calendar',
  'meet.google.com': 'Google Meet',
  'maps.google.com': 'Google Maps',
  'news.google.com': 'Google News',
  'photos.google.com': 'Google Photos',
  'translate.google.com': 'Google Translate',
  'scholar.google.com': 'Google Scholar',
  'gemini.google.com': 'Gemini',
  'chat.openai.com': 'ChatGPT',
  'platform.openai.com': 'OpenAI Platform',
  'news.ycombinator.com': 'Hacker News',
  'music.youtube.com': 'YouTube Music',
  'studio.youtube.com': 'YouTube Studio',
  'web.whatsapp.com': 'WhatsApp',
  'web.telegram.org': 'Telegram',
  'open.spotify.com': 'Spotify',
  'outlook.live.com': 'Outlook',
  'outlook.office.com': 'Outlook',
  'teams.microsoft.com': 'Microsoft Teams',
  'console.aws.amazon.com': 'AWS Console',
  'mail.yahoo.com': 'Yahoo Mail',
  'gist.github.com': 'GitHub Gist',
  'docs.github.com': 'GitHub Docs',
  'old.reddit.com': 'Reddit',
};

/** Second-level labels whose brand spelling isn't plain capitalization. */
const BRANDS: Record<string, string> = {
  youtube: 'YouTube',
  github: 'GitHub',
  gitlab: 'GitLab',
  stackoverflow: 'Stack Overflow',
  stackexchange: 'Stack Exchange',
  linkedin: 'LinkedIn',
  tiktok: 'TikTok',
  twitter: 'X / Twitter',
  x: 'X / Twitter',
  whatsapp: 'WhatsApp',
  chatgpt: 'ChatGPT',
  openai: 'OpenAI',
  duckduckgo: 'DuckDuckGo',
  imdb: 'IMDb',
  paypal: 'PayPal',
  soundcloud: 'SoundCloud',
  wordpress: 'WordPress',
  ycombinator: 'Y Combinator',
  bbc: 'BBC',
  cnn: 'CNN',
  aws: 'AWS',
  varzesh3: 'Varzesh3',
  digikala: 'Digikala',
  snapp: 'Snapp',
  eitaa: 'Eitaa',
};

/** Subdomains that carry no meaning for the reader. */
const NOISE = new Set([
  'www',
  'm',
  'mobile',
  'en',
  'app',
  'web',
  'home',
  'login',
  'accounts',
  'account',
]);

/** Public suffixes with two labels (common ones; the rest fall back gracefully). */
const TWO_LEVEL = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'com.au',
  'net.au',
  'org.au',
  'co.jp',
  'co.kr',
  'co.in',
  'co.nz',
  'co.za',
  'com.br',
  'com.tr',
  'com.cn',
  'com.mx',
  'com.ar',
  'co.ir',
  'ac.ir',
  'org.ir',
  'gov.ir',
  'id.ir',
  'net.ir',
  'sch.ir',
]);

export function siteName(host: string): string {
  const domain = host.toLowerCase().replace(/^www\./, '');
  const known = HOSTS[domain];
  if (known) return known;

  const labels = domain.split('.').map(decodeLabel);
  const suffixSize = labels.length > 2 && TWO_LEVEL.has(labels.slice(-2).join('.')) ? 2 : 1;
  if (labels.length <= suffixSize) return titleCase(labels.join('.'));

  const base = labels[labels.length - suffixSize - 1] as string;
  const brand = BRANDS[base] ?? titleCase(base);
  const sub = labels.slice(0, labels.length - suffixSize - 1).find((l) => !NOISE.has(l));
  return sub ? `${brand} ${titleCase(sub)}` : brand;
}

function titleCase(label: string): string {
  return label
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function decodeLabel(label: string): string {
  if (!label.startsWith('xn--')) return label;
  try {
    return punycodeDecode(label.slice(4));
  } catch {
    return label;
  }
}

/** RFC 3492 decoder (decode only — enough to show IDNs in their own script). */
function punycodeDecode(input: string): string {
  const base = 36;
  const tMin = 1;
  const tMax = 26;
  const skew = 38;
  const damp = 700;
  const output: number[] = [];
  const delimiter = input.lastIndexOf('-');
  for (let j = 0; j < Math.max(delimiter, 0); j++) output.push(input.charCodeAt(j));

  const adapt = (delta: number, numPoints: number, first: boolean) => {
    let d = first ? Math.floor(delta / damp) : delta >> 1;
    d += Math.floor(d / numPoints);
    let k = 0;
    while (d > ((base - tMin) * tMax) >> 1) {
      d = Math.floor(d / (base - tMin));
      k += base;
    }
    return k + Math.floor(((base - tMin + 1) * d) / (d + skew));
  };
  const digit = (c: number) => {
    // Input is lower-cased before decoding, so only 0-9 and a-z can occur.
    if (c >= 48 && c <= 57) return c - 22;
    if (c >= 97 && c <= 122) return c - 97;
    throw new RangeError('invalid punycode');
  };

  let n = 128;
  let i = 0;
  let bias = 72;
  for (let pos = delimiter > 0 ? delimiter + 1 : 0; pos < input.length;) {
    const oldi = i;
    let w = 1;
    for (let k = base; ; k += base) {
      if (pos >= input.length) throw new RangeError('truncated punycode');
      const d = digit(input.charCodeAt(pos++));
      i += d * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (d < t) break;
      w *= base - t;
    }
    bias = adapt(i - oldi, output.length + 1, oldi === 0);
    n += Math.floor(i / (output.length + 1));
    i %= output.length + 1;
    output.splice(i++, 0, n);
  }
  return String.fromCodePoint(...output);
}
