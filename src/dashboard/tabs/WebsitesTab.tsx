/**
 * TABAH! — Websites tab: full ranking with period switcher and per-site roasts.
 */

import { useMemo, useState } from 'react';
import { CalendarDays, Flame, Globe, ListOrdered } from 'lucide-react';
import { useAppStore, roastContext } from '../../store/useAppStore';
import { Card, Chip, DomainFavicon, EmptyState, ProgressBar, Tabs } from '../../components/ui';
import { formatDuration } from '../../core/time';
import { domainDisplayName } from '../../core/urls';
import { domainRoast, type RoastContext } from '../../core/roast/engine';

type Period = 'daily' | 'weekly' | 'monthly';

export function WebsitesTab() {
  const snap = useAppStore();
  const [period, setPeriod] = useState<Period>('daily');
  const [roastedDomain, setRoastedDomain] = useState<string | null>(null);

  const ctx = useMemo(
    () => ({ ...roastContext(snap), intensity: snap.settings.roastIntensity }) as RoastContext,
    [snap],
  );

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
          <h1 className="text-head font-semibold tracking-tight">Website rankings</h1>
          <p className="text-2xs text-muted mt-0.5">
            Sorted by real tracked time. Click a site for a personal roast.
          </p>
        </div>
        <Tabs
          tabs={[
            { id: 'daily', label: 'Daily', icon: <CalendarDays size={13} /> },
            { id: 'weekly', label: 'Weekly', icon: <CalendarDays size={13} /> },
            { id: 'monthly', label: 'Monthly', icon: <CalendarDays size={13} /> },
          ]}
          active={period}
          onChange={(p) => {
            setPeriod(p);
            setRoastedDomain(null);
          }}
        />
      </div>

      {roast && (
        <Card glass className="animate-pop-in" padding="p-4">
          <div className="flex items-center gap-2 text-2xs font-semibold uppercase tracking-wider text-primary-soft">
            <Flame size={12} /> Roast for {domainDisplayName(roastedDomain ?? '')}
          </div>
          <p className="mt-2 text-body leading-relaxed">{roast.text}</p>
        </Card>
      )}

      {ranking.length === 0 ? (
        <EmptyState
          icon={<Globe />}
          title={`No data for this ${period} view`}
          message="Once TABAH! has a little history, this ranking fills up automatically — favicons, minutes and all."
        />
      ) : (
        <Card padding="p-2">
          <ol className="divide-y divide-line/10">
            {ranking.map((d, i) => (
              <li key={d.domain}>
                <button
                  type="button"
                  onClick={() => setRoastedDomain(d.domain)}
                  className="flex w-full items-center gap-3 rounded-tile px-3 py-3 text-left transition-colors hover:bg-surface-2/60"
                >
                  <span className="w-6 shrink-0 text-center text-2xs font-bold text-muted tabular-nums">
                    {i + 1}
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
                        {totalMs > 0 ? Math.round((d.ms / totalMs) * 100) : 0}% of {period} usage
                      </span>
                      <span aria-hidden>·</span>
                      <span>{d.visits} visits</span>
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ol>
          <div className="flex items-center justify-between border-t border-line/10 px-3 py-2.5 text-2xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <ListOrdered size={12} /> {ranking.length} site{ranking.length === 1 ? '' : 's'}{' '}
              tracked
            </span>
            <span className="tabular-nums">Total: {formatDuration(totalMs)}</span>
          </div>
        </Card>
      )}

      <div className="flex items-center gap-2 text-2xs text-muted">
        <Chip tone="default">Excluded sites never appear here</Chip>
        <Chip tone="default">Hostnames only — no paths, no queries</Chip>
      </div>
    </div>
  );
}
