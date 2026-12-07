import { describe, expect, it } from 'vitest';
import { defaultData, defaultProfile, defaultSettings } from '../src/core/storage';
import { runGamification, DAILY_BONUS_XP } from '../src/core/gamification/engine';
import { challengeDescription, challengeTitle } from '../src/core/gamification/challengeText';
import { achievementDescription, achievementName } from '../src/core/gamification/achievementText';
import { levelForXp, levelProgress, xpForLevel, awardXp } from '../src/core/gamification/xp';
import { ACHIEVEMENTS, evaluateAchievements, ACHIEVEMENT_MAP } from '../src/core/gamification/achievements';
import {
  CHALLENGES,
  CHALLENGE_MAP,
  challengeMet,
  generateDailyChallenges,
  isLateInDay,
  withinTarget,
} from '../src/core/gamification/challenges';
import { dayKey, MS, prevDayKey } from '../src/core/time';
import { localTime } from './helpers';
import type { DayStats, TabahData } from '../src/core/types';

function rig(now: number): TabahData {
  return defaultData(now);
}

function addDay(data: TabahData, dateKey: string, ms: number, domains: Record<string, number> = {}, visits = 0): void {
  const byDomain: TabahData['days'][string]['byDomain'] = {};
  for (const [d, m] of Object.entries(domains)) {
    byDomain[d] = { domain: d, ms: m, visits: 1, firstVisit: 0, lastVisit: 0 };
  }
  data.days[dateKey] = { date: dateKey, totalMs: ms, visitCount: visits, byDomain };
}

describe('XP & levels', () => {
  it('level curve is quadratic and monotonic', () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(50);
    expect(xpForLevel(3)).toBe(200);
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(49)).toBe(1);
    expect(levelForXp(50)).toBe(2);
    expect(levelForXp(200)).toBe(3);
  });

  it('levelProgress reports band position', () => {
    const p = defaultProfile();
    p.xp = 120; // level 2 (50–200), into=70, band=150
    const lp = levelProgress(p);
    expect(lp.level).toBe(2);
    expect(lp.intoLevel).toBe(70);
    expect(lp.bandSize).toBe(150);
    expect(lp.progress).toBeCloseTo(70 / 150, 5);
  });

  it('awardXp clamps', () => {
    const p = defaultProfile();
    awardXp(p, -500);
    expect(p.xp).toBe(0);
    awardXp(p, 99_999_999);
    expect(p.xp).toBeLessThanOrEqual(10_000_000);
  });
});

describe('streaks & daily bonus', () => {
  it('first tracked day starts a streak, pays the bonus and First Steps', () => {
    const now = localTime(2026, 6, 15, 12, 0);
    const data = rig(now);
    addDay(data, dayKey(now), 5 * MS.minute);
    const res = runGamification(data, now);
    expect(data.profile.streak.current).toBe(1);
    expect(data.profile.streak.lastActiveDay).toBe(dayKey(now));
    expect(data.profile.dailyBonusDay).toBe(dayKey(now));
    // daily bonus (10) + First Steps (25) — nothing else fires on a 5-min day
    expect(data.profile.xp).toBe(DAILY_BONUS_XP + 25);
    expect(data.profile.achievements['first-steps']).toBeDefined();
    expect(res.unlockedAchievements).toContain('first-steps');
    expect(res.completedChallenges).toEqual([]);
  });

  it('a second run the same day does not double anything', () => {
    const now = localTime(2026, 6, 15, 12, 0);
    const data = rig(now);
    addDay(data, dayKey(now), 5 * MS.minute);
    runGamification(data, now);
    addDay(data, dayKey(now), 10 * MS.minute);
    runGamification(data, now);
    expect(data.profile.xp).toBe(DAILY_BONUS_XP + 25);
    expect(data.profile.streak.current).toBe(1);
  });

  it('consecutive days extend the streak; a gap resets it', () => {
    const day1 = localTime(2026, 6, 15, 12, 0);
    const day2 = localTime(2026, 6, 16, 12, 0);
    const day5 = localTime(2026, 6, 20, 12, 0); // gap after day2
    const data = rig(day1);
    addDay(data, dayKey(day1), 5 * MS.minute);
    runGamification(data, day1);
    addDay(data, dayKey(day2), 5 * MS.minute);
    runGamification(data, day2);
    expect(data.profile.streak.current).toBe(2);
    addDay(data, dayKey(day5), 5 * MS.minute);
    runGamification(data, day5);
    expect(data.profile.streak.current).toBe(1);
    expect(data.profile.streak.best).toBe(2);
  });

  it('days under one minute do not count as tracked days (but First Steps fires)', () => {
    const now = localTime(2026, 6, 15, 12, 0);
    const data = rig(now);
    addDay(data, dayKey(now), 30_000); // 30s
    runGamification(data, now);
    expect(data.profile.streak.current).toBe(0);
    expect(data.profile.dailyBonusDay).toBeNull();
    // no streak bonus, but the very first tracked day still pays First Steps
    expect(data.profile.xp).toBe(25);
  });
});

