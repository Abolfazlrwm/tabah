/**
 * Challenge display text, per language (the definitions hold only logic).
 * Titles carry a `{target}` placeholder filled with the real target —
 * derived from yesterday's stored usage — formatted for the language.
 */

import type { ChallengeDef } from './challenges';
import { formatCount, formatDurationFor, type Locale } from '../../i18n/units';

interface ChallengeText {
  title: string;
  description: string;
}

const EN: Record<string, ChallengeText> = {
  'stay-under': {
    title: 'Stay under {target} today',
    description: "Beat your own pace. 80% of yesterday, rounded kindly. Certified at day's end.",
  },
  'beat-yesterday': {
    title: 'End today under {target}',
    description: "Less time than yesterday. Certified at day's end.",
  },
  'no-binge': {
    title: 'Keep every site under {target}',
    description: "No single site may eat your whole day. Certified at day's end.",
  },
  'focus-sites': {
    title: 'Visit {target} sites or fewer',
    description: "A quiet day across the whole internet. Certified at day's end.",
  },
  'no-tab-storm': {
    title: 'Fewer than {target} tab switches',
    description: "Your tabs called. They want a break. Certified at day's end.",
  },
};

const FA: Record<string, ChallengeText> = {
  'stay-under': {
    title: 'امروز زیر {target} بمان',
    description:
      'از ریتم خودت جلو بزن: ۸۰٪ دیروز، با گردکردنی دست‌ودل‌باز. در پایان روز تأیید می‌شود.',
  },
  'beat-yesterday': {
    title: 'امروز را زیر {target} تمام کن',
    description: 'کمتر از دیروز آنلاین باش. در پایان روز تأیید می‌شود.',
  },
  'no-binge': {
    title: 'هر سایت زیر {target}',
    description: 'هیچ سایتی نباید کل روزت را بخورد. در پایان روز تأیید می‌شود.',
  },
  'focus-sites': {
    title: 'حداکثر به {target} سایت سر بزن',
    description: 'یک روز آرام در کل اینترنت. در پایان روز تأیید می‌شود.',
  },
  'no-tab-storm': {
    title: 'کمتر از {target} بار تب عوض کن',
    description: 'تب‌هایت زنگ زدند؛ کمی استراحت می‌خواهند. در پایان روز تأیید می‌شود.',
  },
};

function textFor(def: ChallengeDef, locale: Locale): ChallengeText {
  return (locale === 'fa' && FA[def.id]) || EN[def.id] || { title: def.id, description: '' };
}

/** The challenge title with its real target filled in, e.g. "Stay under 2h today". */
export function challengeTitle(def: ChallengeDef, target: number, locale: Locale): string {
  const template = textFor(def, locale).title;
  const value = def.unit === 'ms' ? formatDurationFor(target, locale) : formatCount(target, locale);
  return template.replace('{target}', value);
}

export function challengeDescription(def: ChallengeDef, locale: Locale): string {
  return textFor(def, locale).description;
}
