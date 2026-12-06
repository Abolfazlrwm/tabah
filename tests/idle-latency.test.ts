/**
 * TABAH! — idle-latency accounting.
 *
 * chrome.idle reports `idle` only after the detection interval (60s) passed
 * without input, so the user stopped interacting one full interval before the
 * event. Before v1.8.0 every idle period over-credited up to 60s (heartbeats
 * had already booked part of it, and the idle flush booked the rest).
 */

import { describe, expect, it } from 'vitest';
import { TabahStore } from '../src/core/storage';
import { IDLE_DETECTION_MS, Tracker } from '../src/background/tracker';
import { dayKey, MS } from '../src/core/time';
import { FakeClock, FakeStorage, localTime } from './helpers';

const HEARTBEAT = 30 * MS.second;

function rig(start = localTime(2026, 6, 15, 10, 0), idleThresholdMs = IDLE_DETECTION_MS) {
  const clock = new FakeClock(start);
  const storage = new FakeStorage();
  const store = new TabahStore(storage, () => clock.now());
  const tracker = new Tracker(store, { now: clock.now, idleThresholdMs });
  return { clock, storage, store, tracker };
}

async function heartbeats(tracker: Tracker, clock: FakeClock, count: number) {
  for (let i = 0; i < count; i++) {
    clock.advance(HEARTBEAT);
    await tracker.flush('alarm');
  }
}

async function today(store: TabahStore, clock: FakeClock) {
  return (await store.load()).days[dayKey(clock.now())];
}

describe('idle transitions are back-dated by the detection interval', () => {
  it('takes back the inactive minute already booked by heartbeats', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('docs.example.com');
    await heartbeats(tracker, clock, 6); // 3 minutes of wall clock; the user stopped after 2
    const res = await tracker.handleIdleChanged('idle', null);
    expect(res.retractedMs).toBe(MS.minute);
    expect(res.paused).toBe(false); // flush result reflects the pre-pause segment
    const day = await today(store, clock);
    expect(day?.totalMs).toBe(2 * MS.minute);
    expect(day?.byDomain['docs.example.com']?.ms).toBe(2 * MS.minute);
  });

  it('credits nothing past the cutoff when the idle event lands between heartbeats', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('docs.example.com');
    await heartbeats(tracker, clock, 4); // 2:00 booked
    clock.advance(20 * MS.second); // idle fires at 2:20 → user left at 1:20
    await tracker.handleIdleChanged('idle', null);
    expect((await today(store, clock))?.totalMs).toBe(80 * MS.second);
  });

  it('retracts from the domain that actually received the time', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('a.example.com');
    await heartbeats(tracker, clock, 4); // a: 2:00
    await tracker.setActive('b.example.com'); // input at 2:00 (tab switch)
    await heartbeats(tracker, clock, 2); // b: 1:00, idle fires at 3:00
    await tracker.handleIdleChanged('idle', null);
    const day = await today(store, clock);
    expect(day?.byDomain['a.example.com']?.ms).toBe(2 * MS.minute);
    expect(day?.byDomain['b.example.com']?.ms).toBe(0);
    expect(day?.totalMs).toBe(2 * MS.minute);
  });

  it('a lock is NOT back-dated — locking is itself an action', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('docs.example.com');
    await heartbeats(tracker, clock, 4);
    const res = await tracker.handleIdleChanged('locked', null);
    expect(res.retractedMs).toBeUndefined();
    expect((await today(store, clock))?.totalMs).toBe(2 * MS.minute);
  });

  it('retraction never goes negative and splits across midnight', async () => {
    const { clock, store, tracker } = rig(localTime(2026, 6, 15, 23, 59, 0));
    await tracker.setActive('late.example.com');
    await heartbeats(tracker, clock, 4); // 23:59:00 → 00:01:00 booked 60s + 60s
    await tracker.handleIdleChanged('idle', null); // user left at 00:00:00
    const data = await store.load();
    expect(data.days['2026-06-15']?.totalMs).toBe(MS.minute);
    expect(data.days['2026-06-16']?.totalMs).toBe(0);
  });

  it('the retractable log survives a worker restart (persisted with the state)', async () => {
    const clock = new FakeClock(localTime(2026, 6, 15, 10, 0));
    const storage = new FakeStorage();
    const store = new TabahStore(storage, () => clock.now());
    const first = new Tracker(store, { now: clock.now, idleThresholdMs: IDLE_DETECTION_MS });
    await first.setActive('docs.example.com');
    await heartbeats(first, clock, 6);
    // Worker killed; a fresh instance receives the idle event.
    const second = new Tracker(store, { now: clock.now, idleThresholdMs: IDLE_DETECTION_MS });
    await second.handleIdleChanged('idle', null);
    expect((await today(store, clock))?.totalMs).toBe(2 * MS.minute);
  });

  it('keeps the log bounded to the detection window', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('docs.example.com');
    await heartbeats(tracker, clock, 40);
    const state = await store.loadTrackingState();
    expect(state?.recentCredits?.length ?? 0).toBeLessThanOrEqual(2);
    expect(state?.recentCredits?.every((e) => e.end > clock.now() - IDLE_DETECTION_MS)).toBe(true);
  });

  it('threshold 0 keeps the legacy behavior (no log, no retraction)', async () => {
    const { clock, store, tracker } = rig(undefined, 0);
    await tracker.setActive('docs.example.com');
    await heartbeats(tracker, clock, 6);
    const res = await tracker.handleIdleChanged('idle', null);
    expect(res.retractedMs).toBeUndefined();
    expect((await store.loadTrackingState())?.recentCredits).toBeUndefined();
    expect((await today(store, clock))?.totalMs).toBe(3 * MS.minute);
  });
});

