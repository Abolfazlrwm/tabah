/**
 * TABAH! — hour-by-hour accounting.
 *
 * Every site keeps its time per local hour. The invariant the heatmap rests
 * on: a site's hour buckets never add up to more than its own time — the
 * tracker keeps them equal, retraction shrinks both, and the sanitizer drops
 * buckets that could not describe the time they sit next to.
 */

import { describe, expect, it } from 'vitest';
import { TabahStore, defaultData, sanitizeDay } from '../src/core/storage';
import { IDLE_DETECTION_MS, Tracker } from '../src/background/tracker';
import { hourlyRhythm, trailingDayKeys } from '../src/core/aggregations';
import { purgeSiteHistory } from '../src/core/privacy';
import { applyImport, buildExportBundle, sanitizeExportBundle } from '../src/core/transfer';
import { MS, dayKey, dayStart, splitAcrossHours } from '../src/core/time';
import { buildDemoData } from '../src/store/demoData';
import type { DayStats, DomainStats, TabahData } from '../src/core/types';
import { FakeClock, FakeStorage, localTime } from './helpers';

const HEARTBEAT = 30 * MS.second;

function rig(start: number) {
  const clock = new FakeClock(start);
  const store = new TabahStore(new FakeStorage(), () => clock.now());
  const tracker = new Tracker(store, { now: clock.now, idleThresholdMs: IDLE_DETECTION_MS });
  return { clock, store, tracker };
}

async function heartbeats(tracker: Tracker, clock: FakeClock, count: number) {
  for (let i = 0; i < count; i++) {
    clock.advance(HEARTBEAT);
    await tracker.flush('alarm');
  }
}

function sumHours(site: DomainStats | undefined): number {
  return Object.values(site?.hours ?? {}).reduce((sum, ms) => sum + ms, 0);
}

function site(domain: string, ms: number, hours?: Record<string, number>): DomainStats {
  return { domain, ms, visits: 1, firstVisit: 1, lastVisit: 2, ...(hours ? { hours } : {}) };
}

function dayOf(date: string, sites: DomainStats[]): DayStats {
  return {
    date,
    totalMs: sites.reduce((sum, s) => sum + s.ms, 0),
    visitCount: sites.length,
    byDomain: Object.fromEntries(sites.map((s) => [s.domain, s])),
  };
}

describe('splitAcrossHours', () => {
  it('keeps a span inside one hour whole', () => {
    const start = localTime(2026, 6, 15, 10, 15);
    expect(splitAcrossHours(start, 20 * MS.minute)).toEqual([
      { hour: 10, start, ms: 20 * MS.minute },
    ]);
  });

  it('splits at the hour, contiguously, without losing a millisecond', () => {
    const start = localTime(2026, 6, 15, 10, 50);
    const parts = splitAcrossHours(start, 2 * MS.hour);
    expect(parts.map((p) => [p.hour, p.ms])).toEqual([
      [10, 10 * MS.minute],
      [11, MS.hour],
      [12, 50 * MS.minute],
    ]);
    parts.slice(1).forEach((part, i) => {
      expect(part.start).toBe(parts[i]!.start + parts[i]!.ms);
    });
  });

  it('wraps from hour 23 to hour 0 at midnight', () => {
    const start = localTime(2026, 6, 15, 23, 59);
    expect(splitAcrossHours(start, 2 * MS.minute).map((p) => [p.hour, p.ms])).toEqual([
      [23, MS.minute],
      [0, MS.minute],
    ]);
  });

  it('returns nothing for empty spans', () => {
    expect(splitAcrossHours(Date.now(), 0)).toEqual([]);
    expect(splitAcrossHours(Date.now(), -1)).toEqual([]);
  });
});

