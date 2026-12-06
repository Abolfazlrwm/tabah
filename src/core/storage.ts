/**
 * TABAH! — persistence layer.
 *
 * Two storage keys in chrome.storage.local:
 *   `tabah:data`      — versioned TabahData (days, profile, settings, meta)
 *   `tabah:tracking`  — volatile TrackingState used to recover accrual after
 *                       service-worker suspension or browser restart.
 *
 * Rules:
 *   - Every load runs shape validation + schema migration, so a corrupted or
 *     hand-edited store degrades to defaults instead of crashing the tracker.
 *   - Writes are whole-object replacements (chrome.storage has no partial
 *     updates); the tracked surface is small enough that this is fine.
 */

import {
  SCHEMA_VERSION,
  type DayStats,
  type Meta,
  type Profile,
  type Settings,
  type TabahData,
  type TrackingState,
} from './types';
import { dayKey, prevDayKey } from './time';

export const DATA_KEY = 'tabah:data';
export const TRACKING_KEY = 'tabah:tracking';

/** How many days of history to retain (storage hygiene). */
const MAX_RETAINED_DAYS = 400;

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export function defaultSettings(): Settings {
  return {
    trackingEnabled: true,
    excludedSites: [],
    roastIntensity: 'savage',
    achievementNotifications: true,
    theme: 'dark',
  };
}

export function defaultProfile(): Profile {
  return {
    xp: 0,
    achievements: {},
    streak: { current: 0, best: 0, lastActiveDay: null },
    challenges: { date: '', items: [] },
    dailyBonusDay: null,
  };
}

export function defaultMeta(now: number): Meta {
  return { installedAt: now, lastWriteAt: now };
}

export function defaultData(now: number = Date.now()): TabahData {
  return {
    version: SCHEMA_VERSION,
    days: {},
    profile: defaultProfile(),
    settings: defaultSettings(),
    meta: defaultMeta(now),
  };
}

// ---------------------------------------------------------------------------
// Validation — defensive reads
// ---------------------------------------------------------------------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** Parse a persisted day key; rejects malformed dates. */
function isDayKey(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

function num(v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/** Validate + repair a DayStats record. Returns null when unusable. */
export function sanitizeDay(raw: unknown, date: string): DayStats | null {
  if (!isRecord(raw)) return null;
  const byDomain: Record<string, DayStats['byDomain'][string]> = {};
  const domains = isRecord(raw.byDomain) ? raw.byDomain : {};
  for (const [domain, stats] of Object.entries(domains)) {
    if (!isRecord(stats) || typeof domain !== 'string' || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain))
      continue;
    byDomain[domain] = {
      domain,
      ms: num(stats.ms, 0, 0, 24 * 3_600_000),
      visits: num(stats.visits, 0, 0, 100_000),
      firstVisit: num(stats.firstVisit, 0),
      lastVisit: num(stats.lastVisit, 0),
    };
  }
  const totalMs = num(raw.totalMs, 0, 0, 24 * 3_600_000);
  return {
    date,
    totalMs,
    visitCount: num(raw.visitCount, 0, 0, 100_000),
    byDomain,
  };
}

function sanitizeSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (!isRecord(raw)) return d;
  const intensity = raw.roastIntensity;
  return {
    trackingEnabled: bool(raw.trackingEnabled, d.trackingEnabled),
    excludedSites: Array.isArray(raw.excludedSites)
      ? raw.excludedSites.filter((s): s is string => typeof s === 'string').slice(0, 500)
      : d.excludedSites,
    roastIntensity:
      intensity === 'gentle' || intensity === 'savage' || intensity === 'nuclear'
        ? intensity
        : d.roastIntensity,
    achievementNotifications: bool(raw.achievementNotifications, d.achievementNotifications),
    theme: raw.theme === 'light' ? 'light' : d.theme,
  };
}

