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

/** "Early" starts at 4 AM: before that, being up is the night owl's business. */
const EARLY_BIRD_FROM_HOUR = 4;

/**
 * Checks see full per-site stats only for `ctx.today` and `ctx.yesterday`;
 * older days arrive as totals in `ctx.history`. Evaluation runs after every
 * flush, so a domain-level unlock is caught on the day it happens (or, via
 * `yesterday`, right after midnight) without keeping per-site maps for
 * every past day.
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
      // The day's FIRST activity decides: a late session running past
      // midnight starts the day at 00:xx — a night owl, not an early bird.
      // firstVisit === 0 means "unknown" — never treat it as a real timestamp.
      const starts = Object.values(today.byDomain)
        .map((d) => d.firstVisit)
        .filter((t) => t > 0);
      if (starts.length === 0) return false;
      const hour = hourOfDay(Math.min(...starts));
      return hour >= EARLY_BIRD_FROM_HOUR && hour < 6;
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
