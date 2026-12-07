/**
 * What the service worker says outside the pages — the toolbar tooltip and
 * notifications — in the user's language. Dictionary-free on purpose: the
 * worker bundle must not carry the UI translation tables.
 */

import type { AchievementDef, Settings } from '../core/types';
import { achievementName } from '../core/gamification/achievementText';
import { achievementLine } from '../core/roast/achievementLines';
import { formatDurationFor, resolveLocale, type Locale } from '../i18n/units';

export interface NoticeText {
  title: string;
  message: string;
}

/** Same rule as the pages: an explicit choice wins, `auto` follows the browser. */
export function workerLocale(setting: Settings['language']): Locale {
  return resolveLocale(setting, globalThis.navigator?.language);
}

/** Toolbar tooltip: today's total, or that tracking is paused. */
export function toolbarTitle(locale: Locale, trackingEnabled: boolean, todayMs: number): string {
  if (!trackingEnabled) {
    return locale === 'fa' ? 'TABAH! — ردیابی متوقف است' : 'TABAH! — tracking is paused';
  }
  const time = formatDurationFor(todayMs, locale);
  return locale === 'fa' ? `TABAH! — امروز ${time}` : `TABAH! — ${time} today`;
}

/** A daily limit was crossed on `site` (display name). */
export function limitNotice(
  locale: Locale,
  site: string,
  usedMs: number,
  limitMs: number,
): NoticeText {
  const used = formatDurationFor(usedMs, locale);
  const limit = formatDurationFor(limitMs, locale);
  if (locale === 'fa') {
    return {
      title: `سقف روزانه‌ی ${site} پر شد`,
      message: `امروز ${used} در ${site} گذشت و سقف روزانه‌ات ${limit} بود. شاید برای امروز کافی باشد.`,
    };
  }
  return {
    title: `${site}: daily limit reached`,
    message: `${used} today, against your ${limit} limit. Maybe that's enough ${site} for one day.`,
  };
}

/** An achievement was unlocked; `def` is missing only for unknown ids. */
export function achievementNotice(
  locale: Locale,
  id: string,
  def: AchievementDef | undefined,
): NoticeText {
  const fallback = locale === 'fa' ? 'دستاورد جدید' : 'Achievement unlocked';
  return {
    title: `🏆 ${def ? achievementName(def, locale) : fallback}!`,
    message: achievementLine(id, locale),
  };
}
