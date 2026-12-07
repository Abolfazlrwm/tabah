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
 *   - Every read-modify-write runs under the `tabah:data` lock. The service
 *     worker (heartbeat, tab events, messages) and the extension pages
 *     (settings, import, reset) all write the same key concurrently; without
 *     the lock, overlapping writers silently drop each other's changes. In the
 *     browser the lock is a Web Lock — shared by every context of the
 *     extension origin — with an in-process FIFO queue as the fallback.
 *   - Mutation callbacks must not call back into the store (the lock is not
 *     re-entrant); they receive the loaded data and edit it in place.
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
import { dayKey, earliestKnown, prevDayKey } from './time';
import { isValidHostname } from './urls';
import { sanitizeLimits } from './limits';

export const DATA_KEY = 'tabah:data';
export const TRACKING_KEY = 'tabah:tracking';

/** How many days of history to retain (storage hygiene). */
const MAX_RETAINED_DAYS = 400;
/** Longest possible local day (DST fall-back) — the per-day sanity ceiling. */
const MAX_DAY_MS = 25 * 3_600_000;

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
    showBadge: true,
    countMedia: true,
    siteLimits: {},
    language: 'auto',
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

/** Keys that are safe to use on a plain object (no prototype mutation). */
function isSafeKey(key: string): boolean {
  return (
    key.length > 0 &&
    key.length <= 64 &&
    key !== '__proto__' &&
    key !== 'constructor' &&
    key !== 'prototype'
  );
}

function num(v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/** A local hour holds at most two real hours (the repeated DST fall-back hour). */
const MAX_HOUR_MS = 2 * 3_600_000;
const HOUR_KEY = /^(?:1?\d|2[0-3])$/;

/**
 * Defensive read of a site's hour buckets. Only "0"–"23" keys with positive
 * time survive, and buckets that add up to more than the site's own time
 * are dropped as a whole: they cannot describe it.
 */
function sanitizeHours(raw: unknown, siteMs: number): Record<string, number> | undefined {
  if (!isRecord(raw) || Array.isArray(raw)) return undefined;
  const hours: Record<string, number> = {};
  let sum = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (!HOUR_KEY.test(key)) continue;
    const ms = num(value, 0, 0, MAX_HOUR_MS);
    if (ms <= 0) continue;
    hours[key] = ms;
    sum += ms;
  }
  return sum > 0 && sum <= siteMs ? hours : undefined;
}

function sumValues(record: Record<string, number>): number {
  return Object.values(record).reduce((sum, value) => sum + value, 0);
}

/** Validate + repair a DayStats record. Returns null when unusable. */
export function sanitizeDay(raw: unknown, date: string): DayStats | null {
  if (!isRecord(raw)) return null;
  const byDomain: Record<string, DayStats['byDomain'][string]> = {};
  const domains = isRecord(raw.byDomain) ? raw.byDomain : {};
  for (const [key, stats] of Object.entries(domains)) {
    // Same hostname rule the tracker records with (punycode TLDs, intranet
    // hosts…) — a stricter check here used to drop recorded time on reload.
    const domain = key.toLowerCase();
    if (!isRecord(stats) || !isValidHostname(domain)) continue;
    const entry: DayStats['byDomain'][string] = {
      domain,
      ms: num(stats.ms, 0, 0, MAX_DAY_MS),
      visits: num(stats.visits, 0, 0, 100_000),
      firstVisit: num(stats.firstVisit, 0),
      lastVisit: num(stats.lastVisit, 0),
    };
    const hours = sanitizeHours(stats.hours, entry.ms);
    if (hours) entry.hours = hours;
    const existing = byDomain[domain];
    if (existing) {
      // Case variants of one host (hand-edited / foreign files) merge.
      existing.ms = Math.min(MAX_DAY_MS, existing.ms + entry.ms);
      existing.visits += entry.visits;
      existing.firstVisit = earliestKnown(existing.firstVisit, entry.firstVisit);
      existing.lastVisit = Math.max(existing.lastVisit, entry.lastVisit);
      for (const [hour, ms] of Object.entries(entry.hours ?? {})) {
        existing.hours ??= {};
        existing.hours[hour] = Math.min(MAX_HOUR_MS, (existing.hours[hour] ?? 0) + ms);
      }
      // The merged time is capped; hours that outgrow it cannot describe it.
      if (existing.hours && sumValues(existing.hours) > existing.ms) delete existing.hours;
    } else {
      byDomain[domain] = entry;
    }
  }
  // A day can never total less than its own sites. The tracker keeps the two
  // equal; a hand-edited or foreign file that does not would show shares
  // above 100% and a zero total next to sites with time.
  const sitesMs = Object.values(byDomain).reduce((sum, site) => sum + site.ms, 0);
  const totalMs = Math.min(MAX_DAY_MS, Math.max(num(raw.totalMs, 0, 0, MAX_DAY_MS), sitesMs));
  return {
    date,
    totalMs,
    visitCount: num(raw.visitCount, 0, 0, 100_000),
    byDomain,
  };
}

export function sanitizeSettings(raw: unknown): Settings {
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
    showBadge: bool(raw.showBadge, d.showBadge),
    countMedia: bool(raw.countMedia, d.countMedia),
    siteLimits: sanitizeLimits(raw.siteLimits),
    language: raw.language === 'en' || raw.language === 'fa' ? raw.language : d.language,
  };
}

