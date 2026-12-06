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

const MISC = ['netflix.com', 'stack overflow', 'notion.so', 'spotify.com', 'twitch.tv'];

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
