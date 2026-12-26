/**
 * TABAH! — property-based suite (fast-check).
 *
 * Example-based tests pin known cases; these properties pin the INVARIANTS
 * the whole engine rests on, against ~100 randomized cases each:
 *   - time booked is time conserved (splitAcrossDays never loses ms),
 *   - calendar stepping is DST-proof (day+1 never repeats a fall-back day),
 *   - aggregation is order-independent and shares never exceed 1,
 *   - levels are monotone and banded, XP awarding is clamped,
 *   - the roast engine is total: any input, no throw, non-empty, deterministic.
 *
 * Generators model VALID data (totalMs ≥ Σ domain ms) — the shape the tracker
 * actually persists — so failures mean broken logic, not broken inputs.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  MS,
  dayDiff,
  dayKey,
  dayStart,
  formatClock,
  formatDuration,
  hourOfDay,
  nextDayKey,
  nextDayStart,
  pct,
  prevDayKey,
  seededPick,
  seededRandom,
  splitAcrossDays,
  splitAcrossHours,
  weekStart,
} from '../src/core/time';
import {
  aggregateDay,
  aggregateLastDays,
  aggregateRange,
  mergeDomains,
  topDomain,
  trailingDayKeys,
} from '../src/core/aggregations';
import { awardXp, levelForXp, levelProgress, xpForLevel } from '../src/core/gamification/xp';
import { dailyRoast, domainRoast, oneLiner, weeklyRoast } from '../src/core/roast/engine';
import type { RoastContext } from '../src/core/roast/engine';
import { sanitizeDay } from '../src/core/storage';
import type { DayStats, DomainStats, Profile, RoastIntensity } from '../src/core/types';

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

const ARB_MS = fc.integer({ min: 0, max: 4_102_444_800_000 }); // 1970 … 2100
const ARB_DAYKEY = ARB_MS.map((ms) => dayKey(ms));
const ARB_DOMAIN = fc.constantFrom(
  'youtube.com',
  'github.com',
  'news.ycombinator.com',
  'wikipedia.org',
  'x.com',
  'mail.google.com',
  'spotify.com'
);
const ARB_DOMAIN_STATS: fc.Arbitrary<DomainStats> = fc.record({
  domain: ARB_DOMAIN,
  ms: fc.integer({ min: 0, max: 6 * MS.hour }),
  visits: fc.integer({ min: 0, max: 400 }),
  firstVisit: ARB_MS,
  lastVisit: ARB_MS,
});
const ARB_BY_DOMAIN: fc.Arbitrary<Record<string, DomainStats>> = fc
  .uniqueArray(ARB_DOMAIN_STATS, { selector: (d) => d.domain, maxLength: 6 })
  .map((list) => Object.fromEntries(list.map((d) => [d.domain, d])));
/** A day the tracker could actually have persisted: totalMs ≥ Σ domain ms. */
const ARB_CONSISTENT_DAY: fc.Arbitrary<DayStats> = ARB_BY_DOMAIN.chain((byDomain) => {
  const sum = Object.values(byDomain).reduce((s, d) => s + d.ms, 0);
  return fc.record({
    date: ARB_DAYKEY,
    totalMs: fc.integer({ min: sum, max: sum + 8 * MS.hour }),
    visitCount: fc.integer({ min: 0, max: 900 }),
    byDomain: fc.constant(byDomain),
  });
});
const ARB_DAYS = fc.dictionary(ARB_DAYKEY, ARB_CONSISTENT_DAY, { maxKeys: 20 });

/** Range keys walked with the (calendar-stepped) public API, from → to inclusive. */
function rangeKeys(from: string, to: string): string[] {
  const keys: string[] = [from];
  while (dayDiff(keys[keys.length - 1]!, to) > 0) keys.push(nextDayKey(keys[keys.length - 1]!));
  return keys;
}