function sanitizeProfile(raw: unknown): Profile {
  const d = defaultProfile();
  if (!isRecord(raw)) return d;
  const achievements: Profile['achievements'] = {};
  if (isRecord(raw.achievements)) {
    for (const [id, state] of Object.entries(raw.achievements)) {
      // Ids become object keys: never accept prototype-shaped keys from an
      // imported or hand-edited file.
      if (!isSafeKey(id)) continue;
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
            isRecord(c) && typeof c.id === 'string' && isSafeKey(c.id),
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

/**
 * Runs `task` while holding the named exclusive lock. Implementations must
 * release the lock whether `task` resolves or rejects.
 */
export type LockFn = <T>(name: string, task: () => Promise<T>) => Promise<T>;

const inProcessQueues = new Map<string, Promise<unknown>>();

/**
 * FIFO lock within one JavaScript realm. Used where Web Locks are unavailable
 * (unit tests, the static demo page). A failed task never wedges the queue.
 */
export const inProcessLock: LockFn = <T>(name: string, task: () => Promise<T>): Promise<T> => {
  // Queue tails never reject (see `tail`), so a failed task never blocks the next one.
  const previous = inProcessQueues.get(name) ?? Promise.resolve();
  const run = previous.then(() => task());
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  inProcessQueues.set(name, tail);
  void tail.then(() => {
    if (inProcessQueues.get(name) === tail) inProcessQueues.delete(name);
  });
  return run;
};

interface WebLockManager {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

/**
 * Web Locks (`navigator.locks`) are shared by the service worker and every
 * extension page of the same origin, so they serialize writers ACROSS
 * contexts — exactly the popup/dashboard-vs-worker race. Falls back to the
 * in-process queue where the API does not exist.
 */
export function defaultLock(): LockFn {
  const locks = (globalThis as { navigator?: { locks?: WebLockManager } }).navigator?.locks;
  if (locks && typeof locks.request === 'function') {
    return <T>(name: string, task: () => Promise<T>) => locks.request<T>(name, task);
  }
  return inProcessLock;
}

export interface MutateOptions {
  /**
   * Tracking state to persist in the SAME storage write as the data. The
   * tracker uses this so credited time and the advanced segment start can
   * never be split by a worker termination (which would re-credit the window).
   */
  trackingState?: TrackingState;
}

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
    private readonly lock: LockFn = defaultLock(),
  ) {}

  async load(): Promise<TabahData> {
    const raw = await this.storage.get(DATA_KEY);
    return migrateData(raw[DATA_KEY], this.now());
  }

  /**
   * Replace the stored document with `data`. Prefer {@link mutate}: a plain
   * save of data loaded earlier overwrites anything written in between.
   */
  async save(data: TabahData): Promise<void> {
    await this.lock(DATA_KEY, () => this.write(data));
  }

  /**
   * Transactional read-modify-write: load → `fn` edits in place → save, all
   * under the data lock. If `fn` throws, nothing is written.
   */
  async mutate(
    fn: (data: TabahData) => void | Promise<void>,
    options: MutateOptions = {},
  ): Promise<TabahData> {
    return this.lock(DATA_KEY, async () => {
      const data = await this.load();
      await fn(data);
      await this.write(data, options.trackingState);
      return data;
    });
  }

  private async write(data: TabahData, trackingState?: TrackingState): Promise<void> {
    data.version = SCHEMA_VERSION;
    data.meta.lastWriteAt = this.now();
    pruneOldDays(data.days, dayKey(this.now()));
    const items: Record<string, unknown> = { [DATA_KEY]: data };
    if (trackingState) items[TRACKING_KEY] = trackingState;
    await this.storage.set(items);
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
    const presence = num(value.lastPresenceAt, 0);
    if (presence > 0) state.lastPresenceAt = presence;
    const recent = sanitizeRecentCredits(value.recentCredits);
    if (recent.length > 0) state.recentCredits = recent;
    return state;
  }

  async saveTrackingState(state: TrackingState): Promise<void> {
    await this.storage.set({ [TRACKING_KEY]: state });
  }

  async clearTrackingState(): Promise<void> {
    await this.storage.remove(TRACKING_KEY);
  }

  /** Wipe all usage data (days, XP, streaks, achievements) but keep settings. */
  async resetUsage(): Promise<TabahData> {
    const data = await this.mutate((d) => {
      d.days = {};
      d.profile = defaultProfile();
    });
    await this.clearTrackingState();
    return data;
  }
}

/** Defensive read of the tracker's retractable-credit log (see Tracker). */
function sanitizeRecentCredits(raw: unknown): NonNullable<TrackingState['recentCredits']> {
  if (!Array.isArray(raw)) return [];
  const out: NonNullable<TrackingState['recentCredits']> = [];
  for (const entry of raw.slice(0, 16)) {
    if (!isRecord(entry) || typeof entry.domain !== 'string') continue;
    const start = num(entry.start, -1);
    const end = num(entry.end, -1);
    if (start <= 0 || end <= start) continue;
    out.push({ domain: entry.domain, start, end });
  }
  return out;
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
