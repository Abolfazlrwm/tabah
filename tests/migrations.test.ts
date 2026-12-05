/**
 * TABAH! — schema migration & upgrade-path suite.
 *
 * A time tracker that loses a year of history during an update is a broken
 * product. This suite pins the whole upgrade surface:
 *   - the v1 → v2 migration (profile gains the explicit `dailyBonusDay` stamp),
 *   - the documented contracts: pre-versioned store, future-version downgrade,
 *   - the two failure modes a migration system must never have — a MISSING
 *     step or a THROWING step must pass through, never wipe the store,
 *   - the live path end-to-end: a real v1 store in chrome.storage loading
 *     under the new code (the actual "user just updated the extension" event),
 *   - the import path: an OLD export file is migrated on its way in, and a
 *     hostile profile is repaired before it can touch live data.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TabahStore,
  defaultData,
  defaultProfile,
  defaultSettings,
  migrateData,
  MIGRATIONS,
  DATA_KEY,
} from '../src/core/storage';
import { buildImportPreview, sanitizeExportBundle, applyImport } from '../src/core/transfer';
import { SCHEMA_VERSION, type DayStats, type TabahData } from '../src/core/types';
import { FakeStorage } from './helpers';

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const DAY_KEYS = ['2026-11-20', '2026-11-21', '2026-11-22'];

/** A realistic v1 day record — fully valid, so validation must not alter it. */
function v1Day(key: string, youtubeMs: number, githubMs: number): DayStats {
  const base = 1_764_000_000_000;
  return {
    date: key,
    totalMs: youtubeMs + githubMs,
    visitCount: 14,
    byDomain: {
      'youtube.com': { domain: 'youtube.com', ms: youtubeMs, visits: 9, firstVisit: base, lastVisit: base + 3600_000 },
      'github.com': { domain: 'github.com', ms: githubMs, visits: 5, firstVisit: base + 7200_000, lastVisit: base + 9000_000 },
    },
  };
}

/** The exact shape v1 (≤ v1.6.x) persisted: no `dailyBonusDay`, `version: 1`. */
function v1Store(): Record<string, unknown> {
  return {
    version: 1,
    days: {
      [DAY_KEYS[0]]: v1Day(DAY_KEYS[0], 3_600_000, 1_800_000),
      [DAY_KEYS[1]]: v1Day(DAY_KEYS[1], 7_200_000, 900_000),
      [DAY_KEYS[2]]: v1Day(DAY_KEYS[2], 1_234_567, 2_468_000),
    },
    profile: {
      xp: 1234,
      achievements: { 'first-day': { unlockedAt: 1_764_000_000_000, seen: true } },
      streak: { current: 3, best: 7, lastActiveDay: DAY_KEYS[2] },
      challenges: { date: DAY_KEYS[2], items: [{ id: 'visit-10', status: 'done', completedAt: 1_764_000_000_000 }] },
    },
    settings: {
      trackingEnabled: true,
      excludedSites: ['netflix.com'],
      roastIntensity: 'nuclear',
      achievementNotifications: false,
      theme: 'light',
    },
    meta: { installedAt: 1_700_000_000_000, lastWriteAt: 1_764_000_000_000 },
  };
}

function dayTotalMs(data: TabahData, key: string): number | undefined {
  return data.days[key]?.totalMs;
}

// ---------------------------------------------------------------------------
// The migration chain itself
// ---------------------------------------------------------------------------

describe('migrateData: v1 → v2', () => {
  it('upgrades a v1 store: version stamped, dailyBonusDay defaulted, everything else intact', () => {
    const out = migrateData(v1Store());
    expect(out.version).toBe(SCHEMA_VERSION);
    expect(out.profile.dailyBonusDay).toBeNull();
    expect(out.profile.xp).toBe(1234);
    expect(out.profile.streak.current).toBe(3);
    expect(out.profile.streak.lastActiveDay).toBe(DAY_KEYS[2]);
    expect(out.profile.achievements['first-day']?.seen).toBe(true);
    expect(out.settings.roastIntensity).toBe('nuclear');
    expect(dayTotalMs(out, DAY_KEYS[1])).toBe(8_100_000);
  });

  it('is byte-faithful to usage data: every day survives unchanged', () => {
    const raw = v1Store() as unknown as TabahData;
    const out = migrateData(raw);
    for (const key of DAY_KEYS) {
      expect(out.days[key]).toEqual(raw.days[key]);
    }
  });

  it('is idempotent — migrating twice equals migrating once', () => {
    const once = migrateData(v1Store());
    const twice = migrateData(JSON.parse(JSON.stringify(once)));
    expect(twice).toEqual(once);
  });

  it('a pre-versioned store (no version field) becomes a fresh install', () => {
    const out = migrateData({ days: { junk: true }, profile: { xp: '999999' } });
    expect(out.version).toBe(SCHEMA_VERSION);
    expect(out.profile.xp).toBe(0);
    expect(out.days).toEqual({});
    expect(out.profile.dailyBonusDay).toBeNull();
  });

  it('a FUTURE schema version is clamped, not wiped — the documented downgrade contract', () => {
    // User downgraded the extension over a newer store: known fields survive,
    // unknown ones are dropped by the sanitizers, nothing crashes.
    const raw = v1Store();
    raw.version = 99;
    (raw.settings as Record<string, unknown>)['futureAiOverlordMode'] = true;
    const out = migrateData(raw);
    expect(out.version).toBe(SCHEMA_VERSION);
    expect(dayTotalMs(out, DAY_KEYS[0])).toBe(5_400_000);
    expect((out.settings as unknown as Record<string, unknown>)['futureAiOverlordMode']).toBeUndefined();
  });

  it('garbage inside a versioned store is sanitized, never fatal', () => {
    const raw = v1Store();
    (raw.days as Record<string, unknown>)['not-a-day'] = { totalMs: 'oops' };
    (raw.days as Record<string, unknown>)[DAY_KEYS[0]] = { totalMs: 'oops', byDomain: 'nope' };
    const out = migrateData(raw);
    expect(out.days['not-a-day']).toBeUndefined();
    expect(dayTotalMs(out, DAY_KEYS[0])).toBe(0); // repaired to an empty day
    expect(dayTotalMs(out, DAY_KEYS[1])).toBe(8_100_000); // intact day untouched
  });
});

