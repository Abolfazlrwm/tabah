/**
 * TABAH! — hostname consistency between recording and storage.
 *
 * Regression (v1.8.0): the storage sanitizer only accepted letter-only TLDs,
 * while extractDomain records any valid host. Punycode TLDs (`.рф` →
 * `xn--p1ai`, `.中国` → `xn--fiqs8s`) and intranet hosts were credited, then
 * silently dropped from `byDomain` on the next load — leaving the day total
 * larger than the sum of its sites.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { domainColor, extractDomain, faviconUrl, isValidHostname } from '../src/core/urls';
import { TabahStore, sanitizeDay } from '../src/core/storage';
import { Tracker } from '../src/background/tracker';
import { dayKey, MS } from '../src/core/time';
import { FakeClock, FakeStorage, localTime } from './helpers';

describe('isValidHostname', () => {
  it.each([
    'example.com',
    'mail.google.com',
    'xn--e1afmkfd.xn--p1ai',
    'xn--fiqs8s',
    'intranet',
    'a-b.c-d.example',
    'my_host.example.com',
    `${'a'.repeat(63)}.com`,
  ])('accepts %s', (host) => {
    expect(isValidHostname(host)).toBe(true);
  });

  it.each([
    '',
    '-bad.com',
    'bad-.com',
    'a..b',
    '.lead.com',
    'sp ace.com',
    'UPPER.com',
    `${'a'.repeat(64)}.com`,
    `${'a.'.repeat(127)}com`,
  ])('rejects %j', (host) => {
    expect(isValidHostname(host)).toBe(false);
  });
});

describe('extractDomain ↔ sanitizeDay agree', () => {
  it.each([
    ['https://пример.рф/path', 'xn--e1afmkfd.xn--p1ai'],
    ['https://例子.中国/', 'xn--fsqu00a.xn--fiqs8s'],
    ['http://intranet/wiki', 'intranet'],
    ['https://www.example.com./x', 'example.com'],
  ])('%s is recorded as %s and survives a load', (url, host) => {
    expect(extractDomain(url)).toBe(host);
    const day = sanitizeDay(
      { totalMs: 1000, visitCount: 1, byDomain: { [host]: { ms: 1000, visits: 1 } } },
      '2026-06-15',
    );
    expect(day?.byDomain[host]?.ms).toBe(1000);
  });

  it('returns null for URLs that pass the scheme check but do not parse', () => {
    expect(extractDomain('http://')).toBeNull();
    expect(extractDomain('https://exa mple.com/')).toBeNull();
  });

  it('end-to-end: time credited to an IDN host is still there after reload', async () => {
    const clock = new FakeClock(localTime(2026, 6, 15, 10, 0));
    const store = new TabahStore(new FakeStorage(), clock.now);
    const tracker = new Tracker(store, { now: clock.now });
    const host = extractDomain('https://пример.рф/');
    await tracker.setActive(host);
    clock.advance(30 * MS.second);
    await tracker.flush('alarm');
    clock.advance(30 * MS.second);
    await tracker.flush('alarm');
    const day = (await store.load()).days[dayKey(clock.now())];
    expect(day?.byDomain[host as string]?.ms).toBe(MS.minute);
    expect(day?.totalMs).toBe(MS.minute);
  });

  it('normalizes case variants of a host into one entry', () => {
    const day = sanitizeDay(
      {
        totalMs: 3000,
        visitCount: 3,
        byDomain: {
          'Example.com': { ms: 1000, visits: 1, firstVisit: 5, lastVisit: 9 },
          'example.com': { ms: 2000, visits: 2, firstVisit: 3, lastVisit: 7 },
        },
      },
      '2026-06-15',
    );
    expect(Object.keys(day?.byDomain ?? {})).toEqual(['example.com']);
    expect(day?.byDomain['example.com']).toMatchObject({
      ms: 3000,
      visits: 3,
      firstVisit: 3,
      lastVisit: 9,
    });
  });

  it('keeps a full 25h DST fall-back day instead of clamping it to 24h', () => {
    const day = sanitizeDay({ totalMs: 25 * MS.hour, visitCount: 1, byDomain: {} }, '2026-11-01');
    expect(day?.totalMs).toBe(25 * MS.hour);
  });
});

describe('prototype-shaped keys from imported files are ignored', () => {
  it('drops __proto__/constructor achievement ids without touching prototypes', async () => {
    const storage = new FakeStorage();
    const raw = JSON.parse(
      '{"version":2,"days":{},"settings":{},"meta":{},"profile":{"achievements":{"__proto__":{"unlockedAt":1,"seen":false},"constructor":{"unlockedAt":1,"seen":false},"night-owl":{"unlockedAt":5,"seen":true}},"challenges":{"items":[{"id":"__proto__","status":"done"}]}}}',
    );
    await storage.set({ 'tabah:data': raw });
    const data = await new TabahStore(storage, () => 10).load();
    expect(Object.keys(data.profile.achievements)).toEqual(['night-owl']);
    expect(Object.getPrototypeOf(data.profile.achievements)).toBe(Object.prototype);
    expect(data.profile.challenges.items).toEqual([]);
  });
});

describe('url presentation helpers', () => {
  afterEach(() => {
    // @ts-expect-error test global
    delete globalThis.chrome;
  });

  it('domainColor is deterministic and always a palette hex', () => {
    expect(domainColor('github.com')).toBe(domainColor('github.com'));
    for (const d of ['a.com', 'youtube.com', 'xn--p1ai', ''])
      expect(domainColor(d)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('faviconUrl is null outside an extension and host-only inside one', () => {
    expect(faviconUrl('example.com')).toBeNull();
    // @ts-expect-error minimal stub
    globalThis.chrome = { runtime: { getURL: (p: string) => `chrome-extension://abc${p}` } };
    const url = faviconUrl('example.com', 64);
    expect(url).toBe('chrome-extension://abc/_favicon/?pageUrl=https%3A%2F%2Fexample.com&size=64');
  });
});
