/**
 * TABAH! — statistics aggregation.
 *
 * Pure read-only computations over the persisted `days` map. These power the
 * dashboard, the roast engine and the achievement checks — the roast engine
 * therefore only ever sees REAL stored data.
 */

import type { DayAggregate, DayStats, DomainUsage, PeriodAggregate } from './types';
import { dayKey, dayStart, nextDayStart, prevDayKey } from './time';

/** Minimal shape needed to merge domain usage (a real DayStats always satisfies it). */
export type DomainSource = Pick<DayStats, 'byDomain' | 'totalMs'>;

export function aggregateDay(day: DayStats): DayAggregate {
  const domains = Object.values(day.byDomain)
    .filter((d) => d.ms > 0 || d.visits > 0)
    .sort((a, b) => b.ms - a.ms)
    .map((d) => ({
      domain: d.domain,
      ms: d.ms,
      visits: d.visits,
      share: day.totalMs > 0 ? d.ms / day.totalMs : 0,
    }));
  return { date: day.date, totalMs: day.totalMs, visits: day.visitCount, domains };
}

/** Merge domain usage across a set of days, descending by time. */
export function mergeDomains(days: DomainSource[]): DomainUsage[] {
  const acc = new Map<string, { ms: number; visits: number }>();
  let total = 0;
  for (const day of days) {
    total += day.totalMs;
    for (const d of Object.values(day.byDomain)) {
      const cur = acc.get(d.domain) ?? { ms: 0, visits: 0 };
      cur.ms += d.ms;
      cur.visits += d.visits;
      acc.set(d.domain, cur);
    }
  }
  return [...acc.entries()]
    .map(([domain, v]) => ({
      domain,
      ms: v.ms,
      visits: v.visits,
      share: total > 0 ? v.ms / total : 0,
    }))
    .sort((a, b) => b.ms - a.ms);
}

/** Aggregate an inclusive range of day keys `[fromKey, toKey]` (local days). */
export function aggregateRange(
  days: Record<string, DayStats>,
  fromKey: string,
  toKey: string,
): PeriodAggregate {
  const selected: DayStats[] = [];
  let cursor = dayStart(fromKey);
  const end = dayStart(toKey);
  while (cursor <= end) {
    const key = dayKey(cursor);
    const day = days[key];
    if (day && (day.totalMs > 0 || day.visitCount > 0)) selected.push(day);
    cursor = nextDayStart(cursor); // calendar step — epoch +24h repeats keys on 25h DST days
  }
  return summarizeDays(selected);
}

function summarizeDays(selected: DayStats[]): PeriodAggregate {
  const activeDays = selected.map(aggregateDay);
  const totalMs = activeDays.reduce((s, d) => s + d.totalMs, 0);
  return {
    totalMs,
    visits: activeDays.reduce((s, d) => s + d.visits, 0),
    dayCount: activeDays.length,
    activeDays,
    domains: mergeDomains(selected),
    dailyAvgMs: activeDays.length > 0 ? totalMs / activeDays.length : 0,
  };
}

/** The trailing `n` day keys ending at `todayKey` (inclusive). Calendar-stepped
 *  via prevDayKey, so DST fall-back days (25h) can't repeat a key. */
export function trailingDayKeys(todayKey: string, n: number): string[] {
  if (!Number.isInteger(n) || n <= 0) return [];
  const keys: string[] = [];
  let key = todayKey;
  for (let i = 0; i < n; i++) {
    keys.push(key);
    key = prevDayKey(key);
  }
  return keys.reverse();
}

/** Aggregate the last `n` local days ending today. */
export function aggregateLastDays(
  days: Record<string, DayStats>,
  todayKey: string,
  n: number,
): PeriodAggregate {
  const start = trailingDayKeys(todayKey, n)[0];
  return start === undefined ? summarizeDays([]) : aggregateRange(days, start, todayKey);
}

/** Convenience: domain usage across a specific list of day keys. */
export function domainUsageForDays(days: Record<string, DayStats>, keys: string[]): DomainUsage[] {
  const selected: DayStats[] = [];
  for (const key of keys) {
    const day = days[key];
    if (day) selected.push(day);
  }
  return mergeDomains(selected);
}

/** Most-visited (by time) domain of a day, if any. */
export function topDomain(day: DayStats | null | undefined): DomainUsage | null {
  if (!day) return null;
  const list = Object.values(day.byDomain).sort((a, b) => b.ms - a.ms);
  const top = list[0];
  if (!top || top.ms <= 0) return null;
  return {
    domain: top.domain,
    ms: top.ms,
    visits: top.visits,
    share: day.totalMs > 0 ? top.ms / day.totalMs : 0,
  };
}

/** When the user is online, by weekday and local hour. */
export interface HourlyRhythm {
  /** Average active ms per [weekday (0 = Sunday)][hour 0–23], over days with hourly data. */
  grid: number[][];
  /** Days with hourly data in the window. */
  coveredDays: number;
  /** The busiest weekday-hour on average, or null without hourly data. */
  peak: { weekday: number; hour: number; ms: number } | null;
}

/**
 * Average time per weekday and hour across `keys`. Only days that carry
 * hourly data count — days recorded before hourly accounting existed would
 * otherwise read as empty hours and drag every average down.
 */
export function hourlyRhythm(days: Record<string, DayStats>, keys: string[]): HourlyRhythm {
  const sums = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const counts = new Array<number>(7).fill(0);
  let coveredDays = 0;
  for (const key of keys) {
    const day = days[key];
    if (!day) continue;
    const sites = Object.values(day.byDomain).filter((site) => site.hours);
    if (sites.length === 0) continue;
    const weekday = new Date(dayStart(key)).getDay();
    counts[weekday]! += 1;
    coveredDays += 1;
    for (const site of sites) {
      for (const [hour, ms] of Object.entries(site.hours ?? {})) {
        sums[weekday]![Number(hour)]! += ms;
      }
    }
  }
  let peak: HourlyRhythm['peak'] = null;
  const grid = sums.map((row, weekday) =>
    row.map((total, hour) => {
      const avg = counts[weekday]! > 0 ? total / counts[weekday]! : 0;
      if (avg > 0 && (!peak || avg > peak.ms)) peak = { weekday, hour, ms: avg };
      return avg;
    }),
  );
  return { grid, coveredDays, peak };
}
