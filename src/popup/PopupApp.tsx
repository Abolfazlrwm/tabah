/**
 * TABAH! — popup (the compact report card).
 */

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Clock,
  ExternalLink,
  Flame,
  Timer,
  RefreshCw,
  Trophy,
  Zap,
} from 'lucide-react';
import { useAppStore, roastContext } from '../store/useAppStore';
import {
  Brand,
  Button,
  Card,
  Chip,
  DomainFavicon,
  Duration,
  LoadingPanel,
  ProgressBar,
} from '../components/ui';
import { Mascot, moodLabel } from '../components/Mascot';
import { quote, t } from '../i18n';
import { tx } from '../i18n/react';
import { formatDate, formatDuration } from '../i18n/format';
import { limitStatuses } from '../core/limits';
import { domainDisplayName } from '../core/urls';
import { dailyRoast, domainRoast, oneLiner } from '../core/roast/engine';
import { mascotState } from '../core/mascot/state';
import { openDashboard } from '../chrome/api';
import { Celebration } from '../components/Celebration';

/** Tiny CSS bar chart (no Recharts in the popup — keeps it light). */
function MiniWeekBars({ days }: { days: { date: string; totalMs: number }[] }) {
  const max = Math.max(...days.map((d) => d.totalMs), 1);
  return (
    <div className="flex h-[64px] items-end gap-1.5">
      {days.map((d, i) => {
        const isToday = i === days.length - 1;
        const h = Math.max(4, Math.round((d.totalMs / max) * 100));
        return (
          <div
            key={d.date}
            className="flex min-w-0 flex-1 flex-col items-center gap-1"
            title={t('popup.dayTitle', {
              date: formatDate(d.date, { weekday: 'long', month: 'short', day: 'numeric' }),
              time: formatDuration(d.totalMs),
            })}
          >
            <div
              className="w-full rounded-t-[3px] transition-all duration-slow opacity-80 hover:opacity-100"
              style={{
                height: `${h}%`,
                background: isToday
                  ? 'linear-gradient(180deg, rgb(var(--c-accent)), rgb(var(--c-primary)))'
                  : 'rgb(var(--c-primary) / 0.45)',
              }}
            />
            <span className="text-2xs text-muted">{formatDate(d.date, { weekday: 'narrow' })}</span>
          </div>
        );
      })}
    </div>
  );
}

type RoastMode = 'daily' | 'liner' | 'top';

