import { describe, expect, it } from 'vitest';
import {
  aggregateDay,
  aggregateLastDays,
  aggregateRange,
  domainUsageForDays,
  mergeDomains,
  topDomain,
  trailingDayKeys,
} from '../src/core/aggregations';
import type { DayStats } from '../src/core/types';
import { MS, dayKey } from '../src/core/time';
import { localTime } from './helpers';

function day(date: string, domains: Record<string, [ms: number, visits: number]>): DayStats {
  const byDomain: DayStats['byDomain'] = {};
  let total = 0;
  let visits = 0;
  for (const [domain, [ms, v]] of Object.entries(domains)) {
    byDomain[domain] = { domain, ms, visits: v, firstVisit: 0, lastVisit: 0 };
    total += ms;
    visits += v;
  }
  return { date, totalMs: total, visitCount: visits, byDomain };
}

const NOW = localTime(2026, 6, 15, 12, 0);

describe('aggregateDay', () => {
  it('sorts domains by time and computes shares', () => {
    const agg = aggregateDay(day('2026-06-15', { 'youtube.com': [2 * MS.hour, 10], 'github.com': [MS.hour, 20] }));
    expect(agg.domains[0]?.domain).toBe('youtube.com');
    expect(agg.domains[0]?.share).toBeCloseTo(2 / 3, 5);
    expect(agg.visits).toBe(30);
    expect(agg.totalMs).toBe(3 * MS.hour);
  });
});

describe('mergeDomains', () => {
  it('sums across days and keeps shares of the merged total', () => {
    const merged = mergeDomains([
      day('2026-06-14', { 'youtube.com': [MS.hour, 5] }),
      day('2026-06-15', { 'youtube.com': [MS.hour, 5], 'github.com': [MS.hour, 3] }),
    ]);
    const yt = merged.find((d) => d.domain === 'youtube.com');
    const gh = merged.find((d) => d.domain === 'github.com');
    expect(yt?.ms).toBe(2 * MS.hour);
    expect(yt?.visits).toBe(10);
    expect(yt?.share).toBeCloseTo(2 / 3, 5);
    expect(gh?.share).toBeCloseTo(1 / 3, 5);
  });

  it('handles an empty input without NaNs', () => {
    expect(mergeDomains([])).toEqual([]);
  });
});

describe('aggregateRange (weekly aggregation)', () => {
  it('aggregates only days inside the inclusive range', () => {
    const days: Record<string, DayStats> = {
      '2026-06-08': day('2026-06-08', { 'a.com': [MS.hour, 1] }), // outside (before)
      '2026-06-09': day('2026-06-09', { 'a.com': [MS.hour, 2] }),
      '2026-06-15': day('2026-06-15', { 'b.com': [30 * MS.minute, 4] }),
    };
    const week = aggregateRange(days, '2026-06-09', '2026-06-15');
    expect(week.dayCount).toBe(2);
    expect(week.totalMs).toBe(1.5 * MS.hour);
    expect(week.visits).toBe(6);
    expect(week.domains.find((d) => d.domain === 'a.com')?.ms).toBe(MS.hour);
    expect(week.domains.find((d) => d.domain === 'b.com')?.ms).toBe(30 * MS.minute);
    expect(week.dailyAvgMs).toBe((1.5 * MS.hour) / 2);
  });

  it('counts zero-usage days as inactive (no phantom entries)', () => {
    const days: Record<string, DayStats> = {
      '2026-06-10': { date: '2026-06-10', totalMs: 0, visitCount: 0, byDomain: {} },
    };
    const out = aggregateRange(days, '2026-06-10', '2026-06-12');
    expect(out.dayCount).toBe(0);
    expect(out.totalMs).toBe(0);
    expect(out.dailyAvgMs).toBe(0);
  });
});

describe('aggregateLastDays (trailing window)', () => {
  it.each([0, -2, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'keeps a nonpositive or invalid window empty (%s)',
    (n) => {
      const today = dayKey(NOW);
      const days = { [today]: day(today, { 'example.org': [MS.hour, 2] }) };

      expect(trailingDayKeys(today, n)).toEqual([]);
      expect(aggregateLastDays(days, today, n)).toEqual({
        totalMs: 0,
        visits: 0,
        dayCount: 0,
        activeDays: [],
        domains: [],
        dailyAvgMs: 0,
      });
    },
  );

  it('keeps today in a one-day window', () => {
    const today = dayKey(NOW);
    const days = { [today]: day(today, { 'example.org': [MS.hour, 2] }) };
    expect(aggregateLastDays(days, today, 1).totalMs).toBe(MS.hour);
  });

  it('covers exactly the trailing n days ending today', () => {
    const todayKey = dayKey(NOW);
    const days: Record<string, DayStats> = {
      [todayKey]: day(todayKey, { 'a.com': [MS.hour, 1] }),
      [dayKey(NOW - MS.day)]: day(dayKey(NOW - MS.day), { 'a.com': [MS.hour, 1] }),
      [dayKey(NOW - 8 * MS.day)]: day(dayKey(NOW - 8 * MS.day), { 'a.com': [MS.hour, 1] }), // outside 7d
    };
    const week = aggregateLastDays(days, todayKey, 7);
    expect(week.dayCount).toBe(2);
    expect(week.totalMs).toBe(2 * MS.hour);
    const month = aggregateLastDays(days, todayKey, 30);
    expect(month.dayCount).toBe(3);
    expect(month.totalMs).toBe(3 * MS.hour);
  });
});

describe('domainUsageForDays (website ranking)', () => {
  it('ranks domains descending by time across the selected days', () => {
    const days: Record<string, DayStats> = {
      '2026-06-14': day('2026-06-14', { 'youtube.com': [90 * MS.minute, 8], 'github.com': [30 * MS.minute, 12] }),
      '2026-06-15': day('2026-06-15', { 'youtube.com': [60 * MS.minute, 4], 'reddit.com': [45 * MS.minute, 15] }),
    };
    const ranking = domainUsageForDays(days, ['2026-06-14', '2026-06-15']);
    expect(ranking.map((d) => d.domain)).toEqual(['youtube.com', 'reddit.com', 'github.com']);
    expect(ranking[0]?.visits).toBe(12);
    expect(ranking[0]?.share).toBeCloseTo(150 / 225, 5);
  });
});

describe('topDomain', () => {
  it('returns the biggest domain or null', () => {
    const d = day('2026-06-15', { 'youtube.com': [MS.hour, 3], 'github.com': [10 * MS.minute, 1] });
    expect(topDomain(d)?.domain).toBe('youtube.com');
    expect(topDomain(null)).toBeNull();
    expect(topDomain({ date: '2026-06-15', totalMs: 0, visitCount: 0, byDomain: {} })).toBeNull();
  });
});
