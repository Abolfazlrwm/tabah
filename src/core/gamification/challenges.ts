/**
 * TABAH! — daily challenges.
 *
 * 3 challenges are generated per local day, deterministically seeded by the
 * date so they never reshuffle mid-day. Targets are derived from REAL stored
 * data (yesterday's usage), never invented. Challenges reward moderation and
 * healthy behaviour only.
 */

import type { DayStats } from '../types';
import { MS, hourOfDay, seededRandom } from '../time';
import { topDomain } from '../aggregations';

export interface ChallengeDef {
  id: string;
  /** Title with a `{target}` placeholder resolved by `formatTarget`. */
  title: string;
  /** Static part shown under the title. */
  description: string;
  unit: 'ms' | 'count';
  /** Compute today's target from yesterday's REAL data; null = not offered today. */
  target: (yesterday: DayStats | null) => number | null;
  /**
   * Completion check. `lateInDay` gates comparisons against a full previous
   * day so a challenge can't complete at 00:30 AM.
   */
  check: (today: DayStats, target: number, lateInDay: boolean) => boolean;
}

function round15(min: number): number {
  return Math.max(15, Math.round(min / 15) * 15);
}

/** "Evening" threshold for full-day comparisons. */
const EVENING_HOUR = 20;

export const CHALLENGES: ChallengeDef[] = [
  {
    id: 'stay-under',
    title: 'Stay under {target} today',
    description: "Beat your own pace. 80% of yesterday, rounded kindly. Certified at day's end.",
    unit: 'ms',
    target: (yesterday) => {
      if (!yesterday || yesterday.totalMs < 30 * MS.minute) return 2 * MS.hour;
      return round15((yesterday.totalMs * 0.8) / MS.minute) * MS.minute;
    },
    check: (today, target, lateInDay) => lateInDay && today.totalMs > 0 && today.totalMs < target,
  },
  {
    id: 'beat-yesterday',
    title: 'End today under {target}',
    description: "Less time than yesterday. Certified at day's end.",
    unit: 'ms',
    target: (yesterday) => {
      if (!yesterday || yesterday.totalMs < 30 * MS.minute) return null;
      return yesterday.totalMs;
    },
    check: (today, target, lateInDay) => lateInDay && today.totalMs > 0 && today.totalMs < target,
  },
  {
    id: 'no-binge',
    title: 'Keep every site under {target}',
    description: "No single site may eat your whole day. Certified at day's end.",
    unit: 'ms',
    target: (yesterday) => {
      const top = topDomain(yesterday);
      if (!top) return null;
      return round15(Math.max(45, (top.ms / MS.minute) * 1.2)) * MS.minute;
    },
    check: (today, target, lateInDay) => {
      if (!lateInDay || today.totalMs < 15 * MS.minute) return false;
      let top = 0;
      for (const d of Object.values(today.byDomain)) top = Math.max(top, d.ms);
      return top < target;
    },
  },
  {
    id: 'focus-sites',
    title: 'Visit {target} sites or fewer',
    description: "A quiet day across the whole internet. Certified at day's end.",
    unit: 'count',
    target: () => 6,
    check: (today, target, lateInDay) =>
      lateInDay && today.totalMs >= 30 * MS.minute && Object.keys(today.byDomain).length <= target,
  },
  {
    id: 'no-tab-storm',
    title: 'Fewer than {target} tab switches',
    description: "Your tabs called. They want a break. Certified at day's end.",
    unit: 'count',
    target: (yesterday) => {
      const base = yesterday?.visitCount ?? 0;
      return Math.min(60, Math.max(12, base + 5));
    },
    check: (today, target, lateInDay) =>
      lateInDay && today.totalMs >= 30 * MS.minute && today.visitCount < target,
  },
];

export const CHALLENGE_MAP = new Map(CHALLENGES.map((c) => [c.id, c]));

export const CHALLENGE_XP = 40;

/** Deterministically choose 3 challenges for a given day key. */
export function generateDailyChallenges(dateKey: string, yesterday: DayStats | null): string[] {
  const rng = seededRandom(`challenges:${dateKey}`);
  const available = CHALLENGES.filter((c) => c.target(yesterday) !== null);
  const pool = [...available];
  const picked: string[] = [];
  while (picked.length < 3 && pool.length > 0) {
    const idx = Math.floor(rng() * pool.length) % pool.length;
    const def = pool[idx] as ChallengeDef;
    picked.push(def.id);
    pool.splice(idx, 1);
  }
  return picked;
}

/** Is it late enough in the day for full-day comparisons? */
export function isLateInDay(now: number): boolean {
  return hourOfDay(now) >= EVENING_HOUR;
}
