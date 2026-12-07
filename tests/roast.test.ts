import { beforeAll, describe, expect, it } from 'vitest';
import {
  dailyRoast,
  domainRoast,
  oneLiner,
  registerRoastPools,
  siteMatches,
  weeklyRoast,
  achievementRoast,
  type RoastContext,
  type RoastLocale,
} from '../src/core/roast/engine';
import { deriveMood, mascotState } from '../src/core/mascot/state';
import type { DayStats, PeriodAggregate, RoastIntensity } from '../src/core/types';
import { MS, dayKey, weekStart } from '../src/core/time';
import { localTime } from './helpers';
import { FA_POOLS } from '../src/core/roast/pools.fa';

// In the pages Persian templates arrive with the lazy language pack
// (tests/language-pack.test.ts); here the engine gets them directly.
beforeAll(() => registerRoastPools('fa', FA_POOLS));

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

/** Persian digits → ASCII, so one numeric check covers both languages. */
function toAscii(text: string): string {
  return text.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

/**
 * The core anti-fake-stats invariant: EVERY number appearing in a roast
 * must be one of the numbers present in the fixture it was built from.
 */
function assertOnlyRealNumbers(text: string, allowed: Set<number>): void {
  const numbers = toAscii(text).match(/\d+/g)?.map(Number) ?? [];
  for (const n of numbers) {
    if (!allowed.has(n)) {
      throw new Error(`roast contains a number not present in the real stats: ${n} in "${text}"`);
    }
  }
}

const INTENSITIES: RoastIntensity[] = ['gentle', 'savage', 'nuclear'];
const LOCALES: RoastLocale[] = ['en', 'fa'];

describe('roast engine — honesty rules', () => {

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

describe('roast engine — Persian and regressions', () => {
  it('never invents numbers in Persian either', () => {
    const base = makeCtx({ todayMs: 2 * MS.hour + 34 * MS.minute, visits: 42 });
    for (const intensity of INTENSITIES) {
      for (let i = 0; i < 60; i++) {
        const ctx: RoastContext = { ...base, intensity, locale: 'fa', now: NOW + i * MS.day };
        // total 2h 34m, visits 42, no sites, week average 1h 17m
        assertOnlyRealNumbers(dailyRoast(ctx).text, new Set([0, 1, 2, 17, 34, 42]));
      }
    }
  });

  it.each(LOCALES)('weekly roasts quote the week, never today’s total (%s)', (locale) => {
    // today 4h + yesterday 2h → the week is 6h total, 3h a day.
    for (const intensity of INTENSITIES) {
      for (let i = 0; i < 40; i++) {
        const ctx: RoastContext = {
          ...makeCtx({ todayMs: 4 * MS.hour, yesterdayMs: 2 * MS.hour, intensity }),
          locale,
          now: NOW + i * MS.day,
        };
        const text = toAscii(weeklyRoast(ctx).text);
        expect(text).not.toMatch(/(^|\D)4(\D|$)/);
        expect(text).toMatch(/(^|\D)[36](\D|$)/);
      }
    }
  });

  it('weekly roasts name the week’s top site, not today’s', () => {
    const ctx = makeCtx({ todayDomains: { 'github.com': [MS.hour, 2] } });
    ctx.week = {
      ...ctx.week,
      totalMs: 10 * MS.hour,
      domains: [
        { domain: 'youtube.com', ms: 8 * MS.hour, visits: 30, share: 0.8 },
        { domain: 'github.com', ms: 2 * MS.hour, visits: 9, share: 0.2 },
      ],
    };
    let named = false;
    for (let i = 0; i < 120; i++) {
      const text = weeklyRoast({ ...ctx, intensity: 'savage', now: NOW + i * MS.day }).text;
      expect(text).not.toContain('GitHub');
      if (text.includes('YouTube')) named = true;
    }
    expect(named).toBe(true);
  });

  it.each([
    ['en', 'Compared to yesterday', '−1h 30m'],
    ['fa', 'از دیروز', '۱ ساعت و ۳۰ دقیقه کمتر'],
  ] as const)('a day under yesterday keeps its sign (%s)', (locale, marker, delta) => {
    let found = false;
    for (let i = 0; i < 200 && !found; i++) {
      const ctx: RoastContext = {
        ...makeCtx({ todayMs: 30 * MS.minute, yesterdayMs: 2 * MS.hour, intensity: 'gentle' }),
        locale,
        now: NOW + i * MS.day,
      };
      const text = dailyRoast(ctx).text;
      if (text.includes(marker)) {
        expect(text).toContain(delta);
        found = true;
      }
    }
    expect(found).toBe(true);
  });

  it('site keywords match whole labels or host suffixes, never substrings', () => {
    expect(siteMatches('x.com', 'x.com')).toBe(true);
    expect(siteMatches('mobile.x.com', 'x.com')).toBe(true);
    expect(siteMatches('netflix.com', 'x.com')).toBe(false);
    expect(siteMatches('dropbox.com', 'x.com')).toBe(false);
    expect(siteMatches('m.youtube.com', 'youtube')).toBe(true);
    expect(siteMatches('notyoutube.io', 'youtube')).toBe(false);
    expect(siteMatches('web.bale.ai', 'bale.ai')).toBe(true);
    expect(siteMatches('baleen.ai', 'bale.ai')).toBe(false);
  });

  it.each(LOCALES)('netflix.com gets streaming roasts, not X/Twitter ones (%s)', (locale) => {
    const streaming = locale === 'en' ? /episode|watching/i : /قسمت|تماشا/;
    for (const intensity of INTENSITIES) {
      for (let i = 0; i < 30; i++) {
        const ctx: RoastContext = {
          ...makeCtx({ todayDomains: { 'netflix.com': [2 * MS.hour, 3] }, intensity }),
          locale,
          now: NOW + i * MS.day,
        };
        expect(domainRoast(ctx, 'netflix.com').text).toMatch(streaming);
      }
    }
  });

  it('Persian empty states stay honest', () => {
    const ctx: RoastContext = { ...makeCtx({ todayMs: 0 }), locale: 'fa' };
    expect(dailyRoast(ctx).text).toMatch(/ثبت نشده/);
    expect(domainRoast(ctx, 'youtube.com').text).toContain('YouTube');
    expect(weeklyRoast(ctx).text).toMatch(/[\u0600-\u06FF]/);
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

  it('the sleepy line quotes the real hour', () => {
    const ctx = makeCtx({ todayMs: MS.hour, hour: 2 });
    const state = mascotState(ctx, 'savage');
    expect(state.mood).toBe('sleepy');
    expect(state.line).toContain('2 AM');
    expect(mascotState({ ...ctx, locale: 'fa' }, 'savage').line).toContain('ساعت ۲');
  });

  it('the shocked line quotes the real total and site', () => {
    const ctx = makeCtx({ todayDomains: { 'youtube.com': [9 * MS.hour, 4] } });
    const state = mascotState(ctx, 'savage');
    expect(state.mood).toBe('shocked');
    expect(state.line).toContain('9h');
    expect(state.line).toContain('YouTube');
    const fa = mascotState({ ...ctx, locale: 'fa' }, 'savage');
    expect(fa.line).toContain('۹ ساعت');
    expect(mascotState(makeCtx({ todayMs: 7 * MS.hour }), 'savage').line).toContain('7h');
  });

  it('speaks Persian in every mood', () => {
    const contexts = [
      makeCtx({ todayMs: 0 }),
      makeCtx({ todayMs: 20 * MS.minute }),
      makeCtx({ todayMs: 90 * MS.minute }),
      makeCtx({ todayMs: 4 * MS.hour }),
      makeCtx({ todayMs: 7 * MS.hour }),
      makeCtx({ todayMs: MS.hour, hour: 3 }),
      makeCtx({ todayMs: 30 * MS.minute, yesterdayMs: 3 * MS.hour }),
    ];
    const moods = new Set<string>();
    for (const ctx of contexts) {
      const state = mascotState({ ...ctx, locale: 'fa' }, 'savage');
      moods.add(state.mood);
      expect(state.line).toMatch(/[\u0600-\u06FF]/);
      expect(state.line).not.toMatch(/[0-9]|undefined|NaN/);
    }
    expect(moods.size).toBe(7);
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
