/**
 * TABAH! — merge-import consistency (regression, v1.8.0).
 *
 * Merge takes the max per site; the day total used to be max(local total,
 * imported total), which is SMALLER than the sum of the merged sites when
 * each side has sites the other lacks — the day then disagreed with itself.
 */

import { describe, expect, it } from 'vitest';
import { applyImport, buildExportBundle } from '../src/core/transfer';
import { defaultData } from '../src/core/storage';
import { MS } from '../src/core/time';
import type { DayStats, TabahData } from '../src/core/types';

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

describe('merge import keeps day totals consistent', () => {
  it('a merged day total is never smaller than the sum of its merged sites', () => {
    const local: TabahData = defaultData(1);
    local.days['2026-06-14'] = day('2026-06-14', { 'a.com': [MS.hour, 2] });
    const remote: TabahData = defaultData(1);
    remote.days['2026-06-14'] = day('2026-06-14', { 'b.com': [MS.hour, 3] });
    applyImport(local, buildExportBundle(remote), 'merge');
    const merged = local.days['2026-06-14'] as DayStats;
    const siteSum = Object.values(merged.byDomain).reduce((s, d) => s + d.ms, 0);
    expect(siteSum).toBe(2 * MS.hour);
    expect(merged.totalMs).toBe(2 * MS.hour); // was max(1h, 1h) = 1h before v1.8.0
    expect(merged.visitCount).toBe(5);
  });

  it('merging an identical export is idempotent', () => {
    const local: TabahData = defaultData(1);
    local.days['2026-06-14'] = day('2026-06-14', { 'a.com': [MS.hour, 2], 'b.com': [MS.hour, 1] });
    applyImport(local, buildExportBundle(structuredClone(local)), 'merge');
    expect(local.days['2026-06-14']?.totalMs).toBe(2 * MS.hour);
    expect(local.days['2026-06-14']?.visitCount).toBe(3);
  });

  it('an unknown imported first visit never erases a known one', () => {
    const local: TabahData = defaultData(1);
    local.days['2026-06-14'] = day('2026-06-14', { 'a.com': [MS.hour, 2] });
    local.days['2026-06-14'].byDomain['a.com']!.firstVisit = 5_000;
    const remote: TabahData = defaultData(1);
    remote.days['2026-06-14'] = day('2026-06-14', { 'a.com': [MS.hour, 2] });
    remote.days['2026-06-14'].byDomain['a.com']!.firstVisit = 0; // unknown
    applyImport(local, buildExportBundle(remote), 'merge');
    expect(local.days['2026-06-14']?.byDomain['a.com']?.firstVisit).toBe(5_000);
  });
});
