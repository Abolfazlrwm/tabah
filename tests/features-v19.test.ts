/**
 * Daily limits, toolbar badge, and media-aware presence.
 */

import { describe, expect, it } from 'vitest';
import { badgeText } from '../src/core/badge';
import {
  clampMinutes,
  limitAlertKey,
  limitStatuses,
  MAX_LIMIT_MINUTES,
  MIN_LIMIT_MINUTES,
  newlyExceeded,
  sanitizeLimits,
} from '../src/core/limits';
import { defaultSettings, TabahStore, validateData } from '../src/core/storage';
import { IDLE_DETECTION_MS, Tracker } from '../src/background/tracker';
import { isHeard, soundChanged, stoppedBeingHeard } from '../src/background/tabs';
import { dayKey, MS } from '../src/core/time';
import { useAppStore } from '../src/store/useAppStore';
import { FakeClock, FakeStorage, localTime } from './helpers';

const HEARTBEAT = 30 * MS.second;

describe('badgeText', () => {
  it.each([
    [0, ''],
    [59 * MS.second, ''],
    [MS.minute, '1m'],
    [45 * MS.minute, '45m'],
    [MS.hour, '1:00'],
    [2 * MS.hour + 5 * MS.minute, '2:05'],
    [9 * MS.hour + 59 * MS.minute, '9:59'],
    [10 * MS.hour, '10h'],
    [25 * MS.hour, '25h'],
  ])('%d ms → %j', (ms, expected) => {
    expect(badgeText(ms)).toBe(expected);
    expect(badgeText(ms).length).toBeLessThanOrEqual(4);
  });
});

describe('daily limits', () => {
  const sites = [
    { domain: 'youtube.com', ms: 40 * MS.minute },
    { domain: 'm.youtube.com', ms: 25 * MS.minute },
    { domain: 'mail.google.com', ms: 10 * MS.minute },
    { domain: 'google.com', ms: 5 * MS.minute },
  ];

  it('sums subdomains the same way exclusions match them', () => {
    const [yt] = limitStatuses(sites, { 'youtube.com': 60 });
    expect(yt).toMatchObject({ pattern: 'youtube.com', usedMs: 65 * MS.minute, limitMs: MS.hour });
    expect(yt?.fraction).toBeCloseTo(65 / 60);
    const [wild] = limitStatuses(sites, { '*.google.com': 30 });
    expect(wild?.usedMs).toBe(15 * MS.minute); // the wildcard covers the base host too, like exclusions
  });

  it('orders by how much of the budget is used', () => {
    const list = limitStatuses(sites, { 'google.com': 60, 'youtube.com': 60 });
    expect(list.map((l) => l.pattern)).toEqual(['youtube.com', 'google.com']);
  });

  it('announces each crossed limit once', () => {
    const list = limitStatuses(sites, { 'youtube.com': 60, 'google.com': 10 });
    // google.com is at 150% of its budget, youtube.com at 108%: most-consumed first.
    expect(newlyExceeded(list, []).map((l) => l.pattern)).toEqual(['google.com', 'youtube.com']);
    expect(newlyExceeded(list, ['youtube.com']).map((l) => l.pattern)).toEqual(['google.com']);
    expect(newlyExceeded(limitStatuses([], { 'youtube.com': 60 }), [])).toEqual([]);
  });

  it('raising a limit you already passed re-arms its alert', () => {
    const at60 = limitStatuses(sites, { 'youtube.com': 60 });
    const announced = newlyExceeded(at60, []).map(limitAlertKey);
    expect(announced).toEqual([`youtube.com@${MS.hour}`]);
    expect(newlyExceeded(at60, announced)).toEqual([]);
    // 65 minutes used: a 62-minute budget is crossed again and announced again.
    const at62 = limitStatuses(sites, { 'youtube.com': 62 });
    expect(newlyExceeded(at62, announced).map((l) => l.pattern)).toEqual(['youtube.com']);
    // Keys stored before they carried the budget still silence the site today.
    expect(newlyExceeded(at62, ['youtube.com'])).toEqual([]);
  });

  it('sanitizes stored and imported limits', () => {
    expect(
      sanitizeLimits({
        'https://www.YouTube.com/watch?v=1': 90,
        'reddit.com': 1,
        'x.com': 99_999,
        'not a site': 30,
        'netflix.com': 'lots',
        '*.google.com': 30.4,
      }),
    ).toEqual({
      'youtube.com': 90,
      'reddit.com': MIN_LIMIT_MINUTES,
      'x.com': MAX_LIMIT_MINUTES,
      '*.google.com': 30,
    });
    expect(sanitizeLimits(null)).toEqual({});
    expect(sanitizeLimits(['youtube.com'])).toEqual({});
    expect(clampMinutes(Number.NaN)).toBeNull();
  });

  it('caps the number of limits', () => {
    const many = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`site${i}.com`, 30]));
    expect(Object.keys(sanitizeLimits(many))).toHaveLength(50);
  });
});

