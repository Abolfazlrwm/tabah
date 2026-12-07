/**
 * Locale-aware formatting for durations, dates and weekdays.
 * English output is identical to the original helpers in core/time.
 */

import { formatClock, formatDuration as formatDurationEn, MS } from '../core/time';
import { formatNumber, getLocale, intlTag } from './index';

/** "2h 34m" · "۲ ساعت و ۳۴ دقیقه" */
export function formatDuration(ms: number): string {
  if (getLocale() !== 'fa') return formatDurationEn(ms);
  if (ms <= 0) return `${formatNumber(0)} دقیقه`;
  const totalMinutes = Math.floor(ms / MS.minute);
  if (totalMinutes < 1) return `کمتر از ${formatNumber(1)} دقیقه`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${formatNumber(m)} دقیقه`;
  if (m === 0) return `${formatNumber(h)} ساعت`;
  return `${formatNumber(h)} ساعت و ${formatNumber(m)} دقیقه`;
}

export interface DurationPart {
  value: string;
  unit: string;
}

/**
 * A duration as number/unit pairs, for display that sets the units small:
 * "6h 43m" → 6·h 43·m, «۶ ساعت ۴۳ دقیقه» → ۶·ساعت ۴۳·دقیقه. Same rounding
 * as formatDuration.
 */
export function durationParts(ms: number): DurationPart[] {
  const fa = getLocale() === 'fa';
  const hours = fa ? '\u00a0ساعت' : 'h';
  const minutes = fa ? '\u00a0دقیقه' : 'm';
  if (ms <= 0) return [{ value: formatNumber(0), unit: minutes }];
  const totalMinutes = Math.floor(ms / MS.minute);
  if (totalMinutes < 1) {
    return [{ value: fa ? `کمتر از ${formatNumber(1)}` : '<1', unit: minutes }];
  }
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  const parts: DurationPart[] = [];
  if (h > 0) parts.push({ value: formatNumber(h), unit: hours });
  if (m > 0 || h === 0) parts.push({ value: formatNumber(m), unit: minutes });
  return parts;
}

/** Compact "6:43" with locale digits — for tight spots like chart centers. */
export function formatClockL(ms: number): string {
  const clock = formatClock(ms);
  if (getLocale() !== 'fa') return clock;
  return clock.replace(/\d/g, (d) => formatNumber(Number(d)));
}

/** Chart axis tick for hours: "8h" · "۸ س". */
export function formatHoursTick(hours: number): string {
  return getLocale() === 'fa' ? `${formatNumber(hours)} س` : `${hours}h`;
}

/** A day key (`YYYY-MM-DD`) or epoch ms as a Date at local noon (DST-safe for labels). */
function toDate(value: string | number): Date {
  return typeof value === 'number' ? new Date(value) : new Date(`${value}T12:00:00`);
}

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** Shared Intl.DateTimeFormat per locale + options (construction is the costly part). */
function dateFormat(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const tag = intlTag();
  const key = `${tag}|${JSON.stringify(options)}`;
  let format = dateFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(tag, options);
    dateFormats.set(key, format);
  }
  return format;
}

/** Dates follow the locale's calendar — Solar Hijri in Persian. */
export function formatDate(value: string | number, options: Intl.DateTimeFormatOptions): string {
  return dateFormat(options).format(toDate(value));
}

export function formatDateTime(value: number): string {
  return dateFormat({ dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export function formatTime(value: number): string {
  return dateFormat({ hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

/** A local hour of the day as the locale writes it: "9 PM" · "۲۱". */
export function formatHour(hour: number): string {
  return dateFormat({ hour: 'numeric' }).format(new Date(2023, 0, 1, hour));
}

/** Weekday name for a JS day index (0 = Sunday). */
export function weekdayName(
  dayIndex: number,
  width: 'narrow' | 'short' | 'long' = 'short',
): string {
  // 2023-01-01 was a Sunday.
  return dateFormat({ weekday: width }).format(new Date(2023, 0, 1 + dayIndex, 12));
}

/** Weekday indexes in display order: Monday-first in English, Saturday-first in Persian. */
export function weekOrder(): number[] {
  return getLocale() === 'fa' ? [6, 0, 1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6, 0];
}