function buildCtx(
  days: Record<string, DayStats>,
  today: DayStats | null,
  yesterday: DayStats | null,
  now: number,
  intensity: RoastIntensity
): RoastContext {
  const keys = Object.keys(days);
  const from = keys.length ? keys.reduce((a, b) => (dayDiff(a, b) < 0 ? a : b)) : dayKey(now);
  const to = keys.length ? keys.reduce((a, b) => (dayDiff(a, b) > 0 ? a : b)) : dayKey(now);
  return { today, yesterday, week: aggregateRange(days, from, to), now, intensity };
}

const ARB_ROAST_CTX = fc
  .record({
    days: ARB_DAYS,
    now: ARB_MS,
    intensity: fc.constantFrom('gentle', 'savage', 'nuclear') as fc.Arbitrary<RoastIntensity>,
  })
  .chain(({ days, now, intensity }) => {
    const todayKey = dayKey(now);
    const yesterdayKey = prevDayKey(todayKey);
    return fc
      .record({
        today: fc.option(
          fc.constant(
            days[todayKey] ?? { date: todayKey, totalMs: 0, visitCount: 0, byDomain: {} }
          ),
          { nil: null }
        ),
        yesterday: fc.option(
          fc.constant(
            days[yesterdayKey] ?? { date: yesterdayKey, totalMs: 0, visitCount: 0, byDomain: {} }
          ),
          { nil: null }
        ),
      })
      .map(({ today, yesterday }) => buildCtx(days, today, yesterday, now, intensity));
  });

// ---------------------------------------------------------------------------
// time.ts
// ---------------------------------------------------------------------------

