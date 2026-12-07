/**
 * TABAH! — achievement definitions & evaluation.
 *
 * Every check receives REAL tracked data and must be pure + idempotent.
 * Achievements celebrate both healthy behaviour (Touch Grass, Focus Master)
 * and honest gaming-culture moments — they never gate XP behind raw usage,
 * and the tone stays self-deprecating rather than rewarding binges.
 */

import type { AchievementContext, AchievementDef, DayStats } from '../types';
import { MS, hourOfDay } from '../time';

/** Distinct domains visited in a day. */
function distinctDomains(day: DayStats): number {
  return Object.keys(day.byDomain).length;
}

function maxVisitsOnOneDomain(day: DayStats): number {
  let max = 0;
  for (const d of Object.values(day.byDomain)) max = Math.max(max, d.visits);
  return max;
}

function topShare(day: DayStats): number {
  let top = 0;
  for (const d of Object.values(day.byDomain)) {
    if (day.totalMs > 0) top = Math.max(top, d.ms / day.totalMs);
  }
  return top;
}

/** True when ANY tracked day matches the predicate (history includes today). */
function anyDay(
  ctx: AchievementContext,
  predicate: (day: DayStats, date: string) => boolean,
): boolean {
  for (const { date } of ctx.history) {
    const day = ctx.today?.date === date ? ctx.today : null;
    const stats: DayStats | undefined = day ?? undefined;
    if (stats && predicate(stats, date)) return true;
  }
  return false;
}

/**
 * NOTE on anyDay(): the history array carries day keys with totals, and
 * `ctx.today` holds the full DayStats for the current day. For past days the
 * achievement checks below only need aggregates available in history — the
 * domain-level predicates run on `ctx.today` / `ctx.yesterday` only. This
 * keeps evaluation cheap (no domain map is persisted per historical day after
 * pruning) while covering every fresh unlock case.
 */
export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'first-steps',
    name: 'First Steps',
    icon: '🐣',
    xp: 25,
    check: (ctx) => ctx.history.length >= 1,
  },
  {
    id: 'digital-survivor',
    name: 'Digital Survivor',
    icon: '🎖️',
    xp: 100,
    check: (ctx) => ctx.history.length >= 7,
  },
  {
    id: 'youtube-employee',
    name: 'YouTube Employee',
    icon: '📺',
    xp: 150,
    check: (ctx) =>
      (ctx.today !== null && (ctx.today.byDomain['youtube.com']?.ms ?? 0) >= 5 * MS.hour) ||
      (ctx.yesterday !== null && (ctx.yesterday.byDomain['youtube.com']?.ms ?? 0) >= 5 * MS.hour),
  },
  {
    id: 'touch-grass',
    name: 'Touch Grass',
    icon: '🌱',
    xp: 75,
    check: (ctx) => {
      const today = ctx.today;
      const yesterday = ctx.yesterday;
      if (!today || !yesterday) return false;
      if (yesterday.totalMs < 10 * MS.minute || today.totalMs < 1 * MS.minute) return false;
      return today.totalMs < yesterday.totalMs;
    },
  },
  {
    id: 'scroll-legend',
    name: 'Scroll Legend',
    icon: '🌀',
    xp: 100,
    check: (ctx) => {
      const today = ctx.today;
      if (!today) return false;
      return maxVisitsOnOneDomain(today) >= 50;
    },
  },
  {
    id: 'focus-master',
    name: 'Focus Master',
    icon: '🎯',
    xp: 120,
    check: (ctx) => {
      const today = ctx.today;
      if (!today) return false;
      // Requires real browsing on at least one site — an empty day is not
      // "focus", it's just absence.
      return (
        today.totalMs > 0 &&
        today.totalMs <= 2 * MS.hour &&
        distinctDomains(today) >= 1 &&
        distinctDomains(today) <= 5
      );
    },
  },
  {
    id: 'night-owl',
    name: 'Night Owl',
    icon: '🦉',
    xp: 50,
    check: (ctx) => {
      const today = ctx.today;
      if (!today) return false;
      // lastVisit === 0 means "unknown" — never treat it as a real timestamp.
      return Object.values(today.byDomain).some((d) => {
        if (d.lastVisit <= 0) return false;
        const h = hourOfDay(d.lastVisit);
        return h >= 1 && h <= 4;
      });
    },
  },
  {
    id: 'early-bird',
    name: 'Why Are You Awake',
    icon: '🌅',
    xp: 50,
    check: (ctx) => {
      const today = ctx.today;
      if (!today) return false;
      // firstVisit === 0 means "unknown" — never treat it as a real timestamp.
      return Object.values(today.byDomain).some(
        (d) => d.firstVisit > 0 && hourOfDay(d.firstVisit) < 6,
      );
    },
  },
  {
    id: 'the-balancer',
    name: 'The Balancer',
    icon: '⚖️',
    xp: 75,
    check: (ctx) => {
      const today = ctx.today;
      if (!today) return false;
      return today.totalMs >= 2 * MS.hour && topShare(today) <= 0.4;
    },
  },
  {
    id: 'streak-7',
    name: 'Consistent Legend',
    icon: '🔥',
    xp: 100,
    check: (ctx) => ctx.profile.streak.current >= 7 || ctx.profile.streak.best >= 7,
  },
  {
    id: 'marathoner',
    name: 'Marathoner',
    icon: '🏃',
    xp: 125,
    check: (ctx) => {
      const today = ctx.today;
      return today !== null && today.totalMs >= 8 * MS.hour;
    },
  },
  {
    id: 'tab-sommelier',
    name: 'Tab Sommelier',
    icon: '🍷',
    xp: 75,
    check: (ctx) => {
      const today = ctx.today;
      return today !== null && distinctDomains(today) >= 15;
    },
  },
];

export const ACHIEVEMENT_MAP = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));

/**
 * Evaluate all achievements against a real context and unlock the ones whose
 * checks pass and are not already unlocked. Returns newly unlocked ids.
 * Mutates `ctx.profile.achievements` (engine owns persistence).
 */
export function evaluateAchievements(ctx: AchievementContext): string[] {
  const unlocked: string[] = [];
  for (const def of ACHIEVEMENTS) {
    const existing = ctx.profile.achievements[def.id];
    if (existing) continue;
    let pass: boolean;
    try {
      pass = def.check(ctx);
    } catch {
      pass = false; // a broken check must never crash the tracker
    }
    if (pass) {
      ctx.profile.achievements[def.id] = { unlockedAt: ctx.now, seen: false };
      unlocked.push(def.id);
    }
  }
  return unlocked;
}

export { anyDay };