describe('syncActive', () => {
  it('starts a segment when paused or on a new domain, otherwise only refreshes evidence', async () => {
    const { clock, store, tracker } = rig();
    await tracker.syncActive('a.example.com'); // first: visit + segment
    clock.advance(HEARTBEAT);
    await tracker.syncActive('a.example.com'); // same domain: flush, no new visit
    clock.advance(HEARTBEAT);
    await tracker.syncActive('b.example.com'); // switch
    const day = await today(store, clock);
    expect(day?.byDomain['a.example.com']?.visits).toBe(1);
    expect(day?.byDomain['a.example.com']?.ms).toBe(MS.minute);
    expect(day?.byDomain['b.example.com']?.visits).toBe(1);
  });

  it('compares the FILTERED domain, so an excluded tab does not churn segments', async () => {
    const { clock, store, tracker } = rig();
    tracker.setSettings({ excludedSites: ['bank.example.com'], trackingEnabled: true });
    await tracker.syncActive('bank.example.com');
    const firstStart = (await store.loadTrackingState())?.segmentStart;
    clock.advance(HEARTBEAT);
    await tracker.syncActive('bank.example.com');
    const state = await store.loadTrackingState();
    expect(state?.activeDomain).toBeNull();
    expect(state?.paused).toBe(false);
    expect(state?.segmentStart).toBeGreaterThan(firstStart ?? 0);
    expect((await today(store, clock))?.byDomain['bank.example.com']).toBeUndefined();
  });

  it('resumes from a paused state', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('a.example.com');
    await tracker.handleFocusLost();
    clock.advance(MS.minute);
    await tracker.syncActive('a.example.com');
    expect((await store.loadTrackingState())?.paused).toBe(false);
    expect((await today(store, clock))?.byDomain['a.example.com']?.visits).toBe(2);
  });
});

describe('persisted tracking state is sanitized', () => {
  it('drops malformed retractable-credit entries', async () => {
    const storage = new FakeStorage();
    await storage.set({
      'tabah:tracking': {
        activeDomain: 'a.example.com',
        segmentStart: 1_000,
        lastFlushAt: 1_000,
        lastEventAt: 1_000,
        paused: false,
        recentCredits: [
          { domain: 'a.example.com', start: 500, end: 900 },
          { domain: 42, start: 1, end: 2 },
          { domain: 'b.example.com', start: 900, end: 800 },
          'garbage',
        ],
      },
    });
    const store = new TabahStore(storage, () => 2_000);
    const state = await store.loadTrackingState();
    expect(state?.recentCredits).toEqual([{ domain: 'a.example.com', start: 500, end: 900 }]);
  });
});

