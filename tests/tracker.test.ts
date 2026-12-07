/**
 * TABAH! — tracking engine test suite.
 * Covers: active-tab accrual, tab switching, window focus, idle, service
 * worker suspension recovery, sleep-gap guards, segment caps, midnight
 * rollover, exclusions, disabled tracking, visit counting.
 *
 * Tests simulate the PRODUCTION heartbeat: in the real extension a
 * chrome.alarms tick fires every ~30s and each tick calls flush('alarm').
 * Long stretches are therefore always tested through `heartbeat()`.
 */

import { describe, expect, it } from 'vitest';
import { TabahStore, defaultData } from '../src/core/storage';
import { Tracker, SEGMENT_CAP_MS, EVENT_GRACE_MS, continuesStreak } from '../src/background/tracker';
import { dayKey, MS } from '../src/core/time';
import { FakeClock, FakeStorage, localTime } from './helpers';

/** Fresh rig: fake storage + fake clock + tracker with default caps. */
function rig(start = localTime(2026, 6, 15, 10, 0), caps?: { cap?: number; grace?: number }) {
  const clock = new FakeClock(start);
  const store = new TabahStore(new FakeStorage(), () => clock.now());
  const tracker = new Tracker(store, {
    now: clock.now,
    segmentCapMs: caps?.cap ?? SEGMENT_CAP_MS,
    eventGraceMs: caps?.grace ?? EVENT_GRACE_MS,
  });
  return { clock, store, tracker };
}

const HEARTBEAT = 30 * MS.second;

describe('active tab time accrual', () => {
  it('credits active time to the active domain', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    for (let i = 0; i < 20; i++) {
      clock.advance(HEARTBEAT);
      await tracker.flush('alarm');
    }
    const data = await store.load();
    const today = data.days[dayKey(clock.now())];
    expect(today?.byDomain['youtube.com']?.ms).toBe(10 * MS.minute);
    expect(today?.totalMs).toBe(10 * MS.minute);
  });

  it('splits time correctly across a tab switch (no double counting)', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    for (let i = 0; i < 20; i++) {
      clock.advance(HEARTBEAT);
      await tracker.flush('alarm');
    }
    await tracker.setActive('github.com'); // event flush closes youtube's window
    for (let i = 0; i < 10; i++) {
      clock.advance(HEARTBEAT);
      await tracker.flush('alarm');
    }
    const data = await store.load();
    const today = data.days[dayKey(clock.now())];
    expect(today?.byDomain['youtube.com']?.ms).toBe(10 * MS.minute);
    expect(today?.byDomain['github.com']?.ms).toBe(5 * MS.minute);
    expect(today?.totalMs).toBe(15 * MS.minute); // exactly, not a ms more
  });

  it('multiple flushes never double-count the same window', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    let total = 0;
    for (let i = 0; i < 5; i++) {
      clock.advance(MS.minute);
      total += (await tracker.flush('alarm')).creditedMs;
    }
    const data = await store.load();
    const today = data.days[dayKey(clock.now())];
    expect(total).toBe(5 * MS.minute);
    expect(today?.totalMs).toBe(5 * MS.minute);
  });

  it('does nothing with no active domain (new tab page)', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive(null);
    clock.advance(10 * MS.minute);
    const res = await tracker.flush('alarm');
    expect(res.creditedMs).toBe(0);
    const data = await store.load();
    expect(Object.keys(data.days).length).toBe(0);
  });
});

describe('visit counting', () => {
  it('counts a visit on each domain change, not on same-domain re-sync', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com'); // visit 1
    clock.advance(MS.minute);
    await tracker.flush('alarm');
    await tracker.setActive('youtube.com'); // same domain: NOT a new visit
    clock.advance(MS.minute);
    await tracker.setActive('github.com'); // github visit 1
    clock.advance(MS.minute);
    await tracker.setActive('youtube.com'); // youtube visit 2

    const data = await store.load();
    const today = data.days[dayKey(clock.now())];
    expect(today?.byDomain['youtube.com']?.visits).toBe(2);
    expect(today?.byDomain['github.com']?.visits).toBe(1);
    expect(today?.visitCount).toBe(3);
    expect(today?.byDomain['youtube.com']?.firstVisit).toBeGreaterThan(0);
    expect(today?.byDomain['youtube.com']?.lastVisit).toBeGreaterThanOrEqual(
      today?.byDomain['youtube.com']?.firstVisit ?? 0,
    );
  });
});

