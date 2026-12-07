/**
 * TABAH! — Insights tab: weekly roast, weekday rhythm, challenges, streak.
 */

import { useMemo } from 'react';
import { BarChart3, CheckCircle2, Circle, Flame, Sparkles, Target } from 'lucide-react';
import { useAppStore, roastContext } from '../../store/useAppStore';
import { Card, Chip, Duration, ProgressBar, SectionTitle } from '../../components/ui';
import { WeekdayAverageChart } from '../../components/charts';
import { MS } from '../../core/time';
import { formatNumber, formatPercent, t, tp } from '../../i18n';
import { formatDate, formatDuration } from '../../i18n/format';
import { CHALLENGE_XP } from '../../core/gamification/challenges';
import { domainDisplayName } from '../../core/urls';
import { weeklyRoast } from '../../core/roast/engine';

export function InsightsTab() {
  const snap = useAppStore();
  const ctx = useMemo(() => roastContext(snap), [snap]);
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
        <h1 className="text-head font-semibold tracking-tight">{t('insights.title')}</h1>
        <p className="text-2xs text-muted mt-0.5">{t('insights.subtitle')}</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Weekly roast */}
        <Card glass>
          <SectionTitle title={t('insights.weeklyRoast')} hint={t('insights.weeklyRoastHint')} />
          <p className="text-body leading-relaxed">{roast.text}</p>
        </Card>

        {/* Streak card */}
        <Card>
          <SectionTitle title={t('insights.streak')} hint={t('insights.streakHint')} />
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-card bg-primary/15 text-primary-soft">
              <Flame size={30} />
            </div>
            <div>
              <div className="text-title font-extrabold tabular-nums">
                {tp('insights.days', snap.profile.streak.current)}
              </div>
              <div className="text-2xs text-muted">
                {tp('insights.best', activeDays, { best: snap.profile.streak.best })}
              </div>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-7 gap-1.5">
            {snap.history14.slice(7).map((d) => (
              <div
                key={d.date}
                title={t('popup.dayTitle', {
                  date: formatDate(d.date, { weekday: 'long', month: 'short', day: 'numeric' }),
                  time: formatDuration(d.totalMs),
                })}
                className={`h-7 rounded-tile ${d.totalMs >= 6 * MS.hour ? 'bg-danger/70' : d.totalMs >= 3 * MS.hour ? 'bg-primary/70' : d.totalMs > 0 ? 'bg-primary/35' : 'bg-surface-2'}`}
              />
            ))}
          </div>
          <p className="text-2xs text-muted mt-2">{t('insights.heatNote')}</p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Weekday rhythm */}
        <Card className="lg:col-span-2">
          <SectionTitle title={t('insights.rhythm')} hint={t('insights.rhythmHint')} />
          <WeekdayAverageChart days={snap.history14} height={210} />
        </Card>

        {/* Concentration */}
        <Card>
          <SectionTitle title={t('insights.focus')} hint={t('insights.focusHint')} />
          <div className="space-y-3">
            <div>
              <div className="flex justify-between text-2xs">
                <span className="text-muted">{t('insights.topShare')}</span>
                <span className="font-semibold">
                  {topWeek
                    ? t('insights.topShareValue', {
                        site: domainDisplayName(topWeek.domain),
                        share: formatPercent(topSharePct),
                      })
                    : '—'}
                </span>
              </div>
              <ProgressBar value={topWeek?.share ?? 0} className="mt-1.5" />
            </div>
            <div className="grid grid-cols-2 gap-2 text-2xs">
              <div className="rounded-tile bg-surface-2/60 p-2.5">
                <div className="text-muted">{t('insights.quietest')}</div>
                <div className="mt-0.5 font-semibold">
                  {bestDay ? formatDuration(bestDay.totalMs) : '—'}
                </div>
                <div className="text-2xs text-muted">
                  {bestDay
                    ? formatDate(bestDay.date, { weekday: 'short', month: 'short', day: 'numeric' })
                    : ''}
                </div>
              </div>
              <div className="rounded-tile bg-surface-2/60 p-2.5">
                <div className="text-muted">{t('insights.heaviest')}</div>
                <div className="mt-0.5 font-semibold">
                  {worstDay ? formatDuration(worstDay.totalMs) : '—'}
                </div>
                <div className="text-2xs text-muted">
                  {worstDay
                    ? formatDate(worstDay.date, {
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
                ? t('insights.oneSiteRules')
                : topSharePct >= 40
                  ? t('insights.concentrated')
                  : t('insights.balanced')}
            </p>
          </div>
        </Card>
      </div>

      {/* Daily challenges */}
      <Card>
        <SectionTitle
          title={t('insights.challenges')}
          hint={t('insights.challengesHint')}
          right={
            <Chip
              tone={
                doneChallenges === snap.challenges.length && snap.challenges.length > 0
                  ? 'success'
                  : 'default'
              }
            >
              {t('insights.challengesCount', {
                done: doneChallenges,
                total: snap.challenges.length,
              })}
            </Chip>
          }
        />
        {snap.challenges.length === 0 ? (
          <p className="text-2xs text-muted py-4 text-center">{t('insights.challengesEmpty')}</p>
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
                        <span>{t('insights.target', { time: formatDuration(c.target) })}</span>
                      </div>
                    </div>
                  )}
                  {c.status === 'done' && (
                    <p className="mt-2 text-2xs font-medium text-success">
                      {t('insights.done', { xp: CHALLENGE_XP })}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Fun facts */}
      <Card>
        <SectionTitle title={t('insights.byNumbers')} hint={t('insights.byNumbersHint')} />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <FactChip
            icon={<BarChart3 size={14} />}
            label={t('insights.total14')}
            value={<Duration ms={snap.history14.reduce((s, d) => s + d.totalMs, 0)} />}
          />
          <FactChip
            icon={<Sparkles size={14} />}
            label={t('insights.visits14')}
            value={formatNumber(snap.history14.reduce((s, d) => s + d.visits, 0))}
          />
          <FactChip
            icon={<Target size={14} />}
            label={t('insights.avgActive')}
            value={<Duration ms={snap.last7.dailyAvgMs} />}
          />
          <FactChip
            icon={<Flame size={14} />}
            label={t('insights.currentStreak')}
            value={tp('insights.days', snap.profile.streak.current)}
          />
        </div>
      </Card>
    </div>
  );
}

function FactChip({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) {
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
