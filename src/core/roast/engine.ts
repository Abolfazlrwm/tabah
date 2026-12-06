/**
 * TABAH! — the Roast engine. 🔥
 *
 * Personality rules:
 *   - Every number in every joke comes from REAL stored data. No fake stats.
 *   - Intensity pools: `gentle` (soft nudges), `savage` (the house voice),
 *     `nuclear` (dramatic — but never offensive, discriminatory, or punching
 *     at anything but the user's own tab habits).
 *   - Selection is deterministic per (kind, day, intensity), so the daily
 *     roast does not flicker on every render. One-liners rotate hourly.
 */

import type { DayStats, PeriodAggregate, Roast, RoastIntensity } from '../types';
import { dayKey, formatDuration, hourOfDay, MS, pct, seededPick } from '../time';
import { domainDisplayName } from '../urls';
import { topDomain } from '../aggregations';

export interface RoastContext {
  today: DayStats | null;
  yesterday: DayStats | null;
  week: PeriodAggregate;
  now: number;
  intensity: RoastIntensity;
}

/** Values every template can safely interpolate. */
interface Params {
  total: string;
  totalMs: number;
  topName: string;
  topMs: string;
  topShare: number;
  visits: number;
  domains: number;
  yesterdayDelta: string;
  weekAvg: string;
  hour: number;
  isMorning: boolean;
  isLate: boolean;
}

function buildParams(ctx: RoastContext): Params {
  const today = ctx.today;
  const totalMs = today?.totalMs ?? 0;
  const top = topDomain(today);
  const weekAvgMs = ctx.week.dayCount > 0 ? ctx.week.totalMs / ctx.week.dayCount : 0;
  const yesterdayMs = ctx.yesterday?.totalMs ?? 0;
  const delta = totalMs - yesterdayMs;
  const hour = hourOfDay(ctx.now);
  return {
    total: formatDuration(totalMs),
    totalMs,
    topName: top ? domainDisplayName(top.domain) : 'nowhere',
    topMs: top ? formatDuration(top.ms) : '0m',
    topShare: top ? pct(top.ms, totalMs) : 0,
    visits: today?.visitCount ?? 0,
    domains: today ? Object.keys(today.byDomain).length : 0,
    yesterdayDelta: `${delta >= 0 ? '+' : ''}${formatDuration(Math.abs(delta))}`,
    weekAvg: formatDuration(weekAvgMs),
    hour,
    isMorning: hour < 12,
    isLate: hour >= 22 || hour < 5,
  };
}

type Template = (p: Params) => string;
type SiteTemplate = (d: DomainParams) => string;

// ---------------------------------------------------------------------------
// Daily roasts
// ---------------------------------------------------------------------------

const DAILY_GENTLE: Template[] = [
  (p) => `Today's internet tour: ${p.total}. Very reasonable. Almost suspiciously reasonable.`,
  (p) => `You gave ${p.topName} ${p.topMs} today. It says thank you.`,
  (p) =>
    `${p.total} online across ${p.domains} sites. A balanced little ecosystem you've got there.`,
  (p) => `Compared to yesterday you're ${p.yesterdayDelta}. The trend is watching. 👀`,
  (p) => `${p.visits} visits today. Curious mind or tab gremlin? History will decide.`,
];

const DAILY_SAVAGE: Template[] = [
  (p) =>
    `You spent ${p.total} online today. ${p.topName} got ${p.topShare}% of it. Bold commitment.`,
  (p) => `Congratulations! You spent ${p.total} on things you'll forget by tomorrow.`,
  (p) => `Your productivity called. It wants a refund. You spent ${p.total} online.`,
  (p) =>
    `${p.topName} has seen more of you today than your friends have. ${p.topMs} of quality time.`,
  (p) =>
    `Day summary: ${p.total} online, ${p.visits} tab switches, ${p.domains} sites. Living the dream.`,
  (p) => `You switched tabs ${p.visits} times today. The tabs are starting to feel objectified.`,
  (p) =>
    `${p.total} on the internet today. That's ${p.weekAvg} worth of average discipline. Wait — that WAS the average.`,
  (p) => `Today you explored ${p.domains} websites. An archaeologist of your own boredom.`,
  (p) =>
    `${p.topName} called. It says you two should see other people. You said "in five minutes".`,
  (p) => `Report card: ${p.total} online. Effort: outstanding. Direction: questionable.`,
];