describe('window focus changes', () => {
  it('pauses accrual when Chrome loses focus and resumes on regain', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    for (let i = 0; i < 10; i++) {
      clock.advance(HEARTBEAT);
      await tracker.flush('alarm');
    } // 5 honest minutes
    await tracker.handleFocusLost(); // flush + pause
    clock.advance(20 * MS.minute); // user in another app: must NOT count
    const res = await tracker.flush('alarm');
    expect(res.creditedMs).toBe(0);
    expect(res.paused).toBe(true);

    clock.advance(MS.minute);
    await tracker.handleFocusGained('youtube.com');
    for (let i = 0; i < 6; i++) {
      clock.advance(HEARTBEAT);
      await tracker.flush('alarm');
    } // 3 honest minutes back
    const data = await store.load();
    const today = data.days[dayKey(clock.now())];
    expect(today?.totalMs).toBe(8 * MS.minute); // 5 + 3, the 20 gap excluded
  });

  it('stays paused when focus lost fires twice', async () => {
    const { clock, tracker } = rig();
    await tracker.setActive('youtube.com');
    clock.advance(MS.minute);
    await tracker.handleFocusLost();
    const res = await tracker.handleFocusLost();
    expect(res.creditedMs).toBe(0);
    expect(res.paused).toBe(true);
  });
});

describe('idle detection', () => {
  it('idle pauses, active resumes', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    for (let i = 0; i < 4; i++) {
      clock.advance(HEARTBEAT);
      await tracker.flush('alarm');
    } // 2 honest minutes
    await tracker.handleIdleChanged('idle', null);
    clock.advance(30 * MS.minute);
    expect((await tracker.flush('alarm')).creditedMs).toBe(0);

    await tracker.handleIdleChanged('active', 'youtube.com');
    for (let i = 0; i < 2; i++) {
      clock.advance(HEARTBEAT);
      await tracker.flush('alarm');
    } // 1 honest minute back
    const data = await store.load();
    const today = data.days[dayKey(clock.now())];
    expect(today?.totalMs).toBe(3 * MS.minute);
  });

  it('locked state pauses accrual too', async () => {
    const { clock, tracker } = rig();
    await tracker.setActive('youtube.com');
    clock.advance(MS.minute);
    await tracker.handleIdleChanged('locked', null);
    clock.advance(10 * MS.minute);
    expect((await tracker.flush('alarm')).creditedMs).toBe(0);
  });
});

describe('service worker suspension & recovery', () => {
  it('a NEW Tracker instance recovers the open segment from storage', async () => {
    const clock = new FakeClock(localTime(2026, 6, 15, 10, 0));
    const storage = new FakeStorage();
    const store = new TabahStore(storage, () => clock.now());

    const first = new Tracker(store, { now: clock.now });
    await first.setActive('youtube.com');
    clock.advance(HEARTBEAT);
    // ← service worker dies here; a fresh one boots (the heartbeat pattern):
    const second = new Tracker(store, { now: clock.now });
    expect((await second.flush('alarm')).creditedMs).toBe(HEARTBEAT);
    clock.advance(HEARTBEAT);
    // …and dies again, and again recovers:
    const third = new Tracker(store, { now: clock.now });
    expect((await third.flush('alarm')).creditedMs).toBe(HEARTBEAT);

    const data = await store.load();
    const today = data.days[dayKey(clock.now())];
    expect(today?.byDomain['youtube.com']?.ms).toBe(2 * HEARTBEAT);
  });

  it('a long dead gap is credited only up to the evidence window', async () => {
    const clock = new FakeClock(localTime(2026, 6, 15, 10, 0));
    const store = new TabahStore(new FakeStorage(), () => clock.now());
    const first = new Tracker(store, { now: clock.now });
    await first.setActive('youtube.com');
    clock.advance(4 * MS.minute); // worker dead the whole time, no alarms
    const second = new Tracker(store, { now: clock.now });
    // 4 min passed but evidence only backs EVENT_GRACE_MS — the rest is honestly unknown.
    expect((await second.flush('alarm')).creditedMs).toBe(EVENT_GRACE_MS);
  });

  it('handles the no-state case gracefully (fresh install)', async () => {
    const { clock, tracker } = rig();
    const res = await tracker.flush('alarm');
    expect(res.creditedMs).toBe(0);
    expect(res.paused).toBe(true);
    clock.advance(MS.hour);
    await tracker.handleBrowserStartup();
    expect((await tracker.flush('alarm')).creditedMs).toBe(0);
  });

  it('browser startup credits only evidence-backed leftovers, then parks', async () => {
    const clock = new FakeClock(localTime(2026, 6, 15, 10, 0));
    const store = new TabahStore(new FakeStorage(), () => clock.now());
    const first = new Tracker(store, { now: clock.now });
    await first.setActive('github.com');
    clock.advance(45 * MS.second);

    const second = new Tracker(store, { now: clock.now });
    const res = await second.handleBrowserStartup();
    expect(res.creditedMs).toBe(45 * MS.second); // evidence-backed
    expect(res.paused).toBe(true); // parked until a real event

    clock.advance(2 * MS.minute);
    expect((await second.flush('alarm')).creditedMs).toBe(0); // parked: nothing counted
  });
});

