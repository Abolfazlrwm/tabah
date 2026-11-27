/**
 * Shared test helpers: in-memory StorageLike + deterministic clock.
 */

import type { StorageLike } from '../src/core/storage';

export class FakeStorage implements StorageLike {
  private map = new Map<string, unknown>();
  async get(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    if (keys === null || keys === undefined) {
      for (const [k, v] of this.map) out[k] = v;
      return out;
    }
    const wanted = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys);
    for (const k of wanted) if (this.map.has(k)) out[k] = this.map.get(k);
    return out;
  }
  async set(items: Record<string, unknown>): Promise<void> {
    for (const [k, v] of Object.entries(items)) this.map.set(k, v);
  }
  async remove(keys: string | string[]): Promise<void> {
    for (const k of Array.isArray(keys) ? keys : [keys]) this.map.delete(k);
  }
  dump(): Record<string, unknown> {
    return Object.fromEntries(this.map);
  }
}

/** Deterministic clock you can advance manually. */
export class FakeClock {
  private current: number;
  constructor(start: number) {
    this.current = start;
  }
  now = (): number => this.current;
  advance(ms: number): void {
    this.current += ms;
  }
  set(ms: number): void {
    this.current = ms;
  }
}

/** Local-time helper: epoch ms for Y-M-D h:m in the TEST machine's timezone. */
export function localTime(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
): number {
  return new Date(year, month - 1, day, hour, minute, second, 0).getTime();
}
