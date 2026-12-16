/**
 * TABAH! — UI application store (Zustand).
 *
 * Single source of truth for both the popup and the dashboard: loads the
 * persisted TabahData (or the demo fixture outside an extension context),
 * derives aggregates, challenges and gamification views, and exposes every
 * mutation the UI needs. Storage is the only persistence path — the store
 * never invents usage data.
 */

import { create } from 'zustand';
import type {
  AchievementDef,
  ChallengeState,
  DayAggregate,
  DayStats,
  ImportMode,
  ImportPreview,
  PeriodAggregate,
  Profile,
  Settings,
  TabahData,
  TrackingState,
} from '../core/types';
import { TabahStore, defaultProfile, defaultSettings } from '../core/storage';
import {
  aggregateDay,
  aggregateRange,
  hourlyRhythm,
  trailingDayKeys,
  topDomain,
  type HourlyRhythm,
} from '../core/aggregations';
import { dayKey, dayStart, prevDayKey, seededRandom } from '../core/time';
import { isExcluded, normalizeExclusionPattern } from '../core/urls';
import { purgeSiteHistory, type PurgeResult } from '../core/privacy';
import { clampMinutes } from '../core/limits';
import { levelProgress, type LevelProgress } from '../core/gamification/xp';
import { CHALLENGE_MAP, withinTarget } from '../core/gamification/challenges';
import { challengeDescription, challengeTitle } from '../core/gamification/challengeText';
import { ACHIEVEMENTS } from '../core/gamification/achievements';
import type { RoastContext } from '../core/roast/engine';
import { isRtl, resolveLocale, setLocale, t, tp, type Locale, type MessageKey } from '../i18n';
import { loadLocale } from '../i18n/load';
import {
  downloadBlob,
  isExtensionContext,
  onStoredDataChanged,
  sendToBackground,
} from '../chrome/api';

export interface ChallengeView {
  id: string;
  title: string;
  description: string;
  status: ChallengeState['status'];
  /** Real numeric target (ms or count) for progress bars. */
  target: number;
  /** Today's value against the target, measured exactly as certification does. */
  current: number;
  /** `current` is already past the target. */
  over: boolean;
  unit: 'ms' | 'count';
}

export interface AchievementView {
  def: AchievementDef;
  unlockedAt: number | null;
  seen: boolean;
}

export interface AppSnapshot {
  ready: boolean;
  demo: boolean;
  /** Resolved UI language (the `language` setting with `auto` applied). */
  locale: Locale;
  /** Wall-clock at last refresh — drives "today" computations. */
  now: number;
  today: DayAggregate | null;
  yesterday: DayAggregate | null;
  last7: PeriodAggregate;
  last30: PeriodAggregate;
  /**
   * Average active day over the 7 days BEFORE today: the baseline "today vs
   * your usual day" compares against. last7 includes today, which would pull
   * its own baseline toward itself.
   */
  usualDayMs: number;
  /** Last 14 day slots incl. zero-usage days — chart-friendly. */
  history14: DayAggregate[];
  /** When you browse: weekday × hour averages over the last 4 weeks. */
  rhythm: HourlyRhythm;
  /** Today's domains by most recent visit (recent activity feed). */
  recentActivity: { domain: string; lastVisit: number; visits: number }[];
  profile: Profile;
  settings: Settings;
  trackingState: TrackingState | null;
  level: LevelProgress;
  challenges: ChallengeView[];
  achievements: AchievementView[];
}

