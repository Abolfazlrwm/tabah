import { describe, expect, it } from 'vitest';
import {
  DATA_KEY,
  TabahStore,
  defaultData,
  defaultProfile,
  defaultSettings,
  migrateData,
  pruneOldDays,
  sanitizeDay,
  validateData,
} from '../src/core/storage';
import { SCHEMA_VERSION } from '../src/core/types';
import { dayKey, MS } from '../src/core/time';
import { FakeStorage } from './helpers';

const NOW = new Date(2026, 5, 15, 12, 0).getTime();

describe('defaults', () => {
  it('produces a valid fresh dataset', () => {
    const data = defaultData(NOW);
    expect(data.version).toBe(SCHEMA_VERSION);
    expect(data.days).toEqual({});
    expect(data.settings.trackingEnabled).toBe(true);
    expect(data.settings.roastIntensity).toBe('savage');
    expect(data.profile.xp).toBe(0);
    expect(data.meta.installedAt).toBe(NOW);
  });

  it('default settings/profile builders are pure', () => {
    const a = defaultSettings();
    a.excludedSites.push('x.com');
    expect(defaultSettings().excludedSites).toEqual([]);
    const p = defaultProfile();
    p.xp = 100;
    expect(defaultProfile().xp).toBe(0);
  });
});

describe('validation & repair', () => {
  it('sanitizeDay clamps negative/corrupt numbers and drops bad domains', () => {
    const day = sanitizeDay(
      {
        totalMs: -50,
        visitCount: 'nope',
        byDomain: {
          'good.com': { domain: 'good.com', ms: 1000, visits: 2, firstVisit: 1, lastVisit: 2 },
          'not a domain': { domain: 'not a domain', ms: 999, visits: 9, firstVisit: 0, lastVisit: 0 },
          'evil.com': { domain: 'evil.com', ms: -999, visits: -4, firstVisit: 0, lastVisit: 0 },
        },
      },
      '2026-01-01',
    );
    expect(day).not.toBeNull();
    // Negative clamped to 0, then raised to the time of its own sites.
    expect(day?.totalMs).toBe(1000);
    expect(day?.visitCount).toBe(0);
    expect(Object.keys(day?.byDomain ?? {}).sort()).toEqual(['evil.com', 'good.com']);
    expect(day?.byDomain['evil.com']?.ms).toBe(0);
    expect(day?.byDomain['evil.com']?.visits).toBe(0);
  });

  it('sanitizeDay never lets a day total less than its own sites', () => {
    const day = sanitizeDay(
      {
        totalMs: 1000,
        visitCount: 3,
        byDomain: {
          'a.com': { ms: 30 * MS.minute, visits: 2, firstVisit: 1, lastVisit: 2 },
          'b.com': { ms: 10 * MS.minute, visits: 1, firstVisit: 1, lastVisit: 2 },
        },
      },
      '2026-01-01',
    );
    expect(day?.totalMs).toBe(40 * MS.minute);
    // A larger total is kept: it can hold time from entries that were dropped.
    expect(sanitizeDay({ totalMs: MS.hour, byDomain: { 'a.com': { ms: MS.minute } } }, '2026-01-01')?.totalMs).toBe(MS.hour);
  });

  it('merging case variants keeps the earliest KNOWN first visit (0 is unknown)', () => {
    const day = sanitizeDay(
      {
        totalMs: 2000,
        byDomain: {
          'Example.com': { ms: 1000, firstVisit: 0, lastVisit: 0 },
          'example.com': { ms: 1000, firstVisit: 5000, lastVisit: 9000 },
        },
      },
      '2026-01-01',
    );
    expect(day?.byDomain['example.com']).toMatchObject({ ms: 2000, firstVisit: 5000, lastVisit: 9000 });
  });

  it('sanitizeDay caps impossible day totals (>25h, the longest DST day)', () => {
    const day = sanitizeDay({ totalMs: 99 * MS.hour, byDomain: {} }, '2026-01-01');
    expect(day?.totalMs).toBe(25 * MS.hour);
  });

  it('validateData rejects non-objects and repairs corrupt sections', () => {
    expect(validateData(null)).toBeNull();
    expect(validateData('hello')).toBeNull();
    const repaired = validateData({ version: 1, days: { 'nope': {}, '2026-01-01': { totalMs: 5 } }, profile: { xp: 'x' } });
    expect(repaired).not.toBeNull();
    expect(Object.keys(repaired?.days ?? {})).toEqual(['2026-01-01']);
    expect(repaired?.profile.xp).toBe(0);
    expect(repaired?.settings.trackingEnabled).toBe(true);
  });
});