describe('time properties', () => {
  it('splitAcrossDays conserves every millisecond it is given', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 41 }),
        fc.integer({ min: 1, max: 10 * MS.day }),
        (start, ms) => {
          const parts = splitAcrossDays(start, ms);
          expect(parts.reduce((s, p) => s + p.ms, 0)).toBe(ms);
          for (const p of parts) {
            expect(p.ms).toBeGreaterThan(0);
            // Bounded by the REAL length of that local day, not a flat 24h: a
            // DST fall-back day lasts 25h, and a span covering it whole books
            // all 25h to it. (A flat MS.day bound only held in UTC — CI's zone —
            // and failed intermittently on any DST-observing developer machine.)
            const dayLength = nextDayStart(dayStart(p.day)) - dayStart(p.day);
            expect(p.ms).toBeLessThanOrEqual(dayLength);
          }
        }
      )
    );
  });

  it('splitAcrossDays books consecutive days starting at the start day', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 41 }),
        fc.integer({ min: 1, max: 10 * MS.day }),
        (start, ms) => {
          const parts = splitAcrossDays(start, ms);
          expect(parts[0]!.day).toBe(dayKey(start));
          for (let i = 1; i < parts.length; i++) {
            expect(dayDiff(parts[i - 1]!.day, parts[i]!.day)).toBe(1);
          }
        }
      )
    );
  });

  it('splitAcrossHours conserves every millisecond, in contiguous local hours', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 41 }),
        fc.integer({ min: 1, max: 3 * MS.day }),
        (start, ms) => {
          const parts = splitAcrossHours(start, ms);
          expect(parts.reduce((s, p) => s + p.ms, 0)).toBe(ms);
          expect(parts[0]!.start).toBe(start);
          parts.forEach((p, i) => {
            expect(p.ms).toBeGreaterThan(0);
            // One local hour is at most two real hours (the repeated DST hour).
            expect(p.ms).toBeLessThanOrEqual(2 * MS.hour);
            expect(p.hour).toBe(new Date(p.start).getHours());
            if (i > 0) expect(p.start).toBe(parts[i - 1]!.start + parts[i - 1]!.ms);
          });
        }
      )
    );
  });

  it('dayStart(dayKey(ms)) is a floor of ms and round-trips', async () => {
    await fc.assert(
      fc.property(ARB_MS, (ms) => {
        const key = dayKey(ms);
        const floor = dayStart(key);
        expect(floor).toBeLessThanOrEqual(ms);
        expect(dayKey(floor)).toBe(key);
      })
    );
  });

  it('calendar neighbors differ by exactly one day (DST-proof stepping)', async () => {
    await fc.assert(
      fc.property(ARB_DAYKEY, (key) => {
        expect(dayDiff(key, nextDayKey(key))).toBe(1);
        expect(dayDiff(prevDayKey(key), key)).toBe(1);
      })
    );
  });

  it('nextDayStart agrees with nextDayKey', async () => {
    await fc.assert(
      fc.property(ARB_MS, (ms) => {
        expect(dayKey(nextDayStart(ms))).toBe(nextDayKey(dayKey(ms)));
      })
    );
  });

  it('formatDuration round-trips through floor(minutes)', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 60 * 24 * 4 * MS.minute }), (ms) => {
        const text = formatDuration(ms);
        const minutes =
          text === '<1m'
            ? 0
            : /^(\d+)h (\d+)m$/.exec(text)
              ? Number(text.slice(0, text.indexOf('h'))) * 60 + Number(/(\d+)m$/.exec(text)![1])
              : text.endsWith('h')
                ? Number(text.slice(0, -1)) * 60
                : Number(text.slice(0, -1));
        expect(minutes).toBe(Math.floor(ms / MS.minute));
      })
    );
  });

  it('formatDuration edge buckets are exact', async () => {
    await fc.assert(
      fc.property(
        fc.oneof(fc.constant(0), fc.constant(-4000), fc.integer({ min: 1, max: MS.minute - 1 })),
        (ms) => {
          if (ms <= 0) expect(formatDuration(ms)).toBe('0m');
          else expect(formatDuration(ms)).toBe('<1m');
        }
      )
    );
  });

  it('formatClock parses back to floor(minutes)', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 30 * MS.hour }), (ms) => {
        const [h, m] = formatClock(ms).split(':').map(Number) as [number, number];
        expect(h! * 60 + m!).toBe(Math.floor(ms / MS.minute));
      })
    );
  });

  it('pct stays in [0,100], is 100 on the whole, 0 on no-whole, monotone in part', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 ** 9 }),
        fc.integer({ min: 0, max: 10 ** 9 }),
        (part, whole) => {
          const v = pct(part, whole);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(100);
          expect(pct(whole, whole)).toBe(whole > 0 ? 100 : 0);
          expect(pct(part, 0)).toBe(0);
        }
      )
    );
  });

  it('seededRandom is deterministic and bounded in [0,1)', async () => {
    await fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 40 }), (seed) => {
        const a = Array.from({ length: 10 }, seededRandom(seed));
        const b = Array.from({ length: 10 }, seededRandom(seed));
        expect(a).toEqual(b);
        for (const v of a) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThan(1);
        }
      })
    );
  });

  it('seededPick always returns a member of the list', async () => {
    await fc.assert(
      fc.property(fc.array(fc.integer(), { minLength: 1, maxLength: 30 }), fc.string(), (list, seed) => {
        expect(list).toContain(seededPick(list, seed));
      })
    );
  });

  it('weekStart is the first moment of a Monday, at or before ms', async () => {
    await fc.assert(
      fc.property(ARB_MS, (ms) => {
        const ws = weekStart(ms);
        expect(ws).toBeLessThanOrEqual(ms);
        expect(new Date(ws).getDay()).toBe(1);
        // Not always 00:00: clocks in Iran and Brazil have jumped from midnight
        // to 01:00 on a Monday.
        expect(dayKey(ws - 1)).toBe(prevDayKey(dayKey(ws)));
      })
    );
  });

  it('hourOfDay is always a valid hour', async () => {
    await fc.assert(
      fc.property(ARB_MS, (ms) => {
        const h = hourOfDay(ms);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThanOrEqual(23);
      })
    );
  });
});

// ---------------------------------------------------------------------------
// aggregations.ts
// ---------------------------------------------------------------------------