interface AppStore extends AppSnapshot {
  init: () => Promise<void>;
  refresh: () => Promise<void>;
  /**
   * Keep the snapshot live while a page is open: re-derive when the stored
   * data changes (the worker's heartbeat, another open page) and once a
   * minute (midnight rollover while nothing is written). Returns the cleanup.
   */
  watch: () => () => void;
  requestFlush: () => Promise<void>;
  markAchievementsSeen: () => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  /**
   * Exclude a site — a domain, `*.wildcard` or pasted URL (normalized via
   * normalizeExclusionPattern). False when invalid or already covered.
   */
  addExcludedSite: (site: string) => Promise<boolean>;
  /**
   * Erase all stored history for hosts matching a site pattern (explicit
   * user request; exclusion alone only stops future tracking). Null when the
   * input is not a valid site.
   */
  forgetSite: (site: string) => Promise<PurgeResult | null>;
  /** Set (minutes) or clear (null) a daily limit. False when the site is invalid. */
  setSiteLimit: (site: string, minutes: number | null) => Promise<boolean>;
  removeExcludedSite: (site: string) => Promise<void>;
  resetUsage: () => Promise<void>;
  exportStats: () => Promise<OperationResult>;
  importStats: (raw: string, mode: ImportMode) => Promise<OperationResult>;
}

export interface OperationResult {
  ok: boolean;
  message: string;
}

// ---------------------------------------------------------------------------
// Demo mode plumbing
// ---------------------------------------------------------------------------

let demoData: TabahData | null = null;
let demoFixture: Promise<TabahData> | null = null;

/**
 * The sample data, built on first use. It is a separate chunk: only previews
 * outside the extension need it, so the installed extension never downloads it.
 */
async function getDemo(): Promise<TabahData> {
  demoFixture ??= import('./demoData').then((module) => module.buildDemoData());
  demoData ??= await demoFixture;
  return demoData;
}

/** Demo-mode store stand-in: reads/writes only the in-memory fixture. */
const demoStore: TabahStore = new TabahStore(
  {
    async get(keys) {
      const data = await getDemo();
      const out: Record<string, unknown> = {};
      const wanted = Array.isArray(keys)
        ? keys
        : typeof keys === 'string'
          ? [keys]
          : keys
            ? Object.keys(keys)
            : [];
      for (const k of wanted) {
        if (k === 'tabah:data') out[k] = data;
      }
      return out;
    },
    async set(items) {
      if (items['tabah:data']) demoData = items['tabah:data'] as TabahData;
    },
    async remove() {
      /* demo only */
    },
  },
  () => Date.now(),
);

function activeStore(): TabahStore {
  return isExtensionContext() ? new TabahStore(chromeLocalAdapter()) : demoStore;
}

// The UI uses a fresh TabahStore per call so it always sees storage updates
// written by the background worker or other pages.
function chromeLocalAdapter() {
  return {
    async get(
      keys?: string | string[] | Record<string, unknown> | null,
    ): Promise<Record<string, unknown>> {
      return chrome.storage.local.get(keys ?? null) as Promise<Record<string, unknown>>;
    },
    async set(items: Record<string, unknown>): Promise<void> {
      await chrome.storage.local.set(items);
    },
    async remove(keys: string | string[]): Promise<void> {
      await chrome.storage.local.remove(keys);
    },
  };
}

// ---------------------------------------------------------------------------
// Snapshot derivation
// ---------------------------------------------------------------------------

function emptyAggregate(dateKey: string): DayAggregate {
  return { date: dateKey, totalMs: 0, visits: 0, domains: [] };
}

/** Four weeks: every weekday is averaged over (up to) four samples. */
const RHYTHM_DAYS = 28;

