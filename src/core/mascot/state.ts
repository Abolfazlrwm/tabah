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
import { dailyRoast, oneLiner, type RoastContext } from '../roast/engine';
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

/** What the mascot says right now (mood line + real-data flavor). */
export function mascotState(ctx: RoastContext, intensity: RoastIntensity): MascotState {
  const mood = deriveMood(ctx);
  const top = topDomain(ctx.today);
  let line: string;

  switch (mood) {
    case 'sleepy':
      line = 'It is 3 AM. I am a pixel. Even I have a bedtime.';
      break;
    case 'celebrate':
      line = 'Look at you, touching grass! I will remember this day forever. (I have no memory.)';
      break;
    case 'shocked':
      line = top
        ? `Six hours?! I have run out of judging faces. ${top.domain} must be so proud.`
        : 'Six hours online. I am speechless. I am a mute pixel. I am STILL speechless.';
      break;
    case 'judging':
      line = 'Hmm. I have seen your browser history. I have questions. So many questions.';
      break;
    case 'neutral':
      line = 'Reasonable usage today. I am bored. Do something funny so I can roast it.';
      break;
    case 'happy':
      line = 'A light browsing day! The sun is shining. Your inbox is still full, though.';
      break;
    default:
      line = oneLiner(ctx) || 'Ping me when the drama starts.';
  }

  // On quiet days, fall back to the rotating one-liner to keep it fresh.
  if (mood === 'neutral' || mood === 'idle') {
    const roast = dailyRoast({ ...ctx, intensity });
    if (ctx.today?.totalMs) line = roast.text;
  }

  return { mood, line };
}

export type { MascotMood, MascotState };
