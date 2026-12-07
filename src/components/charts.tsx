/**
 * TABAH! — Recharts wrappers.
 * All charts are theme-aware (colors from CSS variables) and responsive.
 */

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DayAggregate, DomainUsage } from '../core/types';
import { formatPercent, isRtl, t } from '../i18n';
import {
  formatClockL,
  formatDate,
  formatDuration,
  formatHoursTick,
  weekdayName,
  weekOrder,
} from '../i18n/format';
import { domainColor, domainDisplayName } from '../core/urls';

function cssVar(name: string): string {
  if (typeof window === 'undefined') return '#d98c42';
  return `rgb(${getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(' ').join(',')})`;
}

/**
 * Bar-chart geometry for the active language. Right-to-left readers get a
 * mirrored chart — time flows right to left and the value axis sits on the
 * right — while the SVG itself stays `dir="ltr"`, because Recharts computes
 * label anchors for a left-to-right box and an inherited `rtl` direction
 * would flip every `text-anchor`.
 */
function barLayout() {
  const rtl = isRtl();
  return {
    rtl,
    dir: rtl ? ('rtl' as const) : ('ltr' as const),
    margin: rtl
      ? { top: 8, right: -18, left: 4, bottom: 0 }
      : { top: 8, right: 4, left: -18, bottom: 0 },
  };
}

// ---------------------------------------------------------------------------
// Daily usage — bar chart over N days
// ---------------------------------------------------------------------------

/** Chart animations follow the OS "reduce motion" setting, like the rest of the UI. */
function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  );
}