describe('sleep / crash guards', () => {
  it('a stale segment (old evidence) credits at most the grace window', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    // System sleeps for 2 hours — no events, no alarms fire:
    clock.advance(2 * MS.hour);
    const res = await tracker.flush('alarm');
    // Evidence ends at lastEventAt + grace; the sleep itself must not count.
    expect(res.creditedMs).toBe(EVENT_GRACE_MS);
    const data = await store.load();
    const today = data.days[dayKey(clock.now())];
    expect(today?.totalMs).toBe(EVENT_GRACE_MS);
    void store;
  });

  it('caps a fresh-evidence segment at SEGMENT_CAP_MS', async () => {
    const clock = new FakeClock(localTime(2026, 6, 15, 10, 0));
    const store = new TabahStore(new FakeStorage(), () => clock.now());
    const writer = new Tracker(store, { now: clock.now });
    await writer.setActive('youtube.com');
    // Simulate a long-running segment with fresh evidence (alarms kept firing
    // but every flush was missed — e.g. storage failures). The state was
    // persisted directly, so a freshly booted worker reads it cold:
    await store.saveTrackingState({
      activeDomain: 'youtube.com',
      segmentStart: clock.now() - 10 * MS.minute,
      lastFlushAt: clock.now() - 10 * MS.minute,
      lastEventAt: clock.now() - MS.second,
      paused: false,
    });
    const tracker = new Tracker(store, { now: clock.now });
    const res = await tracker.flush('alarm');
    expect(res.creditedMs).toBe(SEGMENT_CAP_MS);
    expect(SEGMENT_CAP_MS).toBe(120_000);
  });

  it('always advances segmentStart even when crediting nothing', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive(null);
    clock.advance(MS.minute);
    await tracker.flush('alarm');
    clock.advance(MS.minute);
    await tracker.setActive('github.com');
    clock.advance(MS.minute);
    const res = await tracker.flush('alarm');
    // Only the github minute counts; the two inactive minutes never leak later.
    expect(res.creditedMs).toBe(MS.minute);
    clock.advance(MS.minute);
    expect((await tracker.flush('alarm')).creditedMs).toBe(MS.minute);
    const data = await store.load();
    const today = data.days[dayKey(clock.now())];
    expect(today?.totalMs).toBe(2 * MS.minute);
  });
});

describe('midnight rollover', () => {
  it('books segment time to the correct day on both sides of midnight', async () => {
    // 23:50 → 00:10 across midnight, with raised caps for the test window.
    const { clock, store, tracker } = rig(localTime(2026, 6, 15, 23, 50), { cap: MS.hour, grace: MS.hour });
    await tracker.setActive('youtube.com');
    clock.advance(20 * MS.minute); // 10 min before midnight + 10 min after
    const res = await tracker.flush('alarm');
    expect(res.creditedMs).toBe(20 * MS.minute);
    expect(res.touchedDays.sort()).toEqual(['2026-06-15', '2026-06-16'].sort());

    const data = await store.load();
    expect(data.days['2026-06-15']?.byDomain['youtube.com']?.ms).toBe(10 * MS.minute);
    expect(data.days['2026-06-16']?.byDomain['youtube.com']?.ms).toBe(10 * MS.minute);
  });

  it('keeps each day\'s visit timestamps inside that day', async () => {
    // Regression: both days were stamped with the flush time, so yesterday's
    // "last visit" landed after midnight and today's "first visit" was the
    // flush, not midnight — which also unlocked the 6 AM achievement at 00:10.
    const start = localTime(2026, 6, 15, 23, 50);
    const { clock, store, tracker } = rig(start, { cap: MS.hour, grace: MS.hour });
    await tracker.setActive('youtube.com');
    clock.advance(20 * MS.minute);
    await tracker.flush('alarm');

    const data = await store.load();
    const midnight = localTime(2026, 6, 16, 0, 0);
    const before = data.days['2026-06-15']?.byDomain['youtube.com'];
    const after = data.days['2026-06-16']?.byDomain['youtube.com'];
    expect(before?.firstVisit).toBe(start);
    expect(before?.lastVisit).toBe(midnight - 1);
    expect(dayKey(before?.lastVisit ?? 0)).toBe('2026-06-15');
    expect(after?.firstVisit).toBe(midnight);
    expect(after?.lastVisit).toBe(clock.now());
  });

  it('a capped segment stamps the end of the credited time, not the flush', async () => {
    const start = localTime(2026, 6, 15, 10, 0);
    const { clock, store, tracker } = rig(start, { cap: MS.minute, grace: MS.hour });
    await tracker.setActive('github.com');
    clock.advance(2 * MS.minute); // only the first minute is creditable
    await tracker.flush('alarm');
    const site = (await store.load()).days['2026-06-15']?.byDomain['github.com'];
    expect(site?.ms).toBe(MS.minute);
    expect(site?.lastVisit).toBe(start + MS.minute);
  });
});

