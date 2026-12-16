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
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, basename } from 'node:path/posix';

const ASSETS = 'dist/assets';
const BUDGETS = [
  { pattern: /^popup-.*\.js$/, maxKB: 8, note: 'popup entry — must stay tiny, zero charts' },
  { pattern: /^global-.*\.js$/, maxKB: 76, note: 'shared react/zustand/lucide chunk' },
  { pattern: /^dashboard-.*\.js$/, maxKB: 140, note: 'dashboard app + recharts' },
  { pattern: /^pack-fa-.*\.js$/, maxKB: 12, note: 'Persian text pack — loaded only in Persian sessions' },
  { path: 'dist/background.js', maxKB: 13, note: 'self-contained MV3 service worker' },
];
const TOTAL_BUDGET_KB = 250;

// Measure the shipped tree once, including lazy chunks outside the expected groups.
// Use forward slashes for comparisons and diagnostics on every platform.
function measure(dir) {
  const entries = readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return measure(path);
    if (!entry.isFile() || !entry.name.endsWith('.js')) return [];
    return [{ path, bytes: gzipSync(readFileSync(path)).length }];
  });
}

const files = existsSync('dist') ? measure('dist') : [];
const failures = [];
const rows = [];

function check(label, matches, limit, note) {
  const bytes = matches.reduce((sum, file) => sum + file.bytes, 0);
  const kb = bytes / 1024;
  const ok = kb <= limit;
  rows.push(
    `${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(38)} ${kb.toFixed(1).padStart(7)} KB gz / ${limit} KB` +
      (note ? ` — ${note}` : ''),
  );
  if (!ok) failures.push(`${label}: ${kb.toFixed(1)} KB gz exceeds budget ${limit} KB`);
}

for (const budget of BUDGETS) {
  const matches = files.filter(({ path }) =>
    budget.path
      ? path === budget.path
      : dirname(path) === ASSETS && budget.pattern.test(basename(path)),
  );
  if (matches.length === 0) {
    failures.push(`required bundle file missing: ${budget.path ?? budget.pattern.source}`);
    continue;
  }
  // Keep one ceiling per logical entry, even if a build emits multiple matching files.
  const label = matches.map((file) => file.path).join(' + ');
  check(label, matches, budget.maxKB, budget.note);
}
check('(total JS shipped)', files, TOTAL_BUDGET_KB);

console.log('=== bundle budget (gzip) ===');
for (const r of rows) console.log(r);

if (failures.length > 0) {
  console.error(`\nbudget FAILED: ${failures.length} breach(es)`);
  for (const f of failures) console.error('  -', f);
  process.exit(1);
}
console.log('\nbudget PASSED — all entry and total ceilings respected');
