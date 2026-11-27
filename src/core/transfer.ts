/**
 * TABAH! — statistics export & validated import.
 *
 * Export produces a self-describing JSON bundle (`ExportBundle`). Import runs
 * a STRICT validation pass first (`buildImportPreview`) and only afterwards
 * applies the data. Anything malformed, hostile or from another app is
 * rejected with a readable error — no partial writes.
 */

import type { ExportBundle, ImportMode, ImportPreview, TabahData } from './types';
import { sanitizeDay, validateData } from './storage';
import { dayStart } from './time';

const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB — far beyond any real export

export function buildExportBundle(data: TabahData): ExportBundle {
  return {
    app: 'tabah',
    version: data.version,
    exportedAt: Date.now(),
    days: data.days,
    profile: data.profile,
    settings: data.settings,
  };
}

export function exportFilename(now: number = Date.now()): string {
  const d = new Date(now);
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `tabah-stats-${stamp}.json`;
}

// ---------------------------------------------------------------------------
// Import validation
// ---------------------------------------------------------------------------

/** Parse + validate raw JSON into a preview. Never mutates live data. */
export function buildImportPreview(raw: string): ImportPreview {
  const empty: ImportPreview = { valid: false, dayCount: 0, daySpan: null, totalMs: 0, exportDate: null, importedVersion: null };
  if (raw.length > MAX_IMPORT_BYTES) {
    return { ...empty, error: 'File is too large to be a TABAH! export.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...empty, error: 'Not a valid JSON file.' };
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return { ...empty, error: 'Unexpected file structure.' };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj['app'] !== 'tabah') {
    return { ...empty, error: 'This file was not exported by TABAH!.' };
  }
  const version = typeof obj['version'] === 'number' ? obj['version'] : null;
  const daysRaw = obj['days'];
  if (typeof daysRaw !== 'object' || daysRaw === null) {
    return { ...empty, error: 'Missing usage data.' };
  }

  const days: NonNullable<ExportBundle['days']> = {};
  let totalMs = 0;
  let minDate: string | null = null;
  let maxDate: string | null = null;
  for (const [key, value] of Object.entries(daysRaw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) {
      return { ...empty, error: `Invalid day key in export: "${key}".` };
    }
    const day = sanitizeDay(value, key);
    // Unusable OR content-less entries (garbage repaired to zeros) are
    // rejected outright — imports must carry real data, not phantom days.
    if (!day || (day.totalMs <= 0 && day.visitCount <= 0)) {
      return { ...empty, error: `Invalid or empty usage data for ${key}.` };
    }
    days[key] = day;
    totalMs += day.totalMs;
    if (minDate === null || key < minDate) minDate = key;
    if (maxDate === null || key > maxDate) maxDate = key;
  }

  const validated = validateData({
    version: version ?? 0,
    days,
    profile: obj['profile'],
    settings: obj['settings'],
    meta: { installedAt: 0, lastWriteAt: 0 },
  });
  if (!validated) return { ...empty, error: 'Profile or settings data is corrupted.' };

  return {
    valid: true,
    dayCount: Object.keys(days).length,
    daySpan: minDate && maxDate ? { from: minDate, to: maxDate } : null,
    totalMs,
    exportDate: typeof obj['exportedAt'] === 'number' ? obj['exportedAt'] : null,
    importedVersion: version,
  };
}

/**
 * Apply a previously validated bundle onto live data.
 * - `replace`: wipe days + profile, adopt the imported ones (settings stay).
 * - `merge`:   additively merge day stats; profile takes the richer values.
 * Returns the number of day keys written.
 */
export function applyImport(data: TabahData, bundle: ExportBundle, mode: ImportMode): number {
  if (mode === 'replace') {
    data.days = bundle.days;
    data.profile = bundle.profile;
    data.meta.importedAt = Date.now();
    return Object.keys(data.days).length;
  }

  for (const [key, day] of Object.entries(bundle.days)) {
    const existing = data.days[key];
    if (!existing) {
      data.days[key] = day;
      continue;
    }
    existing.totalMs = Math.max(existing.totalMs, day.totalMs);
    existing.visitCount = Math.max(existing.visitCount, day.visitCount);
    for (const [domain, site] of Object.entries(day.byDomain)) {
      const cur = existing.byDomain[domain];
      if (!cur) {
        existing.byDomain[domain] = site;
        continue;
      }
      cur.ms = Math.max(cur.ms, site.ms);
      cur.visits = Math.max(cur.visits, site.visits);
      cur.firstVisit = cur.firstVisit > 0 ? Math.min(cur.firstVisit, site.firstVisit) : site.firstVisit;
      cur.lastVisit = Math.max(cur.lastVisit, site.lastVisit);
    }
  }

  // Profile merge: keep the most "lived-in" values.
  data.profile.xp = Math.max(data.profile.xp, bundle.profile.xp);
  data.profile.streak.best = Math.max(data.profile.streak.best, bundle.profile.streak.best);
  data.profile.streak.current = Math.max(data.profile.streak.current, bundle.profile.streak.current);
  if (
    bundle.profile.streak.lastActiveDay &&
    (!data.profile.streak.lastActiveDay ||
      dayStart(bundle.profile.streak.lastActiveDay) > dayStart(data.profile.streak.lastActiveDay))
  ) {
    data.profile.streak.lastActiveDay = bundle.profile.streak.lastActiveDay;
  }
  for (const [id, state] of Object.entries(bundle.profile.achievements)) {
    const cur = data.profile.achievements[id];
    if (!cur || cur.unlockedAt > state.unlockedAt) data.profile.achievements[id] = state;
  }
  data.meta.importedAt = Date.now();
  return Object.keys(data.days).length;
}
