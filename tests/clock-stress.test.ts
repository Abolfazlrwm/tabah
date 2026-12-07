/**
 * TABAH! — clock-stress suite: the tracker and the day-math under clock abuse.
 *
 * Two families of abuse, both of which real users hit:
 *   1. DST timezones — a local day can be 23h or 25h. Epoch-stepping day math
 *      silently skips or repeats days (the v1.5.0 bug family). These tests run
 *      PINNED to America/New_York so both transitions are real:
 *        spring forward 2026-03-08 (23h day), fall back 2026-11-01 (25h day).
 *   2. Clock jumps — user edits the system clock, or the machine sleeps.
 *      The tracker's contract under abuse: credit is bounded by the evidence
 *      window (lastEventAt + EVENT_GRACE_MS) and the segment cap, is never
 *      negative, is booked exactly once, and lands on the right local day.
 *
 * The first block SELF-VERIFIES the timezone: if tzdata ever disappears from
 * CI, the 23h/25h day-length pins fail loudly instead of the DST tests
 * silently degrading to UTC and passing vacuously.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  Tracker,
  SEGMENT_CAP_MS,
  EVENT_GRACE_MS,
  continuesStreak,
} from '../src/background/tracker';
import { TabahStore } from '../src/core/storage';
import { aggregateRange, trailingDayKeys } from '../src/core/aggregations';
import {
  dayKey,
  dayStart,
  nextDayKey,
  prevDayKey,
  splitAcrossDays,
  splitAcrossHours,
  MS,
} from '../src/core/time';
import { FakeClock, FakeStorage, localTime } from './helpers';

// vi.stubEnv is the typed, vitest-native way to flip the timezone at runtime
// (the tests tsconfig intentionally has no @types/node). On POSIX, Date math
// re-reads TZ on every call — verified by the self-check below.
beforeAll(() => {
  vi.stubEnv('TZ', 'America/New_York');
});

afterAll(() => {
  vi.unstubAllEnvs();
});

/** Fresh tracker + store + manually-advanceable clock (as in tracker.test.ts). */
function mk(startMs: number) {
  const clock = new FakeClock(startMs);
  const store = new TabahStore(new FakeStorage(), () => clock.now());
  const tracker = new Tracker(store, { now: clock.now });
  return { clock, store, tracker };
}

/** Day record with a distinct totalMs so double-counting changes the sum. */
function day(date: string, totalMs: number, visits = 3) {
  return { date, totalMs, visitCount: visits, byDomain: {} };
}

// ---------------------------------------------------------------------------
// Self-check: the timezone is genuinely DST-aware (fail loudly if not)
// ---------------------------------------------------------------------------

describe('timezone self-check', () => {
  it('spring-forward 2026-03-08 is a 23h day, fall-back 2026-11-01 is 25h (epoch)', () => {
    expect(dayStart('2026-03-09') - dayStart('2026-03-08')).toBe(23 * MS.hour);
    expect(dayStart('2026-11-02') - dayStart('2026-11-01')).toBe(25 * MS.hour);
  });
});

// ---------------------------------------------------------------------------
// Day math pinned INSIDE a real DST zone (v1.5.0 fix regression pins)
// ---------------------------------------------------------------------------