describe('exclusions & master switch', () => {
  it('excluded domains are never tracked', async () => {
    const { store, tracker } = rig();
    tracker.setSettings({ excludedSites: ['youtube.com'], trackingEnabled: true });
    await tracker.setActive('youtube.com');
    expect((await tracker.flush('alarm')).creditedMs).toBe(0);
    const data = await store.load();
    expect(Object.keys(data.days).length).toBe(0);
  });

  it('subdomains of an excluded host are excluded too', async () => {
    const { clock, tracker } = rig();
    tracker.setSettings({ excludedSites: ['google.com'], trackingEnabled: true });
    await tracker.setActive('mail.google.com');
    clock.advance(MS.minute);
    expect((await tracker.flush('alarm')).creditedMs).toBe(0);
  });

  it('tracking disabled → no accrual and no visits', async () => {
    const { clock, store, tracker } = rig();
    tracker.setSettings({ excludedSites: [], trackingEnabled: false });
    await tracker.setActive('youtube.com');
    clock.advance(MS.minute);
    const res = await tracker.flush('alarm');
    expect(res.creditedMs).toBe(0);
    const data = await store.load();
    expect(Object.keys(data.days).length).toBe(0);
  });

  it('exclusion added mid-segment stops future credit', async () => {
    const { clock, tracker } = rig();
    await tracker.setActive('youtube.com');
    clock.advance(MS.minute);
    tracker.setSettings({ excludedSites: ['youtube.com'], trackingEnabled: true });
    clock.advance(MS.minute);
    const res = await tracker.flush('alarm');
    expect(res.creditedMs).toBe(0); // whole pending segment dropped once excluded
  });
});

describe('post-flush gamification hook', () => {
  it('runs after time is committed and surfaces unlocked ids', async () => {
    const { clock, store, tracker } = rig();
    const seen: string[] = [];
    tracker.setPostFlushHook((data, now) => {
      seen.push(`${dayKey(now)}:${data.days[dayKey(now)]?.totalMs ?? 0}`);
      return ['first-steps'];
    });
    await tracker.setActive('github.com');
    clock.advance(MS.minute);
    const res = await tracker.flush('alarm');
    expect(res.unlocked).toEqual(['first-steps']);
    expect(seen[0]).toBe(`${dayKey(clock.now())}:${MS.minute}`);
    void store;
  });
});

describe('streak helper', () => {
  it('detects consecutive days only', () => {
    expect(continuesStreak(null, '2026-06-15')).toBe(true);
    expect(continuesStreak('2026-06-14', '2026-06-15')).toBe(true);
    expect(continuesStreak('2026-06-15', '2026-06-15')).toBe(false);
    expect(continuesStreak('2026-06-10', '2026-06-15')).toBe(false);
  });
});

describe('default data sanity (used by the shell)', () => {
  it('defaultData is compatible with the tracker credit path', async () => {
    const clock = new FakeClock(localTime(2026, 6, 15, 10, 0));
    const store = new TabahStore(new FakeStorage(), () => clock.now());
    await store.save(defaultData(clock.now()));
    const tracker = new Tracker(store, { now: clock.now });
    await tracker.setActive('example.org');
    clock.advance(MS.minute);
    expect((await tracker.flush('alarm')).creditedMs).toBe(MS.minute);
  });
});
