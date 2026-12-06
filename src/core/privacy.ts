/**
 * TABAH! — privacy operations over stored usage.
 *
 * Excluding a site stops FUTURE tracking. `purgeSiteHistory` is the explicit,
 * user-requested counterpart for the past: it removes every stored entry for
 * hosts matching an exclusion pattern and subtracts their time and visits
 * from the day totals, so the remaining stats stay internally consistent.
 */

import type { DayStats } from './types';
import { isExcluded } from './urls';

export interface PurgeResult {
  /** Milliseconds of tracked time removed. */
  removedMs: number;
  /** Visits removed. */
  removedVisits: number;
  /** Distinct hosts removed (e.g. `mail.google.com`, `google.com`). */
  hosts: string[];
  /** Days that contained matching hosts. */
  dayCount: number;
}

/** What a purge WOULD remove — for the confirmation prompt. Pure. */
export function previewSitePurge(days: Record<string, DayStats>, pattern: string): PurgeResult {
  return scan(days, pattern, false);
}

/** Remove all history for hosts matching `pattern` (same rules as exclusions). Mutates `days`. */
export function purgeSiteHistory(days: Record<string, DayStats>, pattern: string): PurgeResult {
  return scan(days, pattern, true);
}

function scan(days: Record<string, DayStats>, pattern: string, apply: boolean): PurgeResult {
  const hosts = new Set<string>();
  let removedMs = 0;
  let removedVisits = 0;
  let dayCount = 0;
  for (const day of Object.values(days)) {
    let touched = false;
    for (const [domain, site] of Object.entries(day.byDomain)) {
      if (!isExcluded(domain, [pattern])) continue;
      touched = true;
      hosts.add(domain);
      removedMs += site.ms;
      removedVisits += site.visits;
      if (apply) {
        day.totalMs = Math.max(0, day.totalMs - site.ms);
        day.visitCount = Math.max(0, day.visitCount - site.visits);
        delete day.byDomain[domain];
      }
    }
    if (touched) dayCount += 1;
  }
  return { removedMs, removedVisits, hosts: [...hosts].sort(), dayCount };
}
