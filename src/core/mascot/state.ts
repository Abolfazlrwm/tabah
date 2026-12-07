/**
 * TABAH! — mascot personality.
 *
 * The mascot's mood is derived from REAL daily statistics (never random) and
 * its lines come from the roast engine, so the character always tells the
 * truth. Late-night usage makes it sleepy, big numbers shock it, improvements
 * make it celebrate, quiet days make it happy.
 */

import type { MascotMood, MascotState, RoastIntensity } from '../types';
import { hourOfDay, MS } from '../time';
import { domainDisplayName } from '../urls';
import { formatCount, formatDurationFor } from '../../i18n/units';
import { dailyRoast, oneLiner, type RoastContext, type RoastLocale } from '../roast/engine';
import { topDomain } from '../aggregations';

/** Derive the mascot's mood from real, current stats. */
export function deriveMood(ctx: RoastContext): MascotMood {
  const totalMs = ctx.today?.totalMs ?? 0;
  const hour = hourOfDay(ctx.now);

  if (hour >= 1 && hour < 5 && totalMs > 0) return 'sleepy';

  const yesterdayMs = ctx.yesterday?.totalMs ?? 0;
  if (yesterdayMs >= MS.hour && totalMs > 0 && totalMs < yesterdayMs * 0.6) return 'celebrate';

  if (totalMs >= 6 * MS.hour) return 'shocked';
  if (totalMs >= 3 * MS.hour) return 'judging';
  if (totalMs >= MS.hour) return 'neutral';
  if (totalMs > 0) return 'happy';
  return 'idle';
}

interface MoodLines {
  sleepy: (hour: string) => string;
  celebrate: string;
  shocked: (total: string, site: string) => string;
  shockedNoSite: (total: string) => string;
  judging: string;
  neutral: string;
  happy: string;
  idle: string;
}

const LINES: Record<RoastLocale, MoodLines> = {
  en: {
    sleepy: (hour) => `It's ${hour} AM. I am a pixel. Even I have a bedtime.`,
    celebrate: 'Look at you, touching grass! I will remember this day forever. (I have no memory.)',
    shocked: (total, site) =>
      `${total} online?! I have run out of judging faces. ${site} must be so proud.`,
    shockedNoSite: (total) =>
      `${total} online. I am speechless. I am a mute pixel. I am STILL speechless.`,
    judging: 'Hmm. I have seen your browser history. I have questions. So many questions.',
    neutral: 'Reasonable usage today. I am bored. Do something funny so I can roast it.',
    happy: 'A light browsing day! The sun is shining. Your inbox is still full, though.',
    idle: 'Ping me when the drama starts.',
  },
  fa: {
    sleepy: (hour) => `ساعت ${hour} بامداده. من یه پیکسلم، ولی حتی منم ساعت خواب دارم.`,
    celebrate: 'ببین کی رفته هوا بخوره! این روز رو تا ابد یادم می‌مونه. (من حافظه ندارم.)',
    shocked: (total, site) =>
      `${total} آنلاین؟! دیگه قیافه‌ی قضاوت‌گر کم آوردم. ${site} حتماً خیلی بهت افتخار می‌کنه.`,
    shockedNoSite: (total) => `${total} آنلاین. زبونم بند اومده. یه پیکسل لالم. هنوزم زبونم بنده.`,
    judging: 'هوم. تاریخچه‌ی مرورگرت رو دیدم. سؤال دارم. کلی سؤال.',
    neutral: 'امروز معقول بودی. حوصله‌م سر رفت. یه کار خنده‌دار بکن که یه تیکه بندازم.',
    happy: 'امروز سبک گذشت! آفتاب درومده. صندوق ایمیلت ولی هنوز پره.',
    idle: 'هر وقت ماجرا شروع شد صدام کن.',
  },
};

/** What the mascot says right now (mood line + real-data flavor). */
export function mascotState(ctx: RoastContext, intensity: RoastIntensity): MascotState {
  const locale: RoastLocale = ctx.locale === 'fa' ? 'fa' : 'en';
  const lines = LINES[locale];
  const mood = deriveMood(ctx);
  const total = formatDurationFor(ctx.today?.totalMs ?? 0, locale);
  const top = topDomain(ctx.today);
  let line: string;

  switch (mood) {
    case 'sleepy':
      line = lines.sleepy(formatCount(hourOfDay(ctx.now), locale));
      break;
    case 'celebrate':
      line = lines.celebrate;
      break;
    case 'shocked':
      line = top ? lines.shocked(total, domainDisplayName(top.domain)) : lines.shockedNoSite(total);
      break;
    case 'judging':
      line = lines.judging;
      break;
    case 'neutral':
      line = lines.neutral;
      break;
    case 'happy':
      line = lines.happy;
      break;
    default:
      line = oneLiner(ctx) || lines.idle;
  }

  // On quiet days, fall back to the rotating one-liner to keep it fresh.
  if (mood === 'neutral' || mood === 'idle') {
    const roast = dailyRoast({ ...ctx, intensity });
    if (ctx.today?.totalMs) line = roast.text;
  }

  return { mood, line };
}

export type { MascotMood, MascotState };
