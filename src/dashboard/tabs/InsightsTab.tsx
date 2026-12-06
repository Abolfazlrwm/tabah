/**
 * TABAH! — Insights tab: weekly roast, weekday rhythm, challenges, streak.
 */

import { useMemo } from 'react';
import { BarChart3, CheckCircle2, Circle, Flame, Sparkles, Target } from 'lucide-react';
import { useAppStore, roastContext } from '../../store/useAppStore';
import { Card, Chip, ProgressBar, SectionTitle } from '../../components/ui';
import { WeekdayAverageChart } from '../../components/charts';
import { formatDuration, MS } from '../../core/time';
import { domainDisplayName } from '../../core/urls';
import { weeklyRoast, type RoastContext } from '../../core/roast/engine';

export function InsightsTab() {
  const snap = useAppStore();
  const ctx = useMemo(
    () => ({ ...roastContext(snap), intensity: snap.settings.roastIntensity }) as RoastContext,
    [snap],
  );
  const roast = useMemo(() => weeklyRoast(ctx), [ctx]);

  const topWeek = snap.last7.domains[0] ?? null;
  const topSharePct = topWeek ? Math.round(topWeek.share * 100) : 0;
  const activeDays = snap.last30.dayCount;
  const bestDay =
    [...snap.history14].filter((d) => d.totalMs > 0).sort((a, b) => a.totalMs - b.totalMs)[0] ??
    null;
  const worstDay =
    [...snap.history14].filter((d) => d.totalMs > 0).sort((a, b) => b.totalMs - a.totalMs)[0] ??
    null;
  const doneChallenges = snap.challenges.filter((c) => c.status === 'done').length;
  const todayTotal = snap.today?.totalMs ?? 0;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-head font-semibold tracking-tight">Insights</h1>
        <p className="text-2xs text-muted mt-0.5">
          Every number here comes straight from your own tracking history.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Weekly roast */}
        <Card glass>
          <SectionTitle title="🔥 Weekly roast" hint="Last 7 days, judged fairly" />
          <p className="text-body leading-relaxed">{roast.text}</p>
        </Card>

        {/* Streak card */}
        <Card>
          <SectionTitle title="Your streak" hint="Days with at least a minute of honest tracking" />
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-card bg-primary/15 text-primary-soft">
              <Flame size={30} />
            </div>
            <div>
              <div className="text-title font-extrabold tabular-nums">
                {snap.profile.streak.current} days
              </div>
              <div className="text-2xs text-muted">
                personal best: {snap.profile.streak.best} · {activeDays} active day
                {activeDays === 1 ? '' : 's'} in the last 30
              </div>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-7 gap-1.5">
            {snap.history14.slice(7).map((d) => (
              <div
                key={d.date}
                title={`${d.date}: ${formatDuration(d.totalMs)}`}
                className={`h-7 rounded-tile ${d.totalMs >= 6 * MS.hour ? 'bg-danger/70' : d.totalMs >= 3 * MS.hour ? 'bg-primary/70' : d.totalMs > 0 ? 'bg-primary/35' : 'bg-surface-2'}`}
              />
            ))}
          </div>
          <p className="text-2xs text-muted mt-2">
            Last 7 days — darker means longer. (Red = 6h+, we need to talk.)
          </p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Weekday rhythm */}
        <Card className="lg:col-span-2">
          <SectionTitle title="Weekly rhythm" hint="Average usage per weekday (last 14 days)" />
          <WeekdayAverageChart days={snap.history14} height={210} />
        </Card>

        {/* Concentration */}
        <Card>
          <SectionTitle title="Focus profile" hint="How concentrated your week is" />
          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-2xs">
                <span className="text-muted">Top site share</span>
                <span className="font-semibold">
                  {topWeek ? `${domainDisplayName(topWeek.domain)} · ${topSharePct}%` : '—'}
                </span>
              </div>
              <ProgressBar value={topWeek?.share ?? 0} className="mt-1.5" />
            </div>
            <div className="grid grid-cols-2 gap-2 text-2xs">
              <div className="rounded-tile bg-surface-2/60 p-2.5">
                <div className="text-muted">Quietest day</div>
                <div className="mt-0.5 font-semibold">
                  {bestDay ? formatDuration(bestDay.totalMs) : '—'}
                </div>
                <div className="text-2xs text-muted">
                  {bestDay
                    ? new Date(bestDay.date + 'T12:00:00').toLocaleDateString('en-US', {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                      })
                    : ''}
                </div>
              </div>
              <div className="rounded-tile bg-surface-2/60 p-2.5">
                <div className="text-muted">Heaviest day</div>
                <div className="mt-0.5 font-semibold">
                  {worstDay ? formatDuration(worstDay.totalMs) : '—'}
                </div>
                <div className="text-2xs text-muted">
                  {worstDay
                    ? new Date(worstDay.date + 'T12:00:00').toLocaleDateString('en-US', {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                      })
                    : ''}
                </div>
              </div>
            </div>
            <p className="text-2xs text-muted">
              {topSharePct >= 60
                ? 'One site rules your week. A little variety never hurt anybody.'
                : topSharePct >= 40
                  ? 'Nicely concentrated — you know what you like.'
                  : 'A balanced browsing diet. Nutritionists approve.'}
            </p>
          </div>
        </Card>
      </div>

      {/* Daily challenges */}
      <Card>
        <SectionTitle
          title="🎯 Daily challenges"
          hint="Three small quests, targets computed from YOUR yesterday — resets at midnight"
          right={
            <Chip
              tone={
                doneChallenges === snap.challenges.length && snap.challenges.length > 0
                  ? 'success'
                  : 'default'
              }
            >
              {doneChallenges}/{snap.challenges.length}
            </Chip>
          }
        />
        {snap.challenges.length === 0 ? (
          <p className="text-2xs text-muted py-4 text-center">
            Challenges appear after your first day of tracking — they need yesterday's real numbers
            as fair targets.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-3">
            {snap.challenges.map((c) => {
              const progress =
                c.unit === 'ms' && c.target > 0 ? Math.min(1, todayTotal / c.target) : 0;
              return (
                <div
                  key={c.id}
                  className={`rounded-card border p-3.5 transition-all duration-fast hover:-translate-y-0.5 hover:shadow-card ${c.status === 'done' ? 'border-success/40 bg-success/5' : 'border-line/15 bg-surface-2/50'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-micro font-semibold leading-snug">{c.title}</span>
                    {c.status === 'done' ? (
                      <CheckCircle2 size={16} className="shrink-0 text-success" />
                    ) : (
                      <Circle size={16} className="shrink-0 text-muted" />
                    )}
                  </div>
                  <p className="text-2xs text-muted mt-1">{c.description}</p>
                  {c.unit === 'ms' && c.status !== 'done' && (
                    <div className="mt-2.5">
                      <ProgressBar
                        value={progress}
                        color={todayTotal >= c.target ? 'rgb(var(--c-danger) / 0.8)' : undefined}
                      />
                      <div className="mt-1 flex justify-between text-2xs text-muted tabular-nums">
                        <span>{formatDuration(todayTotal)}</span>
                        <span>target {formatDuration(c.target)}</span>
                      </div>
                    </div>
                  )}
                  {c.status === 'done' && (
                    <p className="mt-2 text-2xs font-medium text-success">Done! +40 XP</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Fun facts */}
      <Card>
        <SectionTitle title="By the numbers" hint="Little honest facts about your last 14 days" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <FactChip
            icon={<BarChart3 size={14} />}
            label="14-day total"
            value={formatDuration(snap.history14.reduce((s, d) => s + d.totalMs, 0))}
          />
          <FactChip
            icon={<Sparkles size={14} />}
            label="14-day visits"
            value={String(snap.history14.reduce((s, d) => s + d.visits, 0))}
          />
          <FactChip
            icon={<Target size={14} />}
            label="Avg per active day"
            value={formatDuration(snap.last7.dailyAvgMs)}
          />
          <FactChip
            icon={<Flame size={14} />}
            label="Current streak"
            value={`${snap.profile.streak.current} days`}
          />
        </div>
      </Card>
    </div>
  );
}

function FactChip({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-tile border border-line/15 bg-surface-2/60 p-3">
      <div className="flex items-center gap-1.5 text-muted [&>svg]:h-3.5 [&>svg]:w-3.5">
        {icon}
        <span className="text-2xs uppercase tracking-wider">{label}</span>
      </div>
      <div className="mt-1.5 text-neck font-semibold tabular-nums">{value}</div>
    </div>
  );
}
