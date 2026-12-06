/**
 * TABAH! — tracking engine (Manifest V3 time accounting).
 *
 * ARCHITECTURE
 * ------------
 * MV3 service workers are event-driven and get suspended at any time, so the
 * engine is built around small "accrual segments" instead of a long-running
 * timer:
 *
 *   [segmentStart] ── user is active on one domain ──▶ [flush]
 *
 * 1. Every meaningful event (tab switch, window focus change, idle change)
 *    flushes the current segment and starts a new one.
 * 2. A `chrome.alarms` heartbeat (30s) wakes the suspended worker and flushes
 *    too, so gaps between events are still credited.
 * 3. The segment state (activeDomain, segmentStart, lastEventAt…) is
 *    persisted to chrome.storage.local after EVERY transition, so a freshly
 *    restarted worker can recover exactly where it left off.
 *
 * ANTI-DOUBLE-COUNT GUARANTEES
 *   - A segment is credited at most once: flush() always advances
 *     segmentStart, even when it credits nothing.
 *   - Credit is capped by SEGMENT_CAP_MS and additionally cannot extend past
 *     `lastEventAt + EVENT_GRACE_MS` — the last moment the worker had evidence
 *     of activity. System sleep, closed laptops and dead browsers therefore
 *     never leak into stats.
 *   - While paused (idle / no focused Chrome window) segments credit zero.
 *
 * This class contains NO chrome.* calls. The service worker shell
 * (background/index.ts) queries tabs/windows/idle and feeds domains in; that
 * keeps the state machine 100% unit-testable.
 */

import type { TabahData, TrackingState } from '../core/types';
import type { TabahStore } from '../core/storage';
import { isExcluded } from '../core/urls';
import { splitAcrossDays, dayKey, prevDayKey, MS } from '../core/time';

/** Maximum wall-clock time a single segment may credit (sleep/hibernation guard). */
export const SEGMENT_CAP_MS = 120_000;
/** Activity evidence window: credit cannot extend past lastEventAt + this.
 *  Sized above the 30s heartbeat so normal alarm jitter never clips real time. */
export const EVENT_GRACE_MS = 90_000;
/** Streaks and "tracked day" counters need at least this much time. */
export const MIN_TRACKED_DAY_MS = 60_000;

export interface FlushResult {
  /** Total ms credited by this flush (across all days). */
  creditedMs: number;
  /** Day keys that received time. */
  touchedDays: string[];
  /** Achievement ids unlocked during this flush (post-flush gamification). */
  unlocked: string[];
  /** Whether the engine is currently paused (idle/unfocused/disabled). */
  paused: boolean;
}

export interface TrackerOptions {
  now?: () => number;
  segmentCapMs?: number;
  eventGraceMs?: number;
}

const EMPTY_FLUSH: FlushResult = { creditedMs: 0, touchedDays: [], unlocked: [], paused: true };

export class Tracker {
  private state: TrackingState | null = null;
  private settingsCache: { excludedSites: string[]; trackingEnabled: boolean } = {
    excludedSites: [],
    trackingEnabled: true,
  };
  private readonly opts: Required<TrackerOptions>;

  constructor(
    private readonly store: TabahStore,
    options: TrackerOptions = {},
  ) {
    this.opts = {
      now: options.now ?? (() => Date.now()),
      segmentCapMs: options.segmentCapMs ?? SEGMENT_CAP_MS,
      eventGraceMs: options.eventGraceMs ?? EVENT_GRACE_MS,
    };
  }

  /** Refresh exclusion/disabled settings (called on startup + storage change). */
  setSettings(settings: { excludedSites: string[]; trackingEnabled: boolean }): void {
    this.settingsCache = {
      excludedSites: settings.excludedSites.filter((s) => typeof s === 'string'),
      trackingEnabled: settings.trackingEnabled !== false,
    };
  }

  async getTrackingState(): Promise<TrackingState | null> {
    if (this.state) return this.state;
    this.state = await this.store.loadTrackingState();
    return this.state;
  }

  private async persistState(): Promise<void> {
    if (this.state) await this.store.saveTrackingState(this.state);
  }

  // -------------------------------------------------------------------------
  // Segment transitions (called from the service worker shell)
  // -------------------------------------------------------------------------

  /**
   * The active tab changed (tab switch, URL change, resume from idle/focus).
   * Flushes the previous segment, starts a new one on `rawDomain`.
   * `rawDomain` may be null (new tab page, non-trackable URL, …).
   */
  async setActive(rawDomain: string | null): Promise<FlushResult> {
    const now = this.opts.now();
    await this.getTrackingState();
    const domain = this.filterDomain(rawDomain);
    const prev = this.state;

    const flushed = await this.flush('event');
    if (!prev || prev.activeDomain !== domain || prev.paused) {
      await this.recordVisit(domain, now);
    }

    this.state = {
      activeDomain: domain,
      segmentStart: now,
      lastFlushAt: now,
      lastEventAt: now,
      paused: false,
    };
    await this.persistState();
    return flushed;
  }

  /** Browser window lost focus (another app took over, all Chrome minimized). */
  async handleFocusLost(): Promise<FlushResult> {
    const now = this.opts.now();
    await this.getTrackingState();
    if (this.state && !this.state.paused) {
      const flushed = await this.flush('event');
      this.state = {
        activeDomain: null,
        segmentStart: now,
        lastFlushAt: now,
        lastEventAt: now,
        paused: true,
      };
      await this.persistState();
      return flushed;
    }
    if (this.state) {
      this.state.lastEventAt = now;
      await this.persistState();
    }
    return { ...EMPTY_FLUSH, paused: true };
  }

