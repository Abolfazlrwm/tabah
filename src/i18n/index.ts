/**
 * Localization: English and Persian.
 *
 * `en` is the source of truth for keys; `fa` is typed against it, so a
 * missing translation is a compile error. Components call `t()` directly —
 * the active locale is module state, switched by the app store before it
 * publishes a new snapshot, so every re-render reads the right language.
 *
 * English ships in the main bundle. Other languages arrive as lazily loaded
 * packs (see load.ts) and register here; until one has, `t()` falls back to
 * English rather than failing.
 */

import { en, type MessageKey } from './en';
import { numberFormat, type Locale } from './units';

export { resolveLocale, type LanguageSetting, type Locale } from './units';
export type { MessageKey };

const dictionaries: Partial<Record<Locale, Record<MessageKey, string>>> = { en };

/** Make a language's UI strings available (called by its pack loader). */
export function registerMessages(locale: Locale, messages: Record<MessageKey, string>): void {
  dictionaries[locale] = messages;
}

export function hasMessages(locale: Locale): boolean {
  return dictionaries[locale] !== undefined;
}

let current: Locale = 'en';

export function setLocale(locale: Locale): void {
  current = locale;
}

export function getLocale(): Locale {
  return current;
}

export function isRtl(locale: Locale = current): boolean {
  return locale === 'fa';
}

/** BCP 47 tag for Intl. `fa-IR` formats dates in the Solar Hijri calendar. */
export function intlTag(locale: Locale = current): string {
  return locale === 'fa' ? 'fa-IR' : 'en-US';
}

/**
 * Translate `key`, filling `{name}` placeholders. Numbers are formatted for
 * the active locale (Persian digits in `fa`); strings are inserted as-is.
 */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const template = (dictionaries[current] ?? en)[key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    if (value === undefined) return match;
    return typeof value === 'number' ? formatNumber(value) : value;
  });
}

/** `key_one` / `key_other` by the locale's CLDR plural rules (Persian: 0 and 1 are `one`). */
export function tp(
  key: string,
  count: number,
  params: Record<string, string | number> = {},
): string {
  const form = pluralRules(intlTag()).select(count) === 'one' ? 'one' : 'other';
  return t(`${key}_${form}` as MessageKey, { count, ...params });
}

const pluralCache = new Map<string, Intl.PluralRules>();

function pluralRules(tag: string): Intl.PluralRules {
  let rules = pluralCache.get(tag);
  if (!rules) {
    rules = new Intl.PluralRules(tag);
    pluralCache.set(tag, rules);
  }
  return rules;
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return numberFormat(intlTag(), options).format(value);
}

/** Quote a phrase the way the language does: “…” in English, «…» in Persian. */
export function quote(text: string): string {
  return current === 'fa' ? `«${text}»` : `“${text}”`;
}

/** Whole percent, e.g. "36%" / "۳۶٪". */
export function formatPercent(value: number): string {
  return formatNumber(Math.round(value) / 100, { style: 'percent', maximumFractionDigits: 0 });
}