function deriveSnapshot(
  data: TabahData,
  now: number,
  trackingState: TrackingState | null,
  locale: Locale,
): AppSnapshot {
  const todayKey = dayKey(now);
  // Calendar step, not now − 24h: on the day after a 23h DST day, now − 24h
  // lands two days back.
  const yesterdayKey = prevDayKey(todayKey);
  const todayStats = data.days[todayKey] ?? null;
  const today = todayStats ? aggregateDay(todayStats) : null;
  const yesterday = data.days[yesterdayKey]
    ? aggregateDay(data.days[yesterdayKey] as DayStats)
    : null;
  const last7 = aggregateRange(data.days, trailingDayKeys(todayKey, 7)[0] ?? todayKey, todayKey);
  const last30 = aggregateRange(data.days, trailingDayKeys(todayKey, 30)[0] ?? todayKey, todayKey);
  const previous7 = aggregateRange(
    data.days,
    trailingDayKeys(yesterdayKey, 7)[0] ?? yesterdayKey,
    yesterdayKey,
  );

  const history14: DayAggregate[] = trailingDayKeys(todayKey, 14).map((key) =>
    data.days[key] ? aggregateDay(data.days[key] as DayStats) : emptyAggregate(key),
  );

  const yesterdayStats = data.days[yesterdayKey] ?? null;
  const measuredDay = todayStats ?? { date: todayKey, totalMs: 0, visitCount: 0, byDomain: {} };
  const challenges: ChallengeView[] =
    data.profile.challenges.date === todayKey
      ? data.profile.challenges.items.map((item) => {
          const def = CHALLENGE_MAP.get(item.id);
          const target = def?.target(yesterdayStats) ?? 0;
          const current = def ? def.measure(measuredDay) : 0;
          return {
            id: item.id,
            title: def ? challengeTitle(def, target, locale) : item.id,
            description: def ? challengeDescription(def, locale) : '',
            status: item.status,
            target,
            current,
            over: def ? !withinTarget(def, current, target) : false,
            unit: def?.unit ?? 'ms',
          };
        })
      : [];

  const achievements: AchievementView[] = ACHIEVEMENTS.map((def) => {
    const state = data.profile.achievements[def.id];
    return { def, unlockedAt: state?.unlockedAt ?? null, seen: state?.seen ?? false };
  });

  const recentActivity = todayStats
    ? Object.values(todayStats.byDomain)
        .map((d) => ({ domain: d.domain, lastVisit: d.lastVisit, visits: d.visits }))
        .sort((a, b) => b.lastVisit - a.lastVisit)
        .slice(0, 8)
    : [];

  return {
    ready: true,
    demo: !isExtensionContext(),
    locale,
    now,
    today,
    yesterday,
    last7,
    last30,
    usualDayMs: previous7.dailyAvgMs,
    history14,
    rhythm: hourlyRhythm(data.days, trailingDayKeys(todayKey, RHYTHM_DAYS)),
    recentActivity,
    profile: data.profile,
    settings: data.settings,
    trackingState,
    level: levelProgress(data.profile),
    challenges,
    achievements,
  };
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

/** Writes arrive in bursts (a heartbeat, then gamification); refresh once per burst. */
const LIVE_REFRESH_DELAY_MS = 250;

let refreshSeq = 0;
let latestRefresh: Promise<void> = Promise.resolve();

/**
 * Run `fn` once, `delayMs` after the first of a burst of triggers.
 * `cancel` drops a pending run.
 */
export function coalesce(
  fn: () => void,
  delayMs: number,
): { trigger: () => void; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    trigger() {
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        fn();
      }, delayMs);
    },
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}

const initialSnapshot: AppSnapshot = {
  ready: false,
  demo: !isExtensionContext(),
  locale: 'en',
  now: Date.now(),
  today: null,
  yesterday: null,
  last7: { totalMs: 0, visits: 0, dayCount: 0, activeDays: [], domains: [], dailyAvgMs: 0 },
  last30: { totalMs: 0, visits: 0, dayCount: 0, activeDays: [], domains: [], dailyAvgMs: 0 },
  usualDayMs: 0,
  history14: [],
  rhythm: { grid: [], coveredDays: 0, peak: null },
  recentActivity: [],
  profile: { ...defaultProfile() },
  settings: { ...defaultSettings() },
  trackingState: null,
  level: { level: 1, xp: 0, nextLevelXp: 50, intoLevel: 0, bandSize: 50, progress: 0 },
  challenges: [],
  achievements: ACHIEVEMENTS.map((def) => ({ def, unlockedAt: null, seen: false })),
};