// ---------------------------------------------------------------------------
// The two failure modes a migration system must never have
// ---------------------------------------------------------------------------

describe('migrateData fault isolation', () => {
  it('a MISSING migration step passes through — never wipes history', () => {
    const saved = MIGRATIONS[1];
    delete MIGRATIONS[1]; // simulate a dev forgetting to ship a step
    try {
      const raw = v1Store() as unknown as TabahData;
      const out = migrateData(raw);
      expect(out.version).toBe(SCHEMA_VERSION);
      expect(dayTotalMs(out, DAY_KEYS[2])).toBe(3_702_567); // history intact
      expect(out.profile.xp).toBe(1234);
    } finally {
      MIGRATIONS[1] = saved; // restore for the rest of the file
    }
  });

  it('a THROWING migration step is skipped — the store survives, load never rejects', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const saved = MIGRATIONS[1];
    MIGRATIONS[1] = () => {
      throw new Error('boom — buggy hotfix migration');
    };
    try {
      const raw = v1Store() as unknown as TabahData;
      const out = migrateData(raw);
      expect(out.version).toBe(SCHEMA_VERSION);
      expect(dayTotalMs(out, DAY_KEYS[2])).toBe(3_702_567); // validated pre-step data kept
      expect(errSpy).toHaveBeenCalled(); // loud in the SW console, harmless to the user
    } finally {
      MIGRATIONS[1] = saved;
    }
  });
});

// ---------------------------------------------------------------------------
// The live path: user just updated the extension
// ---------------------------------------------------------------------------