describe('the tracker books time per local hour', () => {
  it("a site's hours add up to its time, split at the hour", async () => {
    const { clock, store, tracker } = rig(localTime(2026, 6, 15, 10, 55));
    await tracker.setActive('docs.example.com');
    await heartbeats(tracker, clock, 20); // 10:55 → 11:05
    const day = (await store.load()).days['2026-06-15'];
    const docs = day?.byDomain['docs.example.com'];
    expect(docs?.hours).toEqual({ '10': 5 * MS.minute, '11': 5 * MS.minute });
    expect(sumHours(docs)).toBe(docs?.ms);
  });

  it('a midnight crossing lands in hour 23 of one day and hour 0 of the next', async () => {
    const { clock, store, tracker } = rig(localTime(2026, 6, 15, 23, 58));
    await tracker.setActive('docs.example.com');
    await heartbeats(tracker, clock, 8); // 23:58 → 00:02
    const data = await store.load();
    expect(data.days['2026-06-15']?.byDomain['docs.example.com']?.hours).toEqual({
      '23': 2 * MS.minute,
    });
    expect(data.days['2026-06-16']?.byDomain['docs.example.com']?.hours).toEqual({
      '0': 2 * MS.minute,
    });
  });

  it('idle retraction takes the time back out of the right hours', async () => {
    // Heartbeats book 10:59:00 → 11:02:00; the idle event back-dates the stop
    // to 11:01:00, so the retracted minute belongs to hour 11.
    const { clock, store, tracker } = rig(localTime(2026, 6, 15, 10, 59));
    await tracker.setActive('docs.example.com');
    await heartbeats(tracker, clock, 6);
    const res = await tracker.handleIdleChanged('idle', null);
    expect(res.retractedMs).toBe(MS.minute);
    const docs = (await store.load()).days['2026-06-15']?.byDomain['docs.example.com'];
    expect(docs?.ms).toBe(2 * MS.minute);
    expect(docs?.hours).toEqual({ '10': MS.minute, '11': MS.minute });
  });

  it('retracting a whole bucket removes it instead of leaving a zero', async () => {
    const { clock, store, tracker } = rig(localTime(2026, 6, 15, 10, 59));
    await tracker.setActive('docs.example.com');
    await heartbeats(tracker, clock, 2); // 10:59 → 11:00, user already gone
    await tracker.handleIdleChanged('idle', null);
    const docs = (await store.load()).days['2026-06-15']?.byDomain['docs.example.com'];
    expect(docs?.ms).toBe(0);
    expect(docs?.hours).toBeUndefined();
  });
});

describe('retraction over time recorded before hourly accounting', () => {
  // An update can land mid-session: the minute being taken back was booked
  // by the previous version, which kept no hour buckets for it.
  async function bookThenForget(forget: (site: DomainStats) => void) {
    const { clock, store, tracker } = rig(localTime(2026, 6, 15, 10, 59));
    await tracker.setActive('docs.example.com');
    await heartbeats(tracker, clock, 6); // 10:59 → 11:02
    await store.mutate((data) => {
      forget(data.days['2026-06-15']!.byDomain['docs.example.com']!);
    });
    await tracker.handleIdleChanged('idle', null); // takes back 11:01 → 11:02
    return (await store.load()).days['2026-06-15']?.byDomain['docs.example.com'];
  }

  it('leaves a site without buckets without buckets', async () => {
    const docs = await bookThenForget((site) => delete site.hours);
    expect(docs?.ms).toBe(2 * MS.minute);
    expect(docs?.hours).toBeUndefined();
  });

  it('never drives a missing bucket below zero', async () => {
    const docs = await bookThenForget((site) => delete site.hours!['11']);
    expect(docs?.ms).toBe(2 * MS.minute);
    expect(docs?.hours).toEqual({ '10': MS.minute });
  });
});

