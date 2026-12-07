/**
 * TABAH! — roast template integrity.
 *
 * Every template is a lambda interpolating real stats. A typo in a field
 * name renders "undefined" to the user and type-checks fine inside a template
 * literal's `${}` only when the field exists — so this sweep renders EVERY
 * pool (daily / weekly / per-site / generic, all intensities) across enough
 * seeded days that every template is selected, and checks the output.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import {
  achievementRoast,
  dailyRoast,
  domainRoast,
  oneLiner,
  registerRoastPools,
  weeklyRoast,
  type RoastContext,
  type RoastLocale,
} from '../src/core/roast/engine';
import { EN_POOLS } from '../src/core/roast/pools.en';
import { FA_POOLS } from '../src/core/roast/pools.fa';
import { domainDisplayName } from '../src/core/urls';
import { ACHIEVEMENTS } from '../src/core/gamification/achievements';
import type { DayStats, RoastIntensity } from '../src/core/types';
import { MS, nextDayStart } from '../src/core/time';
import { localTime } from './helpers';

// In the pages Persian templates arrive with the lazy language pack
// (tests/language-pack.test.ts); here the engine gets them directly.
beforeAll(() => registerRoastPools('fa', FA_POOLS));

const INTENSITIES: RoastIntensity[] = ['gentle', 'savage', 'nuclear'];
const LOCALES: RoastLocale[] = ['en', 'fa'];
const SITES = [
  'youtube.com',
  'instagram.com',
  'tiktok.com',
  'facebook.com',
  'reddit.com',
  'x.com',
  'twitter.com',
  'netflix.com',
  'twitch.tv',
  'github.com',
  'stackoverflow.com',
  'gitlab.com',
  'amazon.com',
  'aparat.com',
  'web.telegram.org',
  'web.eitaa.com',
  'web.bale.ai',
  'digikala.com',
  'divar.ir',
  'filimo.com',
  'namava.ir',
  'varzesh3.com',
  'example.org',
];
const SWEEP_DAYS = 200;

function day(date: string): DayStats {
  const byDomain: DayStats['byDomain'] = {};
  let totalMs = 0;
  SITES.forEach((domain, i) => {
    const ms = (i + 1) * 7 * MS.minute;
    totalMs += ms;
    byDomain[domain] = { domain, ms, visits: i + 2, firstVisit: 1, lastVisit: 2 };
  });
  return { date, totalMs, visitCount: 99, byDomain };
}

function ctxFor(now: number, intensity: RoastIntensity, locale: RoastLocale = 'en'): RoastContext {
  const today = day('2026-06-15');
  return {
    today,
    yesterday: { ...day('2026-06-14'), totalMs: today.totalMs / 2 },
    week: {
      totalMs: today.totalMs * 5,
      visits: 400,
      dayCount: 5,
      activeDays: [],
      domains: [],
      dailyAvgMs: today.totalMs,
    },
    now,
    intensity,
    locale,
  };
}

function assertClean(text: string, locale: RoastLocale = 'en'): void {
  expect(text.length).toBeGreaterThan(10);
  expect(text).not.toMatch(/undefined|NaN|\[object|null|\$\{|\{target\}/);
  if (locale === 'fa') {
    // Persian output carries Persian digits only — site names are the one
    // thing allowed to keep theirs (e.g. "Varzesh3").
    let prose = text;
    for (const site of SITES) prose = prose.split(domainDisplayName(site)).join('');
    expect(prose, text).not.toMatch(/[0-9]/);
    expect(prose, text).toMatch(/[\u0600-\u06FF]/);
  }
}

const CASES = LOCALES.flatMap((locale) => INTENSITIES.map((intensity) => [locale, intensity] as const));

describe('every roast template renders real numbers', () => {
  it.each(CASES)('daily, weekly and one-liner pools (%s, %s)', (locale, intensity) => {
    const seen = new Set<string>();
    let now = localTime(2026, 1, 1, 9, 0);
    for (let i = 0; i < SWEEP_DAYS; i++) {
      const ctx = ctxFor(now, intensity, locale);
      for (const text of [dailyRoast(ctx).text, weeklyRoast(ctx).text, oneLiner(ctx)]) {
        assertClean(text, locale);
        seen.add(text);
      }
      now = nextDayStart(now) + 9 * MS.hour;
    }
    expect(seen.size).toBeGreaterThan(10);
  });

  it.each(CASES)('per-site and generic pools (%s, %s)', (locale, intensity) => {
    let now = localTime(2026, 1, 1, 9, 0);
    for (let i = 0; i < SWEEP_DAYS; i++) {
      const ctx = ctxFor(now, intensity, locale);
      for (const site of SITES) assertClean(domainRoast(ctx, site).text, locale);
      now = nextDayStart(now) + 9 * MS.hour;
    }
  });

  it('English counts read naturally at one — never "1 visits"', () => {
    const one = (domain: string) => ({ domain, ms: 20 * MS.minute, visits: 1, firstVisit: 1, lastVisit: 2 });
    let now = localTime(2026, 1, 1, 9, 0);
    for (let i = 0; i < SWEEP_DAYS / 4; i++) {
      for (const site of SITES) {
        for (const intensity of INTENSITIES) {
          const ctx: RoastContext = {
            today: { date: '2026-06-15', totalMs: 20 * MS.minute, visitCount: 1, byDomain: { [site]: one(site) } },
            yesterday: null,
            week: { totalMs: 20 * MS.minute, visits: 1, dayCount: 1, activeDays: [], domains: [], dailyAvgMs: 0 },
            now,
            intensity,
          };
          for (const text of [dailyRoast(ctx).text, domainRoast(ctx, site).text]) {
            expect(text).not.toMatch(/\b1 (visits|sites|websites|tab switches|times|parties)\b/);
          }
        }
      }
      now = nextDayStart(now) + 9 * MS.hour;
    }
  });

  it('both languages offer the same pool shape', () => {
    for (const intensity of INTENSITIES) {
      expect(FA_POOLS.daily[intensity].length).toBeGreaterThanOrEqual(EN_POOLS.daily[intensity].length);
      expect(FA_POOLS.weekly[intensity].length).toBe(EN_POOLS.weekly[intensity].length);
      expect(FA_POOLS.genericSite[intensity].length).toBe(EN_POOLS.genericSite[intensity].length);
      expect(FA_POOLS.oneLiners[intensity].length).toBeGreaterThanOrEqual(5);
    }
    for (const group of [...EN_POOLS.sites, ...FA_POOLS.sites]) {
      for (const intensity of INTENSITIES) expect(group[intensity].length).toBeGreaterThan(0);
    }
  });

  it.each(LOCALES)('every achievement has its own celebration line (%s)', (locale) => {
    const fallback = achievementRoast('not-a-real-achievement', locale);
    for (const def of ACHIEVEMENTS) {
      const line = achievementRoast(def.id, locale);
      assertClean(line, locale);
      expect(line).not.toBe(fallback);
    }
  });
});
