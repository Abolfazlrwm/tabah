/**
 * TABAH! — Overview tab: today at a glance + week trend + distribution.
 */

import { useMemo } from 'react';
import { Clock, Eye, Globe, Trophy, TrendingDown, TrendingUp } from 'lucide-react';
import { useAppStore, roastContext } from '../../store/useAppStore';
import {
  Card,
  DomainFavicon,
  Duration,
  EmptyState,
  ProgressBar,
  SectionTitle,
  StatTile,
} from '../../components/ui';
import { DailyUsageBarChart, UsageDonut } from '../../components/charts';
import { Mascot } from '../../components/Mascot';
import { MS } from '../../core/time';
import { formatNumber, formatPercent, quote, t, type MessageKey } from '../../i18n';
import { tx } from '../../i18n/react';
import { formatDuration, formatTime } from '../../i18n/format';
import { domainDisplayName } from '../../core/urls';
import { dailyRoast, domainRoast, type RoastContext } from '../../core/roast/engine';
import { mascotState } from '../../core/mascot/state';

export function OverviewTab() {
  const snap = useAppStore();
  const ctx = useMemo(() => roastContext(snap), [snap]);

  const total = snap.today?.totalMs ?? 0;
  const yesterdayMs = snap.yesterday?.totalMs ?? 0;
  const delta = total - yesterdayMs;
  const weekAvg = snap.last7.dailyAvgMs;
  const top = snap.today?.domains[0] ?? null;
  const hasData = total > 0 || (snap.last7.totalMs ?? 0) > 0;

  const roast = useMemo(() => dailyRoast(ctx), [ctx]);
  const topRoast = useMemo(() => (top ? domainRoast(ctx, top.domain) : null), [ctx, top]);

  if (!hasData) {
    return (
      <div className="space-y-6">
        <HeroMood />
        <EmptyState
          icon={<Globe />}
          title={t('overview.emptyTitle')}
          message={t('overview.emptyMessage')}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <HeroMood />

      {/* Stat tiles */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatTile
          icon={<Clock />}
          label={t('stat.today')}
          value={<Duration ms={total} />}
          delta={yesterdayMs > 0 ? signed(delta, formatDuration) : undefined}
          deltaTone={delta <= 0 ? 'positive' : 'negative'}
        />
        <StatTile
          icon={<Eye />}
          label={t('stat.visitsToday')}
          value={formatNumber(snap.today?.visits ?? 0)}
          delta={
            snap.yesterday && snap.yesterday.visits > 0
              ? t('stat.vsYesterday', {
                  delta: signed((snap.today?.visits ?? 0) - snap.yesterday.visits, formatNumber),
                })
              : undefined
          }
          deltaTone={
            (snap.today?.visits ?? 0) <= (snap.yesterday?.visits ?? 0) ? 'positive' : 'neutral'
          }
        />
        <StatTile
          icon={<Globe />}
          label={t('stat.sitesToday')}
          value={formatNumber(snap.today?.domains.length ?? 0)}
        />
        <StatTile
          icon={<Trophy />}
          label={t('stat.topSite')}
          value={top ? domainDisplayName(top.domain) : '—'}
          delta={
            top
              ? t('stat.topSiteDetail', {
                  time: formatDuration(top.ms),
                  share: formatPercent(top.share * 100),
                })
              : undefined
          }
        />
        <StatTile
          icon={total < weekAvg ? <TrendingDown /> : <TrendingUp />}
          label={t('stat.weekAverage')}
          value={<Duration ms={weekAvg} />}
          delta={
            weekAvg > 0
              ? t('stat.vsAverage', { delta: signed(total - weekAvg, formatDuration) })
              : undefined
          }
          deltaTone={total < weekAvg ? 'positive' : 'neutral'}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* 14-day trend */}
        <Card className="lg:col-span-2">
          <SectionTitle title={t('overview.dailyUsage')} hint={t('overview.dailyUsageHint')} />
          <DailyUsageBarChart days={snap.history14} height={230} />
        </Card>

        {/* Distribution */}
        <Card>
          <SectionTitle title={t('overview.whereItGoes')} hint={t('overview.whereItGoesHint')} />
          <div className="flex flex-col items-center gap-3">
            <UsageDonut domains={snap.today?.domains ?? []} size={190} />
            <div className="w-full space-y-1.5">
              {(snap.today?.domains ?? []).slice(0, 4).map((d) => (
                <div key={d.domain} className="flex items-center gap-2 text-2xs">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: donutColor(d.domain) }}
                  />
                  <span className="min-w-0 flex-1 truncate text-muted">
                    {domainDisplayName(d.domain)}
                  </span>
                  <span className="tabular-nums font-medium">{formatDuration(d.ms)}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Roast of the day */}
        <Card glass>
          <SectionTitle title={t('overview.roastTitle')} hint={t('overview.roastHint')} />
          <p className="text-body leading-relaxed">{roast.text}</p>
          {top && topRoast && (
            <div className="mt-4 flex items-start gap-2.5 rounded-tile border border-line/15 bg-surface-2/50 p-3">
              <DomainFavicon domain={top.domain} size={22} />
              <div className="min-w-0">
                <p className="text-2xs font-semibold uppercase tracking-wider text-muted">
                  {t('overview.about', { site: domainDisplayName(top.domain) })}
                </p>
                <p className="mt-1 text-micro leading-relaxed">{topRoast.text}</p>
              </div>
            </div>
          )}
          <p className="text-2xs text-muted mt-3">
            {tx('overview.intensity', {
              level: (
                <span className="font-medium text-text">
                  {t(`intensity.${snap.settings.roastIntensity}` as MessageKey)}
                </span>
              ),
            })}
          </p>
        </Card>

        {/* Recent activity */}
        <Card>
          <SectionTitle title={t('overview.recent')} hint={t('overview.recentHint')} />
          {snap.recentActivity.length === 0 ? (
            <p className="text-2xs text-muted py-4 text-center">{t('overview.recentEmpty')}</p>
          ) : (
            <div className="space-y-2.5">
              {snap.recentActivity.slice(0, 6).map((a) => (
                <div key={a.domain} className="flex items-center gap-2.5">
                  <DomainFavicon domain={a.domain} size={22} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-micro font-medium">
                        {domainDisplayName(a.domain)}
                      </span>
                      <span className="text-2xs text-muted tabular-nums">
                        {a.lastVisit > 0 ? formatTime(a.lastVisit) : '—'}
                      </span>
                    </div>
                  </div>
                  <span className="text-2xs text-muted">
                    {t('overview.visitCount', { count: a.visits })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Comparisons */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <SectionTitle title={t('overview.vsYesterday')} />
          <ComparisonRow
            label={t('overview.yesterday')}
            value={formatDuration(yesterdayMs)}
            fraction={ratio(total, yesterdayMs)}
          />
          <ComparisonRow
            label={t('stat.today')}
            value={formatDuration(total)}
            fraction={ratio(yesterdayMs, total)}
            highlight
          />
          <p className="text-2xs text-muted mt-2.5">
            {delta === 0
              ? t('overview.sameAsYesterday')
              : delta < 0
                ? t('overview.underYesterday', { time: formatDuration(-delta) })
                : t('overview.overYesterday', { time: formatDuration(delta) })}
          </p>
        </Card>
        <Card>
          <SectionTitle title={t('overview.vsWeek')} />
          <ComparisonRow
            label={t('overview.weekAvgPerDay')}
            value={formatDuration(weekAvg)}
            fraction={ratio(total, weekAvg)}
          />
          <ComparisonRow
            label={t('stat.today')}
            value={formatDuration(total)}
            fraction={ratio(weekAvg, total)}
            highlight
          />
          <p className="text-2xs text-muted mt-2.5">
            {total === 0
              ? t('overview.noTimeToday')
              : total > weekAvg
                ? t('overview.aboveAverage', { time: formatDuration(total - weekAvg) })
                : t('overview.belowAverage', { time: formatDuration(weekAvg - total) })}
          </p>
        </Card>
      </div>
    </div>
  );
}

/** "+15m" / "−15m" — or «۱۵ دقیقه بیشتر» / «۱۵ دقیقه کمتر» in Persian. */
function signed(value: number, format: (n: number) => string): string {
  return t(value >= 0 ? 'delta.more' : 'delta.less', { value: format(Math.abs(value)) });
}

function ratio(a: number, b: number): number {
  if (b <= 0) return 0;
  return Math.min(1, a / b);
}

function ComparisonRow({
  label,
  value,
  fraction,
  highlight = false,
}: {
  label: string;
  value: string;
  fraction: number;
  highlight?: boolean;
}) {
  return (
    <div className="mb-2.5 last:mb-0">
      <div className="mb-1 flex justify-between text-2xs">
        <span className={highlight ? 'font-semibold text-text' : 'text-muted'}>{label}</span>
        <span className="tabular-nums text-muted">{value}</span>
      </div>
      <ProgressBar
        value={fraction}
        color={
          highlight
            ? 'linear-gradient(90deg, rgb(var(--c-accent)), rgb(var(--c-primary)))'
            : undefined
        }
      />
    </div>
  );
}

function donutColor(domain: string): string {
  // mirrors charts.tsx domainColor via a tiny import-free re-implementation
  const palette = [
    '#c46d22',
    '#8fb573',
    '#4e988c',
    '#df7a56',
    '#dfb64f',
    '#9c6b8e',
    '#6b8f71',
    '#c9a26b',
    '#a84e32',
    '#6a8ea8',
  ];
  let h = 0;
  for (let i = 0; i < domain.length; i++) h = (h * 31 + domain.charCodeAt(i)) >>> 0;
  return palette[h % palette.length] as string;
}

function HeroMood() {
  const snap = useAppStore();
  const ctx = useMemo(() => roastContext(snap), [snap]);
  const { mood, line } = useMemo(() => mascotStateFor(ctx), [ctx]);
  return (
    <Card glass className="animate-fade-in">
      <div className="flex items-center gap-4">
        <Mascot mood={mood} size={64} />
        <div className="min-w-0">
          <h1 className="text-head font-semibold tracking-tight">
            {snap.today && snap.today.totalMs >= 6 * MS.hour
              ? t('hero.legendary')
              : snap.today && snap.today.totalMs > 0
                ? t('hero.normal')
                : t('hero.fresh')}
          </h1>
          <p className="text-micro text-muted mt-1 italic">{quote(line)}</p>
        </div>
      </div>
    </Card>
  );
}

function mascotStateFor(ctx: RoastContext) {
  return mascotState(ctx, ctx.intensity);
}
