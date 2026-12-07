/**
 * Localization: dictionary completeness, interpolation, plural rules and the
 * locale-aware formatters (Persian digits, Solar Hijri dates, week order).
 */

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import { fa } from '../src/i18n/fa';
import {
  formatNumber,
  formatPercent,
  getLocale,
  intlTag,
  isRtl,
  quote,
  resolveLocale,
  setLocale,
  t,
  tp,
  type MessageKey,
} from '../src/i18n';
import { render } from '@testing-library/react';
import { tx } from '../src/i18n/react';
import {
  durationParts,
  formatClockL,
  formatDate,
  formatDateTime,
  formatDuration,
  formatHoursTick,
  formatTime,
  weekdayName,
  weekOrder,
} from '../src/i18n/format';
import { formatCount, formatDeltaFor, formatDurationFor } from '../src/i18n/units';
import { loadLocale } from '../src/i18n/load';
import { MS } from '../src/core/time';

const PERSIAN_DIGITS = /[۰-۹]/;
const LATIN_DIGITS = /[0-9]/;

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();
}

beforeAll(() => loadLocale('fa'));
afterEach(() => setLocale('en'));

describe('dictionaries', () => {
  const keys = Object.keys(en) as MessageKey[];

  it('Persian covers every English key with a non-empty string', () => {
    expect(Object.keys(fa).sort()).toEqual([...keys].sort());
    for (const key of keys) expect(fa[key].trim(), key).not.toBe('');
  });

  it('both languages use exactly the same placeholders per key', () => {
    for (const key of keys) expect(placeholders(fa[key]), key).toEqual(placeholders(en[key]));
  });

  it('plural keys always come in complete _one/_other pairs', () => {
    for (const key of keys) {
      if (key.endsWith('_one')) expect(keys, key).toContain(key.replace(/_one$/, '_other'));
      if (key.endsWith('_other')) expect(keys, key).toContain(key.replace(/_other$/, '_one'));
    }
  });

  it('Persian strings are really translated (no English left behind)', () => {
    // May stay Latin: the brand, technical names and example domains.
    const allowed = new Set(['TABAH', 'JSON', 'Chrome', 'English']);
    for (const key of keys) {
      const prose = fa[key]
        .replace(/\{\w+\}/g, '')
        .replace(/(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi, '')
        .replace(/chrome\.[\w.]+/g, '');
      const leftovers = (prose.match(/[A-Za-z]{3,}/g) ?? []).filter((word) => !allowed.has(word));
      expect(leftovers, `${key}: ${fa[key]}`).toEqual([]);
    }
  });

  it('Persian text uses Persian digits only', () => {
    for (const key of keys) expect(LATIN_DIGITS.test(fa[key]), `${key}: ${fa[key]}`).toBe(false);
  });
});

describe('locale selection', () => {
  it('an explicit choice wins; auto follows the browser', () => {
    expect(resolveLocale('fa', 'en-US')).toBe('fa');
    expect(resolveLocale('en', 'fa-IR')).toBe('en');
    expect(resolveLocale('auto', 'fa-IR')).toBe('fa');
    expect(resolveLocale('auto', 'FA')).toBe('fa');
    expect(resolveLocale('auto', 'de-DE')).toBe('en');
    expect(resolveLocale('auto', undefined)).toBe('en');
  });

  it('Persian is right-to-left and formats with the Solar Hijri calendar', () => {
    setLocale('fa');
    expect(getLocale()).toBe('fa');
    expect(isRtl()).toBe(true);
    expect(intlTag()).toBe('fa-IR');
    expect(isRtl('en')).toBe(false);
    expect(intlTag('en')).toBe('en-US');
  });
});

describe('t() and tp()', () => {
  it('fills placeholders, formatting numbers for the active locale', () => {
    expect(t('transfer.exported_other', { count: 12 })).toBe('Exported 12 days of stats.');
    setLocale('fa');
    expect(t('transfer.exported_other', { count: 12 })).toBe('از آمار ۱۲ روز خروجی گرفته شد.');
  });

  it('inserts strings verbatim and leaves unknown placeholders visible', () => {
    expect(t('importError.badDayKey', { detail: '2026-13-01' })).toBe(
      'Invalid day key in export: "2026-13-01".',
    );
    expect(t('importError.badDayKey', {})).toContain('{detail}');
  });

  it('picks the plural form by the language rules', () => {
    expect(tp('transfer.exported', 1)).toBe('Exported 1 day of stats.');
    expect(tp('transfer.exported', 3)).toBe('Exported 3 days of stats.');
    setLocale('fa');
    expect(tp('transfer.exported', 1)).toBe('از آمار ۱ روز خروجی گرفته شد.');
    expect(tp('transfer.exported', 3)).toBe('از آمار ۳ روز خروجی گرفته شد.');
  });

  it('formats numbers and percents per locale', () => {
    expect(formatNumber(1234)).toBe('1,234');
    expect(formatPercent(36.4)).toBe('36%');
    setLocale('fa');
    expect(formatNumber(1234)).toBe('۱٬۲۳۴');
    expect(formatPercent(36.4)).toBe('۳۶٪');
  });
});

describe('durations', () => {
  const cases: [number, string, string][] = [
    [0, '0m', '۰ دقیقه'],
    [30_000, '<1m', 'کمتر از ۱ دقیقه'],
    [45 * MS.minute, '45m', '۴۵ دقیقه'],
    [2 * MS.hour, '2h', '۲ ساعت'],
    [2 * MS.hour + 34 * MS.minute, '2h 34m', '۲ ساعت و ۳۴ دقیقه'],
  ];

  it.each(cases)('%i ms → "%s" / "%s"', (ms, english, persian) => {
    expect(formatDurationFor(ms, 'en')).toBe(english);
    expect(formatDurationFor(ms, 'fa')).toBe(persian);
    expect(formatDuration(ms)).toBe(english);
    setLocale('fa');
    expect(formatDuration(ms)).toBe(persian);
  });

  it('display parts join back into the formatted duration', () => {
    const join = (ms: number) =>
      durationParts(ms)
        .map((part) => part.value + part.unit)
        .join(' ');
    for (const [ms, english, persian] of cases) {
      setLocale('en');
      expect(join(ms)).toBe(english);
      setLocale('fa');
      // Persian parts keep number and unit together with a no-break space and drop the «و».
      expect(join(ms).replace(/\u00a0/g, ' ')).toBe(persian.replace(' و ', ' '));
    }
  });

  it('signed deltas never lose their sign', () => {
    expect(formatDeltaFor(15 * MS.minute, 'en')).toBe('+15m');
    expect(formatDeltaFor(-15 * MS.minute, 'en')).toBe('−15m');
    expect(formatDeltaFor(15 * MS.minute, 'fa')).toBe('۱۵ دقیقه بیشتر');
    expect(formatDeltaFor(-15 * MS.minute, 'fa')).toBe('۱۵ دقیقه کمتر');
  });

  it('counts are plain in English and Persian-digit in Persian', () => {
    expect(formatCount(1234, 'en')).toBe('1234');
    expect(formatCount(87, 'fa')).toBe('۸۷');
  });

  it('compact clock and chart ticks follow the locale digits', () => {
    expect(formatClockL(2 * MS.hour + 5 * MS.minute)).toBe('2:05');
    expect(formatHoursTick(8)).toBe('8h');
    setLocale('fa');
    expect(formatClockL(2 * MS.hour + 5 * MS.minute)).toBe('۲:۰۵');
    expect(formatHoursTick(8)).toBe('۸ س');
  });
});

describe('typography', () => {
  it('quotes the way each language does', () => {
    expect(quote('hi')).toBe('“hi”');
    setLocale('fa');
    expect(quote('سلام')).toBe('«سلام»');
  });

  it('the brand is isolated from right-to-left text around it', () => {
    for (const key of Object.keys(fa) as MessageKey[]) {
      const value = fa[key];
      if (value.includes('TABAH!')) expect(value, key).toContain('\u2066TABAH!\u2069');
    }
  });
});

describe('dates and weeks', () => {
  it('Persian dates use the Solar Hijri calendar and Persian digits', () => {
    const options = { year: 'numeric', month: 'long', day: 'numeric' } as const;
    expect(formatDate('2026-03-21', options)).toBe('March 21, 2026');
    setLocale('fa');
    expect(formatDate('2026-03-21', options)).toBe('۱ فروردین ۱۴۰۵');
  });

  it('day keys are read as local noon, so the label never slips a day', () => {
    expect(formatDate('2026-01-01', { day: 'numeric', month: 'numeric' })).toBe('1/1');
  });

  it('weeks start on Monday in English and Saturday in Persian', () => {
    expect(weekOrder()).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(weekdayName(weekOrder()[0]!, 'long')).toBe('Monday');
    setLocale('fa');
    expect(weekOrder()).toEqual([6, 0, 1, 2, 3, 4, 5]);
    expect(weekdayName(weekOrder()[0]!, 'long')).toBe('شنبه');
    expect(weekdayName(5, 'long')).toBe('جمعه');
  });

  it('date-times and clock times follow the locale', () => {
    const at = new Date(2026, 5, 15, 9, 5).getTime();
    expect(formatTime(at)).toMatch(/09:05/);
    expect(formatDateTime(at)).toMatch(/2026/);
    setLocale('fa');
    expect(formatTime(at)).toBe('۰۹:۰۵');
    expect(formatDateTime(at)).toMatch(/۱۴۰۵/);
  });

  it('every Persian date part carries Persian digits', () => {
    setLocale('fa');
    const label = formatDate('2026-06-15', { weekday: 'short', day: 'numeric', month: 'short' });
    expect(PERSIAN_DIGITS.test(label)).toBe(true);
    expect(LATIN_DIGITS.test(label)).toBe(false);
  });
});

describe('tx() — sentences with embedded elements', () => {
  it('places each element where the language puts its placeholder', () => {
    const { container } = render(<p>{tx('settings.privacyNever', { label: <b>NEVER</b> })}</p>);
    expect(container.querySelector('b')?.textContent).toBe('NEVER');
    expect(container.textContent?.startsWith('NEVER')).toBe(true);

    setLocale('fa');
    const fa = render(<p>{tx('settings.privacyNever', { label: <b>هرگز</b> })}</p>).container;
    expect(fa.querySelector('b')?.textContent).toBe('هرگز');
    expect(fa.textContent).toMatch(/[\u0600-\u06FF]{3}/);
  });

  it('leaves placeholders it has no element for visible', () => {
    const { container } = render(<p>{tx('settings.privacyNever', {})}</p>);
    expect(container.textContent).toContain('{label}');
  });
});
