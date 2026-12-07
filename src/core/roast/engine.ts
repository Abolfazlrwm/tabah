/**
 * TABAH! — the Roast engine. 🔥
 *
 * Personality rules:
 *   - Every number in every joke comes from REAL stored data. No fake stats.
 *   - Intensity pools: `gentle` (soft nudges), `savage` (the house voice),
 *     `nuclear` (dramatic — but never offensive, discriminatory, or punching
 *     at anything but the user's own tab habits).
 *   - Selection is deterministic per (kind, day, intensity), so the daily
 *     roast does not flicker on every render. One-liners rotate hourly.
 *
 * Wording lives in per-language pools (pools.en.ts, pools.fa.ts); this
 * module computes the real numbers, formats them for the language, and picks.
 */

import type { DayStats, PeriodAggregate, Roast, RoastIntensity } from '../types';
import { dayKey, hourOfDay, pct, seededPick } from '../time';
import { domainDisplayName } from '../urls';
import { topDomain } from '../aggregations';
import { formatCount, formatDeltaFor, formatDurationFor } from '../../i18n/units';
import { achievementLine } from './achievementLines';
import { EN_POOLS } from './pools.en';
import type { DomainParams, Params, RoastLocale, RoastPools, SiteTemplate } from './types';

export type { RoastLocale } from './types';

export interface RoastContext {
  today: DayStats | null;
  yesterday: DayStats | null;
  week: PeriodAggregate;
  now: number;
  intensity: RoastIntensity;
  /** Output language; English when omitted. */
  locale?: RoastLocale;
}

/** Template pools by language. English is built in; others register when their pack loads. */
const POOLS: Partial<Record<RoastLocale, RoastPools>> = { en: EN_POOLS };

export function registerRoastPools(locale: RoastLocale, pools: RoastPools): void {
  POOLS[locale] = pools;
}

/**
 * The language a roast is written in and its templates: the requested
 * language if its pool is loaded, else English — so the wording and the
 * number formatting always agree.
 */
function language(ctx: RoastContext): { locale: RoastLocale; pools: RoastPools } {
  const locale = ctx.locale ?? 'en';
  const pools = POOLS[locale];
  return pools ? { locale, pools } : { locale: 'en', pools: EN_POOLS };
}

function buildParams(ctx: RoastContext): Params {
  const { locale, pools } = language(ctx);
  const duration = (ms: number) => formatDurationFor(ms, locale);
  const count = (value: number) => formatCount(value, locale);

  const today = ctx.today;
  const totalMs = today?.totalMs ?? 0;
  const top = topDomain(today);
  const weekTop = ctx.week.domains[0];
  const weekAvgMs = ctx.week.dayCount > 0 ? ctx.week.totalMs / ctx.week.dayCount : 0;
  const yesterdayMs = ctx.yesterday?.totalMs ?? 0;
  const visitCount = today?.visitCount ?? 0;
  const domainCount = today ? Object.keys(today.byDomain).length : 0;
  const topName = top ? domainDisplayName(top.domain) : pools.nowhere;
  const hour = hourOfDay(ctx.now);
  return {
    total: duration(totalMs),
    totalMs,
    topName,
    topMs: duration(top?.ms ?? 0),
    topShare: count(top ? pct(top.ms, totalMs) : 0),
    visits: count(visitCount),
    visitCount,
    domains: count(domainCount),
    domainCount,
    yesterdayDelta: formatDeltaFor(totalMs - yesterdayMs, locale),
    weekAvg: duration(weekAvgMs),
    weekTotal: duration(ctx.week.totalMs),
    weekTopName: weekTop && weekTop.ms > 0 ? domainDisplayName(weekTop.domain) : topName,
    hour,
    isMorning: hour < 12,
    isLate: hour >= 22 || hour < 5,
  };
}

/**
 * Does `domain` belong to a site keyword? Keywords with a dot are matched as
 * a host suffix (`x.com` hits `x.com` and `mobile.x.com`, never
 * `netflix.com`); bare keywords must equal a whole hostname label
 * (`youtube` hits `m.youtube.com`, not `notyoutube.io`).
 */
export function siteMatches(domain: string, keyword: string): boolean {
  if (keyword.includes('.')) return domain === keyword || domain.endsWith(`.${keyword}`);
  return domain.split('.').includes(keyword);
}

function siteTemplates(
  pools: RoastPools,
  domain: string,
  intensity: RoastIntensity,
): SiteTemplate[] {
  for (const group of pools.sites) {
    if (group.match.some((keyword) => siteMatches(domain, keyword))) return group[intensity];
  }
  return pools.genericSite[intensity];
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

function mkRoast(kind: Roast['kind'], text: string, seed: string): Roast {
  return { kind, text, seed };
}

/** The roast for "today so far" — stable within a day + intensity. */
export function dailyRoast(ctx: RoastContext): Roast {
  const { pools } = language(ctx);
  const p = buildParams(ctx);
  if (p.totalMs === 0) return mkRoast('daily', pools.emptyDay, 'empty');
  const seed = `daily:${dayKey(ctx.now)}:${ctx.intensity}`;
  return mkRoast('daily', seededPick(pools.daily[ctx.intensity], seed)(p), seed);
}

/** Roast a specific domain using its REAL usage. */
export function domainRoast(ctx: RoastContext, domain: string): Roast {
  const { locale, pools } = language(ctx);
  const day = ctx.today;
  const stats = day?.byDomain[domain];
  const domainName = domainDisplayName(domain);
  if (!day || !stats || stats.ms <= 0) {
    return mkRoast('domain', pools.emptyDomain(domainName), `empty:${domain}`);
  }
  const dp: DomainParams = {
    ...buildParams(ctx),
    domain,
    domainName,
    domainMs: formatDurationFor(stats.ms, locale),
    domainShare: formatCount(pct(stats.ms, day.totalMs), locale),
    domainVisits: formatCount(stats.visits, locale),
    domainVisitCount: stats.visits,
  };
  const seed = `domain:${dayKey(ctx.now)}:${domain}:${ctx.intensity}`;
  return mkRoast('domain', seededPick(siteTemplates(pools, domain, ctx.intensity), seed)(dp), seed);
}

/** Weekly roast across the last 7 days — quotes the week's own numbers. */
export function weeklyRoast(ctx: RoastContext): Roast {
  const { pools } = language(ctx);
  if (ctx.week.totalMs === 0) return mkRoast('weekly', pools.emptyWeek, 'week:empty');
  const seed = `weekly:${dayKey(ctx.now)}:${ctx.intensity}`;
  return mkRoast('weekly', seededPick(pools.weekly[ctx.intensity], seed)(buildParams(ctx)), seed);
}

/** Celebration line for a freshly unlocked achievement. */
export function achievementRoast(achievementId: string, locale: RoastLocale = 'en'): string {
  return achievementLine(achievementId, locale);
}

/** Random one-liner; rotates hourly so it feels alive without flickering. */
export function oneLiner(ctx: RoastContext): string {
  const seed = `liner:${dayKey(ctx.now)}:${hourOfDay(ctx.now)}:${ctx.intensity}`;
  return seededPick(language(ctx).pools.oneLiners[ctx.intensity], seed);
}
