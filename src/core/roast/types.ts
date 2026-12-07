/**
 * Shapes shared by the roast engine and its per-language template pools.
 *
 * Every value a template interpolates is computed from stored usage and
 * pre-formatted for the active language (digits, units, signs), so a pool
 * only decides wording — it can never invent or misformat a number.
 */

import type { RoastIntensity } from '../types';
import type { Locale } from '../../i18n/units';

export type RoastLocale = Locale;

/**
 * Values every daily/weekly template can safely interpolate. Counts come
 * twice: formatted for display, and raw for wording that depends on them
 * ("once" vs "3 times").
 */
export interface Params {
  /** Today's total, formatted. */
  total: string;
  totalMs: number;
  /** Today's top site (display name) and its time/share. */
  topName: string;
  topMs: string;
  topShare: string;
  visits: string;
  visitCount: number;
  domains: string;
  domainCount: number;
  /** Signed difference vs. yesterday, e.g. "+15m" / "−15m". */
  yesterdayDelta: string;
  /** Trailing-week daily average and total. */
  weekAvg: string;
  weekTotal: string;
  /** The week's top site — weekly templates must not quote today's. */
  weekTopName: string;
  hour: number;
  isMorning: boolean;
  isLate: boolean;
}

/** Params plus the roasted site's own numbers. */
export interface DomainParams extends Params {
  domain: string;
  domainName: string;
  domainMs: string;
  domainShare: string;
  domainVisits: string;
  domainVisitCount: number;
}

export type Template = (p: Params) => string;
export type SiteTemplate = (d: DomainParams) => string;

/** Site-specific templates, matched by a substring of the hostname. */
export interface SiteGroup {
  match: string[];
  gentle: SiteTemplate[];
  savage: SiteTemplate[];
  nuclear: SiteTemplate[];
}

/** One language's complete set of templates. */
export interface RoastPools {
  daily: Record<RoastIntensity, Template[]>;
  /** Checked in order; the first group whose `match` hits wins. */
  sites: SiteGroup[];
  genericSite: Record<RoastIntensity, SiteTemplate[]>;
  weekly: Record<RoastIntensity, Template[]>;
  oneLiners: Record<RoastIntensity, string[]>;
  emptyDay: string;
  emptyDomain: (domainName: string) => string;
  emptyWeek: string;
  /** Stand-in for the top site when no site has tracked time. */
  nowhere: string;
}