const DAILY_NUCLEAR: Template[] = [
  (p) => `${p.total}. ONLINE. TODAY. Somewhere, a book quietly starts crying.`,
  (p) =>
    `You and ${p.topName}: ${p.topMs} together today. This is a committed relationship now. It's on the lease.`,
  (p) => `${p.visits} tab switches. Scientists are studying you. The tabs have formed a union.`,
  (p) =>
    `You spent ${p.total} online today — that's ${p.topShare}% of it on ${p.topName}. The others got breadcrumbs.`,
  (p) =>
    `The internet should charge you rent at this point. ${p.total} today. Utilities not included.`,
  (p) =>
    `Grass status: untouched. Internet status: ${p.total} well spent. Grammar status: still fine.`,
  (p) => `You've spent ${p.total} online today. If browsing were a job, you'd have dental by now.`,
];

// ---------------------------------------------------------------------------
// Site-specific roasts (real per-domain stats interpolated)
// ---------------------------------------------------------------------------

interface DomainParams extends Params {
  domain: string;
  domainName: string;
  domainMs: string;
  domainShare: number;
  domainVisits: number;
}

/** Site-specific templates by domain keyword; fallback = generic pool. */
const SITE_ROASTS: {
  match: string[];
  gentle: SiteTemplate[];
  savage: SiteTemplate[];
  nuclear: SiteTemplate[];
}[] = [
  {
    match: ['youtube'],
    gentle: [
      (d) =>
        `${d.domainMs} on ${d.domainName} today. Educational content, surely. Some of it, even.`,
    ],
    savage: [
      (d) =>
        `${d.domainName} thinks you're its full-time employee. ${d.domainMs} today and no PTO requested.`,
      (d) =>
        `${d.domainMs} of ${d.domainName}. Those videos will still be unwatched tomorrow, don't worry.`,
    ],
    nuclear: [
      (d) =>
        `${d.domainMs} on ${d.domainName}. The algorithm has legally adopted you. One more video — said ${d.domainVisits} times.`,
    ],
  },
  {
    match: ['instagram', 'tiktok', 'facebook'],
    gentle: [
      (d) =>
        `${d.domainMs} scrolling ${d.domainName} today. Everyone's vacation looked great, right?`,
    ],
    savage: [
      (d) =>
        `${d.domainName} has seen you more today than your friends have. ${d.domainMs}. They miss you.`,
      (d) => `You gave ${d.domainName} ${d.domainMs} today and it gave you envy. Fair trade?`,
    ],
    nuclear: [
      (d) =>
        `${d.domainMs} on ${d.domainName}. You have now attended ${d.domainVisits} parties you weren't invited to.`,
    ],
  },
  {
    match: ['reddit'],
    gentle: [
      (d) => `${d.domainMs} on ${d.domainName} today. The front page of the internet salutes you.`,
    ],
    savage: [
      (d) => `You opened ${d.domainName} ${d.domainVisits} times today. Are you okay?`,
      (d) =>
        `${d.domainMs} on ${d.domainName}. "Just one more thread" — a horror story in four words.`,
    ],
    nuclear: [
      (d) =>
        `${d.domainVisits} visits to ${d.domainName}. The keyboard shortcuts are worn off your keys. This is your legacy.`,
    ],
  },
  {
    match: ['x.com', 'twitter'],
    gentle: [
      (d) =>
        `${d.domainMs} on ${d.domainName} today. The discourse continues without resolution, as always.`,
    ],
    savage: [
      (d) =>
        `${d.domainMs} arguing with strangers on ${d.domainName}. Your blood pressure says thanks.`,
      (d) =>
        `You checked ${d.domainName} ${d.domainVisits} times. The news changed 0 times. Physics!`,
    ],
    nuclear: [
      (d) => `${d.domainMs} on ${d.domainName} today. You are now legally a discourse participant.`,
    ],
  },
  {
    match: ['netflix', 'twitch'],
    gentle: [
      (d) => `${d.domainMs} on ${d.domainName} today. Next episode, next episode, next episode…`,
    ],
    savage: [
      (d) =>
        `${d.domainMs} on ${d.domainName}. "Are you still watching?" — the hardest question you faced today.`,
    ],
    nuclear: [
      (d) =>
        `${d.domainName} asked if you're still watching. It already knew the answer. ${d.domainMs} worth of knowing.`,
    ],
  },
  {
    match: ['github', 'stackoverflow', 'gitlab'],
    gentle: [
      (d) =>
        `${d.domainMs} on ${d.domainName} today. Building things, or renaming variables? Both count.`,
    ],
    savage: [
      (d) =>
        `${d.domainMs} on ${d.domainName} today. Ship it? Or "one more refactor"? We both know.`,
    ],
    nuclear: [
      (d) =>
        `${d.domainVisits} visits to ${d.domainName} today. The commit messages write themselves. Tragically.`,
    ],
  },
];

