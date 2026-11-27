import { describe, expect, it } from 'vitest';
import { dailyRoast, domainRoast, oneLiner, weeklyRoast, achievementRoast, type RoastContext } from '../src/core/roast/engine';
import { deriveMood, mascotState } from '../src/core/mascot/state';
import type { DayStats, PeriodAggregate, RoastIntensity } from '../src/core/types';
import { MS, dayKey, weekStart } from '../src/core/time';
import { localTime } from './helpers';

const NOW = localTime(2026, 6, 15, 14, 0); // a Monday afternoon

function makeCtx(opts: {
  todayMs?: number;
  todayDomains?: Record<string, [ms: number, visits: number]>;
  visits?: number;
  yesterdayMs?: number;
  intensity?: RoastIntensity;
  hour?: number;
} = {}): RoastContext {
  const byDomain: DayStats['byDomain'] = {};
  let total = 0;
  for (const [domain, [ms, v]] of Object.entries(opts.todayDomains ?? {})) {
    byDomain[domain] = { domain, ms, visits: v, firstVisit: 0, lastVisit: 0 };
    total += ms;
  }
  const today: DayStats | null = {
    date: dayKey(NOW),
    totalMs: opts.todayMs ?? total,
    visitCount: opts.visits ?? 0,
    byDomain,
  };
  const yesterday: DayStats | null = {
    date: dayKey(NOW - MS.day),
    totalMs: opts.yesterdayMs ?? 0,
    visitCount: 0,
    byDomain: {},
  };
  const week: PeriodAggregate = {
    totalMs: (opts.todayMs ?? total) + (opts.yesterdayMs ?? 0),
    visits: 0,
    dayCount: 2,
    activeDays: [],
    domains: [],
    dailyAvgMs: ((opts.todayMs ?? total) + (opts.yesterdayMs ?? 0)) / 2,
  };
  return {
    today,
    yesterday,
    week,
    now: opts.hour !== undefined ? localTime(2026, 6, 15, opts.hour, 0) : NOW,
    intensity: opts.intensity ?? 'savage',
  };
}

describe('roast engine — honesty rules', () => {
  /**
   * The core anti-fake-stats invariant: EVERY number appearing in a roast
   * must be one of the numbers present in the fixture it was built from.
   */
  function assertOnlyRealNumbers(text: string, allowed: Set<number>): void {
    const numbers = text.match(/\d+/g)?.map(Number) ?? [];
    for (const n of numbers) {
      if (!allowed.has(n)) {
        throw new Error(`roast contains a number not present in the real stats: ${n} in "${text}"`);
      }
    }
  }

  it('never invents numbers: the daily roast contains the real total', () => {
    const ctx = makeCtx({ todayMs: 2 * MS.hour + 34 * MS.minute, visits: 42 });
    const roast = dailyRoast(ctx);
    expect(roast.text).toContain('2h 34m');
    // real fixture values: total (2, 34), visits (42), domain count (0),
    // week average (1h 17m → 1, 17)
    assertOnlyRealNumbers(roast.text, new Set([0, 1, 2, 17, 34, 42]));
  });

  it('uses the real top-site name and share', () => {
    const ctx = makeCtx({ todayDomains: { 'youtube.com': [3 * MS.hour, 5], 'github.com': [MS.hour, 2] } });
    const roast = dailyRoast(ctx);
    // real fixture values: total 4h, youtube 3h, share 75%, github 1h,
    // domains 2, visits 5+2, week avg 2h, delta +4h
    assertOnlyRealNumbers(roast.text, new Set([0, 1, 2, 3, 4, 5, 7, 75]));
    expect(roast.text).toMatch(/YouTube|3h|4h|75/);
  });

  it('empty day → honest "nothing tracked" roast, not a fake stat', () => {
    const roast = dailyRoast(makeCtx({ todayMs: 0 }));
    expect(roast.text).toMatch(/no browsing|not counted|rest/i);
    expect(/\d+\s*h/i.test(roast.text)).toBe(false);
  });

  it('domain roast interpolates that domain’s real time', () => {
    const ctx = makeCtx({ todayDomains: { 'youtube.com': [5 * MS.hour, 13] } });
    const roast = domainRoast(ctx, 'youtube.com');
    expect(roast.text).toContain('5h');
    expect(roast.text.toLowerCase()).toContain('youtube');
  });

  it('domain roast for a site with zero time refuses to roast numbers', () => {
    const ctx = makeCtx({ todayDomains: { 'youtube.com': [MS.hour, 2] } });
    const roast = domainRoast(ctx, 'netflix.com');
    expect(roast.text).toMatch(/no tracked time/i);
    expect(/\d+h/.test(roast.text)).toBe(false);
  });

  it('weekly roast uses only real numbers (total 6h, average 3h)', () => {
    const ctx = makeCtx({ todayMs: 4 * MS.hour, yesterdayMs: 2 * MS.hour });
    const roast = weeklyRoast(ctx);
    assertOnlyRealNumbers(roast.text, new Set([2, 3, 4, 6, 7]));
    expect(roast.text).toMatch(/3h|6h/);
  });

  it('visit-count roasts use the real visit count', () => {
    // Sample many day-seeds; every text must stay inside the real numbers,
    // and the visit templates must surface the real count somewhere.
    const allowed = new Set([0, 1, 15, 30, 42]); // 15m = real week average in the fixture
    let sawCount = false;
    for (let i = 0; i < 100; i++) {
      const ctx = makeCtx({ todayMs: 30 * MS.minute, visits: 42 });
      const text = dailyRoast({ ...ctx, now: NOW + i * MS.day }).text;
      assertOnlyRealNumbers(text, allowed);
      if (text.includes('42')) sawCount = true;
    }
    expect(sawCount).toBe(true);
  });
});

