/**
 * TABAH! — demo fixture.
 *
 * Used ONLY when the dashboard/popup runs outside an extension context (e.g.
 * `npx vite dev` in a plain browser tab, or static preview builds). It lets
 * UI work happen without a real browser session and powers the README
 * screenshots. It is always clearly labelled in the UI as sample data and is
 * never written to storage — the product itself never generates fake stats.
 */

import type { DayStats, TabahData } from '../core/types';
import { dayKey, MS, dayStart, prevDayKey } from '../core/time';
import { defaultProfile, defaultSettings, defaultMeta } from '../core/storage';

interface SiteSeed {
  domain: string;
  minutes: number;
  visits: number;
}

const TODAY: SiteSeed[] = [
  { domain: 'youtube.com', minutes: 147, visits: 14 },
  { domain: 'github.com', minutes: 96, visits: 22 },
  { domain: 'chat.openai.com', minutes: 54, visits: 9 },
  { domain: 'reddit.com', minutes: 41, visits: 17 },
  { domain: 'x.com', minutes: 26, visits: 12 },
  { domain: 'mail.google.com', minutes: 18, visits: 6 },
  { domain: 'figma.com', minutes: 12, visits: 3 },
  { domain: 'news.ycombinator.com', minutes: 9, visits: 4 },
];

const WEEK_PATTERN: number[][] = [
  // [youtube, github, chatgpt, reddit, x, mail, misc…] as minutes per site
  [168, 82, 40, 66, 31, 22, 14],
  [96, 142, 61, 35, 18, 26, 10],
  [210, 55, 33, 74, 40, 18, 22],
  [64, 168, 72, 28, 15, 30, 16],
  [131, 91, 48, 52, 24, 20, 12],
  [54, 30, 22, 48, 44, 12, 36],
  [24, 16, 18, 61, 52, 8, 44],
];

const MISC = ['netflix.com', 'stackoverflow.com', 'notion.so', 'spotify.com', 'twitch.tv'];

/** Relative activity per local hour: office hours, then a long evening. */
const WORKDAY_HOURS = [
  0.3, 0.1, 0, 0, 0, 0, 0, 0.3, 0.8, 1.4, 1.6, 1.5, 1.1, 1.3, 1.5, 1.4, 1.2, 0.9, 0.7, 1, 1.5, 1.8,
  1.6, 0.9,
];
/** Weekends start late and run later. */
const WEEKEND_HOURS = [
  0.8, 0.4, 0.1, 0, 0, 0, 0, 0, 0, 0.3, 0.7, 1, 1.1, 1, 0.9, 1, 1.1, 1, 0.9, 1.2, 1.5, 1.9, 1.9,
  1.4,
];
const WORK_SITES = new Set([
  'github.com',
  'mail.google.com',
  'chat.openai.com',
  'figma.com',
  'notion.so',
  'stackoverflow.com',
]);

/** Hours in the order a site fills them: work sites around midday, the rest around 9 PM. */
function hourPreference(domain: string): number[] {
  const center = WORK_SITES.has(domain) ? 13 : 21;
  const distance = (hour: number) =>
    Math.min(Math.abs(hour - center), 24 - Math.abs(hour - center));
  return Array.from({ length: 24 }, (_, hour) => hour).sort((a, b) => distance(a) - distance(b));
}

/**
 * Spread a finished day over local hours: the day's total follows the
 * weekday/weekend curve, and sites fill those hours in their preferred
 * order — so every site's hours add up exactly to its time.
 */
function addDemoHours(day: DayStats): void {
  const weekday = new Date(dayStart(day.date)).getDay();
  const weights = weekday === 0 || weekday === 6 ? WEEKEND_HOURS : WORKDAY_HOURS;
  const weightSum = weights.reduce((sum, w) => sum + w, 0);
  const capacity = weights.map((w) => Math.floor((day.totalMs * w) / weightSum));
  const peakHour = weights.indexOf(Math.max(...weights));
  capacity[peakHour]! += day.totalMs - capacity.reduce((sum, ms) => sum + ms, 0);
  const sites = Object.values(day.byDomain).sort(
    (a, b) => Number(WORK_SITES.has(b.domain)) - Number(WORK_SITES.has(a.domain)),
  );
  for (const site of sites) {
    let left = site.ms;
    site.hours = {};
    for (const hour of hourPreference(site.domain)) {
      const take = Math.min(left, capacity[hour]!);
      if (take <= 0) continue;
      site.hours[String(hour)] = take;
      capacity[hour]! -= take;
      left -= take;
      if (left === 0) break;
    }
  }
}

function buildDay(dateKey: string, sites: SiteSeed[]): DayStats {
  const dayStartMs = dayStart(dateKey) + 9 * MS.hour;
  const day: DayStats = { date: dateKey, totalMs: 0, visitCount: 0, byDomain: {} };
  for (const site of sites) {
    const ms = Math.round(site.minutes * MS.minute);
    if (ms <= 0) continue;
    day.byDomain[site.domain] = {
      domain: site.domain,
      ms,
      visits: site.visits,
      firstVisit: dayStartMs,
      lastVisit: dayStartMs + ms + 10 * MS.minute,
    };
    day.totalMs += ms;
    day.visitCount += site.visits;
  }
  return day;
}

/** A believable 14-day dataset ending today (deterministic, no randomness). */
export function buildDemoData(now: number = Date.now()): TabahData {
  const days: Record<string, DayStats> = {};
  const todayKey = dayKey(now);

  // Today
  days[todayKey] = buildDay(todayKey, TODAY);

  // Yesterday + previous 12 days from WEEK_PATTERN
  const domains = [
    'youtube.com',
    'github.com',
    'chat.openai.com',
    'reddit.com',
    'x.com',
    'mail.google.com',
  ];
  let key = todayKey;
  for (let i = 1; i <= 13; i++) {
    // Calendar step: epoch − i×24h skips a day across a DST spring-forward.
    key = prevDayKey(key);
    const pattern = WEEK_PATTERN[i % WEEK_PATTERN.length] as number[];
    const sites: SiteSeed[] = domains.map((domain, idx) => ({
      domain,
      minutes: pattern[idx] ?? 0,
      visits: Math.max(2, Math.round((pattern[idx] ?? 0) / 6)),
    }));
    const miscMinutes = pattern[6] ?? 0;
    sites.push({
      domain: MISC[i % MISC.length] as string,
      minutes: miscMinutes,
      visits: Math.max(2, Math.round(miscMinutes / 7)),
    });
    days[key] = buildDay(key, sites);
    // Past days only: today's hours would have to stop at the current hour.
    addDemoHours(days[key]);
  }

  const profile = defaultProfile();
  profile.xp = 620;
  profile.streak = { current: 5, best: 9, lastActiveDay: todayKey };
  profile.achievements = {
    'first-steps': { unlockedAt: now - 14 * MS.day, seen: true },
    'digital-survivor': { unlockedAt: now - 2 * MS.day, seen: true },
    'streak-7': { unlockedAt: now - 2 * MS.day, seen: true },
    'night-owl': { unlockedAt: now - 6 * MS.day, seen: true },
  };
  profile.challenges = {
    date: todayKey,
    items: [
      { id: 'stay-under', status: 'active' },
      { id: 'no-binge', status: 'active' },
      { id: 'no-tab-storm', status: 'active' },
    ],
  };

  return {
    version: 1,
    days,
    profile,
    settings: { ...defaultSettings(), siteLimits: { 'youtube.com': 120, 'reddit.com': 60 } },
    meta: { ...defaultMeta(now - 14 * MS.day), lastWriteAt: now },
  };
}
