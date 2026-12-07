/**
 * TABAH! — concurrency regression suite.
 *
 * The MV3 service worker receives events concurrently: the 30s heartbeat
 * alarm, tab/window/idle events and popup messages all run their async
 * handlers interleaved, and the dashboard writes settings from another
 * context at the same time. These tests pin the two guarantees that make
 * that safe:
 *   1. `TabahStore.mutate` is a real read-modify-write transaction — two
 *      overlapping mutations never lose each other's writes.
 *   2. Tracker transitions are serialized — overlapping flushes can never
 *      book the same wall-clock window twice.
 */

import { describe, expect, it } from 'vitest';
import { TabahStore, inProcessLock, type LockFn } from '../src/core/storage';
import { Tracker, SEGMENT_CAP_MS, EVENT_GRACE_MS } from '../src/background/tracker';
import { dayKey, MS } from '../src/core/time';
import { FakeClock, FakeStorage, localTime } from './helpers';

/** Storage whose reads/writes resolve after a macrotask, like real IPC. */
class SlowStorage extends FakeStorage {
  sets = 0;
  override async get(keys?: string | string[] | Record<string, unknown> | null) {
    await new Promise((resolve) => setTimeout(resolve, 1));
    return super.get(keys);
  }
  override async set(items: Record<string, unknown>) {
    this.sets += 1;
    await new Promise((resolve) => setTimeout(resolve, 1));
    return super.set(items);
  }
}

function rig(start = localTime(2026, 6, 15, 10, 0)) {
  const clock = new FakeClock(start);
  const storage = new SlowStorage();
  const store = new TabahStore(storage, () => clock.now());
  const tracker = new Tracker(store, {
    now: clock.now,
    segmentCapMs: SEGMENT_CAP_MS,
    eventGraceMs: EVENT_GRACE_MS,
  });
  return { clock, storage, store, tracker };
}

describe('TabahStore.mutate is transactional', () => {
  it('overlapping mutations never lose each other’s writes', async () => {
    const { store } = rig();
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        store.mutate((data) => {
          data.settings.excludedSites.push(`site${i}.com`);
        }),
      ),
    );
    const data = await store.load();
    expect(data.settings.excludedSites).toHaveLength(10);
  });

  it('separate store instances over the same storage are serialized too (UI creates one per call)', async () => {
    const clock = new FakeClock(localTime(2026, 6, 15, 10, 0));
    const storage = new SlowStorage();
    const a = new TabahStore(storage, clock.now);
    const b = new TabahStore(storage, clock.now);
    await Promise.all([
      a.mutate((data) => {
        data.profile.xp += 5;
      }),
      b.mutate((data) => {
        data.profile.xp += 7;
      }),
    ]);
    expect((await a.load()).profile.xp).toBe(12);
  });

  it('a throwing mutation writes nothing and does not wedge the queue', async () => {
    const { store, storage } = rig();
    await store.mutate((data) => {
      data.profile.xp = 1;
    });
    const before = storage.sets;
    await expect(
      store.mutate(() => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(storage.sets).toBe(before);
    await store.mutate((data) => {
      data.profile.xp += 1;
    });
    expect((await store.load()).profile.xp).toBe(2);
  });

  it('uses an injected lock (Web Locks in the browser) for every write path', async () => {
    const names: string[] = [];
    const recordingLock: LockFn = (name, task) => {
      names.push(name);
      return inProcessLock(name, task);
    };
    const clock = new FakeClock(localTime(2026, 6, 15, 10, 0));
    const store = new TabahStore(new FakeStorage(), clock.now, recordingLock);
    await store.mutate(() => undefined);
    await store.save(await store.load());
    await store.resetUsage();
    expect(names).toEqual(['tabah:data', 'tabah:data', 'tabah:data']);
  });
});

describe('Tracker transitions are serialized', () => {
  it('overlapping flushes book a window exactly once (alarm + tab event race)', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    clock.advance(30 * MS.second);
    const results = await Promise.all([
      tracker.flush('alarm'),
      tracker.flush('event'),
      tracker.flush('alarm'),
    ]);
    const credited = results.reduce((sum, r) => sum + r.creditedMs, 0);
    expect(credited).toBe(30 * MS.second);
    const today = (await store.load()).days[dayKey(clock.now())];
    expect(today?.totalMs).toBe(30 * MS.second);
    expect(today?.byDomain['youtube.com']?.ms).toBe(30 * MS.second);
  });

  it('a tab switch racing a heartbeat attributes time to the right domain once', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    clock.advance(30 * MS.second);
    await Promise.all([tracker.flush('alarm'), tracker.setActive('github.com')]);
    clock.advance(30 * MS.second);
    await tracker.flush('alarm');
    const today = (await store.load()).days[dayKey(clock.now())];
    expect(today?.byDomain['youtube.com']?.ms).toBe(30 * MS.second);
    expect(today?.byDomain['github.com']?.ms).toBe(30 * MS.second);
    expect(today?.totalMs).toBe(MS.minute);
  });

  it('focus loss racing a heartbeat never credits the paused period', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    clock.advance(30 * MS.second);
    await Promise.all([tracker.handleFocusLost(), tracker.flush('alarm')]);
    clock.advance(10 * MS.minute);
    await tracker.flush('alarm');
    const today = (await store.load()).days[dayKey(clock.now())];
    expect(today?.totalMs).toBe(30 * MS.second);
  });

  it('a heartbeat commits time, gamification and the tracking state in ONE storage write', async () => {
    const { clock, storage, tracker } = rig();
    await tracker.setActive('youtube.com');
    clock.advance(30 * MS.second);
    const before = storage.sets;
    await tracker.flush('alarm');
    expect(storage.sets - before).toBe(1);
  });
});

describe('a failed write never wedges or corrupts the tracker', () => {
  class FlakyStorage extends FakeStorage {
    failNext = false;
    override async set(items: Record<string, unknown>) {
      if (this.failNext) {
        this.failNext = false;
        throw new Error('QUOTA_BYTES quota exceeded');
      }
      return super.set(items);
    }
  }

  it('the failed window is credited by the next transition — once', async () => {
    const clock = new FakeClock(localTime(2026, 6, 15, 10, 0));
    const storage = new FlakyStorage();
    const store = new TabahStore(storage, () => clock.now());
    const tracker = new Tracker(store, { now: clock.now });
    await tracker.setActive('a.example.com');
    clock.advance(30 * MS.second);
    storage.failNext = true;
    await expect(tracker.flush('alarm')).rejects.toThrow('quota');
    // The queue keeps working and the in-memory segment did not advance, so
    // the next heartbeat books both windows (60s) exactly once.
    clock.advance(30 * MS.second);
    expect((await tracker.flush('alarm')).creditedMs).toBe(MS.minute);
    clock.advance(30 * MS.second);
    expect((await tracker.flush('alarm')).creditedMs).toBe(30 * MS.second);
    const today = (await store.load()).days[dayKey(clock.now())];
    expect(today?.totalMs).toBe(90 * MS.second);
  });
});