const GENERIC_SITE: Record<RoastIntensity, SiteTemplate[]> = {
  gentle: [
    (d) => `${d.domainMs} on ${d.domainName} today. A loyal visitor.`,
    (d) => `You visited ${d.domainName} ${d.domainVisits} time(s) today. Consistent.`,
  ],
  savage: [
    (d) => `${d.domainMs} on ${d.domainName} today. ${d.domainName} knows your secrets now.`,
    (d) => `${d.domainName} got ${d.domainShare}% of your day. The rest was negotiation.`,
  ],
  nuclear: [
    (d) => `${d.domainMs} on ${d.domainName}. This is no longer a visit. It's a residence.`,
    (d) =>
      `${d.domainVisits} visits to ${d.domainName} today. It should start charging you for parking.`,
  ],
};

function siteTemplates(domain: string, intensity: RoastIntensity): SiteTemplate[] {
  for (const group of SITE_ROASTS) {
    if (group.match.some((m) => domain.includes(m))) return group[intensity];
  }
  return GENERIC_SITE[intensity];
}

// ---------------------------------------------------------------------------
// Weekly + achievement + one-liners
// ---------------------------------------------------------------------------

const WEEKLY: Record<RoastIntensity, Template[]> = {
  gentle: [
    (p) => `This week: ${p.total} across the internet. A week of quiet dedication.`,
    (p) => `Weekly average: ${p.weekAvg} per day. The internet appreciates the routine.`,
  ],
  savage: [
    (p) =>
      `This week you spent ${p.total} online. If it were a meeting, it would have been an email.`,
    (p) =>
      `Your weekly average is ${p.weekAvg} per day. The internet is flattered. Your chores are not.`,
    (p) => `A whole week of browsing: ${p.total}. ${p.topName} is basically your landlord now.`,
  ],
  nuclear: [
    (p) => `Weekly total: ${p.total}. At this point the browser should pay YOU a salary.`,
    (p) =>
      `You averaged ${p.weekAvg} per day this week. That's not a habit, that's a residence permit.`,
  ],
};

const ONE_LINERS: Record<RoastIntensity, string[]> = {
  gentle: [
    'The internet is a place. You are just visiting. Probably.',
    'Every tab tells a story. This one tells… several.',
    'Remember: the refresh button is not a personality.',
    'Your future self is watching this tab count. Nervously.',
    'Five more minutes is a unit of measurement, apparently.',
  ],
  savage: [
    'Your browser history called. It wants an explanation.',
    '"Just five more minutes" — you, six tabs ago.',
    'You have exclusively visited websites you will deny visiting.',
    'Somewhere, a productivity guru just felt a disturbance.',
    'The tabs are multiplying again. This is how it starts.',
    'Your attention span left the chat. It did not say goodbye.',
    'New tab, same decisions. A comfort, really.',
    'You, to your to-do list: "we need to see other people".',
  ],
  nuclear: [
    'Scientists have discovered that the "close all tabs" button is, in fact, clickable.',
    'The internet did not need this much of you today. But here we are.',
    'You are one browser restart away from a personality.',
    'Your screen time is now load-bearing for the economy.',
    'Achievement unlocked: the browser filed for emotional support.',
    'Every second online is a second the fridge is not being opened. Balance.',
  ],
};

