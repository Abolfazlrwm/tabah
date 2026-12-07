/**
 * TABAH! — Websites tab: full ranking with period switcher and per-site roasts.
 */

import { useMemo, useState } from 'react';
import { CalendarDays, Flame, Globe, ListOrdered } from 'lucide-react';
import { useAppStore, roastContext } from '../../store/useAppStore';
import { Card, Chip, DomainFavicon, EmptyState, ProgressBar, Tabs } from '../../components/ui';
import { formatNumber, formatPercent, t, tp } from '../../i18n';
import { formatDuration } from '../../i18n/format';
import { domainDisplayName } from '../../core/urls';
import { domainRoast } from '../../core/roast/engine';

type Period = 'daily' | 'weekly' | 'monthly';

const EMPTY_TITLE = {
  daily: 'websites.emptyDaily',
  weekly: 'websites.emptyWeekly',
  monthly: 'websites.emptyMonthly',
} as const;

const SHARE_LABEL = {
  daily: 'websites.shareDaily',
  weekly: 'websites.shareWeekly',
  monthly: 'websites.shareMonthly',
} as const;

export function WebsitesTab() {
  const snap = useAppStore();
  const [period, setPeriod] = useState<Period>('daily');
  const [roastedDomain, setRoastedDomain] = useState<string | null>(null);

  const ctx = useMemo(() => roastContext(snap), [snap]);
  // Roasts are written from today's numbers, so only the daily ranking offers
  // them — a weekly favourite with no time today would be told it got none.
  const roastable = period === 'daily';

  const ranking = useMemo(() => {
    if (period === 'daily') return snap.today?.domains ?? [];
    return period === 'weekly' ? snap.last7.domains : snap.last30.domains;
  }, [period, snap]);

  const totalMs = ranking.reduce((s, d) => s + d.ms, 0);
  const maxMs = ranking[0]?.ms ?? 1;

  const roast = useMemo(
    () => (roastedDomain ? domainRoast(ctx, roastedDomain) : null),
    [roastedDomain, ctx],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-head font-semibold tracking-tight">{t('websites.title')}</h1>
          <p className="text-2xs text-muted mt-0.5">
            {t(roastable ? 'websites.subtitle' : 'websites.subtitlePeriod')}
          </p>
        </div>
        <Tabs
          tabs={[
            { id: 'daily', label: t('period.daily'), icon: <CalendarDays size={13} /> },
            { id: 'weekly', label: t('period.weekly'), icon: <CalendarDays size={13} /> },
            { id: 'monthly', label: t('period.monthly'), icon: <CalendarDays size={13} /> },
          ]}
          active={period}
          label={t('websites.periodLabel')}
          onChange={(p) => {
            setPeriod(p);
            setRoastedDomain(null);
          }}
        />
      </div>

      {roast && (
        <Card glass className="animate-pop-in" padding="p-4">
          <div className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-wider text-primary-soft">
            <Flame size={12} />{' '}
            {t('websites.roastFor', { site: domainDisplayName(roastedDomain ?? '') })}
          </div>
          <p className="mt-2 text-body leading-relaxed">{roast.text}</p>
        </Card>
      )}

      {ranking.length === 0 ? (
        <EmptyState
          icon={<Globe />}
          title={t(EMPTY_TITLE[period])}
          message={t('websites.emptyMessage')}
        />
      ) : (
        <Card padding="p-2">
          <ol className="divide-y divide-line/10">
            {ranking.map((d, i) => {
              const row = (
                <>
                  <span className="w-6 shrink-0 text-center text-2xs font-bold text-muted tabular-nums">
                    {formatNumber(i + 1)}
                  </span>
                  <DomainFavicon domain={d.domain} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <span className="truncate text-micro font-semibold">
                        {domainDisplayName(d.domain)}
                      </span>
                      <span className="text-micro font-semibold tabular-nums">
                        {formatDuration(d.ms)}
                      </span>
                    </div>
                    <ProgressBar
                      value={d.ms / maxMs}
                      height="h-1.5"
                      className="mt-1.5"
                      color={i === 0 ? undefined : 'rgb(var(--c-primary) / 0.55)'}
                    />
                    <div className="mt-1 flex items-center gap-2 text-2xs text-muted">
                      <span>
                        {t(SHARE_LABEL[period], {
                          share: formatPercent(totalMs > 0 ? (d.ms / totalMs) * 100 : 0),
                        })}
                      </span>
                      <span aria-hidden>·</span>
                      <span>{tp('websites.visits', d.visits)}</span>
                    </div>
                  </div>
                </>
              );
              return (
                <li key={d.domain}>
                  {roastable ? (
                    <button
                      type="button"
                      onClick={() => setRoastedDomain(d.domain)}
                      className="flex w-full items-center gap-3 rounded-tile px-3 py-3 text-start transition-colors hover:bg-surface-2/60"
                    >
                      {row}
                    </button>
                  ) : (
                    <div className="flex w-full items-center gap-3 px-3 py-3">{row}</div>
                  )}
                </li>
              );
            })}
          </ol>
          <div className="flex items-center justify-between border-t border-line/10 px-3 py-2.5 text-2xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <ListOrdered size={12} /> {tp('websites.tracked', ranking.length)}
            </span>
            <span className="tabular-nums">
              {t('websites.total', { time: formatDuration(totalMs) })}
            </span>
          </div>
        </Card>
      )}

      <div className="flex items-center gap-2 text-2xs text-muted">
        <Chip tone="default">{t('websites.noteExcluded')}</Chip>
        <Chip tone="default">{t('websites.noteHostnames')}</Chip>
      </div>
    </div>
  );
}