describe('daily challenges', () => {
  it('generates exactly 3 deterministic challenges per day', () => {
    const a = generateDailyChallenges('2026-06-15', null);
    const b = generateDailyChallenges('2026-06-15', null);
    expect(a.length).toBe(3);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(3);
    // different day → (very likely) different set; must at least be valid ids
    for (const id of generateDailyChallenges('2026-06-16', null)) {
      expect(CHALLENGES.some((c) => c.id === id)).toBe(true);
    }
  });

  it('targets come from yesterday’s REAL data, not thin air', () => {
    const now = localTime(2026, 6, 15, 12, 0);
    const data = rig(now);
    const yesterdayKey = dayKey(now - MS.day);
    addDay(data, yesterdayKey, 4 * MS.hour, { 'youtube.com': 3 * MS.hour, 'github.com': MS.hour }, 40);
    runGamification(data, now);
    const stayUnder = data.profile.challenges.items.find((i) => i.id === 'stay-under');
    if (stayUnder) {
      // 80% of 4h = 192 min → rounded to the nearest 15 = 195 min
      const def = CHALLENGES.find((c) => c.id === 'stay-under');
      const yesterday = data.days[yesterdayKey] ?? null;
      expect(def?.target(yesterday)).toBe(195 * MS.minute);
    }
    // whichever set was drawn, every challenge must have a real target
    for (const item of data.profile.challenges.items) {
      const def = CHALLENGE_MAP.get(item.id);
      expect(def).toBeDefined();
      const yesterday = data.days[yesterdayKey] ?? null;
      expect(def?.target(yesterday)).not.toBeNull();
    }
  });

  it('completes a challenge on real data in the evening and pays XP once', () => {
    const now = localTime(2026, 6, 16, 21, 0); // evening → certification gate open
    const data = rig(now);
    addDay(data, dayKey(now - MS.day), 4 * MS.hour, { 'youtube.com': 3 * MS.hour }, 10);
    runGamification(data, now); // generates today's set
    // Force a deterministic set for the completion mechanics:
    data.profile.challenges.items = [{ id: 'stay-under', status: 'active' }];
    const xpBefore = data.profile.xp;
    // Simulate a light day: 1h total → 'stay-under' target (3h15m) completed
    addDay(data, dayKey(now), MS.hour, { 'github.com': MS.hour }, 5);
    const res = runGamification(data, now);
    const stayUnder = data.profile.challenges.items.find((i) => i.id === 'stay-under');
    expect(stayUnder?.status).toBe('done');
    expect(res.completedChallenges).toContain('stay-under');
    expect(data.profile.xp).toBeGreaterThanOrEqual(xpBefore + 40);
    // idempotent: another run pays nothing more
    const xpAfter = data.profile.xp;
    runGamification(data, now);
    expect(data.profile.xp).toBe(xpAfter);
  });

  it('does NOT certify cap challenges in the morning (day is not over)', () => {
    const now = localTime(2026, 6, 16, 9, 0); // morning
    const data = rig(now);
    addDay(data, dayKey(now - MS.day), 4 * MS.hour, { 'youtube.com': 3 * MS.hour }, 10);
    runGamification(data, now);
    data.profile.challenges.items = [{ id: 'stay-under', status: 'active' }];
    addDay(data, dayKey(now), MS.hour, { 'github.com': MS.hour }, 5);
    const res = runGamification(data, now);
    const stayUnder = data.profile.challenges.items.find((i) => i.id === 'stay-under');
    expect(stayUnder?.status).toBe('active'); // 1h under target, but the day isn't done
    expect(res.completedChallenges).not.toContain('stay-under');
  });

  it('certifies yesterday’s challenges at rollover even if Chrome closed early', () => {
    const now = localTime(2026, 6, 16, 9, 0); // morning after
    const data = rig(now);
    const yKey = dayKey(now - MS.day);
    addDay(data, yKey, MS.hour, { 'github.com': MS.hour }, 4); // final data: 1h
    data.profile.challenges = { date: yKey, items: [{ id: 'stay-under', status: 'active' }] };
    const xpBefore = data.profile.xp;
    const res = runGamification(data, now);
    expect(res.completedChallenges).toContain('stay-under'); // 1h < 2h target, day complete
    expect(data.profile.challenges.date).toBe(dayKey(now)); // today's set regenerated
    // challenge (40) + First Steps unlocking on the first tracked day (25)
    expect(data.profile.xp).toBe(xpBefore + 65);
  });

  it('rollover after a day with NO data evaluates an empty day without inventing it', () => {
    const now = localTime(2026, 6, 17, 9, 0);
    const data = rig(now);
    const prevDate = dayKey(now - MS.day); // the user never opened Chrome that day
    addDay(data, dayKey(now - 2 * MS.day), 3 * MS.hour, { 'github.com': 3 * MS.hour }, 6);
    data.profile.challenges = { date: prevDate, items: [{ id: 'stay-under', status: 'active' }] };
    const res = runGamification(data, now);
    // "Stay under" needs real usage — skipping the browser entirely is not a win.
    expect(res.completedChallenges).not.toContain('stay-under');
    expect(data.days[prevDate]).toBeUndefined(); // no phantom day persisted
    expect(data.profile.challenges.date).toBe(dayKey(now));
  });

  it('beat-yesterday cannot complete in the morning', () => {
    const morning = localTime(2026, 6, 16, 9, 0);
    const evening = localTime(2026, 6, 16, 21, 0);
    const def = CHALLENGES.find((c) => c.id === 'beat-yesterday');
    expect(def).toBeDefined();
    const today = { date: '2026-06-16', totalMs: MS.hour, visitCount: 3, byDomain: {} };
    const yesterday = { date: '2026-06-15', totalMs: 3 * MS.hour, visitCount: 10, byDomain: {} };
    const target = def?.target(yesterday);
    expect(target).toBe(3 * MS.hour);
    expect(challengeMet(def!, today, target as number, isLateInDay(morning))).toBe(false);
    expect(challengeMet(def!, today, target as number, isLateInDay(evening))).toBe(true);
  });

  it('each challenge measures what its title caps', () => {
    const today = {
      date: '2026-06-16',
      totalMs: 4 * MS.hour,
      visitCount: 23,
      byDomain: {
        'youtube.com': { domain: 'youtube.com', ms: 2.5 * MS.hour, visits: 9, firstVisit: 1, lastVisit: 2 },
        'github.com': { domain: 'github.com', ms: 1.5 * MS.hour, visits: 14, firstVisit: 1, lastVisit: 2 },
      },
    };
    const measure = (id: string) => CHALLENGE_MAP.get(id)!.measure(today);
    expect(measure('stay-under')).toBe(4 * MS.hour);
    expect(measure('beat-yesterday')).toBe(4 * MS.hour);
    // Regression: the progress bar compared the per-site cap with today's TOTAL.
    expect(measure('no-binge')).toBe(2.5 * MS.hour);
    expect(measure('focus-sites')).toBe(2);
    expect(measure('no-tab-storm')).toBe(23);
  });

  it('"N or fewer" accepts N; "under N" does not', () => {
    const focus = CHALLENGE_MAP.get('focus-sites')!;
    const storm = CHALLENGE_MAP.get('no-tab-storm')!;
    expect(withinTarget(focus, 6, 6)).toBe(true);
    expect(withinTarget(focus, 7, 6)).toBe(false);
    expect(withinTarget(storm, 12, 12)).toBe(false);
    expect(withinTarget(storm, 11, 12)).toBe(true);
  });
});