function sanitizeProfile(raw: unknown): Profile {
  const d = defaultProfile();
  if (!isRecord(raw)) return d;
  const achievements: Profile['achievements'] = {};
  if (isRecord(raw.achievements)) {
    for (const [id, state] of Object.entries(raw.achievements)) {
      if (isRecord(state) && typeof state.unlockedAt === 'number') {
        achievements[id] = { unlockedAt: state.unlockedAt, seen: bool(state.seen, false) };
      }
    }
  }
  const streakRaw = isRecord(raw.streak) ? raw.streak : {};
  const challengesRaw = isRecord(raw.challenges) ? raw.challenges : {};
  const items = Array.isArray(challengesRaw.items)
    ? challengesRaw.items
        .filter(
          (c): c is { id: string; status: string; completedAt?: unknown } =>
            isRecord(c) && typeof c.id === 'string',
        )
        .map((c) => ({
          id: c.id,
          status: c.status === 'done' ? ('done' as const) : ('active' as const),
          completedAt: typeof c.completedAt === 'number' ? c.completedAt : undefined,
        }))
        .slice(0, 20)
    : [];
  return {
    xp: num(raw.xp, 0, 0, 10_000_000),
    achievements,
    streak: {
      current: num(streakRaw.current, 0, 0, 10_000),
      best: num(streakRaw.best, 0, 0, 10_000),
      lastActiveDay: isDayKey(streakRaw.lastActiveDay) ? (streakRaw.lastActiveDay as string) : null,
    },
    challenges: { date: isDayKey(challengesRaw.date) ? (challengesRaw.date as string) : '', items },
    // Persisted by the gamification engine (first-activity bonus stamp). Round-
    // tripping it here is load-bearing: dropping it on read would silently
    // reset engine state on every restart.
    dailyBonusDay: isDayKey(raw.dailyBonusDay) ? (raw.dailyBonusDay as string) : null,
  };
}

/** Full validation of a TabahData-shaped object. Returns null when unusable. */
export function validateData(raw: unknown): TabahData | null {
  if (!isRecord(raw)) return null;
  const days: Record<string, DayStats> = {};
  if (isRecord(raw.days)) {
    for (const [key, value] of Object.entries(raw.days)) {
      if (isDayKey(key)) {
        const day = sanitizeDay(value, key);
        if (day) days[key] = day;
      }
    }
  }
  return {
    version: num(raw.version, SCHEMA_VERSION, 0, SCHEMA_VERSION),
    days,
    profile: sanitizeProfile(raw.profile),
    settings: sanitizeSettings(raw.settings),
    meta: isRecord(raw.meta)
      ? {
          installedAt: num(raw.meta.installedAt, Date.now()),
          lastWriteAt: num(raw.meta.lastWriteAt, Date.now()),
          importedAt: typeof raw.meta.importedAt === 'number' ? raw.meta.importedAt : undefined,
        }
      : defaultMeta(Date.now()),
  };
}

// ---------------------------------------------------------------------------
// Migrations
// ---------------------------------------------------------------------------

type Migration = (data: TabahData) => TabahData;

/**
 * Ordered migration table. Each entry upgrades data from `version` to
 * `version + 1`. Add future migrations here — never mutate old entries.
 */
/**
 * Ordered migration table. Each entry upgrades data from `version` to
 * `version + 1`. Add future migrations here — never mutate old entries.
 * Exported so tests can fault-inject (missing/throwing steps); treat as internal.
 */
export const MIGRATIONS: Record<number, Migration> = {
  // 0 → 1: fresh installs predate migrations; nothing to transform.
  0: (data) => data,
  // 1 → 2 (v1.7.0): profile gains the explicit `dailyBonusDay` stamp.
  // v1 stores simply never had the key — default it to null ("no bonus
  // awarded yet"); the engine writes it from then on and it round-trips.
  1: (data) => ({
    ...data,
    profile: { ...data.profile, dailyBonusDay: data.profile.dailyBonusDay ?? null },
  }),
};

