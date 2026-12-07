/**
 * Language plumbing outside the dictionaries: the store applying the
 * setting (document direction, derived text, roast context), localized
 * operation messages, and the service worker's own wording.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { applyLocale, importErrorMessage, roastContext, useAppStore } from '../src/store/useAppStore';
import { getLocale, setLocale } from '../src/i18n';
import { buildImportPreview } from '../src/core/transfer';
import { sanitizeSettings } from '../src/core/storage';
import { ACHIEVEMENT_MAP } from '../src/core/gamification/achievements';
import {
  achievementNotice,
  limitNotice,
  toolbarTitle,
  workerLocale,
} from '../src/background/workerText';
import { MS } from '../src/core/time';

const PERSIAN = /[\u0600-\u06FF]/;

async function fresh() {
  useAppStore.setState(useAppStore.getInitialState());
  await useAppStore.getState().init();
  return useAppStore.getState();
}

afterEach(async () => {
  await useAppStore.getState().updateSettings({ language: 'auto' });
  setLocale('en');
});

describe('the language setting in the app store', () => {
  it('Persian flips the document to right-to-left and localizes derived text', async () => {
    await fresh();
    expect(document.documentElement.dir).toBe('ltr');
    await useAppStore.getState().updateSettings({ language: 'fa' });

    const snap = useAppStore.getState();
    expect(snap.locale).toBe('fa');
    expect(getLocale()).toBe('fa');
    expect(document.documentElement.lang).toBe('fa');
    expect(document.documentElement.dir).toBe('rtl');
    expect(roastContext(snap)).toMatchObject({ locale: 'fa', intensity: snap.settings.roastIntensity });
    expect(snap.challenges.length).toBeGreaterThan(0);
    for (const challenge of snap.challenges) {
      expect(challenge.title).toMatch(PERSIAN);
      expect(challenge.description).toMatch(PERSIAN);
    }

    await useAppStore.getState().updateSettings({ language: 'en' });
    expect(useAppStore.getState().locale).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(useAppStore.getState().challenges[0]?.title).not.toMatch(PERSIAN);
  });

  it('auto follows the browser language', async () => {
    expect(await applyLocale('auto')).toBe('en'); // jsdom reports en-US
    expect(await applyLocale('fa')).toBe('fa');
    expect(document.documentElement.dir).toBe('rtl');
    expect(await applyLocale('en')).toBe('en');
  });

  it('operation messages follow the language', async () => {
    const store = await fresh();
    expect(await store.importStats('{nope', 'merge')).toEqual({
      ok: false,
      message: 'Not a valid JSON file.',
    });
    await useAppStore.getState().updateSettings({ language: 'fa' });
    const result = await useAppStore.getState().importStats('{nope', 'merge');
    expect(result).toEqual({ ok: false, message: 'فایل JSON معتبری نیست.' });
  });

  it('import errors with details render in the active language', async () => {
    await applyLocale('en');
    const preview = buildImportPreview(
      JSON.stringify({ app: 'tabah', version: 1, days: { yesterday: {} } }),
    );
    expect(importErrorMessage(preview)).toBe('Invalid day key in export: "yesterday".');
    await applyLocale('fa');
    expect(importErrorMessage(preview)).toBe('تاریخ نامعتبر در فایل: «yesterday».');
    expect(importErrorMessage({ ...preview, errorCode: undefined, error: undefined })).toBe(
      'فایل از بررسی اعتبار رد شد.',
    );
  });

  it('an unknown stored language falls back to auto', () => {
    expect(sanitizeSettings({ language: 'de' }).language).toBe('auto');
    expect(sanitizeSettings({ language: 'fa' }).language).toBe('fa');
    expect(sanitizeSettings({}).language).toBe('auto');
  });
});

describe('service worker wording', () => {
  it('resolves its language like the pages do', () => {
    expect(workerLocale('fa')).toBe('fa');
    expect(workerLocale('en')).toBe('en');
    expect(workerLocale('auto')).toBe('en');
  });

  it('toolbar tooltip shows today or the paused state', () => {
    const today = 2 * MS.hour + 5 * MS.minute;
    expect(toolbarTitle('en', true, today)).toBe('TABAH! — 2h 5m today');
    expect(toolbarTitle('fa', true, today)).toBe('TABAH! — امروز ۲ ساعت و ۵ دقیقه');
    expect(toolbarTitle('en', false, today)).toBe('TABAH! — tracking is paused');
    expect(toolbarTitle('fa', false, today)).toMatch(PERSIAN);
  });

  it('limit notices quote the real usage and limit', () => {
    expect(limitNotice('en', 'YouTube', 65 * MS.minute, MS.hour)).toEqual({
      title: 'YouTube: daily limit reached',
      message: "1h 5m today, against your 1h limit. Maybe that's enough YouTube for one day.",
    });
    const fa = limitNotice('fa', 'YouTube', 65 * MS.minute, MS.hour);
    expect(fa.title).toBe('سقف روزانه‌ی YouTube پر شد');
    expect(fa.message).toContain('۱ ساعت و ۵ دقیقه');
    expect(fa.message).toContain('۱ ساعت بود');
  });

  it('achievement notices use the localized name and line', () => {
    const def = ACHIEVEMENT_MAP.get('night-owl');
    expect(achievementNotice('en', 'night-owl', def).title).toBe(`🏆 ${def?.name}!`);
    const fa = achievementNotice('fa', 'night-owl', def);
    expect(fa.title).toBe('🏆 جغد شب!');
    expect(fa.message).toMatch(PERSIAN);
    expect(achievementNotice('en', 'unknown', undefined).title).toBe('🏆 Achievement unlocked!');
    expect(achievementNotice('fa', 'unknown', undefined).title).toBe('🏆 دستاورد جدید!');
  });
});

describe('challenge progress in the snapshot', () => {
  it('each card measures what its title caps, like certification does', async () => {
    const snap = await fresh();
    const byId = new Map(snap.challenges.map((c) => [c.id, c]));
    const today = snap.today!;
    // The demo's set: stay-under, no-binge, no-tab-storm.
    expect(byId.get('stay-under')?.current).toBe(today.totalMs);
    // Regression: "every site under X" showed today's TOTAL against the per-site cap.
    expect(byId.get('no-binge')?.current).toBe(today.domains[0]!.ms);
    expect(byId.get('no-binge')?.current).toBeLessThan(today.totalMs);
    expect(byId.get('no-tab-storm')?.current).toBe(today.visits);
    for (const c of snap.challenges) {
      expect(c.over).toBe(c.id === 'focus-sites' ? c.current > c.target : c.current >= c.target);
    }
  });
});

describe('the usual-day baseline', () => {
  it('averages the 7 days BEFORE today, so today never skews its own baseline', async () => {
    const snap = await fresh();
    const todayKey = snap.history14[snap.history14.length - 1]!.date;
    const previous = snap.history14.slice(-8, -1).filter((d) => d.totalMs > 0);
    const expected = previous.reduce((sum, d) => sum + d.totalMs, 0) / previous.length;
    expect(snap.usualDayMs).toBeCloseTo(expected, 6);
    expect(previous.map((d) => d.date)).not.toContain(todayKey);
    // last7 still describes "this week", today included.
    expect(snap.last7.dayCount).toBe(snap.history14.slice(-7).filter((d) => d.totalMs > 0).length);
  });
});
