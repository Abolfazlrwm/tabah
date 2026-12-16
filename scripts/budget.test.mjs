import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const script = fileURLToPath(new URL('./budget.mjs', import.meta.url));

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'tabah-budget-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const sizes = new Map();
  function add(name, content) {
    const path = join(cwd, 'dist', name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    sizes.set(name, gzipSync(content).length);
  }
  for (const entry of ['popup', 'global', 'dashboard', 'pack-fa']) {
    add(`assets/${entry}-one.js`, 'console.log(1)');
  }
  add('background.js', randomBytes(4096));
  function run() {
    const result = spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
    assert.ifError(result.error);
    return result;
  }
  return { add, cwd, sizes, run };
}

test('counts the worker, additional entries and nested lazy chunks exactly once', (t) => {
  const { add, run, sizes } = fixture(t);
  add('assets/popup-two.js', randomBytes(1400));
  add('assets/lazy/chart.js', randomBytes(2300));
  add('assets/theme.css', randomBytes(3000));
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const expectedBytes = [...sizes].reduce(
    (total, [name, bytes]) => total + (name.endsWith('.js') ? bytes : 0),
    0,
  );
  const reported = result.stdout.match(/\(total JS shipped\)\s+([\d.]+) KB gz/);
  assert.equal(reported?.[1], (expectedBytes / 1024).toFixed(1));
});

test('a second file cannot hide a breach of the entry budget', (t) => {
  const { add, run } = fixture(t);
  add('assets/popup-one.js', randomBytes(5000));
  add('assets/popup-two.js', randomBytes(5000));
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /popup.*exceeds budget 8 KB/);
});

test('a missing worker reports a breach instead of crashing the process', (t) => {
  const { cwd, run } = fixture(t);
  rmSync(join(cwd, 'dist', 'background.js'));
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /required bundle file missing: .*background\.js/);
  assert.doesNotMatch(result.stderr, /ENOENT/);
});

test('unclassified JavaScript still trips the total ceiling', (t) => {
  const { add, run } = fixture(t);
  add('assets/lazy/new-feature.js', randomBytes(260 * 1024));
  const result = run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /total JS .*exceeds budget 250 KB/);
});