export function migrateData(raw: unknown, now: number = Date.now()): TabahData {
  if (!isRecord(raw) || typeof raw.version !== 'number') {
    // Absent or pre-versioned store — treat as fresh install.
    return defaultData(now);
  }
  let data = validateData(raw);
  if (!data) return defaultData(now);
  let version = data.version;
  while (version < SCHEMA_VERSION) {
    const step = MIGRATIONS[version];
    if (step) {
      try {
        data = step(data);
      } catch (err) {
        // A buggy migration must never take the user's history down with it:
        // keep the validated pre-step shape and move on. The sanitizers that
        // run on every load/save heal whatever shape drift the skip causes.
        console.error(`[tabah] migration ${version}→${version + 1} failed — skipping:`, err);
      }
    }
    // A missing step passes through rather than wiping. (The old
    // `defaultData` fallback silently erased a year of history on a dev
    // mistake — the one failure mode a migration system must never have.)
    version += 1;
  }
  data.version = SCHEMA_VERSION;
  return data;
}

// ---------------------------------------------------------------------------
// Pruning
// ---------------------------------------------------------------------------

/** Drop days older than the retention window. Mutates `days` in place. */
export function pruneOldDays(
  days: Record<string, DayStats>,
  todayKey: string,
  maxDays = MAX_RETAINED_DAYS,
): void {
  const keys = Object.keys(days).sort();
  const excess = keys.length - maxDays;
  if (excess <= 0) return;
  for (const key of keys.slice(0, excess)) {
    if (key !== todayKey) delete days[key];
  }
}

// ---------------------------------------------------------------------------
// Storage access
// ---------------------------------------------------------------------------

export interface StorageLike {
  get(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

/**
 * Typed accessor over chrome.storage.local. Kept behind an interface so tests
 * can inject a fake and the demo mode can run outside a browser.
 */
export class TabahStore {
  constructor(
    private readonly storage: StorageLike,
    private readonly now: () => number = Date.now,
  ) {}

  async load(): Promise<TabahData> {
    const raw = await this.storage.get(DATA_KEY);
    return migrateData(raw[DATA_KEY], this.now());
  }

  async save(data: TabahData): Promise<void> {
    data.version = SCHEMA_VERSION;
    data.meta.lastWriteAt = this.now();
    pruneOldDays(data.days, dayKey(this.now()));
    await this.storage.set({ [DATA_KEY]: data });
  }

  /** Atomic read-modify-write with a mutation callback. */
  async mutate(fn: (data: TabahData) => void | Promise<void>): Promise<TabahData> {
    const data = await this.load();
    await fn(data);
    await this.save(data);
    return data;
  }

  async loadTrackingState(): Promise<TrackingState | null> {
    const raw = await this.storage.get(TRACKING_KEY);
    const value = raw[TRACKING_KEY];
    if (!isRecord(value)) return null;
    const state: TrackingState = {
      activeDomain: typeof value.activeDomain === 'string' ? value.activeDomain : null,
      segmentStart: num(value.segmentStart, 0),
      lastFlushAt: num(value.lastFlushAt, 0),
      lastEventAt: num(value.lastEventAt, 0),
      paused: bool(value.paused, false),
    };
    if (state.segmentStart <= 0) return null;
    return state;
  }

  async saveTrackingState(state: TrackingState): Promise<void> {
    await this.storage.set({ [TRACKING_KEY]: state });
  }

  async clearTrackingState(): Promise<void> {
    await this.storage.remove(TRACKING_KEY);
  }

  /** Wipe all usage data but keep settings. */
  async resetUsage(data: TabahData): Promise<TabahData> {
    data.days = {};
    data.profile = defaultProfile();
    await this.save(data);
    await this.clearTrackingState();
    return data;
  }
}

// ---------------------------------------------------------------------------
// Storage adapter for chrome.storage.local
// ---------------------------------------------------------------------------

export function chromeStorage(): StorageLike {
  return {
    async get(keys) {
      return chrome.storage.local.get(keys ?? null) as Promise<Record<string, unknown>>;
    },
    async set(items) {
      await chrome.storage.local.set(items);
    },
    async remove(keys) {
      await chrome.storage.local.remove(keys);
    },
  };
}

/** Factory used by the background worker and UI pages. */
export function createStore(): TabahStore {
  return new TabahStore(chromeStorage());
}

/** Day keys helper shared by tests + engine: previous day of a key. */
export { prevDayKey };