export default function PopupApp() {
  const snap = useAppStore();
  const [roastMode, setRoastMode] = useState<RoastMode>('daily');

  useEffect(() => {
    void snap.init();
    void snap.requestFlush();
    return snap.watch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ctx = useMemo(() => roastContext(snap), [snap]);
  const { mood, line } = useMemo(
    () => mascotState(ctx, snap.settings.roastIntensity),
    [ctx, snap.settings.roastIntensity],
  );

  const roastText = useMemo(() => {
    if (roastMode === 'daily') return dailyRoast(ctx).text;
    if (roastMode === 'liner') return oneLiner(ctx);
    const top = snap.today?.domains[0];
    return top ? domainRoast(ctx, top.domain).text : dailyRoast(ctx).text;
  }, [roastMode, ctx, snap.today]);

  const unseen = snap.achievements.filter((a) => a.unlockedAt !== null && !a.seen);

  if (!snap.ready) {
    return (
      <div className="w-[380px] p-4">
        <LoadingPanel label={t('app.loading')} />
      </div>
    );
  }

  const total = snap.today?.totalMs ?? 0;
  const yesterdayMs = snap.yesterday?.totalMs ?? 0;
  const delta = total - yesterdayMs;
  // The sign was dropped for "less than yesterday" before; both directions are explicit now.
  const deltaLabel =
    yesterdayMs > 0
      ? t(delta >= 0 ? 'popup.deltaMore' : 'popup.deltaLess', {
          time: formatDuration(Math.abs(delta)),
        })
      : undefined;
  const deltaTone = delta < 0 ? 'positive' : delta > 0 ? 'negative' : 'neutral';
  const top3 = (snap.today?.domains ?? []).slice(0, 3);
  const limits = limitStatuses(snap.today?.domains ?? [], snap.settings.siteLimits);
  const maxMs = top3[0]?.ms ?? 1;

  return (
    <div className="stagger w-[380px] bg-bg pb-3" style={{ maxHeight: 600, overflowY: 'auto' }}>
      {/* Header */}
      <header className="flex items-center justify-between px-4 pt-4 pb-2">
        <div className="flex items-center gap-2">
          <Brand className="text-title" />
        </div>
        <div className="flex items-center gap-1.5">
          <Chip tone="primary">
            <Zap size={11} /> {t('popup.level', { level: snap.level.level })}
          </Chip>
          <Chip tone="default">
            <Flame size={11} /> {t('popup.streak', { days: snap.profile.streak.current })}
          </Chip>
        </div>
      </header>

      {snap.demo && (
        <div className="mx-4 mb-2 rounded-tile border border-warning/40 bg-warning/10 px-3 py-1.5 text-2xs text-warning">
          {t('popup.preview')}
        </div>
      )}

      {/* Hero: mascot + today total */}
      <section className="mx-4">
        <Card glass className="animate-fade-in" padding="p-4">
          <div className="flex items-center gap-3">
            <Mascot mood={mood} size={56} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-1.5">
                <span className="text-hero font-extrabold tabular-nums tracking-tight">
                  <Duration ms={total} />
                </span>
                <span className="text-2xs text-muted">{t('popup.today')}</span>
              </div>
              {deltaLabel && (
                <div
                  className={`text-2xs font-medium ${deltaTone === 'positive' ? 'text-success' : 'text-danger'}`}
                >
                  {deltaLabel}
                </div>
              )}
              <div className="text-2xs text-muted mt-0.5">
                {t('popup.feeling', {
                  mood: moodLabel(mood),
                  visits: snap.today?.visits ?? 0,
                  sites: snap.today?.domains.length ?? 0,
                })}
              </div>
            </div>
          </div>
          <div className="mt-2 rounded-tile bg-surface-2/70 px-3 py-2">
            <p className="text-2xs italic leading-snug text-muted">{quote(line)}</p>
          </div>
        </Card>
      </section>

      {/* Roast me */}
      <section className="mx-4 mt-3">
        <Card padding="p-3">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-primary-soft">
              <Flame size={12} /> {t('popup.roastTitle')}
            </div>
            <button
              type="button"
              onClick={() =>
                setRoastMode(
                  roastMode === 'daily' ? 'liner' : roastMode === 'liner' ? 'top' : 'daily',
                )
              }
              className="inline-flex items-center gap-1 rounded-pill border border-line/25 bg-surface-2 px-2 py-1 text-2xs text-muted transition-colors hover:text-text"
              title={t('popup.anotherTitle')}
            >
              <RefreshCw size={11} /> {t('popup.another')}
            </button>
          </div>
          <div aria-live="polite">
            <p key={roastText} className="animate-fade-in text-micro leading-relaxed">
              {roastText}
            </p>
          </div>
        </Card>
      </section>

      {/* Top sites */}
      <section className="mx-4 mt-3">
        <Card padding="p-3">
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-muted">
              <BarChart3 size={12} /> {t('popup.topSites')}
            </div>
            <button
              type="button"
              onClick={() => void openDashboard()}
              className="inline-flex items-center gap-0.5 text-2xs font-medium text-primary-soft hover:underline"
            >
              {t('popup.allSites')} <ArrowRight size={11} className="rtl:rotate-180" />
            </button>
          </div>
          {top3.length === 0 ? (
            <p className="text-2xs text-muted py-3 text-center">{t('popup.noSites')}</p>
          ) : (
            <div className="space-y-2.5">
              {top3.map((d) => (
                <div key={d.domain} className="flex items-center gap-2.5">
                  <DomainFavicon domain={d.domain} size={22} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-micro font-medium">
                        {domainDisplayName(d.domain)}
                      </span>
                      <span className="text-2xs tabular-nums text-muted">
                        {formatDuration(d.ms)}
                      </span>
                    </div>
                    <ProgressBar value={d.ms / maxMs} height="h-1" className="mt-1" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </section>

      {/* Daily limits (only when the user set some) */}
      {limits.length > 0 && (
        <section className="mx-4 mt-3">
          <Card padding="p-3">
            <div className="mb-2.5 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-muted">
              <Timer size={12} /> {t('popup.limits')}
            </div>
            <div className="space-y-2.5">
              {limits.slice(0, 4).map((l) => {
                const over = l.usedMs >= l.limitMs;
                return (
                  <div key={l.pattern}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-micro font-medium">
                        {domainDisplayName(l.pattern.replace(/^\*\./, ''))}
                      </span>
                      <span
                        className={`text-2xs tabular-nums ${over ? 'font-semibold text-danger' : 'text-muted'}`}
                      >
                        {t('popup.limitUsage', {
                          used: formatDuration(l.usedMs),
                          limit: formatDuration(l.limitMs),
                        })}
                      </span>
                    </div>
                    <ProgressBar
                      value={l.fraction}
                      height="h-1"
                      className="mt-1"
                      color={over ? 'rgb(var(--c-danger))' : undefined}
                    />
                  </div>
                );
              })}
            </div>
          </Card>
        </section>
      )}

      {/* Week chart */}
      <section className="mx-4 mt-3">
        <Card padding="p-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-muted">
            <Clock size={12} /> {t('popup.last7')}
          </div>
          <MiniWeekBars days={snap.history14.slice(7)} />
          <div className="mt-1 text-2xs text-muted">
            {tx('popup.weeklyAvg', {
              avg: (
                <span className="font-medium text-text">
                  {formatDuration(snap.last7.dailyAvgMs)}
                </span>
              ),
            })}
          </div>
        </Card>
      </section>

      {/* XP */}
      <section className="mx-4 mt-3">
        <Card padding="p-3">
          <div className="mb-1.5 flex items-center justify-between text-2xs">
            <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-muted">
              <Zap size={12} /> {t('popup.levelLabel', { level: snap.level.level })}
            </span>
            <span className="text-muted tabular-nums">
              {t('popup.xpProgress', { into: snap.level.intoLevel, band: snap.level.bandSize })}
            </span>
          </div>
          <ProgressBar value={snap.level.progress} height="h-2" />
          <div className="mt-2 flex items-center gap-1.5">
            <Trophy size={12} className="text-warning" />
            <span className="text-2xs text-muted">
              {t('popup.achievements', {
                unlocked: snap.achievements.filter((a) => a.unlockedAt).length,
                total: snap.achievements.length,
              })}
            </span>
          </div>
        </Card>
      </section>

      {/* Footer */}
      <footer className="mx-4 mt-3">
        <Button className="w-full" size="lg" onClick={() => void openDashboard()}>
          {t('popup.openDashboard')} <ExternalLink size={15} />
        </Button>
      </footer>

      {unseen.length > 0 && (
        <Celebration
          achievements={unseen.map((a) => a.def)}
          onDone={() => void snap.markAchievementsSeen()}
        />
      )}
    </div>
  );
}
