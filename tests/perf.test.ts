/**
 * TABAH! — algorithmic latency floors (the "perf budget" gate).
 *
 * The bundle budget caps how BIG the code is; these budgets cap how SLOW the
 * engine may get on realistic data — 400 retained days × 100 domains (the
 * storage-hygiene ceiling, ~40k domain-day records). The ceilings are set at
 * 15–30× the locally observed cost so they never flake on slow CI runners,
 * while any accidental O(n²) (which costs 100×+) fails the build loudly.
 * Observed times are printed so regressions are visible in the CI log even
 * when they stay under budget.
 */
import { describe, expect, it } from 'vitest';
import { defaultData, defaultProfile, defaultSettings, migrateData, pruneOldDays, validateData } from '../src/core/storage';
import { aggregateRange, trailingDayKeys } from '../src/core/aggregations';
import { dayKey, prevDayKey, splitAcrossDays } from '../src/core/time';
import { runGamification } from '../src/core/gamification/engine';
import { buildImportPreview } from '../src/core/transfer';
import type { DayStats, DomainStats, TabahData } from '../src/core/types';

// ---------------------------------------------------------------------------
// Deterministic dataset — seeded PRNG, no randomness across runs
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `today` is derived from the clock so the dataset stays consistent in any TZ. */
const TODAY = dayKey(new Date(2026, 11, 5, 12).getTime());
const RETAINED_DAYS = 400; // must match MAX_RETAINED_DAYS — the real worst case
const DOMAINS_PER_DAY = 100;

function buildHistory(dayCount: number, domainsPerDay: number): Record<string, DayStats> {
  const rand = mulberry32(20261205);
  const days: Record<string, DayStats> = {};
  let key = TODAY;
  for (let d = 0; d < dayCount; d++) {
    const byDomain: Record<string, DomainStats> = {};
    let total = 0;
    for (let i = 0; i < domainsPerDay; i++) {
      const domain = `site${i}.example.com`;
      const ms = 30_000 + Math.floor(rand() * 7_200_000); // 30s … 2h
      const visits = 1 + Math.floor(rand() * 40);
      const firstVisit = 1_764_000_000_000 + Math.floor(rand() * 86_400_000);
      byDomain[domain] = { domain, ms, visits, firstVisit, lastVisit: firstVisit + 3_600_000 };
      total += ms;
    }
    days[key] = { date: key, totalMs: total, visitCount: domainsPerDay * 5, byDomain };
    key = prevDayKey(key);
  }
  return days;
}

const history = buildHistory(RETAINED_DAYS, DOMAINS_PER_DAY);
const yearAgo = (() => {
  let k = TODAY;
  for (let i = 0; i < 364; i++) k = prevDayKey(k);
  return k;
})();
/** A v1-shaped copy of the full history — the real "upgrade a year of data" load. */
const v1FullStore = { ...defaultData(), days: history, version: 1, profile: defaultProfile(), settings: defaultSettings() } as unknown as TabahData;
/** A 300-day × 40-domain export — real-world size, safely under the 5 MB import cap. */
const v1ExportJson = JSON.stringify({
  app: 'tabah',
  version: 1,
  exportedAt: 1_764_000_000_000,
  days: buildHistory(300, 40),
  profile: defaultProfile(),
  settings: defaultSettings(),
});

function budget(label: string, fn: () => void, limitMs: number): void {
  fn(); // warm-up: JIT, module caches — we budget steady-state, not cold start
  const t0 = performance.now();
  fn();
  const took = performance.now() - t0;
  // Timings are the point of this suite — surfacing them in the run log is intentional.
  // eslint-disable-next-line no-console
  console.log(`perf: ${label} — ${took.toFixed(1)}ms (budget ${limitMs}ms)`);
  expect(took).toBeLessThanOrEqual(limitMs);
}

// ---------------------------------------------------------------------------

describe('perf floors on 400 days × 100 domains', () => {
  it('dataset sanity: 400 days, 40,000 domain-day records', () => {
    expect(Object.keys(history).length).toBe(RETAINED_DAYS);
    expect(Object.values(history).reduce((s, d) => s + Object.keys(d.byDomain).length, 0)).toBe(
      RETAINED_DAYS * DOMAINS_PER_DAY,
    );
  });

  it('migrateData upgrades a full v1 store (validate + chain + stamp)', () => {
    budget('migrateData on full store', () => void migrateData(v1FullStore), 600);
  });

  it('validateData repairs a full store (the every-load sanitization path)', () => {
    budget('validateData on full store', () => void validateData(v1FullStore), 400);
  });

  it('aggregateRange spans a full year of history', () => {
    budget('aggregateRange over 365 days', () => void aggregateRange(history, yearAgo, TODAY), 120);
  });

  it('trailingDayKeys walks the full retention window', () => {
    budget('trailingDayKeys(400)', () => void trailingDayKeys(TODAY, RETAINED_DAYS), 25);
  });

  it('pruneOldDays sorts + prunes at the retention ceiling', () => {
    budget('pruneOldDays(→300) + retention no-op', () => {
      pruneOldDays({ ...history }, TODAY, 300); // copy: prune mutates its argument
      pruneOldDays(history, TODAY, RETAINED_DAYS); // no-op at exactly the ceiling
    }, 60);
  });

  it('day math throughput: 20k dayKey + 5k splitAcrossDays', () => {
    const t0 = new Date(2026, 11, 5, 12).getTime();
    budget('dayKey ×20k + splitAcrossDays ×5k', () => {
      for (let i = 0; i < 20_000; i++) void dayKey(t0 + i * 60_000);
      for (let i = 0; i < 5_000; i++) void splitAcrossDays(t0, 86_400_000);
    }, 200);
  });

  it('runGamification over a year of history (the post-flush path)', () => {
    const now = new Date(2026, 11, 5, 12).getTime();
    budget('runGamification on full history', () => {
      runGamification({ ...defaultData(), days: history, profile: defaultProfile(), settings: defaultSettings() }, now);
    }, 250);
  });

  it('buildImportPreview validates a 300-day export (the import path)', () => {
    expect(v1ExportJson.length).toBeLessThan(5 * 1024 * 1024); // under MAX_IMPORT_BYTES
    budget('buildImportPreview on 300×40 export', () => void buildImportPreview(v1ExportJson), 900);
  });
});