const ACHIEVEMENT_ROASTS: Record<string, string> = {
  'first-steps': 'First Steps! Tiny legs, giant internet. Welcome aboard.',
  'digital-survivor':
    'Digital Survivor! Seven days tracked. The stats can now judge you with context.',
  'youtube-employee': 'YouTube Employee of the Month! HR would like a word. And five hours back.',
  'touch-grass':
    'TOUCH GRASS UNLOCKED! You used less internet than yesterday. Photosynthesis pending.',
  'scroll-legend': 'Scroll Legend! 50 visits to one site. The scroll bar fears you now.',
  'focus-master': 'Focus Master! Under 2 hours and 5 sites. The discipline is showing off.',
  'night-owl': 'Night Owl! 1–4 AM browsing. The moon appreciates the company.',
  'early-bird': 'Up before 6 AM?! The worms are not ready for you.',
  'the-balancer': 'The Balancer! No site above 40%. A renaissance browser walks among us.',
  'streak-7': '7-day streak! Consistency unlocked. The graph is officially smug.',
  marathoner: '8+ hours in a day. We are not mad. We are taking notes. For a documentary.',
  'tab-sommelier':
    'Tab Sommelier! 15 distinct sites in one day. A refined palate of procrastination.',
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

function mkRoast(kind: Roast['kind'], text: string, seed: string): Roast {
  return { kind, text, seed };
}

/** The roast for "today so far" — stable within a day + intensity. */
export function dailyRoast(ctx: RoastContext): Roast {
  const p = buildParams(ctx);
  if (p.totalMs === 0) {
    return mkRoast('daily', 'No browsing recorded yet today. The tabs rest. For now.', 'empty');
  }
  const pool =
    ctx.intensity === 'gentle'
      ? DAILY_GENTLE
      : ctx.intensity === 'nuclear'
        ? DAILY_NUCLEAR
        : DAILY_SAVAGE;
  const seed = `daily:${dayKey(ctx.now)}:${ctx.intensity}`;
  return mkRoast('daily', seededPick(pool, seed)(p), seed);
}

/** Roast a specific domain using its REAL usage. */
export function domainRoast(ctx: RoastContext, domain: string): Roast {
  const day = ctx.today;
  const stats = day?.byDomain[domain];
  const p = buildParams(ctx);
  const dp: DomainParams = {
    ...p,
    domain,
    domainName: domainDisplayName(domain),
    domainMs: stats ? formatDuration(stats.ms) : '0m',
    domainShare: stats && day ? pct(stats.ms, day.totalMs) : 0,
    domainVisits: stats?.visits ?? 0,
  };
  if (!stats || stats.ms <= 0) {
    return mkRoast(
      'domain',
      `${dp.domainName} got no tracked time today. Suspicious restraint. Respect.`,
      `empty:${domain}`,
    );
  }
  const seed = `domain:${dayKey(ctx.now)}:${domain}:${ctx.intensity}`;
  return mkRoast('domain', seededPick(siteTemplates(domain, ctx.intensity), seed)(dp), seed);
}

/** Weekly roast across the last 7 days. */
export function weeklyRoast(ctx: RoastContext): Roast {
  const p = buildParams(ctx);
  if (ctx.week.totalMs === 0) {
    return mkRoast(
      'weekly',
      'A quiet week on the internet. The stats are ghosting you.',
      'week:empty',
    );
  }
  const seed = `weekly:${dayKey(ctx.now)}:${ctx.intensity}`;
  return mkRoast('weekly', seededPick(WEEKLY[ctx.intensity], seed)(p), seed);
}

/** Celebration line for a freshly unlocked achievement. */
export function achievementRoast(achievementId: string): string {
  return ACHIEVEMENT_ROASTS[achievementId] ?? 'Achievement unlocked! The stats salute you.';
}

/** Random one-liner; rotates hourly so it feels alive without flickering. */
export function oneLiner(ctx: RoastContext): string {
  const seed = `liner:${dayKey(ctx.now)}:${hourOfDay(ctx.now)}:${ctx.intensity}`;
  return seededPick(ONE_LINERS[ctx.intensity], seed);
}

export { MS };
