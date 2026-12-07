import { describe, expect, it } from 'vitest';
import {
  dayKey,
  dayDiff,
  dayStart,
  earliestKnown,
  formatClock,
  formatDuration,
  nextDayStart,
  nextDayKey,
  prevDayKey,
  seededPick,
  seededRandom,
  splitAcrossDays,
  weekStart,
  MS,
} from '../src/core/time';

describe('dayKey / day math (local time)', () => {
  it('formats YYYY-MM-DD from a local timestamp', () => {
    // 2026-03-05 14:30 local
    const ms = new Date(2026, 2, 5, 14, 30).getTime();
    expect(dayKey(ms)).toBe('2026-03-05');
  });

  it('round-trips dayStart ↔ dayKey', () => {
    const ms = new Date(2026, 10, 27, 23, 59, 59).getTime();
    const key = dayKey(ms);
    expect(dayKey(dayStart(key))).toBe(key);
  });

  it('prevDayKey / nextDayKey walk the calendar correctly across month edges', () => {
    expect(prevDayKey('2026-03-01')).toBe('2026-02-28');
    expect(nextDayKey('2026-02-28')).toBe('2026-03-01');
    expect(nextDayKey('2026-12-31')).toBe('2027-01-01');
  });

  it('dayDiff counts whole days', () => {
    expect(dayDiff('2026-01-01', '2026-01-08')).toBe(7);
    expect(dayDiff('2026-01-08', '2026-01-01')).toBe(-7);
  });

  it('nextDayStart is local midnight of the following day', () => {
    const ms = new Date(2026, 5, 10, 15, 0).getTime();
    const next = nextDayStart(ms);
    expect(dayKey(next)).toBe('2026-06-11');
    expect(new Date(next).getHours()).toBe(0);
  });

  it('weekStart lands on Monday', () => {
    // 2026-11-27 is a Friday
    const start = weekStart(new Date(2026, 10, 27).getTime());
    expect(new Date(start).getDay()).toBe(1);
    expect(dayKey(start)).toBe('2026-11-23');
  });
});

describe('splitAcrossDays (midnight rollover)', () => {
  it('keeps a segment inside one day whole', () => {
    const start = new Date(2026, 0, 15, 10, 0).getTime();
    const parts = splitAcrossDays(start, 30 * MS.minute);
    expect(parts).toEqual([{ day: '2026-01-15', start, ms: 30 * MS.minute }]);
  });

  it('splits a segment that crosses local midnight into two correct days', () => {
    const start = new Date(2026, 0, 15, 23, 45).getTime();
    const parts = splitAcrossDays(start, 30 * MS.minute); // 15 min before + 15 after midnight
    expect(parts).toEqual([
      { day: '2026-01-15', start, ms: 15 * MS.minute },
      // The second part starts exactly at local midnight.
      { day: '2026-01-16', start: new Date(2026, 0, 16).getTime(), ms: 15 * MS.minute },
    ]);
    expect(parts.reduce((s, p) => s + p.ms, 0)).toBe(30 * MS.minute);
  });

  it('handles segments spanning multiple midnights without losing a millisecond', () => {
    const start = new Date(2026, 0, 14, 22, 0).getTime();
    const parts = splitAcrossDays(start, 30 * MS.hour);
    const total = parts.reduce((s, p) => s + p.ms, 0);
    expect(total).toBe(30 * MS.hour);
    expect(parts[0]?.day).toBe('2026-01-14');
    expect(parts[parts.length - 1]?.day).toBe('2026-01-16');
    // Parts are contiguous: each starts where the previous one ended.
    parts.slice(1).forEach((part, i) => {
      const prev = parts[i]!;
      expect(part.start).toBe(prev.start + prev.ms);
    });
  });

  it('returns empty for zero/negative durations', () => {
    expect(splitAcrossDays(Date.now(), 0)).toEqual([]);
    expect(splitAcrossDays(Date.now(), -5)).toEqual([]);
  });
});

describe('duration formatting', () => {
  it('formats human durations', () => {
    expect(formatDuration(0)).toBe('0m');
    expect(formatDuration(30_000)).toBe('<1m');
    expect(formatDuration(45 * MS.minute)).toBe('45m');
    expect(formatDuration(2 * MS.hour + 34 * MS.minute)).toBe('2h 34m');
    expect(formatDuration(3 * MS.hour)).toBe('3h');
  });

  it('formats clock values', () => {
    expect(formatClock(2 * MS.hour + 5 * MS.minute)).toBe('2:05');
  });
});

describe('seeded randomness (stable roasts/challenges)', () => {
  it('is deterministic for the same seed', () => {
    const a = seededRandom('seed-x');
    const b = seededRandom('seed-x');
    const seqA = [a(), a(), a()];
    const seqB = [b(), b(), b()];
    expect(seqA).toEqual(seqB);
  });

  it('differs across seeds (over a sample, not worst-case)', () => {
    const a = seededRandom('a')();
    const b = seededRandom('b')();
    expect(a).not.toBe(b);
  });

  it('seededPick always returns a member of the list, stably', () => {
    const list = ['x', 'y', 'z'];
    expect(seededPick(list, 's1')).toBe(seededPick(list, 's1'));
    expect(list).toContain(seededPick(list, 'anything'));
  });
});

describe('earliestKnown', () => {
  it('treats 0 as unknown, never as the epoch', () => {
    expect(earliestKnown(5, 9)).toBe(5);
    expect(earliestKnown(9, 5)).toBe(5);
    expect(earliestKnown(0, 9)).toBe(9);
    expect(earliestKnown(9, 0)).toBe(9);
    expect(earliestKnown(0, 0)).toBe(0);
  });
});
