/**
 * TABAH! — hour-by-hour heatmap: average active time per weekday and local
 * hour. Plain CSS grid (no chart library): 168 cells, one color ramp, and
 * the grid follows the page direction, so Persian reads hours right to left.
 */

import type { HourlyRhythm } from '../core/aggregations';
import { t, tp } from '../i18n';
import { formatDuration, formatHour, weekOrder, weekdayName } from '../i18n/format';

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
/** Hour labels every three hours; the in-between ones hide on narrow screens. */
const LABELED_HOURS = HOURS.filter((hour) => hour % 3 === 0);

/** Below this many covered days a weekday rests on a single sample. */
const SETTLED_DAYS = 7;

/** Opacity for a cell: a floor so light hours stay visible, then linear in time. */
export function cellAlpha(ms: number, max: number): number {
  if (ms <= 0 || max <= 0) return 0;
  return 0.12 + 0.88 * Math.min(1, ms / max);
}

export function HourHeatmap({ rhythm }: { rhythm: HourlyRhythm }) {
  const { grid, coveredDays, peak } = rhythm;
  if (coveredDays === 0 || !peak) {
    return <p className="text-2xs text-muted py-6 text-center">{t('insights.hoursEmpty')}</p>;
  }

  const peakDay = weekdayName(peak.weekday, 'long');
  const peakHour = formatHour(peak.hour);
  const peakTime = formatDuration(peak.ms);

  return (
    <div>
      <div
        role="img"
        aria-label={t('insights.hoursAria', { day: peakDay, hour: peakHour, time: peakTime })}
        className="grid gap-[3px]"
        style={{ gridTemplateColumns: 'auto repeat(24, minmax(0, 1fr))' }}
      >
        <span aria-hidden="true" />
        {LABELED_HOURS.map((hour) => (
          <span
            key={hour}
            aria-hidden="true"
            className={`col-span-3 truncate text-2xs text-muted tabular-nums ${hour % 6 === 0 ? '' : 'max-sm:invisible'}`}
          >
            {formatHour(hour)}
          </span>
        ))}
        {weekOrder().map((weekday) => (
          <HeatmapRow key={weekday} weekday={weekday} row={grid[weekday] ?? []} max={peak.ms} />
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-2xs text-muted">
        <span>
          {t('insights.hoursPeak', { day: peakDay, hour: peakHour, time: peakTime })}
          {coveredDays < SETTLED_DAYS && ` ${tp('insights.hoursEarly', coveredDays)}`}
        </span>
        <span aria-hidden="true" className="flex items-center gap-1.5">
          {t('insights.hoursLess')}
          {[0.12, 0.34, 0.56, 0.78, 1].map((alpha) => (
            <span
              key={alpha}
              className="h-2.5 w-2.5 rounded-[3px]"
              style={{ backgroundColor: `rgb(var(--c-primary) / ${alpha})` }}
            />
          ))}
          {t('insights.hoursMore')}
        </span>
      </div>
    </div>
  );
}

function HeatmapRow({ weekday, row, max }: { weekday: number; row: number[]; max: number }) {
  const day = weekdayName(weekday, 'long');
  return (
    <>
      <span aria-hidden="true" className="pe-2 text-2xs leading-none text-muted self-center">
        {weekdayName(weekday, 'short')}
      </span>
      {HOURS.map((hour) => {
        const ms = row[hour] ?? 0;
        const alpha = cellAlpha(ms, max);
        return (
          <span
            key={hour}
            title={t('insights.hoursCell', {
              day,
              hour: formatHour(hour),
              time: formatDuration(ms),
            })}
            className={`h-5 rounded-[3px] ${alpha === 0 ? 'bg-surface-2' : ''}`}
            style={
              alpha === 0 ? undefined : { backgroundColor: `rgb(var(--c-primary) / ${alpha})` }
            }
          />
        );
      })}
    </>
  );
}