describe('day math across DST transitions (America/New_York)', () => {
  it('nextDayKey/prevDayKey step across both transitions exactly once', () => {
    expect(nextDayKey('2026-03-08')).toBe('2026-03-09'); // 23h day
    expect(nextDayKey('2026-11-01')).toBe('2026-11-02'); // 25h day — epoch+24h repeats it
    expect(prevDayKey('2026-03-09')).toBe('2026-03-08');
    expect(prevDayKey('2026-11-02')).toBe('2026-11-01');
  });

  it('trailingDayKeys across spring-forward: no skipped day, window ends today', () => {
    // epoch-24h stepping produced [Mar 6, Mar 7, Mar 9 … Mar 14] here — Mar 8
    // vanished and Mar 6 intruded. Calendar stepping must return exactly 8 days.
    expect(trailingDayKeys('2026-03-14', 8)).toEqual([
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
      '2026-03-10',
      '2026-03-11',
      '2026-03-12',
      '2026-03-13',
      '2026-03-14',
    ]);
  });

  it('trailingDayKeys across fall-back: no repeated day, window ends today', () => {
    expect(trailingDayKeys('2026-11-07', 7)).toEqual([
      '2026-11-01',
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      '2026-11-06',
      '2026-11-07',
    ]);
  });

  it('aggregateRange over the spring-forward week selects each day exactly once', () => {
    // Double-counting is invisible in raw sums unless per-day totals differ —
    // so every day gets a distinct totalMs and the exact sum is pinned.
    const days: Record<string, ReturnType<typeof day>> = {};
    const keys = trailingDayKeys('2026-03-14', 8);
    keys.forEach((k, i) => (days[k] = day(k, 60_000 + i * 1_000)));
    const agg = aggregateRange(days, '2026-03-07', '2026-03-14');
    const dates = agg.activeDays.map((d) => d.date);
    expect(new Set(dates).size).toBe(8);
    expect(new Set(dates)).toEqual(new Set(keys));
    expect(agg.totalMs).toBe(keys.reduce((s, k) => s + days[k].totalMs, 0));
    expect(agg.visits).toBe(24);
    expect(agg.dayCount).toBe(8);
  });

  it('splitAcrossDays books a 90s midnight crossing on both sides (fall-back)', () => {
    const t0 = localTime(2026, 10, 31, 23, 59, 0);
    expect(splitAcrossDays(t0, 90_000)).toEqual([
      { day: '2026-10-31', start: t0, ms: 60_000 },
      { day: '2026-11-01', start: t0 + 60_000, ms: 30_000 },
    ]);
  });

  it('splitAcrossDays books a 90s midnight crossing on both sides (spring-forward)', () => {
    const t0 = localTime(2026, 3, 8, 23, 59, 0);
    expect(splitAcrossDays(t0, 90_000)).toEqual([
      { day: '2026-03-08', start: t0, ms: 60_000 },
      { day: '2026-03-09', start: t0 + 60_000, ms: 30_000 },
    ]);
  });

  it('splitAcrossDays books a whole 25h fall-back day as 25h — day parts are not capped at 24h', () => {
    // Regression: the property suite once asserted part.ms <= 24h, which only
    // held in UTC (CI) and failed intermittently on DST-observing machines.
    const start = localTime(2026, 10, 31, 12, 0);
    const span = 3 * MS.day;
    const parts = splitAcrossDays(start, span);
    expect(parts.reduce((sum, part) => sum + part.ms, 0)).toBe(span);
    const fallBack = parts.find((part) => part.day === '2026-11-01');
    expect(fallBack?.ms).toBe(25 * MS.hour);
  });

  it('splitAcrossHours books the repeated fall-back hour as one two-hour bucket', () => {
    const start = localTime(2026, 11, 1, 0, 30);
    const parts = splitAcrossHours(start, 3 * MS.hour); // 00:30 → 02:30 local
    expect(parts.map((part) => [part.hour, part.ms])).toEqual([
      [0, 30 * MS.minute],
      [1, 2 * MS.hour],
      [2, 30 * MS.minute],
    ]);
  });

  it('splitAcrossHours skips the missing spring-forward hour', () => {
    const start = localTime(2026, 3, 8, 1, 30);
    const parts = splitAcrossHours(start, MS.hour); // 01:30 → 03:30 local
    expect(parts.map((part) => [part.hour, part.ms])).toEqual([
      [1, 30 * MS.minute],
      [3, 30 * MS.minute],
    ]);
  });

  it("the tracker keeps a site's hours equal to its time through the fall-back hour", async () => {
    const { clock, store, tracker } = mk(localTime(2026, 11, 1, 0, 30));
    await tracker.setActive('docs.example.com');
    for (let i = 0; i < 360; i++) {
      clock.advance(30 * MS.second);
      await tracker.flush('alarm');
    }
    const site = (await store.load()).days['2026-11-01']?.byDomain['docs.example.com'];
    expect(site?.ms).toBe(3 * MS.hour);
    expect(site?.hours).toEqual({ '0': 30 * MS.minute, '1': 2 * MS.hour, '2': 30 * MS.minute });
  });

  it('a nonexistent local time (skipped hour) still maps to its own day', () => {
    // 2026-03-08 02:30 does not exist in New York; JS resolves it forward.
    // It must never leak onto a different day key.
    expect(dayKey(localTime(2026, 3, 8, 2, 30))).toBe('2026-03-08');
  });
});

// ---------------------------------------------------------------------------
// Tracker under clock abuse
// ---------------------------------------------------------------------------