describe('TabahStore end-to-end upgrade', () => {
  it('a REAL v1 store in chrome.storage loads as v2 under the new code', async () => {
    const storage = new FakeStorage();
    await storage.set({ [DATA_KEY]: v1Store() });
    const store = new TabahStore(storage);
    const data = await store.load();
    expect(data.version).toBe(SCHEMA_VERSION);
    expect(data.profile.dailyBonusDay).toBeNull();
    expect(Object.keys(data.days).length).toBe(3);
    expect(dayTotalMs(data, DAY_KEYS[0])).toBe(5_400_000);
  });

  it('dailyBonusDay round-trips: the engine writes it, a restart must still see it', async () => {
    // The v1.6.x bug this field's migration exists for: sanitizeProfile dropped
    // the key on read, so any engine state it carried reset on every restart.
    const storage = new FakeStorage();
    const store = new TabahStore(storage);
    const data = await store.load();
    data.profile.dailyBonusDay = '2026-12-05';
    await store.save(data);

    const afterRestart = new TabahStore(storage); // fresh store, as after SW restart
    const reloaded = await afterRestart.load();
    expect(reloaded.profile.dailyBonusDay).toBe('2026-12-05');
  });

  it('defaultProfile starts explicit: dailyBonusDay null from day zero', () => {
    expect(defaultProfile().dailyBonusDay).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The import path: old exports upgrade on the way in
// ---------------------------------------------------------------------------

describe('import of an OLD export file', () => {
  const v1Export = JSON.stringify({
    app: 'tabah',
    version: 1,
    exportedAt: 1_764_000_000_000,
    days: {
      [DAY_KEYS[0]]: v1Day(DAY_KEYS[0], 3_600_000, 1_800_000),
      [DAY_KEYS[1]]: v1Day(DAY_KEYS[1], 7_200_000, 900_000),
    },
    profile: { xp: 500, streak: { current: 2, best: 2, lastActiveDay: DAY_KEYS[1] }, achievements: {}, challenges: { date: '', items: [] } },
    settings: { trackingEnabled: true, excludedSites: [], roastIntensity: 'savage', achievementNotifications: true, theme: 'dark' },
  });

  it('preview accepts a v1 bundle and reports its true version', () => {
    const preview = buildImportPreview(v1Export);
    expect(preview.valid).toBe(true);
    expect(preview.importedVersion).toBe(1);
    expect(preview.dayCount).toBe(2);
  });

  it('sanitizeExportBundle migrates it to the current schema', () => {
    const bundle = sanitizeExportBundle(JSON.parse(v1Export));
    expect(bundle).not.toBeNull();
    expect(bundle!.version).toBe(SCHEMA_VERSION);
    expect(bundle!.profile.dailyBonusDay).toBeNull();
    expect(bundle!.days[DAY_KEYS[1]]?.totalMs).toBe(8_100_000);
  });

  it('replace-import lands migrated data at rest as v2', async () => {
    const storage = new FakeStorage();
    const store = new TabahStore(storage);
    const bundle = sanitizeExportBundle(JSON.parse(v1Export))!;
    const fresh = defaultData();
    const written = applyImport(fresh, bundle, 'replace');
    expect(written).toBe(2);
    await store.save(fresh);
    const reloaded = await store.load();
    expect(reloaded.version).toBe(SCHEMA_VERSION);
    expect(dayTotalMs(reloaded, DAY_KEYS[0])).toBe(5_400_000);
    expect(reloaded.meta.importedAt).toBeGreaterThan(0);
  });

  it('a hostile profile is repaired before it can touch live data', () => {
    const hostile = {
      app: 'tabah',
      version: 2,
      exportedAt: 0,
      days: { [DAY_KEYS[0]]: v1Day(DAY_KEYS[0], 1_000_000, 0) },
      profile: { xp: '999999999999', streak: { current: {} }, achievements: { x: 'garbage' } },
      settings: { theme: 'purple', trackingEnabled: 'yes' },
    } as unknown as Parameters<typeof applyImport>[1];
    const data = defaultData();
    applyImport(data, hostile, 'replace');
    expect(data.profile.xp).toBe(0); // string junk → clamped default, never NaN
    expect(data.profile.streak.current).toBe(0);
    expect(data.profile.achievements).toEqual({});
    expect(data.settings.theme).toBe('dark');
    expect(data.settings.trackingEnabled).toBe(true);
  });

  it('merge mode keeps its richer-value semantics after sanitization', () => {
    const data = defaultData();
    data.profile.xp = 900;
    data.profile.streak.best = 10;
    const bundle = sanitizeExportBundle({
      app: 'tabah',
      version: SCHEMA_VERSION,
      exportedAt: 0,
      days: { [DAY_KEYS[0]]: v1Day(DAY_KEYS[0], 3_600_000, 0) },
      profile: { xp: 500, streak: { current: 0, best: 99, lastActiveDay: null }, achievements: {}, challenges: { date: '', items: [] } },
      settings: defaultSettings(),
    })!;
    applyImport(data, bundle, 'merge');
    expect(data.profile.xp).toBe(900); // max keeps the local value
    expect(data.profile.streak.best).toBe(99); // …and adopts the richer one
    expect(data.days[DAY_KEYS[0]]?.totalMs).toBe(3_600_000);
  });
  it('merge onto an EXISTING day: firstVisit keeps the earliest, achievements adopt or replace', () => {
    const data = defaultData();
    data.days[DAY_KEYS[0]] = v1Day(DAY_KEYS[0], 3_600_000, 0); // local history exists
    data.profile.achievements['first-day'] = { unlockedAt: 1_764_000_000_000, seen: true };
    const bundle = sanitizeExportBundle({
      app: 'tabah',
      version: SCHEMA_VERSION,
      exportedAt: 0,
      days: { [DAY_KEYS[0]]: v1Day(DAY_KEYS[0], 7_200_000, 0) },
      profile: {
        achievements: {
          'early-bird': { unlockedAt: 1_700_000_000_000, seen: false }, // unseen locally → adopted
          'first-day': { unlockedAt: 1_600_000_000_000, seen: true }, // older unlock wins
        },
      },
      settings: defaultSettings(),
    })!;
    applyImport(data, bundle, 'merge');
    expect(data.days[DAY_KEYS[0]]!.byDomain['youtube.com']?.ms).toBe(7_200_000); // max wins
    expect(data.days[DAY_KEYS[0]]!.byDomain['youtube.com']?.firstVisit).toBe(1_764_000_000_000);
    expect(data.profile.achievements['early-bird']?.unlockedAt).toBe(1_700_000_000_000);
    expect(data.profile.achievements['first-day']?.unlockedAt).toBe(1_600_000_000_000);
  });
});