  /** Chrome window regained focus; `rawDomain` is the focused window's active tab. */
  async handleFocusGained(rawDomain: string | null): Promise<FlushResult> {
    return this.setActive(rawDomain);
  }

  /** Idle state changed. `idle`/`locked` pause accrual, `active` resumes. */
  async handleIdleChanged(
    idleState: 'active' | 'idle' | 'locked',
    rawDomain: string | null,
  ): Promise<FlushResult> {
    if (idleState === 'active') return this.setActive(rawDomain);
    // The OS reports idle after the threshold; the user may have been active
    // for part of the current segment — flush credits what we know.
    return this.handleFocusLost();
  }

  /** Browser just started (fresh session). Recover state, credit leftovers. */
  async handleBrowserStartup(): Promise<FlushResult> {
    await this.getTrackingState();
    // Credit any evidence-backed remainder of the previous session…
    const flushed = await this.flush('event');
    // …then park in paused state until the first real event resolves a tab.
    const now = this.opts.now();
    this.state = {
      activeDomain: null,
      segmentStart: now,
      lastFlushAt: now,
      lastEventAt: now,
      paused: true,
    };
    await this.persistState();
    return { ...flushed, paused: true };
  }

  /**
   * Heartbeat / explicit flush. Credits the open segment (if any), runs
   * post-flush gamification, and persists everything.
   */
  async flush(reason: 'alarm' | 'event' | 'final'): Promise<FlushResult> {
    const now = this.opts.now();
    await this.getTrackingState();
    const state = this.state;

    if (!state) return EMPTY_FLUSH;

    let creditedMs = 0;
    const touchedDays: string[] = [];

    if (
      state.activeDomain &&
      !state.paused &&
      this.settingsCache.trackingEnabled &&
      !isExcluded(state.activeDomain, this.settingsCache.excludedSites)
    ) {
      // Never credit past the last evidence of activity, and never more than
      // the segment cap (guards against sleep, crash, suspended alarms).
      const evidenceEnd = state.lastEventAt + this.opts.eventGraceMs;
      const creditEnd = Math.min(now, evidenceEnd);
      const raw = creditEnd - state.segmentStart;
      const credit = Math.min(Math.max(raw, 0), this.opts.segmentCapMs);
      if (credit > 0) {
        const parts = splitAcrossDays(state.segmentStart, credit);
        await this.store.mutate((data) => {
          for (const part of parts) {
            this.creditDay(data, part.day, state.activeDomain as string, part.ms, creditEnd);
            touchedDays.push(part.day);
            creditedMs += part.ms;
          }
        });
      }
    }

    state.lastFlushAt = now;
    state.lastEventAt = now;
    // CRITICAL: the segment is consumed whether or not it credited anything —
    // this is what makes flush idempotent (no double-counting on the next
    // heartbeat, and paused periods can never leak in later).
    state.segmentStart = now;
    if (reason === 'final') state.paused = true;
    await this.persistState();

    // Gamification runs after time is committed.
    let unlocked: string[] = [];
    await this.store.mutate((data) => {
      unlocked = this.runPostFlush(data, now);
    });
    return { creditedMs, touchedDays, unlocked, paused: state.paused };
  }

  // -------------------------------------------------------------------------
  // Day accounting
  // -------------------------------------------------------------------------

  private creditDay(data: TabahData, day: string, domain: string, ms: number, at: number): void {
    let d = data.days[day];
    if (!d) {
      d = { date: day, totalMs: 0, visitCount: 0, byDomain: {} };
      data.days[day] = d;
    }
    d.totalMs += ms;
    let site = d.byDomain[domain];
    if (!site) {
      site = { domain, ms: 0, visits: 0, firstVisit: at, lastVisit: at };
      d.byDomain[domain] = site;
    }
    site.ms += ms;
    site.lastVisit = at;
  }

  private async recordVisit(domain: string | null, at: number): Promise<void> {
    if (!domain || isExcluded(domain, this.settingsCache.excludedSites)) return;
    const today = dayKey(at);
    await this.store.mutate((data) => {
      let d = data.days[today];
      if (!d) {
        d = { date: today, totalMs: 0, visitCount: 0, byDomain: {} };
        data.days[today] = d;
      }
      let site = d.byDomain[domain];
      if (!site) {
        site = { domain, ms: 0, visits: 0, firstVisit: at, lastVisit: at };
        d.byDomain[domain] = site;
      }
      site.visits += 1;
      d.visitCount += 1;
      site.lastVisit = at;
    });
  }

  private filterDomain(rawDomain: string | null): string | null {
    if (!rawDomain) return null;
    if (!this.settingsCache.trackingEnabled) return null;
    if (isExcluded(rawDomain, this.settingsCache.excludedSites)) return null;
    return rawDomain;
  }

  // -------------------------------------------------------------------------
  // Post-flush gamification (streaks, challenges, achievements)
  // -------------------------------------------------------------------------

  /**
   * Runs gamification over freshly-committed data. Imported into the Tracker
   * via a callback so the gamification module stays UI/storage agnostic.
   * Returns achievement ids unlocked now.
   */
  private postFlushHook: ((data: TabahData, now: number) => string[]) | null = null;

  /** Register the gamification post-flush hook (dependency injection). */
  setPostFlushHook(hook: (data: TabahData, now: number) => string[]): void {
    this.postFlushHook = hook;
  }

  private runPostFlush(data: TabahData, now: number): string[] {
    return this.postFlushHook ? this.postFlushHook(data, now) : [];
  }
}

/** Day-key helper: does `day` continue a streak from `lastActiveDay`? */
export function continuesStreak(lastActiveDay: string | null, day: string): boolean {
  if (!lastActiveDay) return true;
  if (lastActiveDay === day) return false;
  return prevDayKey(day) === lastActiveDay;
}

export { MS };