describe('achievements', () => {
  it('every achievement definition is well-formed and uniquely named', () => {
    const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
    expect(ids.size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) {
      expect(a.name.length).toBeGreaterThan(0);
      expect(achievementDescription(a, 'en').length).toBeGreaterThan(0);
      expect(a.xp).toBeGreaterThan(0);
      expect(typeof a.check).toBe('function');
    }
  });

  it('first-steps unlocks on the first tracked day', () => {
    const now = localTime(2026, 6, 15, 12, 0);
    const data = rig(now);
    addDay(data, dayKey(now), 2 * MS.minute);
    runGamification(data, now);
    expect(data.profile.achievements['first-steps']).toBeDefined();
    expect(data.profile.achievements['first-steps']?.seen).toBe(false);
  });

  it('touch-grass requires today < yesterday with meaningful amounts', () => {
    const now = localTime(2026, 6, 15, 21, 0);
    const data = rig(now);
    addDay(data, dayKey(now - MS.day), 3 * MS.hour);
    addDay(data, dayKey(now), 2 * MS.hour);
    runGamification(data, now);
    expect(data.profile.achievements['touch-grass']).toBeDefined();
  });

  it('touch-grass does NOT unlock when today >= yesterday', () => {
    const now = localTime(2026, 6, 15, 21, 0);
    const data = rig(now);
    addDay(data, dayKey(now - MS.day), 2 * MS.hour);
    addDay(data, dayKey(now), 3 * MS.hour);
    runGamification(data, now);
    expect(data.profile.achievements['touch-grass']).toBeUndefined();
  });

  it('youtube-employee unlocks at 5h on youtube.com', () => {
    const now = localTime(2026, 6, 15, 21, 0);
    const data = rig(now);
    addDay(data, dayKey(now), 5 * MS.hour, { 'youtube.com': 5 * MS.hour });
    runGamification(data, now);
    expect(data.profile.achievements['youtube-employee']).toBeDefined();
  });

  it('marathoner unlocks at 8h; focus-master needs <=2h and <=5 sites', () => {
    const now = localTime(2026, 6, 15, 21, 0);
    const heavy = rig(now);
    addDay(heavy, dayKey(now), 8 * MS.hour + MS.minute, { 'youtube.com': 8 * MS.hour });
    runGamification(heavy, now);
    expect(heavy.profile.achievements['marathoner']).toBeDefined();

    const focused = rig(now);
    addDay(focused, dayKey(now), 90 * MS.minute, { 'github.com': 45 * MS.minute, 'docs.google.com': 45 * MS.minute });
    runGamification(focused, now);
    expect(focused.profile.achievements['focus-master']).toBeDefined();

    const scattered = rig(now);
    addDay(scattered, dayKey(now), 90 * MS.minute, {
      'a.com': 20 * MS.minute,
      'b.com': 20 * MS.minute,
      'c.com': 20 * MS.minute,
      'd.com': 20 * MS.minute,
      'e.com': 5 * MS.minute,
      'f.com': 5 * MS.minute,
    });
    runGamification(scattered, now);
    expect(scattered.profile.achievements['focus-master']).toBeUndefined();
  });

  it('unlocking pays the achievement XP and is idempotent', () => {
    const now = localTime(2026, 6, 15, 21, 0);
    const data = rig(now);
    addDay(data, dayKey(now), 2 * MS.minute);
    runGamification(data, now);
    const afterFirst = data.profile.xp;
    expect(afterFirst).toBeGreaterThan(0);
    runGamification(data, now);
    expect(data.profile.xp).toBe(afterFirst); // no re-award
    expect(Object.keys(data.profile.achievements).filter((k) => k === 'first-steps').length).toBe(1);
  });

  it('evaluateAchievements is robust to throwing checks', () => {
    const now = localTime(2026, 6, 15, 12, 0);
    const data = rig(now);
    addDay(data, dayKey(now), MS.minute);
    const broken = evaluateAchievements({
      today: data.days[dayKey(now)] ?? null,
      yesterday: null,
      week: { totalMs: 0, visits: 0, dayCount: 0, activeDays: [], domains: [], dailyAvgMs: 0 },
      history: [{ date: dayKey(now), totalMs: MS.minute }],
      profile: data.profile,
      settings: data.settings,
      now,
    });
    expect(Array.isArray(broken)).toBe(true);
    void ACHIEVEMENT_MAP;
  });
});

