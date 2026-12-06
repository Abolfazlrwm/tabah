/**
 * TABAH! — roast template integrity.
 *
 * Every template is a lambda interpolating real stats. A typo in a field
 * name renders "undefined" to the user and type-checks fine inside a template
 * literal's `${}` only when the field exists — so this sweep renders EVERY
 * pool (daily / weekly / per-site / generic, all intensities) across enough
 * seeded days that every template is selected, and checks the output.
 */

import { describe, expect, it } from 'vitest';
import {
  achievementRoast,
  dailyRoast,
  domainRoast,
  oneLiner,
  weeklyRoast,
  type RoastContext,
} from '../src/core/roast/engine';
import { ACHIEVEMENTS } from '../src/core/gamification/achievements';
import type { DayStats, RoastIntensity } from '../src/core/types';
import { MS, nextDayStart } from '../src/core/time';
import { localTime } from './helpers';

const INTENSITIES: RoastIntensity[] = ['gentle', 'savage', 'nuclear'];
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

function ctxFor(now: number, intensity: RoastIntensity): RoastContext {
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
  };
}

function assertClean(text: string): void {
  expect(text.length).toBeGreaterThan(10);
  expect(text).not.toMatch(/undefined|NaN|\[object|null|\$\{|\{target\}/);
}

describe('every roast template renders real numbers', () => {
  it.each(INTENSITIES)('daily, weekly and one-liner pools (%s)', (intensity) => {
    const seen = new Set<string>();
    let now = localTime(2026, 1, 1, 9, 0);
    for (let i = 0; i < SWEEP_DAYS; i++) {
      const ctx = ctxFor(now, intensity);
      for (const text of [dailyRoast(ctx).text, weeklyRoast(ctx).text, oneLiner(ctx)]) {
        assertClean(text);
        seen.add(text);
      }
      now = nextDayStart(now) + 9 * MS.hour;
    }
    expect(seen.size).toBeGreaterThan(10);
  });

  it.each(INTENSITIES)('per-site and generic pools (%s)', (intensity) => {
    let now = localTime(2026, 1, 1, 9, 0);
    for (let i = 0; i < SWEEP_DAYS; i++) {
      const ctx = ctxFor(now, intensity);
      for (const site of SITES) assertClean(domainRoast(ctx, site).text);
      now = nextDayStart(now) + 9 * MS.hour;
    }
  });

  it('every achievement has its own celebration line', () => {
    const fallback = achievementRoast('not-a-real-achievement');
    for (const def of ACHIEVEMENTS) {
      const line = achievementRoast(def.id);
      assertClean(line);
      expect(line).not.toBe(fallback);
    }
  });
});