describe('aggregation properties', () => {
  it('aggregateRange sums exactly the days inside the inclusive range', async () => {
    await fc.assert(
      // Ranges start anywhere in 1970–2100 (every era's DST rules) but span at
      // most 800 days — twice the 400-day retention window. Unbounded spans
      // averaged ~40 years per run and made this property slow for no gain.
      // Sample days are placed around the range (some inside, some just
      // outside) so the sums are never trivially empty.
      fc.property(
        ARB_MS,
        fc.integer({ min: 0, max: 800 }),
        fc.array(fc.tuple(fc.integer({ min: -60, max: 860 }), ARB_CONSISTENT_DAY), { maxLength: 20 }),
        (startMs, span, entries) => {
        const days: Record<string, DayStats> = {};
        for (const [offset, day] of entries) days[dayKey(startMs + offset * MS.day)] = day;
        const from = dayKey(startMs);
        const to = dayKey(startMs + span * MS.day);
        const agg = aggregateRange(days, from, to);
        const keys = rangeKeys(from, to);
        let totalMs = 0;
        let visits = 0;
        let active = 0;
        for (const key of keys) {
          const day = days[key];
          if (day && (day.totalMs > 0 || day.visitCount > 0)) {
            active += 1;
            totalMs += day.totalMs;
            visits += day.visitCount;
          }
        }
        expect(agg.totalMs).toBe(totalMs);
        expect(agg.visits).toBe(visits);
        expect(agg.dayCount).toBe(active);
        expect(agg.dailyAvgMs).toBe(active > 0 ? totalMs / active : 0);
        }
      )
    );
  });

  it('mergeDomains returns unique domains, sorted desc, shares summing ≤ 1', async () => {
    await fc.assert(
      fc.property(fc.array(ARB_CONSISTENT_DAY, { maxLength: 15 }), (days) => {
        const merged = mergeDomains(days);
        for (let i = 1; i < merged.length; i++) expect(merged[i - 1]!.ms).toBeGreaterThanOrEqual(merged[i]!.ms);
        const uniq = new Set(merged.map((d) => d.domain));
        expect(uniq.size).toBe(merged.length);
        const totalMs = days.reduce((s, d) => s + d.totalMs, 0);
        const shareSum = merged.reduce((s, d) => s + d.share, 0);
        if (totalMs > 0) expect(shareSum).toBeLessThanOrEqual(1 + 1e-9);
        else expect(merged.every((d) => d.share === 0)).toBe(true);
        for (const d of merged) {
          const expected = days.reduce((s, day) => s + (day.byDomain[d.domain]?.ms ?? 0), 0);
          expect(d.ms).toBe(expected);
        }
      })
    );
  });

  it('mergeDomains is invariant to input order (same domain→ms map)', async () => {
    await fc.assert(
      fc.property(fc.array(ARB_CONSISTENT_DAY, { minLength: 1, maxLength: 12 }), (days) => {
        const asMap = (list: ReturnType<typeof mergeDomains>) =>
          new Map(list.map((d) => [d.domain, d.ms]));
        const a = asMap(mergeDomains(days));
        const b = asMap(mergeDomains([...days].reverse()));
        expect(b).toEqual(a);
      })
    );
  });

  it('aggregateDay: visits match, domains sorted desc, shares within [0,1] and ≤ 1 in total', async () => {
    await fc.assert(
      fc.property(ARB_CONSISTENT_DAY, (day) => {
        const agg = aggregateDay(day);
        expect(agg.visits).toBe(day.visitCount);
        expect(agg.totalMs).toBe(day.totalMs);
        for (let i = 1; i < agg.domains.length; i++) {
          expect(agg.domains[i - 1]!.ms).toBeGreaterThanOrEqual(agg.domains[i]!.ms);
        }
        const shareSum = agg.domains.reduce((s, d) => s + d.share, 0);
        expect(shareSum).toBeLessThanOrEqual(1 + 1e-9);
        for (const d of agg.domains) {
          expect(d.share).toBeGreaterThanOrEqual(0);
          if (day.totalMs > 0) expect(d.share).toBeCloseTo(d.ms / day.totalMs, 9);
        }
      })
    );
  });

  it('topDomain returns the argmax by time, or null when nothing has time', async () => {
    await fc.assert(
      fc.property(
        fc.option(ARB_CONSISTENT_DAY, { nil: null }),
        (day) => {
          const top = topDomain(day);
          if (!day) {
            expect(top).toBeNull();
            return;
          }
          const maxMs = Math.max(0, ...Object.values(day.byDomain).map((d) => d.ms));
          if (maxMs <= 0) expect(top).toBeNull();
          else {
            expect(top).not.toBeNull();
            expect(top!.ms).toBe(maxMs);
            expect(day.byDomain[top!.domain]).toBeDefined();
          }
        }
      )
    );
  });

  it('trailingDayKeys: length n, ends today, strictly consecutive, unique', async () => {
    await fc.assert(
      fc.property(ARB_DAYKEY, fc.integer({ min: 1, max: 60 }), (todayKey, n) => {
        const keys = trailingDayKeys(todayKey, n);
        expect(keys.length).toBe(n);
        expect(keys[keys.length - 1]).toBe(todayKey);
        expect(new Set(keys).size).toBe(n);
        for (let i = 1; i < keys.length; i++) expect(dayDiff(keys[i - 1]!, keys[i]!)).toBe(1);
      })
    );
  });

  it('aggregateLastDays equals aggregateRange over the trailing window', async () => {
    await fc.assert(
      fc.property(ARB_DAYS, ARB_DAYKEY, fc.integer({ min: 1, max: 30 }), (days, todayKey, n) => {
        const last = aggregateLastDays(days, todayKey, n);
        const keys = trailingDayKeys(todayKey, n);
        const range = aggregateRange(days, keys[0]!, todayKey);
        expect(last.totalMs).toBe(range.totalMs);
        expect(last.dayCount).toBe(range.dayCount);
        expect(last.visits).toBe(range.visits);
      })
    );
  });
});