describe('sanitizing hour buckets', () => {
  it('keeps valid buckets', () => {
    const day = sanitizeDay(
      { totalMs: MS.hour, byDomain: { 'a.com': { ms: MS.hour, hours: { '9': MS.hour } } } },
      '2026-06-15',
    );
    expect(day?.byDomain['a.com']?.hours).toEqual({ '9': MS.hour });
  });

  it('drops keys that are not hours and values that are not time', () => {
    const day = sanitizeDay(
      {
        byDomain: {
          'a.com': {
            ms: MS.hour,
            hours: {
              '9': 1_000,
              '24': 1_000,
              '-1': 1_000,
              '07': 1_000,
              x: 1_000,
              '10': -5,
              '11': 'z',
            },
          },
        },
      },
      '2026-06-15',
    );
    expect(day?.byDomain['a.com']?.hours).toEqual({ '9': 1_000 });
  });

  it("drops every bucket when they add up to more than the site's time", () => {
    const day = sanitizeDay(
      { byDomain: { 'a.com': { ms: MS.minute, hours: { '9': MS.minute, '10': 1 } } } },
      '2026-06-15',
    );
    expect(day?.byDomain['a.com']).toBeDefined();
    expect(day?.byDomain['a.com']?.hours).toBeUndefined();
  });

  it('ignores a non-object and drops an all-empty record', () => {
    for (const hours of ['nope', null, [1, 2], {}, { '9': 0 }]) {
      const day = sanitizeDay({ byDomain: { 'a.com': { ms: MS.minute, hours } } }, '2026-06-15');
      expect(day?.byDomain['a.com']?.hours).toBeUndefined();
    }
  });

  it('merges the hours of case-variant hosts', () => {
    const day = sanitizeDay(
      {
        byDomain: {
          'a.com': { ms: 2 * MS.minute, hours: { '9': MS.minute, '10': MS.minute } },
          'A.com': { ms: MS.minute, hours: { '9': MS.minute } },
        },
      },
      '2026-06-15',
    );
    expect(day?.byDomain['a.com']?.ms).toBe(3 * MS.minute);
    expect(day?.byDomain['a.com']?.hours).toEqual({ '9': 2 * MS.minute, '10': MS.minute });
  });

  it('drops merged hours that outgrow the capped merged time', () => {
    const full = Object.fromEntries(
      Array.from({ length: 24 }, (_, h) => [String(h), 50 * MS.minute]),
    );
    const day = sanitizeDay(
      {
        byDomain: {
          'a.com': { ms: 20 * MS.hour, hours: full },
          'A.com': { ms: 20 * MS.hour, hours: full },
        },
      },
      '2026-06-15',
    );
    const merged = day?.byDomain['a.com'];
    expect(merged?.ms).toBe(25 * MS.hour);
    expect(merged?.hours).toBeUndefined();
  });
});

describe('hours across export, import and erase', () => {
  it('survive an export → import round trip', () => {
    const data: TabahData = defaultData(1);
    data.days['2026-06-15'] = dayOf('2026-06-15', [site('a.com', MS.hour, { '9': MS.hour })]);
    const bundle = sanitizeExportBundle(JSON.parse(JSON.stringify(buildExportBundle(data))));
    expect(bundle).not.toBeNull();
    const target: TabahData = defaultData(1);
    applyImport(target, bundle!, 'replace');
    expect(target.days['2026-06-15']?.byDomain['a.com']?.hours).toEqual({ '9': MS.hour });
  });

  it("a merge keeps the hours of whichever side's time it keeps", () => {
    const local: TabahData = defaultData(1);
    local.days['2026-06-15'] = dayOf('2026-06-15', [
      site('a.com', MS.hour, { '9': MS.hour }),
      site('b.com', 2 * MS.hour, { '20': MS.hour, '21': MS.hour }),
      site('c.com', MS.hour, { '8': MS.hour }),
    ]);
    const remote: TabahData = defaultData(1);
    remote.days['2026-06-15'] = dayOf('2026-06-15', [
      site('a.com', 2 * MS.hour, { '13': 2 * MS.hour }),
      site('b.com', MS.hour, { '7': MS.hour }),
      site('c.com', 3 * MS.hour), // more time, but recorded without hours
    ]);
    applyImport(local, buildExportBundle(remote), 'merge');
    const merged = local.days['2026-06-15']!.byDomain;
    expect(merged['a.com']?.hours).toEqual({ '13': 2 * MS.hour });
    expect(merged['b.com']?.hours).toEqual({ '20': MS.hour, '21': MS.hour });
    expect(merged['c.com']?.ms).toBe(3 * MS.hour);
    expect(merged['c.com']?.hours).toBeUndefined();
  });

  it('erasing a site erases its hours from the rhythm', () => {
    const days = {
      '2026-06-15': dayOf('2026-06-15', [
        site('secret.example', MS.hour, { '23': MS.hour }),
        site('a.com', MS.hour, { '9': MS.hour }),
      ]),
    };
    purgeSiteHistory(days, 'secret.example');
    const rhythm = hourlyRhythm(days, ['2026-06-15']);
    const weekday = new Date(dayStart('2026-06-15')).getDay();
    expect(rhythm.grid[weekday]![23]).toBe(0);
    expect(rhythm.peak).toEqual({ weekday, hour: 9, ms: MS.hour });
  });
});

