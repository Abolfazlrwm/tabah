/**
 * TABAH! — gamification engine.
 *
 * Runs after every tracking flush (and after import), over REAL stored data:
 *   1. updates the daily streak,
 *   2. awards the once-per-day "first activity" XP bonus,
 *   3. generates + evaluates daily challenges,
 *   4. evaluates achievements,
 *   5. awards XP for everything above.
 *
 * Pure mutation over TabahData — persistence is the caller's job. Returns the
 * ids of achievements unlocked in THIS run so the background worker can show
 * notifications.
 */

import type { TabahData } from '../types';
import { dayKey, prevDayKey, MS } from '../time';
import { evaluateAchievements, ACHIEVEMENT_MAP } from './achievements';
import {
  CHALLENGE_MAP,
  CHALLENGE_XP,
  generateDailyChallenges,
  isLateInDay,
  type ChallengeDef,
} from './challenges';
import { awardXp } from './xp';
import { MIN_TRACKED_DAY_MS } from '../../background/tracker';

export const DAILY_BONUS_XP = 10;

export interface GamificationResult {
  unlockedAchievements: string[];
  completedChallenges: string[];
  xpGained: number;
}

export function runGamification(data: TabahData, now: number): GamificationResult {
  const todayKey = dayKey(now);
  const today = data.days[todayKey] ?? null;
  const yesterday = data.days[prevDayKey(todayKey)] ?? null;
  const before = data.profile.xp;

  const completedChallenges: string[] = [];

  // --- streak -------------------------------------------------------------
  const trackedToday = today !== null && today.totalMs >= MIN_TRACKED_DAY_MS;
  if (trackedToday && data.profile.streak.lastActiveDay !== todayKey) {
    if (data.profile.streak.lastActiveDay === prevDayKey(todayKey)) {
      data.profile.streak.current += 1;
    } else {
      data.profile.streak.current = 1;
    }
    data.profile.streak.lastActiveDay = todayKey;
    data.profile.streak.best = Math.max(data.profile.streak.best, data.profile.streak.current);
    // Streak upkeep counts as engagement with the tracker itself.
    awardXp(data.profile, DAILY_BONUS_XP);
    data.profile.dailyBonusDay = todayKey;
  }

  // --- daily challenges -----------------------------------------------------
  const challenges = data.profile.challenges;
  if (challenges.date !== todayKey) {
    // Day rolled over: certify the PREVIOUS day's set against its final,
    // complete data (the user may have closed Chrome before the evening
    // gate) — then generate today's set.
    const prevDate = challenges.date;
    if (prevDate && /^\d{4}-\d{2}-\d{2}$/.test(prevDate)) {
      const prevDay = data.days[prevDate] ?? {
        date: prevDate,
        totalMs: 0,
        visitCount: 0,
        byDomain: {},
      };
      const prevYesterday = data.days[prevDayKey(prevDate)] ?? null;
      for (const item of challenges.items) {
        if (item.status !== 'active') continue;
        const def = CHALLENGE_MAP.get(item.id);
        if (!def) continue;
        const target = def.target(prevYesterday);
        if (target === null) continue;
        try {
          if (def.check(prevDay, target, true)) {
            item.status = 'done';
            item.completedAt = now;
            completedChallenges.push(item.id);
          }
        } catch {
          // never break the flush loop on a bad check
        }
      }
    }
    challenges.date = todayKey;
    challenges.items = generateDailyChallenges(todayKey, yesterday).map((id) => ({
      id,
      status: 'active' as const,
    }));
  }
  if (today) {
    const lateInDay = isLateInDay(now);
    for (const item of challenges.items) {
      if (item.status !== 'active') continue;
      const def = CHALLENGE_MAP.get(item.id);
      if (!def) continue;
      const target = def.target(yesterday);
      if (target === null) continue;
      try {
        if (def.check(today, target, lateInDay)) {
          item.status = 'done';
          item.completedAt = now;
          completedChallenges.push(item.id);
        }
      } catch {
        // A broken challenge check must never break the flush loop.
      }
    }
  }

  // --- achievements ---------------------------------------------------------
  const unlockedAchievements = evaluateAchievements({
    today,
    yesterday,
    week: { totalMs: 0, visits: 0, dayCount: 0, activeDays: [], domains: [], dailyAvgMs: 0 },
    history: Object.values(data.days)
      .filter((d) => d.totalMs > 0)
      .map((d) => ({ date: d.date, totalMs: d.totalMs }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    profile: data.profile,
    settings: data.settings,
    now,
  });

  // --- XP -------------------------------------------------------------------
  awardXp(data.profile, CHALLENGE_XP * completedChallenges.length);
  for (const id of unlockedAchievements) {
    const def = ACHIEVEMENT_MAP.get(id);
    if (def) awardXp(data.profile, def.xp);
  }

  return {
    unlockedAchievements,
    completedChallenges,
    xpGained: data.profile.xp - before,
  };
}

/** Challenge title with the real target filled in. */
export function challengeDisplay(
  def: ChallengeDef,
  target: number,
  formatMs: (ms: number) => string,
): string {
  const value = def.unit === 'ms' ? formatMs(target) : String(target);
  return def.title.replace('{target}', value);
}

export { MS };