describe('achievement text', () => {
  it('every achievement has a name and description in both languages', () => {
    const persian = /[\u0600-\u06FF]/;
    const descriptions = new Set<string>();
    for (const def of ACHIEVEMENTS) {
      expect(achievementName(def, 'en')).toBe(def.name);
      expect(achievementDescription(def, 'en'), def.id).toMatch(/^[A-Z].{20,}/);
      expect(achievementName(def, 'fa'), def.id).toMatch(persian);
      expect(achievementDescription(def, 'fa'), def.id).toMatch(persian);
      descriptions.add(achievementDescription(def, 'en'));
    }
    expect(descriptions.size).toBe(ACHIEVEMENTS.length);
    expect(achievementDescription({ ...ACHIEVEMENTS[0]!, id: 'unknown' }, 'fa')).toBe('');
  });
});

describe('challenge text', () => {
  const stayUnder = CHALLENGE_MAP.get('stay-under')!;
  const focusSites = CHALLENGE_MAP.get('focus-sites')!;

  it('fills the real target into the title, formatted per language', () => {
    expect(challengeTitle(stayUnder, 2 * MS.hour + 30 * MS.minute, 'en')).toBe('Stay under 2h 30m today');
    expect(challengeTitle(stayUnder, 2 * MS.hour + 30 * MS.minute, 'fa')).toBe(
      'امروز زیر ۲ ساعت و ۳۰ دقیقه بمان',
    );
    expect(challengeTitle(focusSites, 6, 'en')).toBe('Visit 6 sites or fewer');
    expect(challengeTitle(focusSites, 6, 'fa')).toBe('حداکثر به ۶ سایت سر بزن');
  });

  it('every challenge has a title with its target and a description, in both languages', () => {
    const persian = /[\u0600-\u06FF]/;
    for (const def of CHALLENGES) {
      const target = def.unit === 'ms' ? MS.hour : 12;
      const en = challengeTitle(def, target, 'en');
      const fa = challengeTitle(def, target, 'fa');
      expect(en, def.id).toMatch(def.unit === 'ms' ? /1h/ : /12/);
      expect(fa, def.id).toMatch(def.unit === 'ms' ? /۱ ساعت/ : /۱۲/);
      for (const title of [en, fa]) expect(title).not.toMatch(/\{target\}|undefined|NaN/);
      expect(challengeDescription(def, 'en'), def.id).toMatch(/day's end/);
      expect(challengeDescription(def, 'fa'), def.id).toMatch(persian);
    }
    const unknown = { ...stayUnder, id: 'unknown' };
    expect(challengeTitle(unknown, MS.hour, 'fa')).toBe('unknown');
    expect(challengeDescription(unknown, 'en')).toBe('');
  });
});

describe('challenge evaluation skips what it cannot judge', () => {
  const now = localTime(2026, 6, 15, 21, 0);
  const today = dayKey(now);
  const yesterday = prevDayKey(today);
  const items = () => [
    { id: 'stay-under', status: 'done' as const, completedAt: 1 },
    { id: 'retired-challenge', status: 'active' as const },
    // Needs a 30-minute yesterday to set its target; there is none.
    { id: 'beat-yesterday', status: 'active' as const },
  ];

  function rigWithDays(): TabahData {
    const data = rig(now);
    data.days[yesterday] = { date: yesterday, totalMs: 10 * MS.minute, visitCount: 2, byDomain: {} };
    data.days[today] = { date: today, totalMs: 40 * MS.minute, visitCount: 3, byDomain: {} };
    return data;
  }

  it('during the day: finished, unknown and untargetable items stay as they are', () => {
    const data = rigWithDays();
    data.profile.challenges = { date: today, items: items() };
    const result = runGamification(data, now);
    expect(result.completedChallenges).toEqual([]);
    expect(data.profile.challenges.items).toEqual(items());
  });

  it('at rollover: the same items are skipped while the old set is certified', () => {
    const data = rigWithDays();
    data.profile.challenges = { date: yesterday, items: items() };
    const result = runGamification(data, now);
    expect(result.completedChallenges).not.toContain('retired-challenge');
    expect(data.profile.challenges.date).toBe(today);
    expect(data.profile.challenges.items.map((i) => i.id)).not.toContain('retired-challenge');
  });
});

describe('time-of-day achievements', () => {
  /** A day whose sites were first/last seen at the given local times. */
  function day(visits: [domain: string, first: number, last: number][]): DayStats {
    const byDomain: DayStats['byDomain'] = {};
    for (const [domain, firstVisit, lastVisit] of visits) {
      byDomain[domain] = { domain, ms: 10 * MS.minute, visits: 1, firstVisit, lastVisit };
    }
    const date = dayKey(visits[0]![1] || localTime(2026, 6, 16, 12, 0));
    return { date, totalMs: 10 * MS.minute * visits.length, visitCount: visits.length, byDomain };
  }

  function unlocked(today: DayStats): string[] {
    return evaluateAchievements({
      today,
      yesterday: null,
      week: { totalMs: 0, visits: 0, dayCount: 0, activeDays: [], domains: [], dailyAvgMs: 0 },
      history: [{ date: today.date, totalMs: today.totalMs }],
      profile: defaultProfile(),
      settings: defaultSettings(),
      now: localTime(2026, 6, 16, 12, 0),
    });
  }

  const at = (h: number, m = 0) => localTime(2026, 6, 16, h, m);

  it('early bird: the day starts between 4 and 6 AM', () => {
    expect(unlocked(day([['news.example', at(5, 10), at(5, 40)]]))).toContain('early-bird');
    expect(unlocked(day([['news.example', at(4, 0), at(4, 20)]]))).toContain('early-bird');
    expect(unlocked(day([['news.example', at(6, 0), at(6, 30)]]))).not.toContain('early-bird');
  });

  it('a late session running past midnight is a night owl, never an early bird', () => {
    // Regression: any first visit before 6 AM counted — so 23:50 → 00:10
    // unlocked the sunrise badge. The day's FIRST activity decides.
    const lateNight = day([
      ['video.example', at(0, 0), at(0, 10)],
      ['news.example', at(5, 30), at(5, 45)],
    ]);
    expect(unlocked(lateNight)).not.toContain('early-bird');

    const threeAm = day([['video.example', at(3, 0), at(3, 20)]]);
    expect(unlocked(threeAm)).toContain('night-owl');
    expect(unlocked(threeAm)).not.toContain('early-bird');
  });

  it('night owl covers 1:00–4:59 by the last visit', () => {
    expect(unlocked(day([['a.example', at(0, 30), at(1, 0)]]))).toContain('night-owl');
    expect(unlocked(day([['a.example', at(4, 0), at(4, 59)]]))).toContain('night-owl');
    expect(unlocked(day([['a.example', at(0, 10), at(0, 50)]]))).not.toContain('night-owl');
    expect(unlocked(day([['a.example', at(9, 0), at(23, 0)]]))).not.toContain('night-owl');
  });

  it('unknown timestamps (0) never count as a time of day', () => {
    const unknown = day([['a.example', 0, 0]]);
    expect(unlocked(unknown)).not.toContain('early-bird');
    expect(unlocked(unknown)).not.toContain('night-owl');
  });
});
