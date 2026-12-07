/**
 * Daily time limits per site.
 *
 * A limit is keyed by a site pattern with the same matching rules as
 * exclusions (`youtube.com` also covers `m.youtube.com`) and a budget in
 * minutes. Limits never block anything —
 * crossing one triggers a single notification per site per day.
 */

import { isExcluded, normalizeExclusionPattern } from './urls';

export const MIN_LIMIT_MINUTES = 5;
export const MAX_LIMIT_MINUTES = 24 * 60;
const MAX_LIMITS = 50;

export type SiteLimits = Record<string, number>;

export interface LimitStatus {
  pattern: string;
  limitMs: number;
  usedMs: number;
  /** 0…∞ — above 1 means the limit was exceeded. */
  fraction: number;
}

/** Defensive read of persisted/imported limits. Invalid entries are dropped. */
export function sanitizeLimits(raw: unknown): SiteLimits {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: SiteLimits = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_LIMITS) break;
    const pattern = normalizeExclusionPattern(key);
    const minutes = clampMinutes(value);
    if (pattern && minutes !== null) out[pattern] = minutes;
  }
  return out;
}

export function clampMinutes(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(MAX_LIMIT_MINUTES, Math.max(MIN_LIMIT_MINUTES, Math.round(value)));
}

/** Usage against every limit for one day's sites, most-consumed first. */
export function limitStatuses(
  sites: ReadonlyArray<{ domain: string; ms: number }>,
  limits: SiteLimits,
): LimitStatus[] {
  return Object.entries(limits)
    .map(([pattern, minutes]) => {
      const limitMs = minutes * 60_000;
      let usedMs = 0;
      for (const site of sites) {
        if (isExcluded(site.domain, [pattern])) usedMs += site.ms;
      }
      return { pattern, limitMs, usedMs, fraction: limitMs > 0 ? usedMs / limitMs : 0 };
    })
    .sort((a, b) => b.fraction - a.fraction);
}

/**
 * The key an announced limit is remembered by: site AND budget, so raising
 * a limit you already passed re-arms its alert for the new budget.
 */
export function limitAlertKey(status: Pick<LimitStatus, 'pattern' | 'limitMs'>): string {
  return `${status.pattern}@${status.limitMs}`;
}

/**
 * Limits crossed today that have not been announced yet. `alreadyNotified`
 * holds alert keys; a bare pattern (stored before keys carried the budget)
 * still counts as announced, whatever the budget.
 */
export function newlyExceeded(
  statuses: LimitStatus[],
  alreadyNotified: readonly string[],
): LimitStatus[] {
  return statuses.filter(
    (s) =>
      s.usedMs >= s.limitMs &&
      !alreadyNotified.includes(limitAlertKey(s)) &&
      !alreadyNotified.includes(s.pattern),
  );
}
