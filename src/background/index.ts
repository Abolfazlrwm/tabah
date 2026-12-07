/**
 * TABAH! — MV3 service worker shell.
 *
 * Responsibilities are deliberately thin: this file only translates Chrome
 * events into calls on the {@link Tracker} state machine and persists the
 * results. All time math lives in tracker.ts; all game logic lives in
 * core/gamification. A suspended worker reconstructs its state from storage
 * on the next event — nothing depends on being permanently alive.
 *
 * Event → action map:
 *   tabs.onActivated / onUpdated(active tab) / onRemoved
 *   windows.onFocusChanged / idle.onStateChanged  → resync() (coalesced)
 *   alarms 'tabah-heartbeat' (every 30s)          → flush('alarm')
 *   runtime.onStartup                             → recover from storage
 *   runtime.onInstalled                           → defaults + alarm setup
 *   runtime.onMessage (popup/dashboard)           → flush, mark seen
 */

import { createStore, type TabahStore } from '../core/storage';
import { IDLE_DETECTION_MS, Tracker, type IdleState } from './tracker';
import { runGamification } from '../core/gamification/engine';
import { extractDomain } from '../core/urls';
import { isExtensionContext } from '../chrome/api';
import type { Settings, TabahData } from '../core/types';
import { defaultSettings, sanitizeSettings } from '../core/storage';
import { badgeText } from '../core/badge';
import { limitStatuses, newlyExceeded } from '../core/limits';
import { dayKey } from '../core/time';
import { domainDisplayName } from '../core/urls';
import { openDashboard } from '../chrome/api';
import { ACHIEVEMENT_MAP } from '../core/gamification/achievements';
import { parseWorkerMessage } from './messages';
import { achievementNotice, limitNotice, toolbarTitle, workerLocale } from './workerText';

const HEARTBEAT_ALARM = 'tabah-heartbeat';
const HEARTBEAT_MINUTES = 0.5;
/** Which limits were already announced today (worker-only, outside the data document). */
const ALERTS_KEY = 'tabah:limit-alerts';
const BADGE_COLOR = '#c46d22';
const IDLE_DETECTION_SECONDS = Math.round(IDLE_DETECTION_MS / 1000);

const store: TabahStore = isExtensionContext() ? createStore() : (undefined as never);
const tracker = isExtensionContext()
  ? new Tracker(store, { idleThresholdMs: IDLE_DETECTION_MS })
  : (undefined as never);

if (isExtensionContext()) {
  tracker.setPostFlushHook((data, now) => runGamification(data, now).unlockedAchievements);
}

// ---------------------------------------------------------------------------
// Settings cache (refreshed from storage changes)
// ---------------------------------------------------------------------------

let settings: Settings = defaultSettings();

async function refreshSettings(): Promise<void> {
  if (!isExtensionContext()) return;
  const data = await store.load();
  applySettings(data.settings);
}

function applySettings(next: Settings): void {
  settings = next;
  tracker.setSettings({
    excludedSites: next.excludedSites,
    trackingEnabled: next.trackingEnabled,
  });
}

/**
 * Alarms can be cleared across updates/restarts; Chrome gives no guarantee.
 * Re-create the heartbeat whenever the worker boots and finds it missing,
 * instead of trusting that onInstalled/onStartup already ran.
 */
async function ensureHeartbeat(): Promise<void> {
  const existing = await chrome.alarms.get(HEARTBEAT_ALARM);
  if (!existing) {
    await chrome.alarms.create(HEARTBEAT_ALARM, {
      periodInMinutes: HEARTBEAT_MINUTES,
      delayInMinutes: HEARTBEAT_MINUTES,
    });
  }
  await chrome.idle.setDetectionInterval(IDLE_DETECTION_SECONDS);
}

// ---------------------------------------------------------------------------
// Active-tab resolution
// ---------------------------------------------------------------------------

/**
 * Resolve the domain of the active tab in the FOCUSED Chrome window.
 * Returns null when: no focused window, no active tab, non-trackable URL,
 * or the tracker is disabled. Domains pass through the tracker's exclusion
 * filter (single source of truth).
 */
async function resolveActiveTab(): Promise<{ domain: string | null; mediaPlaying: boolean }> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  // Incognito is never tracked (the manifest also disallows it; this guards
  // against a future manifest change).
  if (!tab || !tab.url || tab.incognito) return { domain: null, mediaPlaying: false };
  const domain = extractDomain(tab.url);
  // `audible` is true while the tab produces sound (video, music, calls).
  return { domain, mediaPlaying: Boolean(domain && tab.audible && settings.countMedia) };
}

