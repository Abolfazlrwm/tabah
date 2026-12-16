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
import { importErrorMessage, useAppStore } from '../../store/useAppStore';
import { Button, Card, Chip, ConfirmDialog, SectionTitle, Toggle } from '../../components/ui';
import type { ImportPreview, RoastIntensity } from '../../core/types';
import { formatNumber, t, tp, type LanguageSetting } from '../../i18n';
import { tx } from '../../i18n/react';
import { formatDate, formatDateTime, formatDuration } from '../../i18n/format';
import { isExcluded, normalizeExclusionPattern } from '../../core/urls';
import { limitStatuses } from '../../core/limits';

const LIMIT_CHOICES = [15, 30, 45, 60, 90, 120, 180, 240];

const PERMISSIONS = [
  ['tabs', 'settings.permTabs'],
  ['storage', 'settings.permStorage'],
  ['alarms', 'settings.permAlarms'],
  ['idle', 'settings.permIdle'],
  ['favicon', 'settings.permFavicon'],
  ['notifications', 'settings.permNotifications'],
] as const;

const LANGUAGES: { id: LanguageSetting; label: () => string; desc: () => string }[] = [
  {
    id: 'auto',
    label: () => t('settings.languageAuto'),
    desc: () => t('settings.languageAutoDesc'),
  },
  { id: 'en', label: () => 'English', desc: () => t('settings.languageEnDesc') },
  { id: 'fa', label: () => 'فارسی', desc: () => t('settings.languageFaDesc') },
];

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
  // Reading a file can finish after the user has already picked another one.
  const latestPick = useRef(0);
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
      setLimitError(t('settings.limitInvalid'));
      return;
    }
    setLimitSite('');
  };

  const onPickFile = async (file: File | undefined) => {
    // Clear the input at once (the content lives in state): browsers fire no
    // change event for the same file twice, so re-picking it after Cancel or
    // after fixing it would otherwise do nothing.
    if (fileRef.current) fileRef.current.value = '';
    if (!file || busy) return;
    const pick = ++latestPick.current;
    setImportMode('merge');
    setImportMessage(null);
    setImportRaw(null);
    setImportPreview(null);
    const tools = await import('../../core/transfer').catch(() => null);
    if (pick !== latestPick.current) return;
    if (!tools) {
      setImportMessage({ ok: false, text: t('transfer.unavailable') });
      return;
    }
    const { buildImportPreview, MAX_IMPORT_BYTES } = tools;
    // Reject before reading: never pull a huge file into memory.
    if (file.size > MAX_IMPORT_BYTES) {
      setImportMessage({ ok: false, text: t('settings.fileTooLarge') });
      return;
    }
    let raw: string;
    try {
      raw = await file.text();
    } catch {
      if (pick !== latestPick.current) return;
      // Moved, deleted or permission revoked between picking and reading.
      setImportMessage({ ok: false, text: t('settings.fileUnreadable') });
      return;
    }
    if (pick !== latestPick.current) return;
    const preview = buildImportPreview(raw);
    if (preview.valid) setImportRaw(raw);
    setImportPreview(preview);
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
        tp('settings.excludedErased', purged.dayCount, {
          site: pattern,
          time: formatDuration(purged.removedMs),
          days: purged.dayCount,
        }),
      );
    } else if (erase) {
      setSiteMessage(
        t(added ? 'settings.excludedNothingToErase' : 'settings.alreadyNothingToErase', {
          site: pattern,
        }),
      );
    } else {
      setSiteMessage(added ? t('settings.excludedKept', { site: pattern }) : null);
    }
  };

  const submitSite = async () => {
    setSiteError(null);
    setSiteMessage(null);
    if (!newSite.trim()) return;
    const pattern = normalizeExclusionPattern(newSite);
    if (!pattern) {
      setSiteError(t('settings.excludeInvalid'));
      return;
    }
    const covered = isExcluded(pattern.replace(/^\*\./, ''), snap.settings.excludedSites);
    if (covered && !erasePast) {
      setSiteError(t('settings.alreadyExcluded', { site: pattern }));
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
        <h1 className="text-head font-semibold tracking-tight">{t('settings.title')}</h1>
        <p className="text-2xs text-muted mt-0.5">{t('settings.subtitle')}</p>
      </div>

      {/* Tracking */}
      <Card>
        <SectionTitle title={t('settings.tracking')} />
        <div className="space-y-4">
          <Toggle
            checked={snap.settings.trackingEnabled}
            onChange={(v) => void snap.updateSettings({ trackingEnabled: v })}
            label={t('settings.trackLabel')}
            description={t('settings.trackDesc')}
          />
          <Toggle
            checked={snap.settings.achievementNotifications}
            onChange={(v) => void snap.updateSettings({ achievementNotifications: v })}
            label={t('settings.achNotifLabel')}
            description={t('settings.achNotifDesc')}
          />
          <Toggle
            checked={snap.settings.countMedia}
            onChange={(v) => void snap.updateSettings({ countMedia: v })}
            label={t('settings.mediaLabel')}
            description={t('settings.mediaDesc')}
          />
          <Toggle
            checked={snap.settings.showBadge}
            onChange={(v) => void snap.updateSettings({ showBadge: v })}
            label={t('settings.badgeLabel')}
            description={t('settings.badgeDesc')}
          />
        </div>
      </Card>

      {/* Exclusions */}
      <Card>
        <SectionTitle title={t('settings.excluded')} hint={t('settings.excludedHint')} />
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
            placeholder={t('settings.excludePlaceholder')}
            className="min-w-0 flex-1 rounded-tile border border-line/25 bg-surface-2/60 px-3 py-2 text-micro placeholder:text-muted/60 focus:border-primary/50 focus:outline-none"
            aria-label={t('settings.excludeLabel')}
            aria-invalid={siteError ? true : undefined}
            aria-describedby={siteError ? 'exclude-error' : undefined}
          />
          <Button onClick={() => void submitSite()} disabled={!newSite.trim()}>
            {t('settings.excludeButton')}
          </Button>
        </div>
        <label className="mt-2 flex items-center gap-2 text-2xs text-muted">
          <input
            type="checkbox"
            checked={erasePast}
            onChange={(e) => setErasePast(e.target.checked)}
            className="accent-current"
          />
          {t('settings.erasePast')}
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
            <p className="text-2xs text-muted">{t('settings.noExclusions')}</p>
          ) : (
            snap.settings.excludedSites.map((site) => (
              <Chip key={site} tone="danger" onRemove={() => void snap.removeExcludedSite(site)}>
                {site}
              </Chip>
            ))
          )}
        </div>
        <p className="text-2xs text-muted mt-3">{t('settings.excludeNote')}</p>
      </Card>

      {/* Daily limits */}
      <Card>
        <SectionTitle title={t('settings.limits')} hint={t('settings.limitsHint')} />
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
            aria-label={t('settings.limitSiteLabel')}
            aria-invalid={limitError ? true : undefined}
            aria-describedby={limitError ? 'limit-error' : undefined}
          />
          <select
            value={limitMinutes}
            onChange={(e) => setLimitMinutes(Number(e.target.value))}
            className="rounded-tile border border-line/25 bg-surface px-2.5 py-2 text-micro"
            aria-label={t('settings.limitLabel')}
          >
            {LIMIT_CHOICES.map((m) => (
              <option key={m} value={m}>
                {t('settings.limitOption', { time: formatDuration(m * 60_000) })}
              </option>
            ))}
          </select>
          <Button type="submit" disabled={!limitSite.trim()}>
            {t('settings.setLimit')}
          </Button>
        </form>
        {limitError && (
          <p id="limit-error" role="alert" className="text-2xs text-danger mt-2">
            {limitError}
          </p>
        )}
        {limitEntries.length === 0 ? (
          <p className="text-2xs text-muted mt-3">{t('settings.noLimits')}</p>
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
                    {t('settings.limitUsage', {
                      used: formatDuration(used),
                      limit: formatDuration(minutes * 60_000),
                    })}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void snap.setSiteLimit(pattern, null)}
                    title={t('settings.removeLimit', { site: pattern })}
                  >
                    {t('common.remove')}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {/* Roast intensity */}
      <Card>
        <SectionTitle title={t('settings.intensity')} hint={t('settings.intensityHint')} />
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'gentle', label: t('intensity.gentle'), desc: t('settings.gentleDesc') },
              { id: 'savage', label: t('intensity.savage'), desc: t('settings.savageDesc') },
              { id: 'nuclear', label: t('intensity.nuclear'), desc: t('settings.nuclearDesc') },
            ] as { id: RoastIntensity; label: string; desc: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => void snap.updateSettings({ roastIntensity: opt.id })}
              className={`rounded-tile border p-3 text-start transition-all duration-fast ${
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
        <p className="text-2xs text-muted mt-3">{t('settings.intensityNote')}</p>
      </Card>

      {/* Appearance */}
      <Card>
        <SectionTitle title={t('settings.appearance')} />
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { id: 'dark', label: t('settings.dark'), desc: t('settings.darkDesc') },
              { id: 'light', label: t('settings.light'), desc: t('settings.lightDesc') },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => void snap.updateSettings({ theme: opt.id })}
              className={`rounded-tile border p-3 text-start transition-all duration-fast ${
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
        <div className="mt-4">
          <p className="text-micro font-semibold">{t('settings.language')}</p>
          <p className="text-2xs text-muted mt-0.5">{t('settings.languageHint')}</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {LANGUAGES.map((opt) => (
              <button
                key={opt.id}
                type="button"
                lang={opt.id === 'auto' ? undefined : opt.id}
                onClick={() => void snap.updateSettings({ language: opt.id })}
                aria-pressed={snap.settings.language === opt.id}
                className={`rounded-tile border p-3 text-start transition-all duration-fast ${
                  snap.settings.language === opt.id
                    ? 'border-primary/50 bg-primary/15 text-primary-soft'
                    : 'border-line/20 bg-surface-2/50 text-muted hover:text-text'
                }`}
              >
                <div className="text-micro font-semibold">{opt.label()}</div>
                <div className="text-2xs mt-0.5">{opt.desc()}</div>
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Data controls */}
      <Card>
        <SectionTitle title={t('settings.data')} hint={t('settings.dataHint')} />
        <div className="flex flex-wrap gap-2">
          <Button variant="soft" onClick={() => void runExport()} disabled={busy !== null}>
            <Download size={14} />{' '}
            {busy === 'export' ? t('settings.exporting') : t('settings.export')}
          </Button>
          <Button variant="soft" onClick={() => fileRef.current?.click()} disabled={busy !== null}>
            <Upload size={14} /> {t('settings.import')}
          </Button>
          <Button variant="danger" onClick={() => setConfirmReset(true)}>
            <Trash2 size={14} /> {t('settings.reset')}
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
              {importPreview.valid ? t('settings.importFound') : t('settings.importRejected')}
            </div>
            {importPreview.valid ? (
              <>
                <ul className="mt-2 space-y-1 text-2xs text-muted">
                  <li>
                    {tp('settings.importDays', importPreview.dayCount)}
                    {importPreview.daySpan && (
                      <>
                        {' '}
                        {t('settings.importSpan', {
                          from: formatDate(importPreview.daySpan.from, { dateStyle: 'medium' }),
                          to: formatDate(importPreview.daySpan.to, { dateStyle: 'medium' }),
                        })}
                      </>
                    )}
                  </li>
                  <li>
                    {t('settings.importTime', { time: formatDuration(importPreview.totalMs) })}
                  </li>
                  <li>
                    {t('settings.importSchema', {
                      version: formatNumber(importPreview.importedVersion ?? 0),
                    })}
                  </li>
                  <li>
                    {t('settings.importExported', {
                      date: importPreview.exportDate
                        ? formatDateTime(importPreview.exportDate)
                        : t('settings.importUnknownDate'),
                    })}
                  </li>
                </ul>
                <div className="mt-3 flex items-center gap-2">
                  <select
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as 'replace' | 'merge')}
                    className="rounded-tile border border-line/25 bg-surface px-2.5 py-1.5 text-2xs"
                    aria-label={t('settings.importMode')}
                  >
                    <option value="merge">{t('settings.importMerge')}</option>
                    <option value="replace">{t('settings.importReplace')}</option>
                  </select>
                  <Button size="sm" onClick={() => void confirmImport()} disabled={busy !== null}>
                    {busy === 'import' ? t('settings.importing') : t('settings.importNow')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() => {
                      setImportPreview(null);
                      setImportRaw(null);
                    }}
                  >
                    {t('common.cancel')}
                  </Button>
                </div>
                {importMode === 'replace' && (
                  <p className="mt-2 flex items-start gap-1.5 text-2xs text-warning">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                    {t('settings.replaceWarning')}
                  </p>
                )}
              </>
            ) : (
              <p className="mt-2 text-2xs text-danger">{importErrorMessage(importPreview)}</p>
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
          title={t('settings.eraseTitle', { site: confirmErase ?? '' })}
          message={t('settings.eraseMessage')}
          confirmLabel={t('settings.eraseConfirm')}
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
          title={t('settings.resetTitle')}
          message={t('settings.resetMessage')}
          confirmLabel={t('settings.resetConfirm')}
          danger
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => {
            setConfirmReset(false);
            void snap
              .resetUsage()
              .then(() =>
                setImportMessage({
                  ok: true,
                  text: t('settings.resetDone'),
                }),
              )
              .catch(() => setImportMessage({ ok: false, text: t('settings.resetFailed') }));
          }}
        />
      </Card>

      {/* Privacy */}
      <Card>
        <SectionTitle title={t('settings.privacy')} />
        <div className="space-y-3 text-micro leading-relaxed">
          <div className="flex items-start gap-2.5">
            <Eye size={15} className="mt-0.5 shrink-0 text-primary-soft" />
            <p>
              {tx('settings.privacyTracked', {
                label: <span className="font-semibold">{t('settings.privacyTrackedLabel')}</span>,
                hostname: <span className="font-semibold">{t('settings.privacyHostname')}</span>,
              })}
            </p>
          </div>
          <div className="flex items-start gap-2.5">
            <ShieldCheck size={15} className="mt-0.5 shrink-0 text-success" />
            <p>
              {tx('settings.privacyNever', {
                label: <span className="font-semibold">{t('settings.privacyNeverLabel')}</span>,
              })}
            </p>
          </div>
          <div className="flex items-start gap-2.5">
            <Info size={15} className="mt-0.5 shrink-0 text-warning" />
            <p>
              {tx('settings.privacyStorage', {
                label: <span className="font-semibold">{t('settings.privacyStorageLabel')}</span>,
                api: (
                  <code dir="ltr" className="rounded bg-surface-2 px-1">
                    chrome.storage.local
                  </code>
                ),
              })}
            </p>
          </div>
          <div className="rounded-tile border border-line/20 bg-surface-2/50 p-3">
            <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
              {t('settings.permissionsTitle')}
            </p>
            <ul className="mt-2 space-y-1.5 text-2xs text-muted">
              {PERMISSIONS.map(([name, key]) => (
                <li key={name}>
                  <code dir="ltr" className="text-text">
                    {name}
                  </code>{' '}
                  — {t(key)}
                </li>
              ))}
            </ul>
          </div>
          <p className="text-2xs text-muted">{t('settings.privacyFootnote')}</p>
        </div>
      </Card>
    </div>
  );
}