describe('hourlyRhythm', () => {
  it('averages each weekday over the days that have hourly data', () => {
    // Two Mondays: 1h and 3h at 9:00 → 2h on average. A third Monday without
    // hourly data (recorded before v1.12) must not drag the average to 1h20.
    const days = {
      '2026-06-01': dayOf('2026-06-01', [site('a.com', MS.hour, { '9': MS.hour })]),
      '2026-06-08': dayOf('2026-06-08', [
        site('a.com', 2 * MS.hour, { '9': 2 * MS.hour }),
        site('b.com', MS.hour, { '9': MS.hour }),
      ]),
      '2026-06-15': dayOf('2026-06-15', [site('a.com', 5 * MS.hour)]),
    };
    const rhythm = hourlyRhythm(days, ['2026-06-01', '2026-06-08', '2026-06-15']);
    const monday = new Date(dayStart('2026-06-01')).getDay();
    expect(rhythm.coveredDays).toBe(2);
    expect(rhythm.grid[monday]![9]).toBe(2 * MS.hour);
    expect(rhythm.peak).toEqual({ weekday: monday, hour: 9, ms: 2 * MS.hour });
    expect(rhythm.grid.flat().filter((ms) => ms > 0)).toHaveLength(1);
  });

  it('only reads the requested window', () => {
    const days = { '2026-06-01': dayOf('2026-06-01', [site('a.com', MS.hour, { '9': MS.hour })]) };
    const rhythm = hourlyRhythm(days, ['2026-06-02']);
    expect(rhythm).toEqual({
      grid: Array.from({ length: 7 }, () => new Array(24).fill(0)),
      coveredDays: 0,
      peak: null,
    });
  });

  it('is a 7 × 24 grid', () => {
    const rhythm = hourlyRhythm({}, []);
    expect(rhythm.grid).toHaveLength(7);
    for (const row of rhythm.grid) expect(row).toHaveLength(24);
  });
});

describe('demo hours', () => {
  it("every demo site's hours add up to its time, and no hour holds more than an hour", () => {
    const now = localTime(2026, 6, 15, 18, 0);
    const data = buildDemoData(now);
    const keys = trailingDayKeys(dayKey(now), 14);
    for (const key of keys.slice(0, -1)) {
      const day = data.days[key]!;
      const perHour = new Array<number>(24).fill(0);
      for (const s of Object.values(day.byDomain)) {
        expect(sumHours(s)).toBe(s.ms);
        for (const [hour, ms] of Object.entries(s.hours ?? {})) perHour[Number(hour)]! += ms;
      }
      expect(Math.max(...perHour)).toBeLessThanOrEqual(MS.hour);
      // Demo data passes the same sanitizer real data does.
      expect(sanitizeDay(day, key)).toEqual(day);
    }
    expect(hourlyRhythm(data.days, keys).coveredDays).toBe(13);
  });
});
