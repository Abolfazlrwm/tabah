/**
 * TABAH! — bundle budget gate.
 *
 * Pins the v1.4.0 bundle measurements as hard ceilings (gzip sizes, with
 * headroom). A feature that bloats the popup, the service worker or the
 * dashboard chunk fails CI here — before it ships to users.
 *
 * Run: npm run budget   (after npm run build)
 *
 * Raised in v1.12.0 (hour-by-hour rhythm), measured, not guessed:
 *   - background.js 12 → 13 KB: hourly bucketing in the tracker and the
 *     hour-bucket sanitizer took the worker from 11.9 to 12.2 KB gz.
 *   - global 75 → 76 KB: the rhythm aggregation and its English strings
 *     ship in the shared chunk (74.3 → 74.9 KB gz), leaving no headroom.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const ASSETS = 'dist/assets';
const BUDGETS = [
  { pattern: /^popup-.*\.js$/, maxKB: 8, note: 'popup entry — must stay tiny, zero charts' },
  { pattern: /^global-.*\.js$/, maxKB: 76, note: 'shared react/zustand/lucide chunk' },
  { pattern: /^dashboard-.*\.js$/, maxKB: 140, note: 'dashboard app + recharts' },
  { pattern: /^pack-fa-.*\.js$/, maxKB: 12, note: 'Persian text pack — loaded only in Persian sessions' },
  { pattern: /^background\.js$/, path: 'dist/background.js', maxKB: 13, note: 'self-contained MV3 service worker' },
];
const TOTAL_BUDGET_KB = 250;

const failures = [];
const rows = [];
let totalKB = 0;

for (const budget of BUDGETS) {
  const file = budget.path
    ? budget.path
    : join(ASSETS, readdirSync(ASSETS).find((f) => budget.pattern.test(f)) ?? `MISSING-${budget.pattern.source}`);
  let gzKB;
  try {
    gzKB = gzipSync(readFileSync(file)).length / 1024;
  } catch {
    failures.push(`required bundle file missing: ${file}`);
    continue;
  }
  totalKB += gzKB;
  const ok = gzKB <= budget.maxKB;
  rows.push(`${ok ? 'PASS' : 'FAIL'}  ${file.padEnd(38)} ${gzKB.toFixed(1).padStart(7)} KB gz / ${budget.maxKB} KB — ${budget.note}`);
  if (!ok) failures.push(`${file}: ${gzKB.toFixed(1)} KB gz exceeds budget ${budget.maxKB} KB`);
}

// everything else that ships (e.g. future lazy chunks) still counts against the total
for (const f of readdirSync(ASSETS)) {
  if (!f.endsWith('.js')) continue;
  if (BUDGETS.some((b) => !b.path && b.pattern.test(f))) continue;
  totalKB += gzipSync(readFileSync(join(ASSETS, f))).length / 1024;
}
totalKB += gzipSync(readFileSync('dist/background.js')).length / 1024;

rows.push(`${totalKB <= TOTAL_BUDGET_KB ? 'PASS' : 'FAIL'}  ${'(total JS shipped)'.padEnd(38)} ${totalKB.toFixed(1).padStart(7)} KB gz / ${TOTAL_BUDGET_KB} KB`);
if (totalKB > TOTAL_BUDGET_KB) failures.push(`total JS ${totalKB.toFixed(1)} KB gz exceeds budget ${TOTAL_BUDGET_KB} KB`);

console.log('=== bundle budget (gzip) ===');
for (const r of rows) console.log(r);

if (failures.length > 0) {
  console.error(`\nbudget FAILED: ${failures.length} breach(es)`);
  for (const f of failures) console.error('  -', f);
  process.exit(1);
}
console.log('\nbudget PASSED — every shipped chunk is within its ceiling');
