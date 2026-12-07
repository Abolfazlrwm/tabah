import { describe, expect, it } from 'vitest';
import { domainDisplayName, extractDomain, isExcluded, isTrackableUrl } from '../src/core/urls';

describe('extractDomain — the privacy choke point', () => {
  it('extracts bare hostnames and strips www', () => {
    expect(extractDomain('https://www.youtube.com/watch?v=abc')).toBe('youtube.com');
    expect(extractDomain('http://GitHub.com/pulse')).toBe('github.com');
    expect(extractDomain('https://mail.google.com/u/0/inbox')).toBe('mail.google.com');
  });

  it('NEVER keeps paths, query strings, fragments or credentials', () => {
    const d = extractDomain('https://example.com/some/private/path?q=secret#fragment');
    expect(d).toBe('example.com');
    expect(d).not.toContain('secret');
  });

  it('rejects non-trackable destinations', () => {
    expect(extractDomain('chrome://new-tab-page')).toBeNull();
    expect(extractDomain('chrome://settings')).toBeNull();
    expect(extractDomain('about:blank')).toBeNull();
    expect(extractDomain('chrome-extension://abcdef/popup.html')).toBeNull();
    expect(extractDomain('file:///home/user/secret.txt')).toBeNull();
    expect(extractDomain(undefined)).toBeNull();
    expect(extractDomain('')).toBeNull();
    expect(extractDomain('not a url')).toBeNull();
  });

  it('rejects localhost and raw IPs', () => {
    expect(extractDomain('http://localhost:3000/dashboard')).toBeNull();
    expect(extractDomain('http://127.0.0.1:8080')).toBeNull();
    expect(extractDomain('http://192.168.1.10/admin')).toBeNull();
  });
});

describe('isTrackableUrl', () => {
  it('allows http(s) only', () => {
    expect(isTrackableUrl('https://example.com')).toBe(true);
    expect(isTrackableUrl('http://example.com')).toBe(true);
    expect(isTrackableUrl('chrome://version')).toBe(false);
    expect(isTrackableUrl('about:blank')).toBe(false);
    expect(isTrackableUrl(null)).toBe(false);
  });

  it('explicitly excludes the new tab page even inside chrome scheme checks', () => {
    expect(isTrackableUrl('chrome://newtab')).toBe(false);
    expect(isTrackableUrl('chrome://new-tab-page/')).toBe(false);
  });
});

describe('isExcluded — wildcard + subdomain semantics', () => {
  const list = ['youtube.com', '*.google.com', 'bank.com'];

  it('matches exact hosts', () => {
    expect(isExcluded('youtube.com', list)).toBe(true);
  });

  it('matches subdomains of an excluded host', () => {
    expect(isExcluded('mail.youtube.com', list)).toBe(true);
  });

  it('wildcard *.<base> matches base + subdomains', () => {
    expect(isExcluded('google.com', list)).toBe(true);
    expect(isExcluded('mail.google.com', list)).toBe(true);
    expect(isExcluded('drive.google.com', list)).toBe(true);
  });

  it('does not match look-alike or longer names', () => {
    expect(isExcluded('notyoutube.com', list)).toBe(false);
    expect(isExcluded('youtube.com.evil.io', list)).toBe(false);
    expect(isExcluded('netflix.com', list)).toBe(false);
  });

  it('is case-insensitive and www-tolerant', () => {
    expect(isExcluded('WWW.YouTube.com', list)).toBe(true);
    expect(isExcluded('www.mail.google.com', list)).toBe(true);
  });

  it('empty domain never matches', () => {
    expect(isExcluded(null, list)).toBe(false);
    expect(isExcluded('', list)).toBe(false);
  });
});

describe('domainDisplayName', () => {
  it('pretty-prints known sites', () => {
    expect(domainDisplayName('youtube.com')).toBe('YouTube');
    expect(domainDisplayName('github.com')).toBe('GitHub');
    expect(domainDisplayName('x.com')).toBe('X / Twitter');
  });

  it('capitalizes unknown hosts, brand first', () => {
    expect(domainDisplayName('myshop.io')).toBe('Myshop');
    expect(domainDisplayName('my-shop.io')).toBe('My Shop');
    expect(domainDisplayName('docs.example.com')).toBe('Example Docs');
    expect(domainDisplayName('m.example.com')).toBe('Example');
  });

  it('uses real product names for well-known hosts', () => {
    expect(domainDisplayName('news.ycombinator.com')).toBe('Hacker News');
    expect(domainDisplayName('mail.google.com')).toBe('Gmail');
    expect(domainDisplayName('chat.openai.com')).toBe('ChatGPT');
    expect(domainDisplayName('chatgpt.com')).toBe('ChatGPT');
    expect(domainDisplayName('stackoverflow.com')).toBe('Stack Overflow');
  });

  it('understands two-label public suffixes', () => {
    expect(domainDisplayName('bbc.co.uk')).toBe('BBC');
    expect(domainDisplayName('news.bbc.co.uk')).toBe('BBC News');
    expect(domainDisplayName('ut.ac.ir')).toBe('Ut');
    expect(domainDisplayName('digikala.com')).toBe('Digikala');
  });

  it('shows internationalized domains in their own script', () => {
    expect(domainDisplayName('xn--e1afmkfd.xn--p1ai')).toBe('Пример');
    expect(domainDisplayName('xn--mgba3a4f16a.ir')).toBe('ایران');
    // Labels mixing ASCII and non-ASCII, long labels (expected values come
    // from Node's url.domainToASCII, the reference implementation):
    expect(domainDisplayName('xn--mnchen-3ya.de')).toBe('München');
    expect(domainDisplayName('xn--bcher-und-mehr-gsb.de')).toBe('Bücher Und Mehr');
    expect(
      domainDisplayName('xn--hgbjaaaabadc1a0fcdncg1ac3c3rgnqdqs8a54yjyachdeha0520vdafgeg.ir'),
    ).toBe('مثال‌های‌بسیار‌طولانی‌برای‌آزمایش‌رمزگشایی');
    expect(domainDisplayName('www.xn--mgbaaan1a0bjc1b5f6bdggh27odpu570bfa.ir')).toBe(
      'دانشگاه‌صنعتی‌اصفهان',
    );
    // Malformed or truncated punycode never throws; the raw label is shown.
    expect(() => domainDisplayName('xn--a!.com')).not.toThrow();
    expect(domainDisplayName('xn--mnchen-3y.de')).not.toBe('München');
  });

  it('falls back to the host for single-label names', () => {
    expect(domainDisplayName('intranet')).toBe('Intranet');
  });
});