export const useAppStore = create<AppStore>((set, get) => ({
  ...initialSnapshot,

  async init() {
    applyTheme(get().settings.theme);
    set({ locale: await applyLocale(get().settings.language) });
    await get().refresh();
  },

  async refresh() {
    const seq = ++refreshSeq;
    const run = (async () => {
      const now = Date.now();
      const store = activeStore();
      const data = await store.load();
      const trackingState = await store.loadTrackingState();
      // The locale must be current before the snapshot is published: every
      // component re-renders from it and reads strings through t().
      const locale = await applyLocale(data.settings.language);
      // Last request wins: a refresh that started earlier but finished later
      // (it waited on a language pack, say) must not publish older data.
      if (seq !== refreshSeq) return;
      set(deriveSnapshot(data, now, trackingState, locale));
      applyTheme(data.settings.theme);
    })();
    latestRefresh = run;
    await run;
    // Superseded: resolve once the snapshot that counts is published.
    if (seq !== refreshSeq) await latestRefresh;
  },

  watch() {
    const refresh = coalesce(() => void get().refresh(), LIVE_REFRESH_DELAY_MS);
    const minute = setInterval(refresh.trigger, 60_000);
    const stopListening = onStoredDataChanged(refresh.trigger);
    return () => {
      clearInterval(minute);
      stopListening();
      refresh.cancel();
    };
  },

  async requestFlush() {
    if (!isExtensionContext()) {
      await get().refresh();
      return;
    }
    await sendToBackground({ type: 'flush' });
    await get().refresh();
  },

  async markAchievementsSeen() {
    const unseen = get().achievements.filter((a) => a.unlockedAt !== null && !a.seen);
    if (unseen.length === 0) return;
    const store = activeStore();
    await store.mutate((data) => {
      for (const a of unseen) {
        const state = data.profile.achievements[a.def.id];
        if (state) state.seen = true;
      }
    });
    if (isExtensionContext()) {
      for (const a of unseen) await sendToBackground({ type: 'achievementSeen', id: a.def.id });
    }
    await get().refresh();
  },

  async updateSettings(patch) {
    const store = activeStore();
    await store.mutate((data) => {
      data.settings = { ...data.settings, ...patch };
    });
    if (patch.theme) applyTheme(patch.theme);
    await get().refresh();
  },

  async addExcludedSite(site) {
    const pattern = normalizeExclusionPattern(site);
    if (!pattern) return false;
    let added = false;
    await activeStore().mutate((data) => {
      if (!isExcluded(pattern.replace(/^\*\./, ''), data.settings.excludedSites)) {
        data.settings.excludedSites = [...data.settings.excludedSites, pattern].sort();
        added = true;
      }
    });
    await get().refresh();
    return added;
  },

  async setSiteLimit(site, minutes) {
    const pattern = normalizeExclusionPattern(site);
    if (!pattern) return false;
    const clamped = minutes === null ? null : clampMinutes(minutes);
    await activeStore().mutate((data) => {
      const next = { ...data.settings.siteLimits };
      if (clamped === null) delete next[pattern];
      else next[pattern] = clamped;
      data.settings.siteLimits = next;
    });
    await get().refresh();
    return true;
  },

  async forgetSite(site) {
    const pattern = normalizeExclusionPattern(site);
    if (!pattern) return null;
    let result: PurgeResult | null = null;
    await activeStore().mutate((data) => {
      result = purgeSiteHistory(data.days, pattern);
    });
    await get().refresh();
    return result;
  },

  async removeExcludedSite(site) {
    const store = activeStore();
    await store.mutate((data) => {
      data.settings.excludedSites = data.settings.excludedSites.filter((s) => s !== site);
    });
    await get().refresh();
  },

  async resetUsage() {
    await activeStore().resetUsage();
    await get().refresh();
  },

  async exportStats() {
    try {
      const data = await activeStore().load();
      const { buildExportBundle, exportFilename } = await import('../core/transfer');
      const bundle = buildExportBundle(data);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      downloadBlob(exportFilename(), blob);
      return { ok: true, message: tp('transfer.exported', Object.keys(bundle.days).length) };
    } catch (err) {
      console.error('[TABAH] export failed', err);
      return { ok: false, message: t('transfer.exportFailed') };
    }
  },

  async importStats(raw, mode) {
    const tools = await import('../core/transfer').catch(() => null);
    if (!tools) return { ok: false, message: t('transfer.unavailable') };
    const { buildImportPreview, sanitizeExportBundle, applyImport } = tools;
    const preview = buildImportPreview(raw);
    if (!preview.valid) {
      return { ok: false, message: importErrorMessage(preview) };
    }
    // Never trust the parsed file directly — same validate + migrate chain the
    // store uses, so old-schema exports upgrade on the way in and hand-edited
    // files are repaired before they can touch live data.
    const bundle = sanitizeExportBundle(JSON.parse(raw));
    if (!bundle) {
      return { ok: false, message: t('importError.notTabah') };
    }
    try {
      // Awaited: success is only reported once the data is really stored.
      await activeStore().mutate((data) => {
        applyImport(data, bundle, mode);
      });
    } catch (err) {
      console.error('[TABAH] import failed', err);
      return { ok: false, message: t('transfer.saveFailed') };
    }
    await get().refresh();
    return {
      ok: true,
      message: tp(
        mode === 'merge' ? 'transfer.importedMerge' : 'transfer.importedReplace',
        preview.dayCount,
      ),
    };
  },
}));