describe('roast engine — determinism & intensity', () => {
  it('daily roast is stable within a day for the same intensity', () => {
    const ctx = makeCtx({ todayMs: 2 * MS.hour });
    expect(dailyRoast(ctx).text).toBe(dailyRoast(ctx).text);
  });

  it('changes with the day seed (fresh roast next day)', () => {
    // Across many consecutive days the pool must produce more than one text.
    const texts = new Set<string>();
    for (let i = 0; i < 30; i++) {
      texts.add(dailyRoast({ ...makeCtx({ todayMs: 2 * MS.hour }), now: NOW + i * MS.day }).text);
    }
    expect(texts.size).toBeGreaterThan(1);
  });

  it('intensity levels pick from different pools (gentle stays gentle)', () => {
    const ctx = makeCtx({ todayMs: 5 * MS.hour });
    const gentle = dailyRoast({ ...ctx, intensity: 'gentle' }).text;
    const savage = dailyRoast({ ...ctx, intensity: 'savage' }).text;
    expect(gentle).not.toBe(savage);
  });

  it('one-liners rotate hourly but are stable within the hour', () => {
    const ctx = makeCtx({ todayMs: MS.hour });
    expect(oneLiner(ctx)).toBe(oneLiner(ctx));
    const later = { ...ctx, now: NOW + 2 * MS.hour };
    expect(oneLiner(later)).not.toBe(oneLiner(ctx));
  });

  it('achievement roasts exist for every defined achievement', async () => {
    const { ACHIEVEMENTS } = await import('../src/core/gamification/achievements');
    for (const a of ACHIEVEMENTS) {
      const line = achievementRoast(a.id);
      expect(line.length).toBeGreaterThan(0);
      expect(line).not.toMatch(/undefined|NaN/);
    }
  });

  it('no roast contains placeholder junk or undefined', () => {
    const ctx = makeCtx({ todayMs: 90 * MS.minute, todayDomains: { 'unknown-site.org': [60 * MS.minute, 3] }, visits: 7 });
    const all = [
      dailyRoast(ctx).text,
      domainRoast(ctx, 'unknown-site.org').text,
      weeklyRoast(ctx).text,
      oneLiner(ctx),
    ];
    for (const t of all) {
      expect(t).not.toMatch(/undefined|NaN|\{|\}/);
    }
  });
});

describe('mascot mood derivation (real stats only)', () => {
  it('happy for light usage, neutral for medium, judging at 3h+, shocked at 6h+', () => {
    expect(deriveMood(makeCtx({ todayMs: 20 * MS.minute }))).toBe('happy');
    expect(deriveMood(makeCtx({ todayMs: 90 * MS.minute }))).toBe('neutral');
    expect(deriveMood(makeCtx({ todayMs: 4 * MS.hour }))).toBe('judging');
    expect(deriveMood(makeCtx({ todayMs: 7 * MS.hour }))).toBe('shocked');
  });

  it('celebrates a big improvement over yesterday', () => {
    expect(deriveMood(makeCtx({ todayMs: 30 * MS.minute, yesterdayMs: 3 * MS.hour }))).toBe('celebrate');
  });

  it('sleepy in the small hours', () => {
    expect(deriveMood(makeCtx({ todayMs: MS.hour, hour: 3 }))).toBe('sleepy');
  });

  it('mascotState always returns a non-empty line', () => {
    for (const ms of [0, 10 * MS.minute, 2 * MS.hour, 5 * MS.hour, 8 * MS.hour]) {
      const state = mascotState(makeCtx({ todayMs: ms }), 'savage');
      expect(state.line.length).toBeGreaterThan(0);
      expect(state.line).not.toMatch(/undefined|NaN/);
      expect(['idle', 'happy', 'neutral', 'judging', 'shocked', 'sleepy', 'celebrate', 'sad']).toContain(state.mood);
    }
  });
});

describe('weekly window helper used by insights', () => {
  it('weekStart is consistent with aggregation windows', () => {
    const start = weekStart(NOW);
    expect(dayKey(start)).toBe('2026-06-15'); // Monday of that week IS the 15th
  });
});
