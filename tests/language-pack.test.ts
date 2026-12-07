/**
 * Lazy language packs: Persian text is a separate chunk. Before it loads,
 * everything must stay coherently English; after, coherently Persian; and a
 * pack that fails to load must not leave a half-translated UI.
 */

import { describe, expect, it, vi } from 'vitest';
import { hasMessages, setLocale, t } from '../src/i18n';
import { loadLocale } from '../src/i18n/load';
import { dailyRoast, type RoastContext } from '../src/core/roast/engine';
import { applyLocale } from '../src/store/useAppStore';
import { MS } from '../src/core/time';
import { localTime } from './helpers';
import type * as LoadModule from '../src/i18n/load';

vi.mock('../src/i18n/load', async (importOriginal) => {
  const actual = await importOriginal<typeof LoadModule>();
  return { ...actual, loadLocale: vi.fn(actual.loadLocale) };
});

const PERSIAN = /[\u0600-\u06FF]/;
const NOW = localTime(2026, 6, 15, 14, 0);
const ctx: RoastContext = {
  today: { date: '2026-06-15', totalMs: 2 * MS.hour, visitCount: 9, byDomain: {} },
  yesterday: null,
  week: { totalMs: 2 * MS.hour, visits: 9, dayCount: 1, activeDays: [], domains: [], dailyAvgMs: 0 },
  now: NOW,
  intensity: 'savage',
  locale: 'fa',
};

describe('the Persian language pack', () => {
  it('a pack that fails to load leaves the whole UI in English', async () => {
    vi.mocked(loadLocale).mockRejectedValueOnce(new Error('chunk failed'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await applyLocale('fa')).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it('until it loads, text and roasts stay English — never half-translated', () => {
    expect(hasMessages('fa')).toBe(false);
    setLocale('fa');
    expect(t('nav.overview')).toBe('Overview');
    const roast = dailyRoast(ctx).text;
    expect(roast).not.toMatch(PERSIAN);
    expect(roast).not.toMatch(/[۰-۹]/);
    setLocale('en');
  });

  it('once loaded, text and roasts are Persian; loading again is a no-op', async () => {
    await loadLocale('fa');
    expect(hasMessages('fa')).toBe(true);
    setLocale('fa');
    expect(t('nav.overview')).toBe('نمای کلی');
    expect(dailyRoast(ctx).text).toMatch(PERSIAN);
    await expect(loadLocale('fa')).resolves.toBeUndefined();
    await expect(loadLocale('en')).resolves.toBeUndefined();
    setLocale('en');
  });
});
