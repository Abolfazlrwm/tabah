/**
 * TABAH! — time & date math utilities.
 *
 * All date keys are LOCAL calendar days in `YYYY-MM-DD` form (locale-free),
 * because usage stats must match what the user perceives as "today".
 * Pure functions only — the background service worker and the UI both use
 * these, so they must never touch chrome.* APIs.
 */

export const MS = {
  second: 1_000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
} as const;

/** Local date key `YYYY-MM-DD` for a given epoch ms. */
export function dayKey(ms: number, offsetHours = 0): string {
  const d = new Date(ms + offsetHours * MS.hour);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Epoch ms of local midnight that starts the given day key. */
export function dayStart(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0).getTime();
}

/** Epoch ms of local midnight that starts "tomorrow" relative to `ms`. */
export function nextDayStart(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime();
}

/** Day key of the previous local day. Calendar-stepped, so DST-safe. */
export function prevDayKey(key: string): string {
  const d = new Date(dayStart(key));
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1).getTime());
}

/** Day key of the next local day. Calendar-stepped, so DST-safe (epoch + 24h
 *  would land back inside a 25-hour fall-back day and repeat it). */
export function nextDayKey(key: string): string {
  const d = new Date(dayStart(key));
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime());
}

/** Whole days between two day keys (b - a). Pure calendar math. */
export function dayDiff(a: string, b: string): number {
  return Math.round((dayStart(b) - dayStart(a)) / MS.day);
}

/** One day's share of a span: `[start, start + ms)`, all inside `day`. */
export interface DayPart {
  day: string;
  start: number;
  ms: number;
}

/**
 * Split an accrual segment `[start, start + ms)` at local midnights.
 * Returns one part per day touched, in order, each with its own start.
 * Used so that time accrued across midnight is booked to the right day.
 */
export function splitAcrossDays(start: number, ms: number): DayPart[] {
  if (ms <= 0) return [];
  const out: DayPart[] = [];
  let cursor = start;
  let remaining = ms;
  while (remaining > 0) {
    const boundary = nextDayStart(cursor);
    const inThisDay = Math.min(remaining, boundary - cursor);
    out.push({ day: dayKey(cursor), start: cursor, ms: inThisDay });
    remaining -= inThisDay;
    cursor += inThisDay;
  }
  return out;
}

/** One local hour's share of a span: `[start, start + ms)`, all inside `hour`. */
export interface HourPart {
  hour: number;
  start: number;
  ms: number;
}

/** Start of the local hour after the one containing `ms` (DST-aware). */
export function nextHourStart(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime();
}

/**
 * Split a span at local hour boundaries. On a DST fall-back day the repeated
 * hour is one bucket and may hold up to two hours; on a spring-forward day
 * the skipped hour simply never appears.
 */
export function splitAcrossHours(start: number, ms: number): HourPart[] {
  if (ms <= 0) return [];
  const out: HourPart[] = [];
  let cursor = start;
  let remaining = ms;
  while (remaining > 0) {
    const inThisHour = Math.min(remaining, nextHourStart(cursor) - cursor);
    out.push({ hour: new Date(cursor).getHours(), start: cursor, ms: inThisHour });
    remaining -= inThisHour;
    cursor += inThisHour;
  }
  return out;
}

/**
 * The earlier of two stored timestamps, where 0 means "unknown" — never
 * "the epoch". Merging a known first visit with an unknown one keeps it.
 */
export function earliestKnown(a: number, b: number): number {
  if (a <= 0) return b;
  if (b <= 0) return a;
  return Math.min(a, b);
}

/** "2h 34m" / "45m" / "<1m" — human-friendly duration formatting. */
export function formatDuration(ms: number): string {
  if (ms <= 0) return '0m';
  const totalMinutes = Math.floor(ms / MS.minute);
  if (totalMinutes < 1) return '<1m';
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/** Compact clock form "02:34" (h:mm) or "0:45" — used in dense charts. */
export function formatClock(ms: number): string {
  const totalMinutes = Math.floor(ms / MS.minute);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

/** Round-trip safe percentage (0–100, one decimal). Clamped, so a malformed
 *  part > whole can never leak a >100% share into UI copy. */
export function pct(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / whole) * 1000) / 10));
}

/**
 * Small deterministic PRNG (mulberry32). Used by the roast engine and daily
 * challenge generator so results are stable per seed instead of re-randomizing
 * on every render.
 */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pick a deterministic item from a list given a seed. */
export function seededPick<T>(list: T[], seed: string): T {
  const r = seededRandom(seed)();
  return list[Math.floor(r * list.length) % list.length] as T;
}

/** Start (local) of the week containing `ms` — weeks start Monday. */
export function weekStart(ms: number): number {
  const d = new Date(ms);
  const day = (d.getDay() + 6) % 7; // Monday = 0
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day).getTime();
}

/** Hour of day (0-23) in local time. */
export function hourOfDay(ms: number): number {
  return new Date(ms).getHours();
}
