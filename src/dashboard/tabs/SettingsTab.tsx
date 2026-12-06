/**
 * TABAH! — Settings tab: tracking prefs, exclusions, roasts, data controls, privacy.
 * All destructive actions require confirmation; import runs strict validation.
 */

import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Eye,
  FileJson,
  Info,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { Button, Card, Chip, ConfirmDialog, SectionTitle, Toggle } from '../../components/ui';
import type { ImportPreview, RoastIntensity } from '../../core/types';
import { buildImportPreview, MAX_IMPORT_BYTES } from '../../core/transfer';
import { formatDuration } from '../../core/time';
import { isExcluded, normalizeExclusionPattern } from '../../core/urls';
import { limitStatuses } from '../../core/limits';

const LIMIT_CHOICES = [15, 30, 45, 60, 90, 120, 180, 240];

export function SettingsTab() {
  const snap = useAppStore();
  const [newSite, setNewSite] = useState('');
  const [siteError, setSiteError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importRaw, setImportRaw] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('merge');
  const [importMessage, setImportMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<'import' | 'export' | null>(null);
  const [erasePast, setErasePast] = useState(false);
  const [confirmErase, setConfirmErase] = useState<string | null>(null);
  const [siteMessage, setSiteMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [limitSite, setLimitSite] = useState('');
  const [limitMinutes, setLimitMinutes] = useState(60);
  const [limitError, setLimitError] = useState<string | null>(null);
  const limitEntries = Object.entries(snap.settings.siteLimits).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  const usedToday = (pattern: string) =>
    limitStatuses(snap.today?.domains ?? [], { [pattern]: 1 })[0]?.usedMs ?? 0;

  const submitLimit = async () => {
    const ok = await snap.setSiteLimit(limitSite, limitMinutes);
    if (!ok) {
      setLimitError('Enter a valid domain or paste a link, e.g. "youtube.com".');
      return;
    }
    setLimitSite('');
  };

  const onPickFile = async (file: File | undefined) => {
    if (!file) return;
    setImportMessage(null);
    // Reject before reading: never pull a huge file into memory.
    if (file.size > MAX_IMPORT_BYTES) {
      setImportRaw(null);
      setImportPreview(null);
      setImportMessage({ ok: false, text: 'File is too large to be a TABAH! export.' });
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    const raw = await file.text();
    setImportRaw(raw);
    setImportPreview(buildImportPreview(raw));
  };

  const confirmImport = async () => {
    if (!importRaw || busy) return;
    setBusy('import');
    try {
      const result = await snap.importStats(importRaw, importMode);
      setImportMessage({ ok: result.ok, text: result.message });
    } finally {
      setBusy(null);
      setImportPreview(null);
      setImportRaw(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const runExport = async () => {
    if (busy) return;
    setBusy('export');
    try {
      const result = await snap.exportStats();
      setImportMessage({ ok: result.ok, text: result.message });
    } finally {
      setBusy(null);
    }
  };

  const excludeSite = async (pattern: string, erase: boolean) => {
    const added = await snap.addExcludedSite(pattern);
    const purged = erase ? await snap.forgetSite(pattern) : null;
    setNewSite('');
    setErasePast(false);
    if (purged && purged.hosts.length > 0) {
      setSiteMessage(
        `Excluded ${pattern} and erased ${formatDuration(purged.removedMs)} across ${purged.dayCount} day(s).`,
      );
    } else if (erase) {
      setSiteMessage(
        `${added ? 'Excluded' : 'Already excluded:'} ${pattern} — no stored history to erase.`,
      );
    } else {
      setSiteMessage(added ? `Excluded ${pattern}. Past stats are kept.` : null);
    }
  };

  const submitSite = async () => {
    setSiteError(null);
    setSiteMessage(null);
    if (!newSite.trim()) return;
    const pattern = normalizeExclusionPattern(newSite);
    if (!pattern) {
      setSiteError(
        'Enter a valid domain or URL, e.g. "bank.com", "*.google.com" or a pasted link.',
      );
      return;
    }
    const covered = isExcluded(pattern.replace(/^\*\./, ''), snap.settings.excludedSites);
    if (covered && !erasePast) {
      setSiteError(`${pattern} is already excluded.`);
      return;
    }
    if (erasePast) {
      setConfirmErase(pattern); // destructive: confirm first
      return;
    }
    await excludeSite(pattern, false);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-head font-semibold tracking-tight">Settings</h1>
        <p className="text-2xs text-muted mt-0.5">
          Everything is stored locally in your browser profile. Nothing leaves your machine.
        </p>
      </div>

      {/* Tracking */}
      <Card>
        <SectionTitle title="Tracking" />
        <div className="space-y-4">
          <Toggle
            checked={snap.settings.trackingEnabled}
            onChange={(v) => void snap.updateSettings({ trackingEnabled: v })}
            label="Track website usage"
            description="Master switch. When off, nothing is recorded and the dashboard freezes in time."
          />
          <Toggle
            checked={snap.settings.achievementNotifications}
            onChange={(v) => void snap.updateSettings({ achievementNotifications: v })}
            label="Achievement notifications"
            description="Toast when a badge unlocks (achievements themselves are always evaluated)."
          />
          <Toggle
            checked={snap.settings.countMedia}
            onChange={(v) => void snap.updateSettings({ countMedia: v })}
            label="Count video and audio as activity"
            description="Keeps the clock running while the active tab plays sound — a film or a call — even if you don't touch the mouse."
          />
          <Toggle
            checked={snap.settings.showBadge}
            onChange={(v) => void snap.updateSettings({ showBadge: v })}
            label="Show today's time on the toolbar icon"
            description="A small counter on the TABAH! icon, e.g. 2:05."
          />
        </div>
      </Card>

      {/* Exclusions */}
      <Card>
        <SectionTitle
          title="Excluded websites"
          hint="Excluded sites get zero stats, zero roasts, zero memories."
        />
        <div className="flex gap-2">
          <input
            type="text"
            value={newSite}
            onChange={(e) => {
              setNewSite(e.target.value);
              setSiteError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submitSite();
            }}
            placeholder="example.com  ·  *.google.com  ·  or paste a link"
            className="min-w-0 flex-1 rounded-tile border border-line/25 bg-surface-2/60 px-3 py-2 text-micro placeholder:text-muted/60 focus:border-primary/50 focus:outline-none"
            aria-label="Domain to exclude"
            aria-invalid={siteError ? true : undefined}
            aria-describedby={siteError ? 'exclude-error' : undefined}
          />
          <Button onClick={() => void submitSite()} disabled={!newSite.trim()}>
            Exclude
          </Button>
        </div>
        <label className="mt-2 flex items-center gap-2 text-2xs text-muted">
          <input
            type="checkbox"
            checked={erasePast}
            onChange={(e) => setErasePast(e.target.checked)}
            className="accent-current"
          />
          Also erase this site&apos;s past data (cannot be undone)
        </label>
        {siteError && (
          <p id="exclude-error" role="alert" className="text-2xs text-danger mt-2">
            {siteError}
          </p>
        )}
        {siteMessage && (
          <p role="status" className="text-2xs text-success mt-2">
            {siteMessage}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {snap.settings.excludedSites.length === 0 ? (
            <p className="text-2xs text-muted">
              No exclusions — every trackable site counts right now.
            </p>
          ) : (
            snap.settings.excludedSites.map((site) => (
              <Chip key={site} tone="danger" onRemove={() => void snap.removeExcludedSite(site)}>
                {site}
              </Chip>
            ))
          )}
        </div>
        <p className="text-2xs text-muted mt-3">
          Excluding a domain also blocks its subdomains and stops tracking it from now on. Past
          stats stay unless you tick &ldquo;erase past data&rdquo;.
        </p>
      </Card>

      {/* Daily limits */}
      <Card>
        <SectionTitle
          title="Daily limits"
          hint="A heads-up when a site eats more of your day than you planned. Nothing is blocked."
        />
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submitLimit();
          }}
        >
          <input
            type="text"
            value={limitSite}
            onChange={(e) => {
              setLimitSite(e.target.value);
              setLimitError(null);
            }}
            placeholder="youtube.com"
            className="min-w-0 flex-1 rounded-tile border border-line/25 bg-surface-2/60 px-3 py-2 text-micro placeholder:text-muted/60 focus:border-primary/50 focus:outline-none"
            aria-label="Site to limit"
            aria-invalid={limitError ? true : undefined}
            aria-describedby={limitError ? 'limit-error' : undefined}
          />
          <select
            value={limitMinutes}
            onChange={(e) => setLimitMinutes(Number(e.target.value))}
            className="rounded-tile border border-line/25 bg-surface px-2.5 py-2 text-micro"
            aria-label="Daily limit"
          >
            {LIMIT_CHOICES.map((m) => (
              <option key={m} value={m}>
                {formatDuration(m * 60_000)} a day
              </option>
            ))}
          </select>
          <Button type="submit" disabled={!limitSite.trim()}>
            Set limit
          </Button>
        </form>
        {limitError && (
          <p id="limit-error" role="alert" className="text-2xs text-danger mt-2">
            {limitError}
          </p>
        )}
        {limitEntries.length === 0 ? (
          <p className="text-2xs text-muted mt-3">
            No limits yet. Try one for the site you open &ldquo;just for a second&rdquo;.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-line/10">
            {limitEntries.map(([pattern, minutes]) => {
              const used = usedToday(pattern);
              const over = used >= minutes * 60_000;
              return (
                <li key={pattern} className="flex items-center gap-3 py-2">
                  <span className="min-w-0 flex-1 truncate text-micro font-medium">{pattern}</span>
                  <span
                    className={`text-2xs tabular-nums ${over ? 'font-semibold text-danger' : 'text-muted'}`}
                  >
                    {formatDuration(used)} of {formatDuration(minutes * 60_000)} today
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void snap.setSiteLimit(pattern, null)}
                    title={`Remove the limit for ${pattern}`}
                  >
                    Remove
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {/* Roast intensity */}
      <Card>
        <SectionTitle title="Roast intensity" hint="How hard should the tracker judge you?" />
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'gentle', label: 'Gentle', desc: 'Soft nudges' },
              { id: 'savage', label: 'Savage', desc: 'The house voice' },
              { id: 'nuclear', label: 'Nuclear', desc: 'Maximum drama' },
            ] as { id: RoastIntensity; label: string; desc: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => void snap.updateSettings({ roastIntensity: opt.id })}
              className={`rounded-tile border p-3 text-left transition-all duration-fast ${
                snap.settings.roastIntensity === opt.id
                  ? 'border-primary/50 bg-primary/15 text-primary-soft shadow-glow-sm'
                  : 'border-line/20 bg-surface-2/50 text-muted hover:text-text'
              }`}
            >
              <div className="text-micro font-semibold capitalize">{opt.label}</div>
              <div className="text-2xs mt-0.5">{opt.desc}</div>
            </button>
          ))}
        </div>
        <p className="text-2xs text-muted mt-3">
          Roasts are generated from your real numbers only — never fake statistics.
        </p>
      </Card>

      {/* Appearance */}
      <Card>
        <SectionTitle title="Appearance" />
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { id: 'dark', label: 'Dark', desc: 'Warm charcoal + coral' },
              { id: 'light', label: 'Light', desc: 'Warm paper + ink' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => void snap.updateSettings({ theme: opt.id })}
              className={`rounded-tile border p-3 text-left transition-all duration-fast ${
                snap.settings.theme === opt.id
                  ? 'border-primary/50 bg-primary/15 text-primary-soft'
                  : 'border-line/20 bg-surface-2/50 text-muted hover:text-text'
              }`}
            >
              <div className="text-micro font-semibold">{opt.label}</div>
              <div className="text-2xs mt-0.5">{opt.desc}</div>
            </button>
          ))}
        </div>
      </Card>

      {/* Data controls */}
      <Card>
        <SectionTitle title="Your data" hint="Export, import or nuke — all local, all yours." />
        <div className="flex flex-wrap gap-2">
          <Button variant="soft" onClick={() => void runExport()} disabled={busy !== null}>
            <Download size={14} /> {busy === 'export' ? 'Exporting…' : 'Export stats (JSON)'}
          </Button>
          <Button variant="soft" onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> Import stats
          </Button>
          <Button variant="danger" onClick={() => setConfirmReset(true)}>
            <Trash2 size={14} /> Reset all usage data
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => void onPickFile(e.target.files?.[0])}
            aria-hidden
          />
        </div>

        {importPreview && (
          <div className="animate-pop-in mt-4 rounded-tile border border-line/25 bg-surface-2/60 p-4">
            <div className="flex items-center gap-2 text-micro font-semibold">
              <FileJson size={15} className="text-primary-soft" />
              {importPreview.valid ? 'Valid TABAH! export found' : 'Import rejected'}
            </div>
            {importPreview.valid ? (
              <>
                <ul className="mt-2 space-y-1 text-2xs text-muted">
                  <li>
                    <span className="font-medium text-text">{importPreview.dayCount}</span> day(s)
                    of usage
                    {importPreview.daySpan && (
                      <>
                        {' '}
                        ({importPreview.daySpan.from} → {importPreview.daySpan.to})
                      </>
                    )}
                  </li>
                  <li>Tracked time inside: {formatDuration(importPreview.totalMs)}</li>
                  <li>Schema version: {importPreview.importedVersion}</li>
                  <li>
                    Exported:{' '}
                    {importPreview.exportDate
                      ? new Date(importPreview.exportDate).toLocaleString()
                      : 'unknown date'}
                  </li>
                </ul>
                <div className="mt-3 flex items-center gap-2">
                  <select
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as 'replace' | 'merge')}
                    className="rounded-tile border border-line/25 bg-surface px-2.5 py-1.5 text-2xs"
                    aria-label="Import mode"
                  >
                    <option value="merge">Merge with current data</option>
                    <option value="replace">Replace current data</option>
                  </select>
                  <Button size="sm" onClick={() => void confirmImport()} disabled={busy !== null}>
                    {busy === 'import' ? 'Importing…' : 'Import now'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setImportPreview(null);
                      setImportRaw(null);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
                {importMode === 'replace' && (
                  <p className="mt-2 flex items-start gap-1.5 text-2xs text-warning">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                    Replace mode overwrites your current days, XP and achievements. This cannot be
                    undone.
                  </p>
                )}
              </>
            ) : (
              <p className="mt-2 text-2xs text-danger">{importPreview.error}</p>
            )}
          </div>
        )}

        {importMessage && (
          <p
            role={importMessage.ok ? 'status' : 'alert'}
            className={`mt-3 text-2xs ${importMessage.ok ? 'text-success' : 'text-danger'}`}
          >
            {importMessage.text}
          </p>
        )}

        <ConfirmDialog
          open={confirmErase !== null}
          title={`Erase all history for ${confirmErase ?? ''}?`}
          message="Every stored day for this site (and its subdomains) is deleted and day totals are reduced to match. It is also excluded from future tracking. Achievements already earned are kept. There is no undo — export first if unsure."
          confirmLabel="Exclude & erase"
          danger
          onCancel={() => setConfirmErase(null)}
          onConfirm={() => {
            const pattern = confirmErase;
            setConfirmErase(null);
            if (pattern) void excludeSite(pattern, true);
          }}
        />

        <ConfirmDialog
          open={confirmReset}
          title="Reset all usage data?"
          message="This deletes every tracked day, XP, streak, challenge and achievement. Settings and exclusions are kept. There is no undo — export first if you might miss the memories."
          confirmLabel="Delete everything"
          danger
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => {
            setConfirmReset(false);
            void snap
              .resetUsage()
              .then(() =>
                setImportMessage({
                  ok: true,
                  text: 'All usage data wiped. A fresh start, clean slate, zero sins.',
                }),
              )
              .catch(() =>
                setImportMessage({ ok: false, text: 'Reset failed — nothing was deleted.' }),
              );
          }}
        />
      </Card>

      {/* Privacy */}
      <Card>
        <SectionTitle title="Privacy — what TABAH! knows" />
        <div className="space-y-3 text-micro leading-relaxed">
          <div className="flex items-start gap-2.5">
            <Eye size={15} className="mt-0.5 shrink-0 text-primary-soft" />
            <p>
              <span className="font-semibold">Tracked:</span> which{' '}
              <span className="font-semibold">hostname</span> is open in the active tab of the
              focused Chrome window, for how long, and how many times you switched to it. That is
              the entire dataset.
            </p>
          </div>
          <div className="flex items-start gap-2.5">
            <ShieldCheck size={15} className="mt-0.5 shrink-0 text-success" />
            <p>
              <span className="font-semibold">Never tracked:</span> page content, URLs' paths or
              query strings, passwords, form data, incognito windows, or anything you type. Full
              URLs are discarded immediately after the hostname is extracted.
            </p>
          </div>
          <div className="flex items-start gap-2.5">
            <Info size={15} className="mt-0.5 shrink-0 text-warning" />
            <p>
              <span className="font-semibold">Storage:</span> everything lives in your browser's
              local profile storage (
              <code className="rounded bg-surface-2 px-1">chrome.storage.local</code>). No server,
              no account, no analytics service, no third-party requests — the extension works fully
              offline.
            </p>
          </div>
          <div className="rounded-tile border border-line/20 bg-surface-2/50 p-3">
            <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
              Why each permission exists
            </p>
            <ul className="mt-2 space-y-1.5 text-2xs text-muted">
              <li>
                <code className="text-text">tabs</code> — read the active tab's URL to know the
                hostname; never its content.
              </li>
              <li>
                <code className="text-text">storage</code> — keep your stats and settings on this
                device only.
              </li>
              <li>
                <code className="text-text">alarms</code> — periodic 30s heartbeat so suspended time
                is accounted correctly.
              </li>
              <li>
                <code className="text-text">idle</code> — pause tracking when you're away or the
                machine is locked.
              </li>
              <li>
                <code className="text-text">favicon</code> — show site icons from Chrome's local
                cache.
              </li>
              <li>
                <code className="text-text">notifications</code> — achievement toasts (can be turned
                off above).
              </li>
            </ul>
          </div>
          <p className="text-2xs text-muted">
            Time only accrues while Chrome is focused and you are active; switching apps, locking
            the screen or going idle pauses the clock automatically.
          </p>
        </div>
      </Card>
    </div>
  );
}
