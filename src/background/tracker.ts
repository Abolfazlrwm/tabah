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
 * CONCURRENCY
 *   Chrome delivers events concurrently (alarm, tab, window, idle and popup
 *   messages all run async handlers interleaved). Every public transition is
 *   therefore serialized through one queue, and each transition commits the
 *   credited time, gamification and the advanced tracking state in a SINGLE
 *   storage write — so neither an overlapping event nor a worker termination
 *   between two writes can book the same window twice.
 *
 * IDLE LATENCY
 *   `chrome.idle` reports `idle` only after the detection interval has
 *   elapsed without input, so the user really stopped one full interval
 *   earlier. With `idleThresholdMs` set, an idle transition credits nothing
 *   past that point and takes back time already credited inside it.
 *
 * This class contains NO chrome.* calls. The service worker shell
 * (background/index.ts) queries tabs/windows/idle and feeds domains in; that
 * keeps the state machine 100% unit-testable.
 */

import type { DomainStats, TabahData, TrackingState } from '../core/types';
import type { TabahStore } from '../core/storage';
import { isExcluded } from '../core/urls';
import { splitAcrossDays, splitAcrossHours, dayKey, prevDayKey, type DayPart } from '../core/time';

/** Maximum wall-clock time a single segment may credit (sleep/hibernation guard). */
export const SEGMENT_CAP_MS = 120_000;
/** Activity evidence window: credit cannot extend past lastEventAt + this.
 *  Sized above the 30s heartbeat so normal alarm jitter never clips real time. */
export const EVENT_GRACE_MS = 90_000;
/** chrome.idle detection interval the service worker configures (Chrome's minimum is 15s). */
export const IDLE_DETECTION_MS = 60_000;
/** Upper bound on the retractable-credit log (a 60s window holds ~3 heartbeats). */
const MAX_RECENT_CREDITS = 16;

export interface FlushResult {
  /** Total ms credited by this flush (across all days). */
  creditedMs: number;
  /** Day keys that received time. */
  touchedDays: string[];
  /** Achievement ids unlocked during this flush (post-flush gamification). */
  unlocked: string[];
  /** Whether the engine is currently paused (idle/unfocused/disabled). */
  paused: boolean;
  /** Ms of previously credited time taken back by an idle transition. */
  retractedMs?: number;
}

export interface TrackerOptions {
  now?: () => number;
  segmentCapMs?: number;
  eventGraceMs?: number;
  /**
   * How long the user has already been inactive when an `idle` event arrives
   * (the chrome.idle detection interval). 0 = trust the event time as-is.
   */
  idleThresholdMs?: number;
}

const EMPTY_FLUSH: FlushResult = { creditedMs: 0, touchedDays: [], unlocked: [], paused: true };

export type IdleState = 'active' | 'idle' | 'locked';

interface CommitPlan {
  reason: 'alarm' | 'event' | 'final';
  /** Credit may not extend past this instant (idle latency). */
  creditCutoff?: number;
  /** Retract credited time after this instant (idle latency). */
  retractAfter?: number;
  /** Extra in-transaction edits (visit counting). */
  extra?: (data: TabahData) => void;
  /** Tracking state to adopt after the flush (defaults to the advanced segment). */
  next?: (flushed: TrackingState) => TrackingState;
  /** The user is demonstrably present now (media playing) even without input. */
  presentNow?: boolean;
}

export class Tracker {
  private state: TrackingState | null = null;
  private settingsCache: { excludedSites: string[]; trackingEnabled: boolean } = {
    excludedSites: [],
    trackingEnabled: true,
  };
  private readonly opts: Required<TrackerOptions>;
  /** Tail of the transition queue — every public transition runs after it. */
  private queue: Promise<unknown> = Promise.resolve();
  private postFlushHook: ((data: TabahData, now: number) => string[]) | null = null;

