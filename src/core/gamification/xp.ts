/**
 * TABAH! — XP & levels.
 *
 * XP is awarded for engagement with the tracker and for HEALTHY behaviour
 * (challenges, streaks, touching grass) — never per-minute of browsing, so
 * grinding screen time has no upside.
 */

import type { Profile } from '../types';

/** XP needed to REACH level L is `50 * (L-1)²` — a gentle quadratic curve. */
export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  return 50 * (level - 1) * (level - 1);
}

/** Current level from total XP. */
export function levelForXp(xp: number): number {
  let level = 1;
  while (xpForLevel(level + 1) <= xp && level < 99) level += 1;
  return level;
}

export interface LevelProgress {
  level: number;
  xp: number;
  /** XP total at which the next level unlocks. */
  nextLevelXp: number;
  /** XP earned inside the current level band. */
  intoLevel: number;
  /** Width of the current level band. */
  bandSize: number;
  /** 0–1 progress toward the next level. */
  progress: number;
}

export function levelProgress(profile: Profile): LevelProgress {
  const xp = Math.max(0, profile.xp);
  const level = levelForXp(xp);
  const currentFloor = xpForLevel(level);
  const nextLevelXp = xpForLevel(level + 1);
  const bandSize = nextLevelXp - currentFloor;
  const intoLevel = xp - currentFloor;
  return {
    level,
    xp,
    nextLevelXp,
    intoLevel,
    bandSize,
    progress: bandSize > 0 ? Math.min(1, intoLevel / bandSize) : 1,
  };
}

/** Award XP (clamped, mutation-style on a Profile). */
export function awardXp(profile: Profile, amount: number): void {
  profile.xp = Math.max(0, Math.min(10_000_000, profile.xp + Math.round(amount)));
}