/** System idle state right now (computed on demand from OS input time). */
function currentIdleState(): Promise<IdleState> {
  return chrome.idle.queryState(IDLE_DETECTION_SECONDS) as Promise<IdleState>;
}

/** Coalesced re-sync: resolve the true active tab and hand it to the tracker. */
let resyncPending = false;
function scheduleResync(): void {
  if (resyncPending) return;
  resyncPending = true;
  queueMicrotask(() => {
    resyncPending = false;
    void resync();
  });
}

async function resync(): Promise<void> {
  try {
    const [tab, idleState] = await Promise.all([resolveActiveTab(), currentIdleState()]);
    // Switches segments on a domain change / resume; otherwise only refreshes
    // the activity evidence. Stays paused while the system is idle/locked,
    // unless the active tab is playing media. Atomic inside the tracker queue.
    await tracker.syncActive(tab.domain, idleState, tab.mediaPlaying);
    await afterTransition();
  } catch (err) {
    console.error('[TABAH] resync failed', err);
  }
}

/** Everything that reflects stored data outward: badge, limit alerts, achievements. */
async function afterTransition(): Promise<void> {
  const data = await store.load();
  await Promise.all([updateBadge(data), notifyLimits(data)]);
  await notifyUnlocked(data);
}

/** Last badge text + tooltip pushed to Chrome; null forces the next push. */
let lastBadge: string | null = null;
async function updateBadge(data: TabahData): Promise<void> {
  const todayMs = data.days[dayKey(Date.now())]?.totalMs ?? 0;
  const show = data.settings.showBadge && data.settings.trackingEnabled;
  const text = show ? badgeText(todayMs) : '';
  // The tooltip carries today's time too, so it is part of the cache key —
  // with the badge hidden the text alone never changes and the tooltip froze.
  const title = toolbarTitle(
    workerLocale(data.settings.language),
    data.settings.trackingEnabled,
    todayMs,
  );
  const key = `${text}\n${title}`;
  if (key === lastBadge) return;
  lastBadge = key;
  await chrome.action.setBadgeText({ text });
  await chrome.action.setTitle({ title });
}

/** One notification per site per day when a daily limit is crossed. */
async function notifyLimits(data: TabahData): Promise<void> {
  const today = dayKey(Date.now());
  const statuses = limitStatuses(
    Object.values(data.days[today]?.byDomain ?? {}),
    data.settings.siteLimits,
  );
  if (!statuses.some((s) => s.usedMs >= s.limitMs)) return;
  const stored = (await chrome.storage.local.get(ALERTS_KEY))[ALERTS_KEY] as
    { day?: unknown; notified?: unknown } | undefined;
  const notified =
    stored?.day === today && Array.isArray(stored.notified)
      ? stored.notified.filter((p): p is string => typeof p === 'string')
      : [];
  const fresh = newlyExceeded(statuses, notified);
  if (fresh.length === 0) return;
  await chrome.storage.local.set({
    [ALERTS_KEY]: { day: today, notified: [...notified, ...fresh.map((s) => s.pattern)] },
  });
  const locale = workerLocale(data.settings.language);
  for (const s of fresh) {
    const name = domainDisplayName(s.pattern.replace(/^\*\./, ''));
    await chrome.notifications.create(`tabah-limit-${s.pattern}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      ...limitNotice(locale, name, s.usedMs, s.limitMs),
    });
  }
}

/** Show notifications for achievements unlocked since the last flush. */
async function notifyUnlocked(data: TabahData): Promise<void> {
  if (!data.settings.achievementNotifications) return;
  const unseen = Object.entries(data.profile.achievements)
    .filter(([, state]) => !state.seen)
    .map(([id]) => id);
  if (unseen.length === 0) return;
  const locale = workerLocale(data.settings.language);
  for (const id of unseen) {
    await chrome.notifications.create(`tabah-ach-${id}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      ...achievementNotice(locale, id, ACHIEVEMENT_MAP.get(id)),
    });
  }
  // `seen` is flipped by the UI celebration or lazily here after notifying —
  // one transactional write for the whole batch.
  await store.mutate((d) => markSeen(d.profile.achievements, unseen));
}

/** Flip `seen` on OWN achievement entries only (ids come from messages too). */
function markSeen(achievements: Record<string, { seen: boolean }>, ids: string[]): void {
  for (const id of ids) {
    if (Object.prototype.hasOwnProperty.call(achievements, id)) {
      const state = achievements[id];
      if (state) state.seen = true;
    }
  }
}

// ---------------------------------------------------------------------------
// Chrome event wiring
// ---------------------------------------------------------------------------