// ---------------------------------------------------------------------------
// Helpers shared by components
// ---------------------------------------------------------------------------

export function applyTheme(theme: Settings['theme']): void {
  const root = document.documentElement;
  root.classList.toggle('theme-light', theme === 'light');
  root.classList.toggle('theme-dark', theme === 'dark');
}

/**
 * Resolve the language setting (`auto` follows the browser), load its pack,
 * make it the active locale for t(), and mirror it on <html> so `lang`-scoped
 * styles and right-to-left layout follow. A pack that fails to load leaves
 * the UI in English instead of half-translated.
 */
export async function applyLocale(setting: Settings['language']): Promise<Locale> {
  let locale = resolveLocale(setting, globalThis.navigator?.language);
  try {
    await loadLocale(locale);
  } catch (err) {
    console.error(`[TABAH] could not load the "${locale}" language pack`, err);
    locale = 'en';
  }
  setLocale(locale);
  const root = document.documentElement;
  root.lang = locale;
  root.dir = isRtl(locale) ? 'rtl' : 'ltr';
  return locale;
}

/** A rejected import preview as a sentence in the UI language. */
export function importErrorMessage(preview: ImportPreview): string {
  if (preview.errorCode) {
    return t(`importError.${preview.errorCode}` as MessageKey, {
      detail: preview.errorDetail ?? '',
    });
  }
  return preview.error ?? t('transfer.invalid');
}

/** Deterministic pseudo-now for tests/demo: keeps "today" computations honest. */
export function effectiveNow(snapshot: AppSnapshot): number {
  return snapshot.now;
}

/** Build the roast/mascot context from the current snapshot. */
export function roastContext(snapshot: AppSnapshot): RoastContext {
  const todayKey = dayKey(snapshot.now);
  const yesterdayKey = prevDayKey(todayKey);
  const today = snapshot.today
    ? ({
        date: todayKey,
        totalMs: snapshot.today.totalMs,
        visitCount: snapshot.today.visits,
        byDomain: domainMapFromAggregate(snapshot.today),
      } as DayStats)
    : null;
  const yesterday = snapshot.yesterday
    ? ({
        date: yesterdayKey,
        totalMs: snapshot.yesterday.totalMs,
        visitCount: snapshot.yesterday.visits,
        byDomain: domainMapFromAggregate(snapshot.yesterday),
      } as DayStats)
    : null;
  return {
    today,
    yesterday,
    week: snapshot.last7,
    now: snapshot.now,
    intensity: snapshot.settings.roastIntensity,
    locale: snapshot.locale,
  };
}

// Aggregates keep DomainUsage (with share); roasts want the raw DomainStats
// map — rebuild it without inventing numbers.
function domainMapFromAggregate(agg: DayAggregate): DayStats['byDomain'] {
  const map: DayStats['byDomain'] = {};
  for (const d of agg.domains) {
    map[d.domain] = {
      domain: d.domain,
      ms: d.ms,
      visits: d.visits,
      firstVisit: 0,
      lastVisit: 0,
    };
  }
  return map;
}

/** Pseudo-random but stable accent pick — used only for styling, never data. */
export function styleSeed(seed: string): number {
  return Math.floor(seededRandom(seed)() * 1000);
}

export { topDomain, dayStart };
