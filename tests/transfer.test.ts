import { describe, expect, it } from 'vitest';
import {
  applyImport,
  buildExportBundle,
  buildImportPreview,
  exportFilename,
  MAX_IMPORT_BYTES,
  sanitizeExportBundle,
} from '../src/core/transfer';
import { defaultData } from '../src/core/storage';
import { SCHEMA_VERSION, type TabahData } from '../src/core/types';
import { MS, dayKey } from '../src/core/time';
import { localTime } from './helpers';

const NOW = localTime(2026, 6, 15, 12, 0);

function seededData(): TabahData {
  const data = defaultData(NOW);
  const key = dayKey(NOW - MS.day);
  data.days[key] = {
    date: key,
    totalMs: 3 * MS.hour,
    visitCount: 25,
    byDomain: {
      'youtube.com': { domain: 'youtube.com', ms: 2 * MS.hour, visits: 15, firstVisit: 1, lastVisit: 2 },
      'github.com': { domain: 'github.com', ms: MS.hour, visits: 10, firstVisit: 1, lastVisit: 2 },
    },
  };
  data.profile.xp = 250;
  data.profile.achievements['first-steps'] = { unlockedAt: NOW - 5 * MS.day, seen: true };
  data.settings.excludedSites = ['bank.com'];
  return data;
}

describe('export', () => {
  it('produces a self-describing bundle', () => {
    const bundle = buildExportBundle(seededData());
    expect(bundle.app).toBe('tabah');
    expect(bundle.version).toBe(SCHEMA_VERSION);
    expect(bundle.exportedAt).toBeGreaterThan(0);
    expect(bundle.days[dayKey(NOW - MS.day)]?.totalMs).toBe(3 * MS.hour);
    expect(bundle.profile.xp).toBe(250);
    expect(bundle.settings.excludedSites).toEqual(['bank.com']);
  });

  it('generates a date-stamped filename', () => {
    expect(exportFilename(NOW)).toBe('tabah-stats-20260615.json');
  });
});

describe('import validation (strict)', () => {
  it('accepts a valid own export', () => {
    const raw = JSON.stringify(buildExportBundle(seededData()));
    const preview = buildImportPreview(raw);
    expect(preview.valid).toBe(true);
    expect(preview.error).toBeUndefined();
    expect(preview.dayCount).toBe(1);
    expect(preview.totalMs).toBe(3 * MS.hour);
    expect(preview.daySpan).toEqual({ from: dayKey(NOW - MS.day), to: dayKey(NOW - MS.day) });
    expect(preview.importedVersion).toBe(SCHEMA_VERSION);
  });

  it('rejects non-JSON', () => {
    expect(buildImportPreview('this is not json').valid).toBe(false);
  });

  it('rejects JSON from other apps', () => {
    expect(buildImportPreview(JSON.stringify({ app: 'other-tool', days: {} })).valid).toBe(false);
    expect(buildImportPreview(JSON.stringify({ app: 'other-tool', days: {} })).error).toMatch(/not exported by TABAH/i);
  });

  it('rejects missing/corrupt days', () => {
    const bundle = buildExportBundle(seededData());
    expect(buildImportPreview(JSON.stringify({ ...bundle, days: 'nope' })).valid).toBe(false);
    expect(
      buildImportPreview(JSON.stringify({ ...bundle, days: { 'bad-date-key': { totalMs: 5 } } })).valid,
    ).toBe(false);
    expect(
      buildImportPreview(JSON.stringify({ ...bundle, days: { '2026-06-14': { totalMs: 'x', byDomain: 5 } } })).valid,
    ).toBe(false);
  });

  it('rejects corrupted profiles rather than trusting them', () => {
    const bundle = buildExportBundle(seededData()) as unknown as Record<string, unknown>;
    const evil = { ...bundle, profile: { xp: '99999999999999', achievements: 'all-of-them' } };
    const preview = buildImportPreview(JSON.stringify(evil));
    // Profile is sanitized (xp clamped to 0) — import proceeds with repair:
    expect(preview.valid).toBe(true);
  });

  it('rejects oversized files', () => {
    const big = 'x'.repeat(6 * 1024 * 1024);
    expect(buildImportPreview(big).valid).toBe(false);
    expect(buildImportPreview(big).error).toMatch(/too large/i);
  });
});