if (isExtensionContext()) {
  // Every worker boot (not only install/startup) verifies the heartbeat and
  // warms the settings cache, so a worker revived by any event is complete.
  void chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR }).catch(() => undefined);
  void Promise.all([ensureHeartbeat(), refreshSettings()]).catch((err) =>
    console.error('[TABAH] boot checks failed', err),
  );

  chrome.runtime.onInstalled.addListener((details) => {
    void (async () => {
      await store.mutate(() => undefined); // persists defaults on first install / migrates on update
      await chrome.alarms.create(HEARTBEAT_ALARM, {
        periodInMinutes: HEARTBEAT_MINUTES,
        delayInMinutes: HEARTBEAT_MINUTES,
      });
      await chrome.idle.setDetectionInterval(IDLE_DETECTION_SECONDS);
      await refreshSettings();
      if (details.reason === 'install') {
        void chrome.tabs.create({
          url: chrome.runtime.getURL('src/dashboard/index.html?welcome=1'),
        });
      }
    })().catch((err) => console.error('[TABAH] onInstalled failed', err));
  });

  chrome.runtime.onStartup.addListener(() => {
    void (async () => {
      await refreshSettings();
      await tracker.handleBrowserStartup();
      await ensureHeartbeat();
    })().catch((err) => console.error('[TABAH] onStartup failed', err));
  });

  chrome.tabs.onActivated.addListener(() => scheduleResync());

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    const mediaChanged = changeInfo.audible !== undefined;
    if (!changeInfo.url && changeInfo.status !== 'complete' && !mediaChanged) return;
    void (async () => {
      // Only react when the changed tab is the active one in the focused window.
      const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (!active || active.id !== tabId) return;
      // Media that just stopped proves the user was there until now, so a
      // following idle pause is not back-dated into the video they watched.
      if (changeInfo.audible === false && settings.countMedia) await tracker.notePresence();
      scheduleResync();
    })().catch(() => undefined);
  });

  chrome.tabs.onRemoved.addListener(() => scheduleResync());

  chrome.windows.onFocusChanged.addListener((windowId) => {
    void (async () => {
      if (windowId === chrome.windows.WINDOW_ID_NONE) {
        await tracker.handleFocusLost();
        return;
      }
      scheduleResync();
    })().catch(() => undefined);
  });

  chrome.idle.onStateChanged.addListener((idleState) => {
    void (async () => {
      await refreshSettings();
      if (idleState === 'active') {
        scheduleResync();
        return;
      }
      const tab = await resolveActiveTab();
      await tracker.handleIdleChanged(idleState, tab.domain, tab.mediaPlaying);
      await afterTransition();
    })().catch((err) => console.error('[TABAH] idle change failed', err));
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== HEARTBEAT_ALARM) return;
    void (async () => {
      const [tab, idleState] = await Promise.all([resolveActiveTab(), currentIdleState()]);
      await tracker.heartbeat(idleState, tab.mediaPlaying);
      await afterTransition();
    })().catch((err) => console.error('[TABAH] alarm failed', err));
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const change = changes['tabah:data'];
    if (!change) return;
    // The new value is right here — no need to re-read the whole store on
    // every write (every heartbeat). Only the settings section is parsed.
    const raw = (change.newValue as { settings?: unknown } | undefined)?.settings;
    if (raw) {
      applySettings(sanitizeSettings(raw));
      lastBadge = null; // settings like showBadge may have changed
    } else {
      void refreshSettings();
    }
  });

  chrome.notifications.onClicked.addListener((id) => {
    if (id.startsWith('tabah-')) void openDashboard();
  });

  // -------------------------------------------------------------------------
  // Messaging from popup / dashboard
  // -------------------------------------------------------------------------

  chrome.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
    // Only this extension's own pages may talk to the worker.
    if (sender.id !== chrome.runtime.id) return false;
    const message = parseWorkerMessage(raw);
    if (!message) {
      sendResponse({ ok: false, error: 'unknown message' });
      return false;
    }
    void (async () => {
      try {
        switch (message.type) {
          case 'flush': {
            await tracker.flush('event');
            await afterTransition();
            sendResponse({ ok: true });
            return;
          }
          case 'achievementSeen': {
            await store.mutate((data) => markSeen(data.profile.achievements, [message.id]));
            sendResponse({ ok: true });
            return;
          }
          case 'getRoast':
          case 'getSnapshot': {
            // UI reads storage directly; ack so callers can await readiness.
            sendResponse({ ok: true });
            return;
          }
        }
      } catch (err) {
        console.error('[TABAH] message handler failed', err);
        sendResponse({ ok: false });
      }
    })();
    return true; // async sendResponse
  });
}