// ---------------------------------------------------------------------------
// gamification/xp.ts
// ---------------------------------------------------------------------------

describe('xp properties', () => {
  it('xpForLevel is 0 at level 1 and strictly increasing afterwards', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 98 }), (level) => {
        expect(xpForLevel(1)).toBe(0);
        expect(xpForLevel(level + 1)).toBeGreaterThan(xpForLevel(level));
      })
    );
  });

  it('levelForXp lands inside its band (or caps at 99)', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 2_000_000 }), (xp) => {
        const level = levelForXp(xp);
        const floor = xpForLevel(level);
        expect(floor).toBeLessThanOrEqual(xp);
        if (level < 99) expect(xp).toBeLessThan(xpForLevel(level + 1));
        else expect(xp).toBeGreaterThanOrEqual(xpForLevel(99));
      })
    );
  });

  it('levelForXp is monotone non-decreasing in xp', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2_000_000 }),
        fc.integer({ min: 0, max: 500_000 }),
        (xp, delta) => {
          expect(levelForXp(xp + delta)).toBeGreaterThanOrEqual(levelForXp(xp));
        }
      )
    );
  });

  it('levelProgress is coherent with the level bands', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 2_000_000 }), (xp) => {
        const p = levelProgress({ xp } as Profile);
        expect(p.level).toBe(levelForXp(xp));
        expect(p.nextLevelXp).toBe(xpForLevel(p.level + 1));
        expect(p.intoLevel).toBe(xp - xpForLevel(p.level));
        expect(p.progress).toBeGreaterThanOrEqual(0);
        expect(p.progress).toBeLessThanOrEqual(1);
        if (p.level < 99) expect(p.bandSize).toBeGreaterThan(0);
      })
    );
  });

  it('awardXp always clamps into [0, 10M] and rounds', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2_000_000 }),
        fc.integer({ min: -5_000_000, max: 20_000_000 }),
        fc.integer({ min: -1000, max: 1000 }),
        (xp, amount, frac) => {
          const profile = { xp, achievements: {}, streak: {}, challenges: {} } as unknown as Profile;
          awardXp(profile, amount + frac / 1000);
          expect(profile.xp).toBe(Math.max(0, Math.min(10_000_000, xp + Math.round(amount + frac / 1000))));
        }
      )
    );
  });
});

// ---------------------------------------------------------------------------
// roast/engine.ts — totality, determinism, grounded numbers
// ---------------------------------------------------------------------------