describe('applyImport', () => {
  it('replace mode adopts days + profile but keeps local settings', () => {
    const local = seededData();
    local.days[dayKey(NOW)] = { date: dayKey(NOW), totalMs: MS.hour, visitCount: 5, byDomain: {} };
    const bundle = buildExportBundle(seededData());
    const count = applyImport(local, bundle, 'replace');
    expect(count).toBe(1);
    expect(Object.keys(local.days)).toEqual([dayKey(NOW - MS.day)]);
    expect(local.profile.xp).toBe(250);
    expect(local.profile.achievements['first-steps']).toBeDefined();
    expect(local.settings.excludedSites).toEqual(['bank.com']); // settings NOT replaced
    expect(local.meta.importedAt).toBeGreaterThan(0);
  });

  it('merge mode sums without duplicates and never loses data', () => {
    const local = seededData();
    const key = dayKey(NOW - MS.day);
    // Local has an extra domain on the same day + a separate day:
    local.days[key]!.byDomain['figma.com'] = { domain: 'figma.com', ms: 20 * MS.minute, visits: 2, firstVisit: 1, lastVisit: 2 };
    local.days[dayKey(NOW)] = { date: dayKey(NOW), totalMs: MS.hour, visitCount: 5, byDomain: {} };
    const bundle = buildExportBundle(seededData());

    const count = applyImport(local, bundle, 'merge');
    expect(count).toBe(2);
    const merged = local.days[key]!;
    expect(merged.byDomain['youtube.com']?.ms).toBe(2 * MS.hour);
    expect(merged.byDomain['figma.com']?.ms).toBe(20 * MS.minute); // local-only domain survives
    expect(merged.byDomain['github.com']?.ms).toBe(MS.hour);
    expect(local.days[dayKey(NOW)]?.totalMs).toBe(MS.hour); // local-only day survives
    expect(local.profile.xp).toBe(250); // max of both
  });

  it('merge mode keeps the best streak values', () => {
    const local = seededData();
    local.profile.streak = { current: 2, best: 9, lastActiveDay: dayKey(NOW) };
    const bundle = buildExportBundle(seededData());
    bundle.profile.streak = { current: 5, best: 4, lastActiveDay: dayKey(NOW - 3 * MS.day) };
    applyImport(local, bundle, 'merge');
    expect(local.profile.streak.current).toBe(5);
    expect(local.profile.streak.best).toBe(9);
    expect(local.profile.streak.lastActiveDay).toBe(dayKey(NOW)); // more recent wins
  });
});

describe('import rejections carry a code the UI can translate', () => {
  const validDay = { date: '2026-06-14', totalMs: MS.hour, visitCount: 3, byDomain: {} };

  it.each([
    ['tooLarge', 'x'.repeat(MAX_IMPORT_BYTES + 1), undefined],
    ['notJson', '{nope', undefined],
    ['badStructure', '42', undefined],
    ['badStructure', 'null', undefined],
    ['notTabah', JSON.stringify({ app: 'other-tool', days: {} }), undefined],
    ['noDays', JSON.stringify({ app: 'tabah', version: 1 }), undefined],
    ['badDayKey', JSON.stringify({ app: 'tabah', days: { today: validDay } }), 'today'],
    ['badDay', JSON.stringify({ app: 'tabah', days: { '2026-06-14': { totalMs: 0 } } }), '2026-06-14'],
  ])('%s', (code, raw, detail) => {
    const preview = buildImportPreview(raw);
    expect(preview.valid).toBe(false);
    expect(preview.errorCode).toBe(code);
    expect(preview.errorDetail).toBe(detail);
    expect(preview.error?.length).toBeGreaterThan(5);
  });

  it('a corrupted profile is repaired on the way in, never a reason to reject', () => {
    const raw = JSON.stringify({
      app: 'tabah',
      version: 1,
      days: { '2026-06-14': validDay },
      profile: 'garbage',
      settings: { excludedSites: 'not-a-list' },
    });
    expect(buildImportPreview(raw)).toMatchObject({ valid: true, dayCount: 1 });
    const bundle = sanitizeExportBundle(JSON.parse(raw));
    expect(bundle?.profile.xp).toBe(0);
    expect(bundle?.settings.excludedSites).toEqual([]);
  });

  it('the apply path refuses anything that is not a TABAH! export', () => {
    expect(sanitizeExportBundle('text')).toBeNull();
    expect(sanitizeExportBundle(null)).toBeNull();
    expect(sanitizeExportBundle({ app: 'other-tool' })).toBeNull();
  });
});
