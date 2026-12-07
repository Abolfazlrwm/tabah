/**
 * TABAH! — statistics export & validated import.
 *
 * Export produces a self-describing JSON bundle (`ExportBundle`). Import runs
 * a STRICT validation pass first (`buildImportPreview`) and only afterwards
 * applies the data. Anything malformed, hostile or from another app is
 * rejected with a readable error — no partial writes.
 */

import type { ExportBundle, ImportMode, ImportPreview, TabahData } from './types';
import { migrateData, sanitizeDay } from './storage';
import { dayStart, earliestKnown } from './time';

/** 5 MB — far beyond any real export. Exported so the UI can reject before reading. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
/** Longest possible local day (25h DST fall-back) — same ceiling as storage. */
const MAX_DAY_MS = 25 * 3_600_000;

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
  const empty: ImportPreview = {
    valid: false,
    dayCount: 0,
    daySpan: null,
    totalMs: 0,
    exportDate: null,
    importedVersion: null,
  };
  if (raw.length > MAX_IMPORT_BYTES) {
    return { ...empty, error: 'File is too large to be a TABAH! export.', errorCode: 'tooLarge' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...empty, error: 'Not a valid JSON file.', errorCode: 'notJson' };
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return { ...empty, error: 'Unexpected file structure.', errorCode: 'badStructure' };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj['app'] !== 'tabah') {
    return { ...empty, error: 'This file was not exported by TABAH!', errorCode: 'notTabah' };
  }
  const version = typeof obj['version'] === 'number' ? obj['version'] : null;
  const daysRaw = obj['days'];
  if (typeof daysRaw !== 'object' || daysRaw === null) {
    return { ...empty, error: 'Missing usage data.', errorCode: 'noDays' };
  }

  const days: NonNullable<ExportBundle['days']> = {};
  let totalMs = 0;
  let minDate: string | null = null;
  let maxDate: string | null = null;
  for (const [key, value] of Object.entries(daysRaw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) {
      return {
        ...empty,
        error: `Invalid day key in export: "${key}".`,
        errorCode: 'badDayKey',
        errorDetail: key,
      };
    }
    const day = sanitizeDay(value, key);
    // Unusable OR content-less entries (garbage repaired to zeros) are
    // rejected outright — imports must carry real data, not phantom days.
    if (!day || (day.totalMs <= 0 && day.visitCount <= 0)) {
      return {
        ...empty,
        error: `Invalid or empty usage data for ${key}.`,
        errorCode: 'badDay',
        errorDetail: key,
      };
    }
    days[key] = day;
    totalMs += day.totalMs;
    if (minDate === null || key < minDate) minDate = key;
    if (maxDate === null || key > maxDate) maxDate = key;
  }

  // Profile and settings are not checked here: they are always repaired to
  // known shapes on the apply path (sanitizeExportBundle), never rejected.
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
 * Defense-in-depth for the apply path: `buildImportPreview` gates the UX, but
 * `applyImport` must never trust a bundle it did not build. This runs the SAME
 * validate + migrate chain the live store uses — so an export produced by an
 * OLDER schema version is upgraded on its way in, and a hand-edited or
 * hostile file is repaired to known shapes before it can touch live data.
 */
export function sanitizeExportBundle(raw: unknown, now: number = Date.now()): ExportBundle | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (obj['app'] !== 'tabah') return null;
  const migrated = migrateData(
    {
      version: typeof obj['version'] === 'number' ? obj['version'] : 0,
      days: obj['days'] ?? {},
      profile: obj['profile'] ?? {},
      settings: obj['settings'] ?? {},
      meta: { installedAt: 0, lastWriteAt: 0 },
    },
    now,
  );
  return {
    app: 'tabah',
    version: migrated.version,
    exportedAt: typeof obj['exportedAt'] === 'number' ? obj['exportedAt'] : 0,
    days: migrated.days,
    profile: migrated.profile,
    settings: migrated.settings,
  };
}

/**
 * Apply a previously validated bundle onto live data.
 * - `replace`: wipe days + profile, adopt the imported ones (settings stay).
 * - `merge`:   additively merge day stats; profile takes the richer values.
 * Returns the number of day keys written.
 */
export function applyImport(data: TabahData, bundle: ExportBundle, mode: ImportMode): number {
  // Idempotent re-validation: bundles that already came through
  // sanitizeExportBundle pass unchanged; anything else is repaired first.
  const safe = sanitizeExportBundle(bundle);
  if (!safe) throw new Error('Invalid TABAH! export bundle.');
  const imported = safe;

  if (mode === 'replace') {
    data.days = imported.days;
    data.profile = imported.profile;
    data.meta.importedAt = Date.now();
    return Object.keys(data.days).length;
  }

  for (const [key, day] of Object.entries(imported.days)) {
    const existing = data.days[key];
    if (!existing) {
      data.days[key] = day;
      continue;
    }
    for (const [domain, site] of Object.entries(day.byDomain)) {
      const cur = existing.byDomain[domain];
      if (!cur) {
        existing.byDomain[domain] = site;
        continue;
      }
      // Time merges by max; the hours must describe the side whose time is kept.
      if (site.ms > cur.ms) {
        cur.ms = site.ms;
        if (site.hours) cur.hours = site.hours;
        else delete cur.hours;
      }
      cur.visits = Math.max(cur.visits, site.visits);
      cur.firstVisit = earliestKnown(cur.firstVisit, site.firstVisit);
      cur.lastVisit = Math.max(cur.lastVisit, site.lastVisit);
    }
    // Per-site values merge by max, so the day total must be at least the sum
    // of its merged sites — max(local total, imported total) alone could be
    // SMALLER than that when each side has sites the other lacks.
    const sites = Object.values(existing.byDomain);
    const siteMs = sites.reduce((sum, site) => sum + site.ms, 0);
    const siteVisits = sites.reduce((sum, site) => sum + site.visits, 0);
    existing.totalMs = Math.min(MAX_DAY_MS, Math.max(existing.totalMs, day.totalMs, siteMs));
    existing.visitCount = Math.max(existing.visitCount, day.visitCount, siteVisits);
  }

  // Profile merge: keep the most "lived-in" values.
  data.profile.xp = Math.max(data.profile.xp, imported.profile.xp);
  data.profile.streak.best = Math.max(data.profile.streak.best, imported.profile.streak.best);
  data.profile.streak.current = Math.max(
    data.profile.streak.current,
    imported.profile.streak.current,
  );
  if (
    imported.profile.streak.lastActiveDay &&
    (!data.profile.streak.lastActiveDay ||
      dayStart(imported.profile.streak.lastActiveDay) > dayStart(data.profile.streak.lastActiveDay))
  ) {
    data.profile.streak.lastActiveDay = imported.profile.streak.lastActiveDay;
  }
  for (const [id, state] of Object.entries(imported.profile.achievements)) {
    const cur = data.profile.achievements[id];
    if (!cur || cur.unlockedAt > state.unlockedAt) data.profile.achievements[id] = state;
  }
  data.meta.importedAt = Date.now();
  return Object.keys(data.days).length;
}
