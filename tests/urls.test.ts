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

  it('capitalizes unknown multi-part hosts', () => {
    expect(domainDisplayName('myshop.io')).toBe('Myshop');
    expect(domainDisplayName('news.ycombinator.com')).toBe('News Ycombinator');
  });
});