describe('tracker under clock abuse (America/New_York)', () => {
  it('books a segment crossing fall-back midnight onto both days, 60s/30s', async () => {
    const { clock, store, tracker } = mk(localTime(2026, 10, 31, 23, 59, 0));
    await tracker.setActive('example.com');
    clock.advance(90_000); // → Nov 1 00:00:30, evidence window covers exactly
    const res = await tracker.flush('alarm');
    expect(res.creditedMs).toBe(90_000);
    expect(res.touchedDays).toEqual(['2026-10-31', '2026-11-01']);
    const data = await store.load();
    expect(data.days['2026-10-31']?.byDomain['example.com']?.ms).toBe(60_000);
    expect(data.days['2026-11-01']?.byDomain['example.com']?.ms).toBe(30_000);
    expect(data.days['2026-10-31']!.totalMs + data.days['2026-11-01']!.totalMs).toBe(90_000);
  });

  it('books a segment crossing spring-forward midnight onto both days, 60s/30s', async () => {
    const { clock, store, tracker } = mk(localTime(2026, 3, 8, 23, 59, 0));
    await tracker.setActive('example.com');
    clock.advance(90_000); // → Mar 9 00:00:30 EDT (23h day — midnight is honest)
    const res = await tracker.flush('alarm');
    expect(res.touchedDays).toEqual(['2026-03-08', '2026-03-09']);
    const data = await store.load();
    expect(data.days['2026-03-08']?.byDomain['example.com']?.ms).toBe(60_000);
    expect(data.days['2026-03-09']?.byDomain['example.com']?.ms).toBe(30_000);
  });

  it('an 8h sleep leaks nothing beyond the evidence window, and re-flush is idempotent', async () => {
    const { clock, store, tracker } = mk(localTime(2026, 3, 9, 10, 0, 0));
    await tracker.setActive('github.com');
    clock.advance(8 * MS.hour); // laptop asleep — wall clock leaps ahead
    const first = await tracker.flush('alarm');
    expect(first.creditedMs).toBe(EVENT_GRACE_MS); // never more than last evidence + grace
    expect(first.touchedDays).toEqual(['2026-03-09']);
    const second = await tracker.flush('alarm'); // immediate re-flush: nothing left
    expect(second.creditedMs).toBe(0);
    const data = await store.load();
    expect(data.days['2026-03-09']?.totalMs).toBe(EVENT_GRACE_MS);
  });

  it('a backward clock jump credits nothing negative and damage stays bounded', async () => {
    const t0 = localTime(2026, 6, 15, 12, 0, 0);
    const { clock, store, tracker } = mk(t0);
    await tracker.setActive('x.com');
    clock.set(t0 - MS.hour); // user fixes a too-fast clock mid-segment
    const back = await tracker.flush('alarm');
    expect(back.creditedMs).toBe(0); // negative accrual is clamped, not booked
    expect(back.touchedDays).toEqual([]);
    clock.set(t0 + 60_000); // clock corrected forward again
    const after = await tracker.flush('alarm');
    expect(after.creditedMs).toBeGreaterThanOrEqual(0);
    expect(after.creditedMs).toBeLessThanOrEqual(SEGMENT_CAP_MS);
    const data = await store.load();
    for (const d of Object.values(data.days)) expect(d.totalMs).toBeGreaterThanOrEqual(0);
  });

  it('a one-year forward jump books only the 90s evidence window on the right day', async () => {
    const { clock, store, tracker } = mk(localTime(2026, 1, 1, 0, 1, 0));
    await tracker.setActive('news.ycombinator.com');
    clock.set(localTime(2027, 1, 1, 0, 1, 0)); // CMOS reset energy
    const res = await tracker.flush('alarm');
    expect(res.creditedMs).toBe(EVENT_GRACE_MS);
    expect(res.touchedDays).toEqual(['2026-01-01']); // evidence window, not the fantasy "now"
    const data = await store.load();
    expect(data.days['2026-01-01']?.totalMs).toBe(EVENT_GRACE_MS);
    expect(data.days['2027-01-01']).toBeUndefined();
  });

  it('the fall-back repeated hour books once — wall clock went back, stats did not', async () => {
    const { clock, store, tracker } = mk(localTime(2026, 11, 1, 1, 30, 0)); // first 1:30 (EDT)
    await tracker.setActive('youtube.com');
    clock.advance(120_000); // → second 1:32 (EST) — the fold replayed an hour
    const res = await tracker.flush('alarm');
    expect(res.creditedMs).toBe(EVENT_GRACE_MS);
    expect(res.touchedDays).toEqual(['2026-11-01']); // exactly one entry, exactly one day
    const data = await store.load();
    expect(data.days['2026-11-01']?.totalMs).toBe(EVENT_GRACE_MS);
  });
});

describe('streak continuity across DST days', () => {
  it('continuesStreak stays truthful across 23h and 25h days', () => {
    expect(continuesStreak('2026-03-08', '2026-03-09')).toBe(true); // 23h day
    expect(continuesStreak('2026-11-01', '2026-11-02')).toBe(true); // 25h day
    expect(continuesStreak('2026-10-31', '2026-11-01')).toBe(true);
    expect(continuesStreak('2026-11-02', '2026-11-02')).toBe(false); // same day
    expect(continuesStreak('2026-11-01', '2026-11-03')).toBe(false); // gap
    expect(continuesStreak(null, '2026-11-01')).toBe(true); // first ever
  });
});

describe('UI snapshot across DST (America/New_York)', () => {
  it('"yesterday" right after the 23h spring-forward day is that day, not two days back', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(localTime(2026, 3, 9, 0, 30)); // 00:30, the day after the 23h day
      const { useAppStore } = await import('../src/store/useAppStore');
      useAppStore.setState(useAppStore.getInitialState());
      await useAppStore.getState().init();
      const snap = useAppStore.getState();
      expect(snap.today?.date).toBe('2026-03-09');
      expect(snap.yesterday?.date).toBe('2026-03-08'); // now − 24h would give 03-07
      // The demo fixture is calendar-stepped too: 14 consecutive day slots.
      expect(snap.history14.map((d) => d.date)).toEqual(trailingDayKeys('2026-03-09', 14));
      expect(snap.history14.every((d) => d.totalMs > 0)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  }, 20_000); // imports the whole UI store; generous for slow machines
});