describe('new settings load with safe defaults', () => {
  it('older stores (no showBadge / countMedia / siteLimits) get defaults', () => {
    const data = validateData({ version: 2, days: {}, settings: { theme: 'light' } });
    expect(data?.settings).toMatchObject({ showBadge: true, countMedia: true, siteLimits: {} });
    expect(defaultSettings()).toMatchObject({ showBadge: true, countMedia: true, siteLimits: {} });
  });

  it('explicit values round-trip', () => {
    const data = validateData({
      version: 2,
      days: {},
      settings: { showBadge: false, countMedia: false, siteLimits: { 'youtube.com': 45 } },
    });
    expect(data?.settings).toMatchObject({
      showBadge: false,
      countMedia: false,
      siteLimits: { 'youtube.com': 45 },
    });
  });
});

describe('media keeps the user present', () => {
  function rig() {
    const clock = new FakeClock(localTime(2026, 6, 15, 20, 0));
    const store = new TabahStore(new FakeStorage(), () => clock.now());
    const tracker = new Tracker(store, { now: clock.now, idleThresholdMs: IDLE_DETECTION_MS });
    return { clock, store, tracker };
  }
  const today = async (store: TabahStore, clock: FakeClock) =>
    (await store.load()).days[dayKey(clock.now())];

  it('a 20-minute video with no input is fully counted', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    clock.advance(HEARTBEAT);
    await tracker.heartbeat('active', true);
    // The OS reports idle after a minute of no input; the video keeps playing.
    expect(
      (await tracker.handleIdleChanged('idle', 'youtube.com', true)).retractedMs,
    ).toBeUndefined();
    for (let i = 0; i < 39; i++) {
      clock.advance(HEARTBEAT);
      await tracker.heartbeat('idle', true);
    }
    expect((await today(store, clock))?.totalMs).toBe(20 * MS.minute);
  });

  it('when the video ends, the pause is not back-dated into it', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    for (let i = 0; i < 10; i++) {
      clock.advance(HEARTBEAT);
      await tracker.heartbeat('idle', true);
    }
    clock.advance(10 * MS.second);
    await tracker.notePresence(); // audible → false: the video just ended
    clock.advance(5 * MS.second);
    await tracker.syncActive('youtube.com', 'idle', false);
    // 5m of video + the 10s tail before it ended; only the 5s after are dropped.
    expect((await today(store, clock))?.totalMs).toBe(5 * MS.minute + 10 * MS.second);
  });

  it('without media, idle still back-dates and pauses', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('docs.example.com');
    for (let i = 0; i < 4; i++) {
      clock.advance(HEARTBEAT);
      await tracker.heartbeat('active', false);
    }
    await tracker.handleIdleChanged('idle', 'docs.example.com', false);
    expect((await today(store, clock))?.totalMs).toBe(MS.minute);
  });

  it('media never overrides a locked screen', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('music.example.com');
    clock.advance(HEARTBEAT);
    await tracker.heartbeat('locked', true);
    clock.advance(10 * MS.minute);
    await tracker.heartbeat('locked', true);
    expect((await today(store, clock))?.totalMs).toBe(HEARTBEAT);
    expect((await store.loadTrackingState())?.paused).toBe(true);
  });

  it('media resumes a tracker paused by idle, counting one visit', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    await tracker.handleIdleChanged('idle', 'youtube.com', false);
    clock.advance(MS.minute);
    await tracker.syncActive('youtube.com', 'idle', true); // video started (tabs.onUpdated audible)
    clock.advance(HEARTBEAT);
    await tracker.heartbeat('idle', true);
    const day = await today(store, clock);
    expect(day?.byDomain['youtube.com']?.ms).toBe(HEARTBEAT);
    expect(day?.byDomain['youtube.com']?.visits).toBe(2);
  });

  it('an idle event while media plays on a different domain switches to it', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('a.example.com');
    clock.advance(HEARTBEAT);
    await tracker.handleIdleChanged('idle', 'video.example.com', true);
    clock.advance(HEARTBEAT);
    await tracker.heartbeat('idle', true);
    const day = await today(store, clock);
    expect(day?.byDomain['video.example.com']?.ms).toBe(HEARTBEAT);
  });

  it('presence is persisted and sanitized, and ignored while paused', async () => {
    const { clock, store, tracker } = rig();
    await tracker.notePresence(); // no state yet: no-op
    expect(await store.loadTrackingState()).toBeNull();
    await tracker.setActive('youtube.com');
    clock.advance(HEARTBEAT);
    await tracker.notePresence();
    expect((await store.loadTrackingState())?.lastPresenceAt).toBe(clock.now());
    await tracker.handleFocusLost();
    expect((await store.loadTrackingState())?.lastPresenceAt).toBeUndefined();
    await tracker.notePresence();
    expect((await store.loadTrackingState())?.lastPresenceAt).toBeUndefined();
  });

  it('a tab switch keeps the earlier presence evidence for the new segment', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    clock.advance(HEARTBEAT);
    await tracker.heartbeat('idle', true);
    const presence = (await store.loadTrackingState())?.lastPresenceAt;
    clock.advance(5 * MS.second);
    await tracker.setActive('github.com');
    expect((await store.loadTrackingState())?.lastPresenceAt).toBe(presence);
  });

  it('an idle sync before any tracking state exists creates nothing', async () => {
    const { store, tracker } = rig();
    const res = await tracker.syncActive('youtube.com', 'idle', false);
    expect(res).toMatchObject({ creditedMs: 0, paused: true });
    expect(await store.loadTrackingState()).toBeNull();
  });

  it('media already playing when tracking starts begins a segment', async () => {
    const { clock, store, tracker } = rig();
    await tracker.handleIdleChanged('idle', 'youtube.com', true);
    clock.advance(HEARTBEAT);
    await tracker.heartbeat('idle', true);
    expect((await today(store, clock))?.byDomain['youtube.com']?.ms).toBe(HEARTBEAT);
  });

  it('an ordinary heartbeat keeps earlier presence evidence unchanged', async () => {
    const { clock, store, tracker } = rig();
    await tracker.setActive('youtube.com');
    clock.advance(HEARTBEAT);
    await tracker.heartbeat('idle', true);
    const presence = (await store.loadTrackingState())?.lastPresenceAt;
    clock.advance(HEARTBEAT);
    await tracker.heartbeat('active', false);
    expect((await store.loadTrackingState())?.lastPresenceAt).toBe(presence);
  });

  it('first activation with media records presence', async () => {
    const { store, tracker } = rig();
    await tracker.syncActive('youtube.com', 'idle', true);
    expect((await store.loadTrackingState())?.lastPresenceAt).toBeGreaterThan(0);
  });
});