describe('migrations', () => {
  it('treats absent/pre-version data as a fresh install', () => {
    expect(migrateData(undefined, NOW).version).toBe(SCHEMA_VERSION);
    expect(migrateData({}, NOW).version).toBe(SCHEMA_VERSION);
    expect(migrateData({ foo: 'bar' }, NOW).version).toBe(SCHEMA_VERSION);
  });

  it('passes valid current-version data through', () => {
    const data = defaultData(NOW);
    const out = migrateData(JSON.parse(JSON.stringify(data)), NOW);
    expect(out).toEqual(data);
  });

  it('caps a too-new version down to supported data without crashing', () => {
    const future = { ...defaultData(NOW), version: 99 };
    const out = migrateData(future, NOW);
    expect(out.version).toBe(SCHEMA_VERSION);
  });
});

describe('pruning', () => {
  it('keeps only the newest MAX days and never deletes today', () => {
    const days: Record<string, { date: string; totalMs: number; visitCount: number; byDomain: Record<string, never> }> = {};
    const today = dayKey(NOW);
    for (let i = 0; i < 450; i++) {
      const key = dayKey(NOW - i * MS.day);
      days[key] = { date: key, totalMs: 1000, visitCount: 1, byDomain: {} };
    }
    pruneOldDays(days as never, today, 400);
    expect(Object.keys(days).length).toBe(400);
    expect(days[today]).toBeDefined();
    // oldest keys removed
    expect(days[dayKey(NOW - 449 * MS.day)]).toBeUndefined();
  });
});

describe('TabahStore round-trip (persistence)', () => {
  it('saves and loads data with schema version + lastWriteAt', async () => {
    const store = new TabahStore(new FakeStorage(), () => NOW);
    const data = defaultData(NOW);
    data.days['2026-06-15'] = { date: '2026-06-15', totalMs: 60_000, visitCount: 3, byDomain: {} };
    await store.save(data);
    const loaded = await store.load();
    expect(loaded.days['2026-06-15']?.totalMs).toBe(60_000);
    expect(loaded.meta.lastWriteAt).toBe(NOW);
    expect(loaded.version).toBe(SCHEMA_VERSION);
  });

  it('mutate() is an atomic read-modify-write', async () => {
    const store = new TabahStore(new FakeStorage(), () => NOW);
    await store.mutate((data) => {
      data.profile.xp = 42;
    });
    const data = await store.load();
    expect(data.profile.xp).toBe(42);
  });

  it('persists and clears tracking state', async () => {
    const store = new TabahStore(new FakeStorage(), () => NOW);
    expect(await store.loadTrackingState()).toBeNull();
    await store.saveTrackingState({
      activeDomain: 'youtube.com',
      segmentStart: NOW - 20_000,
      lastFlushAt: NOW - 20_000,
      lastEventAt: NOW - 5_000,
      paused: false,
    });
    const state = await store.loadTrackingState();
    expect(state?.activeDomain).toBe('youtube.com');
    await store.clearTrackingState();
    expect(await store.loadTrackingState()).toBeNull();
  });

  it('rejects malformed tracking state instead of trusting it', async () => {
    const storage = new FakeStorage();
    await storage.set({ 'tabah:tracking': { segmentStart: 'NaN', activeDomain: 42 } });
    const store = new TabahStore(storage, () => NOW);
    expect(await store.loadTrackingState()).toBeNull();
  });

  it('resetUsage wipes days + profile but keeps settings', async () => {
    const store = new TabahStore(new FakeStorage(), () => NOW);
    await store.mutate((data) => {
      data.days['2026-06-15'] = { date: '2026-06-15', totalMs: 999, visitCount: 9, byDomain: {} };
      data.profile.xp = 500;
      data.settings.excludedSites = ['x.com'];
    });
    const reset = await store.resetUsage();
    expect(reset.days).toEqual({});
    expect(reset.profile.xp).toBe(0);
    expect(reset.settings.excludedSites).toEqual(['x.com']);
    expect(await store.loadTrackingState()).toBeNull();
  });

  it('uses the documented storage keys', async () => {
    const storage = new FakeStorage();
    const store = new TabahStore(storage, () => NOW);
    await store.save(defaultData(NOW));
    expect(Object.keys(storage.dump())).toEqual([DATA_KEY]);
  });
});