export function DailyUsageBarChart({
  days,
  height = 220,
  highlightLast = true,
}: {
  days: DayAggregate[];
  height?: number;
  highlightLast?: boolean;
}) {
  const data = days.map((d) => {
    return {
      name: formatDate(d.date, { weekday: 'short' }),
      date: d.date,
      hours: +(d.totalMs / 3_600_000).toFixed(2),
      label: formatDuration(d.totalMs),
      last: false,
    };
  });
  if (data.length > 0) data[data.length - 1]!.last = true;
  const zero = data.every((d) => d.hours === 0);

  if (zero) {
    return (
      <div
        className="flex items-center justify-center rounded-tile border border-dashed border-line/30 bg-surface-2/40"
        style={{ height }}
      >
        <p className="text-2xs text-muted">{t('chart.noTime')}</p>
      </div>
    );
  }

  const layout = barLayout();
  return (
    <div style={{ width: '100%', height }} dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={layout.margin}>
          <CartesianGrid
            vertical={false}
            stroke={cssVar('--c-line')}
            strokeOpacity={0.18}
            strokeDasharray="3 3"
          />
          <XAxis
            dataKey="name"
            reversed={layout.rtl}
            tick={{ fontSize: 11, fill: cssVar('--c-muted') }}
            axisLine={false}
            tickLine={false}
            dy={6}
          />
          <YAxis
            orientation={layout.rtl ? 'right' : 'left'}
            tick={{ fontSize: 11, fill: cssVar('--c-muted') }}
            axisLine={false}
            tickLine={false}
            width={44}
            tickFormatter={(v: number) => formatHoursTick(v)}
          />
          <Tooltip
            cursor={{ fill: cssVar('--c-primary'), fillOpacity: 0.08 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0]?.payload as (typeof data)[number];
              return (
                <div
                  dir={layout.dir}
                  className="rounded-tile border border-line/30 bg-surface px-3 py-2 text-2xs shadow-elevated"
                >
                  <div className="font-semibold text-text">{p.label}</div>
                  <div className="text-muted">
                    {formatDate(p.date, {
                      weekday: 'long',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </div>
                </div>
              );
            }}
          />
          <Bar
            dataKey="hours"
            radius={[6, 6, 2, 2]}
            maxBarSize={34}
            isAnimationActive={!prefersReducedMotion()}
          >
            {data.map((d, i) => (
              <Cell
                key={i}
                fill={highlightLast && d.last ? cssVar('--c-accent') : cssVar('--c-primary')}
                fillOpacity={highlightLast && !d.last ? 0.55 : 0.9}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Usage distribution — donut of top sites
// ---------------------------------------------------------------------------

export function UsageDonut({
  domains,
  size = 200,
  thickness = 26,
}: {
  domains: DomainUsage[];
  size?: number;
  thickness?: number;
}) {
  const top = domains.slice(0, 6);
  const restMs = domains.slice(6).reduce((s, d) => s + d.ms, 0);
  const data = [
    ...top.map((d) => ({ name: domainDisplayName(d.domain), domain: d.domain, value: d.ms })),
    ...(restMs > 0 ? [{ name: t('chart.everythingElse'), domain: '__rest__', value: restMs }] : []),
  ];
  const total = data.reduce((s, d) => s + d.value, 0);

  if (total === 0) {
    return (
      <div
        className="flex items-center justify-center rounded-tile border border-dashed border-line/30 bg-surface-2/40"
        style={{ height: size }}
      >
        <p className="text-2xs text-muted">{t('chart.noSlices')}</p>
      </div>
    );
  }

  return (
    <div style={{ width: size, height: size }} className="relative">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            isAnimationActive={!prefersReducedMotion()}
            data={data}
            dataKey="value"
            innerRadius={(size - thickness * 2) / 2.6}
            outerRadius={(size - thickness) / 2.15}
            paddingAngle={3}
            strokeWidth={0}
          >
            {data.map((d, i) => (
              <Cell
                key={i}
                fill={d.domain === '__rest__' ? cssVar('--c-line') : domainColor(d.domain)}
              />
            ))}
          </Pie>
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0]?.payload as { name: string; value: number };
              return (
                <div
                  dir={isRtl() ? 'rtl' : 'ltr'}
                  className="rounded-tile border border-line/30 bg-surface px-3 py-2 text-2xs shadow-elevated"
                >
                  <div className="font-semibold text-text">{p.name}</div>
                  <div className="text-muted">
                    {formatClockL(p.value)} · {formatPercent((p.value / total) * 100)}
                  </div>
                </div>
              );
            }}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xs text-muted uppercase tracking-wider">{t('chart.total')}</span>
        <span className="text-micro font-semibold tabular-nums">{formatClockL(total)}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Weekday average — bar chart per weekday
// ---------------------------------------------------------------------------

export function WeekdayAverageChart({
  days,
  height = 200,
}: {
  days: DayAggregate[];
  height?: number;
}) {
  // Keyed by JS weekday index; display order and names follow the locale
  // (Monday-first in English, Saturday-first in Persian).
  const sums = new Map<number, { total: number; count: number }>();
  for (const d of days) {
    if (d.totalMs <= 0) continue;
    const weekday = new Date(`${d.date}T12:00:00`).getDay();
    const cur = sums.get(weekday) ?? { total: 0, count: 0 };
    cur.total += d.totalMs;
    cur.count += 1;
    sums.set(weekday, cur);
  }
  const data = weekOrder().map((weekday) => {
    const cur = sums.get(weekday);
    return {
      name: weekdayName(weekday, 'short'),
      hours: cur ? +(cur.total / cur.count / 3_600_000).toFixed(2) : 0,
      avgMs: cur ? cur.total / cur.count : 0,
    };
  });
  const zero = data.every((d) => d.hours === 0);
  if (zero) {
    return (
      <div
        className="flex items-center justify-center rounded-tile border border-dashed border-line/30 bg-surface-2/40"
        style={{ height }}
      >
        <p className="text-2xs text-muted">{t('chart.needMoreDays')}</p>
      </div>
    );
  }
  const layout = barLayout();
  return (
    <div style={{ width: '100%', height }} dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={layout.margin}>
          <CartesianGrid
            vertical={false}
            stroke={cssVar('--c-line')}
            strokeOpacity={0.18}
            strokeDasharray="3 3"
          />
          <XAxis
            dataKey="name"
            reversed={layout.rtl}
            tick={{ fontSize: 11, fill: cssVar('--c-muted') }}
            axisLine={false}
            tickLine={false}
            dy={6}
          />
          <YAxis
            orientation={layout.rtl ? 'right' : 'left'}
            tick={{ fontSize: 11, fill: cssVar('--c-muted') }}
            axisLine={false}
            tickLine={false}
            width={44}
            tickFormatter={(v: number) => formatHoursTick(v)}
          />
          <Tooltip
            cursor={{ fill: cssVar('--c-primary'), fillOpacity: 0.08 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0]?.payload as { name: string; hours: number; avgMs: number };
              return (
                <div
                  dir={layout.dir}
                  className="rounded-tile border border-line/30 bg-surface px-3 py-2 text-2xs shadow-elevated"
                >
                  <div className="font-semibold text-text">
                    {t('chart.weekdayAverage', { day: p.name })}
                  </div>
                  <div className="text-muted">
                    {t('chart.perDay', { time: formatDuration(p.avgMs) })}
                  </div>
                </div>
              );
            }}
          />
          <Bar
            isAnimationActive={!prefersReducedMotion()}
            dataKey="hours"
            radius={[6, 6, 2, 2]}
            maxBarSize={34}
            fill={cssVar('--c-primary')}
            fillOpacity={0.85}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