describe('store: setSiteLimit (demo mode)', () => {
  it('adds, updates and removes a limit using the normalized host', async () => {
    useAppStore.setState(useAppStore.getInitialState());
    await useAppStore.getState().init();
    const store = useAppStore.getState();
    // The preview fixture ships with its own sample limits; only twitch.tv is touched here.
    const limits = () => useAppStore.getState().settings.siteLimits;
    const others = { ...limits() };
    expect(await store.setSiteLimit('https://www.twitch.tv/somechannel', 60)).toBe(true);
    expect(limits()).toEqual({ ...others, 'twitch.tv': 60 });
    await store.setSiteLimit('twitch.tv', 2);
    expect(limits()['twitch.tv']).toBe(MIN_LIMIT_MINUTES);
    await store.setSiteLimit('twitch.tv', null);
    expect(limits()).toEqual(others);
    expect(await store.setSiteLimit('not a site', 30)).toBe(false);
  });
});

describe('what counts as sound the user hears', () => {
  const muted = { muted: true };
  const unmuted = { muted: false };

  it('a muted tab is not heard, even though Chrome reports it audible', () => {
    expect(isHeard({ audible: true, mutedInfo: unmuted })).toBe(true);
    expect(isHeard({ audible: true })).toBe(true);
    expect(isHeard({ audible: true, mutedInfo: muted })).toBe(false);
    expect(isHeard({ audible: false, mutedInfo: unmuted })).toBe(false);
    expect(isHeard({})).toBe(false);
  });

  it('muting and unmuting are sound changes, like starting and stopping', () => {
    expect(soundChanged({ audible: true })).toBe(true);
    expect(soundChanged({ mutedInfo: muted })).toBe(true);
    expect(soundChanged({})).toBe(false);
  });

  it('presence ends when heard sound stops or is muted — not when silent sound stops', () => {
    // Video ends in an unmuted tab: the user was there until now.
    expect(stoppedBeingHeard({ audible: false }, { audible: false, mutedInfo: unmuted })).toBe(true);
    // The user mutes a playing tab: they were there to click it.
    expect(stoppedBeingHeard({ mutedInfo: muted }, { audible: true, mutedInfo: muted })).toBe(true);
    // A muted video ends: it never counted as presence.
    expect(stoppedBeingHeard({ audible: false }, { audible: false, mutedInfo: muted })).toBe(false);
    // Muting a silent tab, unmuting, or sound starting prove nothing.
    expect(stoppedBeingHeard({ mutedInfo: muted }, { audible: false, mutedInfo: muted })).toBe(false);
    expect(stoppedBeingHeard({ mutedInfo: unmuted }, { audible: true, mutedInfo: unmuted })).toBe(false);
    expect(stoppedBeingHeard({ audible: true }, { audible: true })).toBe(false);
  });
});
