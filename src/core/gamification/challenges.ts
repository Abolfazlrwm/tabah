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

/** Challenge logic. Display text lives in challengeText.ts, per language. */
export interface ChallengeDef {
  id: string;
  unit: 'ms' | 'count';
  /** Compute today's target from yesterday's REAL data; null = not offered today. */
  target: (yesterday: DayStats | null) => number | null;
  /**
   * Today's value the target caps — total time, the top site's time, sites
   * visited, tab switches. The single source for both certification and
   * the progress shown to the user, so the two can never disagree.
   */
  measure: (today: DayStats) => number;
  /** "N or fewer" (the target itself is fine) rather than "under N". */
  inclusive?: boolean;
  /** Real usage a day needs before it can be certified: an empty day is absence, not success. */
  minUsageMs: number;
}

function round15(min: number): number {
  return Math.max(15, Math.round(min / 15) * 15);
}

/** "Evening" threshold for full-day comparisons. */
const EVENING_HOUR = 20;

function topSiteMs(day: DayStats): number {
  let top = 0;
  for (const d of Object.values(day.byDomain)) top = Math.max(top, d.ms);
  return top;
}

export const CHALLENGES: ChallengeDef[] = [
  {
    id: 'stay-under',
    unit: 'ms',
    target: (yesterday) => {
      if (!yesterday || yesterday.totalMs < 30 * MS.minute) return 2 * MS.hour;
      return round15((yesterday.totalMs * 0.8) / MS.minute) * MS.minute;
    },
    measure: (today) => today.totalMs,
    minUsageMs: 1,
  },
  {
    id: 'beat-yesterday',
    unit: 'ms',
    target: (yesterday) => {
      if (!yesterday || yesterday.totalMs < 30 * MS.minute) return null;
      return yesterday.totalMs;
    },
    measure: (today) => today.totalMs,
    minUsageMs: 1,
  },
  {
    id: 'no-binge',
    unit: 'ms',
    target: (yesterday) => {
      const top = topDomain(yesterday);
      if (!top) return null;
      return round15(Math.max(45, (top.ms / MS.minute) * 1.2)) * MS.minute;
    },
    measure: topSiteMs,
    minUsageMs: 15 * MS.minute,
  },
  {
    id: 'focus-sites',
    unit: 'count',
    target: () => 6,
    measure: (today) => Object.keys(today.byDomain).length,
    inclusive: true,
    minUsageMs: 30 * MS.minute,
  },
  {
    id: 'no-tab-storm',
    unit: 'count',
    target: (yesterday) => {
      const base = yesterday?.visitCount ?? 0;
      return Math.min(60, Math.max(12, base + 5));
    },
    measure: (today) => today.visitCount,
    minUsageMs: 30 * MS.minute,
  },
];

/** Is `current` still inside the target ("under N", or "N or fewer")? */
export function withinTarget(def: ChallengeDef, current: number, target: number): boolean {
  return def.inclusive ? current <= target : current < target;
}

/**
 * Is the challenge met? `lateInDay` gates the comparison to a full day, so
 * a challenge can't complete at 00:30 AM.
 */
export function challengeMet(
  def: ChallengeDef,
  today: DayStats,
  target: number,
  lateInDay: boolean,
): boolean {
  return (
    lateInDay && today.totalMs >= def.minUsageMs && withinTarget(def, def.measure(today), target)
  );
}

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
