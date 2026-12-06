/**
 * TABAH! — exclusions, site purge, merge-import consistency and the UI
 * store's async actions (import/export/forget) in demo mode.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeExclusionPattern } from '../src/core/urls';
import { previewSitePurge, purgeSiteHistory } from '../src/core/privacy';
import { buildExportBundle } from '../src/core/transfer';
import { defaultData, TabahStore } from '../src/core/storage';
import { useAppStore } from '../src/store/useAppStore';
import { dayKey, MS } from '../src/core/time';
import type { DayStats } from '../src/core/types';

function day(date: string, sites: Record<string, [ms: number, visits: number]>): DayStats {
  const byDomain: DayStats['byDomain'] = {};
  let totalMs = 0;
  let visitCount = 0;
  for (const [domain, [ms, visits]] of Object.entries(sites)) {
    byDomain[domain] = { domain, ms, visits, firstVisit: 1, lastVisit: 2 };
    totalMs += ms;
    visitCount += visits;
  }
  return { date, totalMs, visitCount, byDomain };
}

describe('normalizeExclusionPattern', () => {
  it.each([
    ['bank.com', 'bank.com'],
    ['  Bank.COM ', 'bank.com'],
    ['www.bank.com', 'bank.com'],
    ['*.google.com', '*.google.com'],
    ['https://www.youtube.com/watch?v=secret', 'youtube.com'],
    ['http://mail.google.com:8080/u/0', 'mail.google.com'],
    ['reddit.com/r/all', 'reddit.com'],
    ['пример.рф', 'xn--e1afmkfd.xn--p1ai'],
    ['intranet', 'intranet'],
    ['example.com.', 'example.com'],
  ])('%j → %s', (input, expected) => {
    expect(normalizeExclusionPattern(input)).toBe(expected);
  });

  it.each(['', '   ', 'not a domain', 'a*b.com', '*.', '192.168.1.1', 'http://', '-bad.com'])(
    'rejects %j',
    (input) => {
      expect(normalizeExclusionPattern(input)).toBeNull();
    },
  );
});

describe('purgeSiteHistory', () => {
  function sample(): Record<string, DayStats> {
    return {
      '2026-06-14': day('2026-06-14', {
        'bank.com': [10 * MS.minute, 2],
        'online.bank.com': [5 * MS.minute, 1],
        'news.com': [20 * MS.minute, 4],
      }),
      '2026-06-15': day('2026-06-15', { 'news.com': [30 * MS.minute, 3] }),
    };
  }

  it('previews without mutating', () => {
    const days = sample();
    const preview = previewSitePurge(days, 'bank.com');
    expect(preview).toEqual({
      removedMs: 15 * MS.minute,
      removedVisits: 3,
      hosts: ['bank.com', 'online.bank.com'],
      dayCount: 1,
    });
    expect(days['2026-06-14']?.byDomain['bank.com']).toBeDefined();
  });

  it('removes matching hosts (incl. subdomains) and keeps totals consistent', () => {
    const days = sample();
    purgeSiteHistory(days, 'bank.com');
    const d = days['2026-06-14'] as DayStats;
    expect(Object.keys(d.byDomain)).toEqual(['news.com']);
    expect(d.totalMs).toBe(20 * MS.minute);
    expect(d.visitCount).toBe(4);
    expect(days['2026-06-15']?.totalMs).toBe(30 * MS.minute);
  });

  it('wildcard patterns follow exclusion semantics', () => {
    const days = sample();
    const res = purgeSiteHistory(days, '*.bank.com');
    expect(res.hosts).toEqual(['bank.com', 'online.bank.com']);
  });

  it('never drives totals negative on inconsistent input', () => {
    const days = {
      '2026-06-14': {
        ...day('2026-06-14', { 'bank.com': [MS.hour, 5] }),
        totalMs: 1,
        visitCount: 0,
      },
    };
    purgeSiteHistory(days, 'bank.com');
    expect(days['2026-06-14'].totalMs).toBe(0);
    expect(days['2026-06-14'].visitCount).toBe(0);
  });
});

describe('app store actions (demo mode)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function fresh() {
    useAppStore.setState(useAppStore.getInitialState());
    await useAppStore.getState().init();
    return useAppStore.getState();
  }

  it('addExcludedSite accepts a pasted URL and stores the bare host', async () => {
    const store = await fresh();
    expect(await store.addExcludedSite('https://www.Bank.com/login?user=me')).toBe(true);
    expect(useAppStore.getState().settings.excludedSites).toContain('bank.com');
    expect(useAppStore.getState().settings.excludedSites.join()).not.toContain('login');
    expect(await store.addExcludedSite('online.bank.com')).toBe(false); // already covered
  });

  it('forgetSite erases a site from the history and reduces totals', async () => {
    const store = await fresh();
    const before = useAppStore.getState().last30;
    const target = before.domains[0]?.domain as string;
    const res = await store.forgetSite(target);
    expect(res?.hosts).toContain(target);
    expect(res?.removedMs).toBeGreaterThan(0);
    const after = useAppStore.getState().last30;
    expect(after.domains.find((d) => d.domain === target)).toBeUndefined();
    expect(after.totalMs).toBe(before.totalMs - (res?.removedMs ?? 0));
    expect(await store.forgetSite('not a domain')).toBeNull();
  });

  it('importStats resolves only after the data is stored and the snapshot refreshed', async () => {
    const store = await fresh();
    const today = dayKey(Date.now());
    const bundle = buildExportBundle(defaultData(1));
    bundle.days[today] = day(today, { 'imported.example.com': [MS.hour, 1] });
    const result = await store.importStats(JSON.stringify(bundle), 'replace');
    expect(result.ok).toBe(true);
    // No extra await/refresh: the resolved promise already reflects the write.
    const snap = useAppStore.getState();
    expect(snap.today?.totalMs).toBe(MS.hour);
    expect(snap.today?.domains.map((d) => d.domain)).toEqual(['imported.example.com']);
  });

  it('exportStats downloads a validated bundle and reports success', async () => {
    const store = await fresh();
    const blobs: Blob[] = [];
    const urlApi = URL as unknown as {
      createObjectURL: (b: Blob) => string;
      revokeObjectURL: (u: string) => void;
    };
    urlApi.createObjectURL = (b: Blob) => {
      blobs.push(b);
      return 'blob:test';
    };
    urlApi.revokeObjectURL = () => undefined;
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const result = await store.exportStats();
    expect(result.ok).toBe(true);
    expect(click).toHaveBeenCalledOnce();
    const parsed = JSON.parse(await blobs[0]!.text()) as { app: string; days: object };
    expect(parsed.app).toBe('tabah');
    expect(Object.keys(parsed.days).length).toBeGreaterThan(0);
  });

  it('importStats reports a storage failure instead of claiming success', async () => {
    const store = await fresh();
    vi.spyOn(TabahStore.prototype, 'mutate').mockRejectedValueOnce(new Error('quota exceeded'));
    const bundle = buildExportBundle(defaultData(1));
    bundle.days['2020-01-01'] = day('2020-01-01', { 'old.example.com': [MS.hour, 1] });
    const result = await store.importStats(JSON.stringify(bundle), 'replace');
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/unchanged/);
  });

  it('importStats rejects invalid files with the validation message', async () => {
    const store = await fresh();
    expect(await store.importStats('{nope', 'merge')).toEqual({
      ok: false,
      message: 'Not a valid JSON file.',
    });
  });

  it('exportStats reports failure instead of throwing', async () => {
    const store = await fresh();
    vi.spyOn(TabahStore.prototype, 'load').mockRejectedValueOnce(new Error('read failed'));
    const result = await store.exportStats();
    expect(result.ok).toBe(false);
  });
});