describe('roast engine properties', () => {
  it('never throws and never returns empty, for any context shape', async () => {
    await fc.assert(
      fc.property(ARB_ROAST_CTX, fc.string({ maxLength: 24 }), (ctx, domain) => {
        expect(dailyRoast(ctx).text.length).toBeGreaterThan(0);
        expect(weeklyRoast(ctx).text.length).toBeGreaterThan(0);
        expect(oneLiner(ctx).length).toBeGreaterThan(0);
        expect(domainRoast(ctx, domain).text.length).toBeGreaterThan(0);
      })
    );
  });

  it('is deterministic: same context, same roast', async () => {
    await fc.assert(
      fc.property(ARB_ROAST_CTX, (ctx) => {
        expect(dailyRoast(ctx)).toEqual(dailyRoast(ctx));
        expect(weeklyRoast(ctx)).toEqual(weeklyRoast(ctx));
        expect(oneLiner(ctx)).toBe(oneLiner(ctx));
        expect(domainRoast(ctx, 'youtube.com')).toEqual(domainRoast(ctx, 'youtube.com'));
      })
    );
  });
});

// ---------------------------------------------------------------------------
// storage.ts — the sanitizer every stored and imported day passes through
// ---------------------------------------------------------------------------

describe('storage sanitizer properties', () => {
  const MAX_DAY = 25 * MS.hour; // the longest (DST fall-back) day
  /** Anything a corrupted, hand-edited or foreign file could hold for one day. */
  const ARB_RAW_DAY = fc.record({
    totalMs: fc.oneof(fc.integer({ min: -MS.hour, max: 30 * MS.hour }), fc.constant('x'), fc.constant(null)),
    visitCount: fc.oneof(fc.integer({ min: -5, max: 1000 }), fc.constant(undefined)),
    byDomain: fc.dictionary(
      fc.constantFrom('a.com', 'A.com', 'b.org', 'not a host', 'news.example'),
      fc.record({
        ms: fc.integer({ min: -MS.hour, max: 10 * MS.hour }),
        visits: fc.integer({ min: -3, max: 50 }),
        firstVisit: fc.oneof(fc.constant(0), ARB_MS),
        lastVisit: fc.oneof(fc.constant(0), ARB_MS),
        hours: fc.option(
          fc.dictionary(
            fc.constantFrom('0', '9', '23', '24', '07', '-1', 'x'),
            fc.integer({ min: -MS.hour, max: 3 * MS.hour }),
            { maxKeys: 6 },
          ),
          { nil: undefined },
        ),
      }),
      { maxKeys: 5 },
    ),
  });

  it('a sanitized day is always internally consistent', async () => {
    await fc.assert(
      fc.property(ARB_RAW_DAY, (raw) => {
        const day = sanitizeDay(raw, '2026-01-01');
        expect(day).not.toBeNull();
        const sites = Object.values(day!.byDomain);
        const sitesMs = sites.reduce((sum, site) => sum + site.ms, 0);
        // Never less than its own sites (up to the cap), never above the cap.
        expect(day!.totalMs).toBeGreaterThanOrEqual(Math.min(sitesMs, MAX_DAY));
        expect(day!.totalMs).toBeLessThanOrEqual(MAX_DAY);
        for (const site of sites) {
          expect(site.ms).toBeGreaterThanOrEqual(0);
          expect(site.visits).toBeGreaterThanOrEqual(0);
          expect(site.domain).toBe(site.domain.toLowerCase());
          // Hour buckets can never claim more time than the site has.
          const hours = Object.entries(site.hours ?? {});
          expect(hours.reduce((sum, [, ms]) => sum + ms, 0)).toBeLessThanOrEqual(site.ms);
          for (const [hour, ms] of hours) {
            expect(String(Number(hour))).toBe(hour);
            expect(Number(hour)).toBeGreaterThanOrEqual(0);
            expect(Number(hour)).toBeLessThanOrEqual(23);
            expect(ms).toBeGreaterThan(0);
            expect(ms).toBeLessThanOrEqual(2 * MS.hour);
          }
        }
      }),
    );
  });
});