  constructor(
    private readonly store: TabahStore,
    options: TrackerOptions = {},
  ) {
    this.opts = {
      now: options.now ?? (() => Date.now()),
      segmentCapMs: options.segmentCapMs ?? SEGMENT_CAP_MS,
      eventGraceMs: options.eventGraceMs ?? EVENT_GRACE_MS,
      idleThresholdMs: Math.max(0, options.idleThresholdMs ?? 0),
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

  /** Run `task` after every previously queued transition has settled. */
  private serial<T>(task: () => Promise<T>): Promise<T> {
    // `queue` never rejects (failures are caught below), so a failed
    // transition cannot block the ones queued after it.
    const run = this.queue.then(() => task());
    this.queue = run.catch(() => undefined);
    return run;
  }

  // -------------------------------------------------------------------------
  // Segment transitions (called from the service worker shell)
  // -------------------------------------------------------------------------

  /**
   * The active tab changed (tab switch, URL change, resume from idle/focus).
   * Flushes the previous segment, starts a new one on `rawDomain`.
   * `rawDomain` may be null (new tab page, non-trackable URL, …).
   */
  setActive(rawDomain: string | null): Promise<FlushResult> {
    return this.serial(() => this.activate(rawDomain));
  }

  /**
   * Re-sync with the tab that is really active. Switches segments when the
   * domain changed or the tracker was paused; otherwise only refreshes the
   * activity evidence. Atomic — the check and the transition cannot be split
   * by a concurrent event.
   */
  syncActive(
    rawDomain: string | null,
    idleState: IdleState = 'active',
    mediaPlaying = false,
  ): Promise<FlushResult> {
    return this.serial(async () => {
      // chrome.idle only fires on TRANSITIONS: once the user is idle, a tab
      // event (auto-refresh, autoplay, a script opening a tab) must not resume
      // accrual while nobody is at the keyboard — unless media is playing.
      const effective = this.effectiveIdle(idleState, mediaPlaying);
      if (effective !== 'active') return this.pauseFor(effective);
      const state = await this.getTrackingState();
      const domain = this.filterDomain(rawDomain);
      if (!state || state.paused || state.activeDomain !== domain) {
        return this.activate(rawDomain, mediaPlaying);
      }
      return this.commit(state, { reason: 'event', presentNow: mediaPlaying });
    });
  }

  /**
   * Record that the user was demonstrably present right now without input —
   * e.g. the video they were watching just ended. A following idle pause is
   * never back-dated past this moment.
   */
  notePresence(): Promise<void> {
    return this.serial(async () => {
      const state = await this.getTrackingState();
      if (!state || state.paused) return;
      const next = { ...state, lastPresenceAt: this.opts.now() };
      await this.store.saveTrackingState(next);
      this.state = next;
    });
  }

  /**
   * Heartbeat with the current system idle state. Active → credit the open
   * segment (as flush('alarm')); idle/locked → pause, so a missed or
   * out-of-order idle event can never leave the tracker accruing while away.
   */
  heartbeat(idleState: IdleState = 'active', mediaPlaying = false): Promise<FlushResult> {
    return this.serial(async () => {
      const state = await this.getTrackingState();
      if (!state) return EMPTY_FLUSH;
      const effective = this.effectiveIdle(idleState, mediaPlaying);
      if (effective !== 'active' && !state.paused) return this.pauseFor(effective);
      return this.commit(state, {
        reason: 'alarm',
        presentNow: mediaPlaying && !state.paused,
      });
    });
  }

  /** Browser window lost focus (another app took over, all Chrome minimized). */
  handleFocusLost(): Promise<FlushResult> {
    return this.serial(() => this.pause());
  }

  /** Chrome window regained focus; `rawDomain` is the focused window's active tab. */
  handleFocusGained(rawDomain: string | null): Promise<FlushResult> {
    return this.setActive(rawDomain);
  }

  /** Idle state changed. `idle`/`locked` pause accrual, `active` resumes. */
  handleIdleChanged(
    idleState: IdleState,
    rawDomain: string | null,
    mediaPlaying = false,
  ): Promise<FlushResult> {
    return this.serial(async () => {
      const effective = this.effectiveIdle(idleState, mediaPlaying);
      if (effective === 'active') {
        // Input resumed, or media keeps the user present: resume, or keep the
        // running segment going without counting a new visit.
        const state = await this.getTrackingState();
        const domain = this.filterDomain(rawDomain);
        if (idleState !== 'active' && state && !state.paused && state.activeDomain === domain) {
          return this.commit(state, { reason: 'event', presentNow: true });
        }
        return this.activate(rawDomain, mediaPlaying);
      }
      return this.pauseFor(effective);
    });
  }

  /**
   * Watching a video or sitting in a call produces no input, so the OS says
   * `idle` while the user is clearly there. An audible active tab therefore
   * counts as presence (when the user enabled it). A locked screen never does.
   */
  private effectiveIdle(idleState: IdleState, mediaPlaying: boolean): IdleState {
    return idleState === 'idle' && mediaPlaying ? 'active' : idleState;
  }

  /** Browser just started (fresh session). Recover state, credit leftovers. */
  handleBrowserStartup(): Promise<FlushResult> {
    return this.serial(async () => {
      const state = await this.getTrackingState();
      const now = this.opts.now();
      const parked = this.parkedState(now);
      if (!state) {
        this.state = parked;
        await this.store.saveTrackingState(parked);
        return { ...EMPTY_FLUSH, paused: true };
      }
      // Credit any evidence-backed remainder of the previous session, then
      // park until the first real event resolves a tab.
      const flushed = await this.commit(state, {
        reason: 'event',
        next: () => parked,
      });
      return { ...flushed, paused: true };
    });
  }

  /**
   * Heartbeat / explicit flush. Credits the open segment (if any), runs
   * post-flush gamification, and persists everything in one write.
   */
  flush(reason: 'alarm' | 'event' | 'final'): Promise<FlushResult> {
    return this.serial(async () => {
      const state = await this.getTrackingState();
      if (!state) return EMPTY_FLUSH;
      return this.commit(state, { reason });
    });
  }

  // -------------------------------------------------------------------------
  // Transition bodies — only ever called inside serial()
  // -------------------------------------------------------------------------

  private async activate(rawDomain: string | null, mediaPlaying = false): Promise<FlushResult> {
    const now = this.opts.now();
    const prev = await this.getTrackingState();
    const domain = this.filterDomain(rawDomain);
    const countsAsVisit = !prev || prev.activeDomain !== domain || prev.paused;
    const next: TrackingState = {
      activeDomain: domain,
      segmentStart: now,
      lastFlushAt: now,
      lastEventAt: now,
      paused: false,
    };
    const extra = countsAsVisit
      ? (data: TabahData) => this.recordVisit(data, domain, now)
      : undefined;

    if (!prev) {
      // Nothing to flush yet: record the visit and the new segment together.
      if (mediaPlaying) next.lastPresenceAt = now;
      await this.store.mutate((data) => extra?.(data), { trackingState: next });
      this.state = next;
      return EMPTY_FLUSH;
    }
    return this.commit(prev, {
      reason: 'event',
      extra,
      next: () => next,
      presentNow: mediaPlaying,
    });
  }

  private async pause(idleSince?: number): Promise<FlushResult> {
    const state = await this.getTrackingState();
    const now = this.opts.now();
    if (!state) return { ...EMPTY_FLUSH, paused: true };
    if (state.paused) {
      const touched: TrackingState = { ...state, lastEventAt: now };
      await this.store.saveTrackingState(touched);
      this.state = touched;
      return { ...EMPTY_FLUSH, paused: true };
    }
    return this.commit(state, {
      reason: 'event',
      creditCutoff: idleSince,
      retractAfter: idleSince,
      next: () => this.parkedState(now),
    });
  }

  /** `idle` arrives one detection interval after the last input; `locked`
   *  fires at the moment of locking, so only `idle` is back-dated. */
  private async pauseFor(idleState: Exclude<IdleState, 'active'>): Promise<FlushResult> {
    if (idleState !== 'idle') return this.pause();
    // Back-date to the last input, but never past the last proof of presence.
    const state = await this.getTrackingState();
    const idleSince = Math.max(
      this.opts.now() - this.opts.idleThresholdMs,
      state?.lastPresenceAt ?? -Infinity,
    );
    return this.pause(idleSince);
  }

  private parkedState(now: number): TrackingState {
    return {
      activeDomain: null,
      segmentStart: now,
      lastFlushAt: now,
      lastEventAt: now,
      paused: true,
    };
  }

  /**
   * Credit the open segment, optionally retract idle time, apply extra edits,
   * run gamification and persist data + tracking state in ONE write. The
   * in-memory state only advances once that write succeeded, so a failed
   * write is retried by the next transition instead of being lost or doubled.
   */
  private async commit(state: TrackingState, plan: CommitPlan): Promise<FlushResult> {
    const now = this.opts.now();

    // ---- credit (pure computation over the current segment) --------------
    let credit = 0;
    const domain = state.activeDomain;
    if (
      domain &&
      !state.paused &&
      this.settingsCache.trackingEnabled &&
      !isExcluded(domain, this.settingsCache.excludedSites)
    ) {
      // Never credit past the last evidence of activity, nor past an idle
      // cutoff, and never more than the segment cap (guards against sleep,
      // crash, suspended alarms).
      const creditEnd = Math.min(
        now,
        state.lastEventAt + this.opts.eventGraceMs,
        plan.creditCutoff ?? Infinity,
      );
      credit = Math.min(Math.max(creditEnd - state.segmentStart, 0), this.opts.segmentCapMs);
    }
    const parts = credit > 0 && domain ? splitAcrossDays(state.segmentStart, credit) : [];

    // ---- retraction (idle latency) -----------------------------------------
    const retractions: { domain: string; start: number; end: number }[] = [];
    if (plan.retractAfter !== undefined) {
      for (const entry of state.recentCredits ?? []) {
        const start = Math.max(entry.start, plan.retractAfter);
        if (entry.end > start) retractions.push({ domain: entry.domain, start, end: entry.end });
      }
    }

    // ---- next tracking state -------------------------------------------------
    // CRITICAL: the segment is consumed whether or not it credited anything —
    // this is what makes flush idempotent (no double-counting on the next
    // heartbeat, and paused periods can never leak in later).
    const advanced: TrackingState = {
      ...state,
      segmentStart: now,
      lastFlushAt: now,
      lastEventAt: now,
      paused: plan.reason === 'final' ? true : state.paused,
    };
    const next = plan.next ? plan.next(advanced) : advanced;
    if (next.paused)
      delete next.lastPresenceAt; // a pause consumes the evidence
    else if (plan.presentNow) next.lastPresenceAt = now;
    else if (state.lastPresenceAt !== undefined) next.lastPresenceAt ??= state.lastPresenceAt;
    next.recentCredits = this.nextRecentCredits(state, plan, domain, credit, now);
    if (next.recentCredits.length === 0) delete next.recentCredits;

    // ---- one transactional write --------------------------------------------
    const touchedDays: string[] = [];
    let creditedMs = 0;
    let retractedMs = 0;
    let unlocked: string[] = [];
    await this.store.mutate(
      (data) => {
        for (const part of parts) {
          this.creditDay(data, part, domain as string);
          touchedDays.push(part.day);
          creditedMs += part.ms;
        }
        for (const r of retractions)
          retractedMs += this.debit(data, r.domain, r.start, r.end - r.start);
        plan.extra?.(data);
        // Gamification runs after time is committed (same transaction).
        unlocked = this.runPostFlush(data, now);
      },
      { trackingState: next },
    );
    this.state = next;

    const result: FlushResult = { creditedMs, touchedDays, unlocked, paused: advanced.paused };
    if (retractedMs > 0) result.retractedMs = retractedMs;
    return result;
  }

  /** Keep only credits that a future idle event could still need to retract. */
  private nextRecentCredits(
    state: TrackingState,
    plan: CommitPlan,
    domain: string | null,
    credit: number,
    now: number,
  ): NonNullable<TrackingState['recentCredits']> {
    // An idle transition consumed the log; no threshold means nothing to keep.
    if (plan.retractAfter !== undefined || this.opts.idleThresholdMs <= 0) return [];
    const horizon = now - this.opts.idleThresholdMs;
    const log = (state.recentCredits ?? []).filter((e) => e.end > horizon);
    if (credit > 0 && domain)
      log.push({ domain, start: state.segmentStart, end: state.segmentStart + credit });
    return log.slice(-MAX_RECENT_CREDITS);
  }

  // -------------------------------------------------------------------------
  // Day accounting
  // -------------------------------------------------------------------------

  private ensureDay(data: TabahData, day: string): TabahData['days'][string] {
    let d = data.days[day];
    if (!d) {
      d = { date: day, totalMs: 0, visitCount: 0, byDomain: {} };
      data.days[day] = d;
    }
    return d;
  }

  /**
   * Book one day's part of a credited span. Visit timestamps stay inside
   * that day: a span crossing midnight leaves yesterday's record ending at
   * 23:59:59.999 and starts today's at 00:00, instead of stamping both with
   * the flush time (which put yesterday's last visit after midnight).
   */
  private creditDay(data: TabahData, part: DayPart, domain: string): void {
    const end = part.start + part.ms;
    const lastMoment = dayKey(end) === part.day ? end : end - 1;
    const d = this.ensureDay(data, part.day);
    d.totalMs += part.ms;
    let site = d.byDomain[domain];
    if (!site) {
      site = { domain, ms: 0, visits: 0, firstVisit: part.start, lastVisit: lastMoment };
      d.byDomain[domain] = site;
    }
    site.ms += part.ms;
    site.lastVisit = Math.max(site.lastVisit, lastMoment);
    addHours(site, part.start, part.ms);
  }

  /** Take back `ms` of time booked to `domain` from `start`. Returns ms removed. */
  private debit(data: TabahData, domain: string, start: number, ms: number): number {
    let removed = 0;
    for (const part of splitAcrossDays(start, ms)) {
      const d = data.days[part.day];
      const site = d?.byDomain[domain];
      if (!d || !site) continue;
      const take = Math.min(part.ms, site.ms, d.totalMs);
      site.ms -= take;
      d.totalMs -= take;
      removeHours(site, part.start, take);
      removed += take;
    }
    return removed;
  }

  private recordVisit(data: TabahData, domain: string | null, at: number): void {
    if (!domain || isExcluded(domain, this.settingsCache.excludedSites)) return;
    const d = this.ensureDay(data, dayKey(at));
    let site = d.byDomain[domain];
    if (!site) {
      site = { domain, ms: 0, visits: 0, firstVisit: at, lastVisit: at };
      d.byDomain[domain] = site;
    }
    site.visits += 1;
    d.visitCount += 1;
    site.lastVisit = at;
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
   * Register the gamification post-flush hook (dependency injection keeps the
   * gamification module UI/storage agnostic). The hook mutates the data in
   * the flush transaction and returns achievement ids unlocked now.
   */
  setPostFlushHook(hook: (data: TabahData, now: number) => string[]): void {
    this.postFlushHook = hook;
  }

  private runPostFlush(data: TabahData, now: number): string[] {
    return this.postFlushHook ? this.postFlushHook(data, now) : [];
  }
}

/** Book `[start, start + ms)` into the site's local-hour buckets. */
function addHours(site: DomainStats, start: number, ms: number): void {
  for (const part of splitAcrossHours(start, ms)) {
    site.hours ??= {};
    const key = String(part.hour);
    site.hours[key] = (site.hours[key] ?? 0) + part.ms;
  }
}

/**
 * Take `[start, start + ms)` back out of the hour buckets. Never below zero:
 * time booked before hourly accounting existed has no buckets to shrink.
 */
function removeHours(site: DomainStats, start: number, ms: number): void {
  if (!site.hours) return;
  for (const part of splitAcrossHours(start, ms)) {
    const key = String(part.hour);
    const left = (site.hours[key] ?? 0) - part.ms;
    if (left > 0) site.hours[key] = left;
    else delete site.hours[key];
  }
  if (Object.keys(site.hours).length === 0) delete site.hours;
}

/** Day-key helper: does `day` continue a streak from `lastActiveDay`? */
export function continuesStreak(lastActiveDay: string | null, day: string): boolean {
  if (!lastActiveDay) return true;
  if (lastActiveDay === day) return false;
  return prevDayKey(day) === lastActiveDay;
}