describe('edge transitions', () => {
  it('a final flush credits the open segment and parks the tracker', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('a.example.com');
    clock.advance(HEARTBEAT);
    const res = await tracker.flush('final');
    expect(res.creditedMs).toBe(HEARTBEAT);
    expect(res.paused).toBe(true);
    clock.advance(10 * MS.minute);
    expect((await tracker.flush('alarm')).creditedMs).toBe(0);
    expect((await store.loadTrackingState())?.paused).toBe(true);
  });

  it('focus loss before any state exists is a no-op (default clock)', async () => {
    const store = new TabahStore(new FakeStorage());
    const tracker = new Tracker(store);
    const res = await tracker.handleFocusLost();
    expect(res).toMatchObject({ creditedMs: 0, paused: true });
    expect(await store.loadTrackingState()).toBeNull();
  });

  it('an idle retraction after the user reset their data removes nothing and never goes negative', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('a.example.com');
    await heartbeats(tracker, clock, 4);
    // Dashboard "Reset all usage data" runs in another context meanwhile.
    await store.mutate((data) => {
      data.days = {};
    });
    const res = await tracker.handleIdleChanged('idle', null);
    expect(res.retractedMs).toBeUndefined();
    const day = await today(store, clock);
    expect(day?.totalMs ?? 0).toBe(0);
  });
});

describe('idle is sticky until the system reports activity', () => {
  it('a tab event while idle does NOT resume accrual (autoplay / auto-refresh overnight)', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('video.example.com');
    await heartbeats(tracker, clock, 4); // 2 active minutes; user leaves at 1:00
    await tracker.handleIdleChanged('idle', null);
    // Autoplay navigates to the next video every few minutes, all night.
    for (let i = 0; i < 100; i++) {
      clock.advance(5 * MS.minute);
      await tracker.syncActive('video.example.com', 'idle');
      await tracker.heartbeat('idle');
    }
    expect((await today(store, clock))?.totalMs ?? 0).toBe(MS.minute);
    expect((await store.loadTrackingState())?.paused).toBe(true);
  });

  it('resumes as soon as the system is active again', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('a.example.com');
    await tracker.handleIdleChanged('idle', null);
    clock.advance(10 * MS.minute);
    await tracker.syncActive('a.example.com', 'active');
    await heartbeats(tracker, clock, 2);
    expect((await today(store, clock))?.byDomain['a.example.com']?.ms).toBe(MS.minute);
  });

  it('a heartbeat that finds the system idle pauses a still-running segment (missed event)', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('a.example.com');
    await heartbeats(tracker, clock, 4); // 2:00 booked
    clock.advance(HEARTBEAT);
    const res = await tracker.heartbeat('idle'); // user left at 1:30
    expect(res.paused).toBe(false); // reports the segment it just closed
    expect((await store.loadTrackingState())?.paused).toBe(true);
    expect((await today(store, clock))?.totalMs).toBe(90 * MS.second);
    clock.advance(10 * MS.minute);
    expect((await tracker.heartbeat('idle')).creditedMs).toBe(0);
  });

  it('a locked heartbeat pauses without back-dating', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('a.example.com');
    await heartbeats(tracker, clock, 2);
    clock.advance(HEARTBEAT);
    await tracker.heartbeat('locked');
    expect((await today(store, clock))?.totalMs).toBe(90 * MS.second);
  });

  it('heartbeat with no state yet is a no-op; active heartbeat equals flush("alarm")', async () => {
    const { clock, store, tracker } = rig();
    expect(await tracker.heartbeat('active')).toMatchObject({ creditedMs: 0, paused: true });
    await tracker.setActive('a.example.com');
    clock.advance(HEARTBEAT);
    expect((await tracker.heartbeat('active')).creditedMs).toBe(HEARTBEAT);
    expect((await today(store, clock))?.totalMs).toBe(HEARTBEAT);
  });
});
