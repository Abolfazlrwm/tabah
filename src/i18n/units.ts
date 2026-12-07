/**
 * Pure, dictionary-free formatting for a given locale. Safe to use from the
 * roast engine and the service worker without pulling the UI dictionaries
 * into their bundles. English output matches core/time exactly.
 */

import { formatDuration as formatDurationEn, MS } from '../core/time';

export type Locale = 'en' | 'fa';
export type LanguageSetting = 'auto' | Locale;

/** Pick the UI locale: an explicit choice wins, `auto` follows the browser. */
export function resolveLocale(setting: LanguageSetting, browserLanguage?: string): Locale {
  if (setting === 'en' || setting === 'fa') return setting;
  return browserLanguage?.toLowerCase().startsWith('fa') ? 'fa' : 'en';
}

const formatters = new Map<string, Intl.NumberFormat>();

/**
 * Shared Intl.NumberFormat instances. Building one is far more expensive
 * than formatting with it, and a single dashboard render formats hundreds
 * of numbers.
 */
export function numberFormat(tag: string, options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = options ? `${tag}|${JSON.stringify(options)}` : tag;
  let format = formatters.get(key);
  if (!format) {
    format = new Intl.NumberFormat(tag, options);
    formatters.set(key, format);
  }
  return format;
}

/** Plain integer: "87" · "۸۷". (No grouping in English, matching the original copy.) */
export function formatCount(value: number, locale: Locale): string {
  return locale === 'fa' ? numberFormat('fa-IR').format(value) : String(value);
}

/** "2h 34m" · "۲ ساعت و ۳۴ دقیقه" */
export function formatDurationFor(ms: number, locale: Locale): string {
  if (locale !== 'fa') return formatDurationEn(ms);
  const n = (value: number) => formatCount(value, 'fa');
  if (ms <= 0) return `${n(0)} دقیقه`;
  const totalMinutes = Math.floor(ms / MS.minute);
  if (totalMinutes < 1) return `کمتر از ${n(1)} دقیقه`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${n(m)} دقیقه`;
  if (m === 0) return `${n(h)} ساعت`;
  return `${n(h)} ساعت و ${n(m)} دقیقه`;
}

/** Signed difference: "+15m" / "−15m" · «۱۵ دقیقه بیشتر» / «۱۵ دقیقه کمتر». */
export function formatDeltaFor(ms: number, locale: Locale): string {
  const abs = formatDurationFor(Math.abs(ms), locale);
  if (locale === 'fa') return ms >= 0 ? `${abs} بیشتر` : `${abs} کمتر`;
  return `${ms >= 0 ? '+' : '−'}${abs}`;
}
