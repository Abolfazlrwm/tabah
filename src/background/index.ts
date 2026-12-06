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
import { Tracker } from './tracker';
import { runGamification } from '../core/gamification/engine';
import { achievementRoast } from '../core/roast/engine';
import { extractDomain } from '../core/urls';
import { isExtensionContext } from '../chrome/api';
import type { AchievementDef, PopupQuery } from '../core/types';
import { ACHIEVEMENTS } from '../core/gamification/achievements';

const HEARTBEAT_ALARM = 'tabah-heartbeat';
const IDLE_DETECTION_SECONDS = 60;

const store: TabahStore = isExtensionContext() ? createStore() : (undefined as never);
const tracker = isExtensionContext() ? new Tracker(store) : (undefined as never);

if (isExtensionContext()) {
  tracker.setPostFlushHook((data, now) => runGamification(data, now).unlockedAchievements);
}

// ---------------------------------------------------------------------------
// Settings cache (refreshed from storage changes)
// ---------------------------------------------------------------------------

async function refreshSettings(): Promise<void> {
  if (!isExtensionContext()) return;
  const data = await store.load();
  tracker.setSettings({
    excludedSites: data.settings.excludedSites,
    trackingEnabled: data.settings.trackingEnabled,
  });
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
async function resolveActiveDomain(): Promise<string | null> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab || !tab.url) return null;
  return extractDomain(tab.url);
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
    const domain = await resolveActiveDomain();
    const state = await tracker.getTrackingState();
    if (!state || state.paused || state.activeDomain !== domain) {
      await tracker.setActive(domain);
    } else {
      // Same domain, still active — refresh the activity evidence only.
      await tracker.flush('event');
    }
    await notifyUnlocked();
  } catch (err) {
    console.error('[TABAH] resync failed', err);
  }
}

/** Show notifications for achievements unlocked since the last flush. */
async function notifyUnlocked(): Promise<void> {
  if (!isExtensionContext()) return;
  const data = await store.load();
  if (!data.settings.achievementNotifications) return;
  for (const [id, state] of Object.entries(data.profile.achievements)) {
    if (state.seen) continue;
    const def = ACHIEVEMENTS.find((a: AchievementDef) => a.id === id);
    await chrome.notifications.create(`tabah-ach-${id}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: `🏆 ${def?.name ?? 'Achievement unlocked'}!`,
      message: achievementRoast(id),
    });
    // `seen` is flipped by the UI celebration or lazily here after notifying.
    await store.mutate((d) => {
      const s = d.profile.achievements[id];
      if (s) s.seen = true;
    });
  }
}

// ---------------------------------------------------------------------------
// Chrome event wiring
// ---------------------------------------------------------------------------

if (isExtensionContext()) {
  chrome.runtime.onInstalled.addListener((details) => {
    void (async () => {
      const data = await store.load();
      await store.save(data); // persists defaults on first install
      await chrome.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 0.5, delayInMinutes: 0.5 });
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
      await chrome.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 0.5, delayInMinutes: 0.5 });
      await chrome.idle.setDetectionInterval(IDLE_DETECTION_SECONDS);
    })().catch((err) => console.error('[TABAH] onStartup failed', err));
  });

  chrome.tabs.onActivated.addListener(() => scheduleResync());

  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (!changeInfo.url && changeInfo.status !== 'complete') return;
    void (async () => {
      // Only react when the changed tab is the active one in the focused window.
      const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (active && active.id === tabId) scheduleResync();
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
      } else {
        await tracker.handleIdleChanged(idleState, null);
      }
    })().catch(() => undefined);
  });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== HEARTBEAT_ALARM) return;
    void (async () => {
      await tracker.flush('alarm');
      await notifyUnlocked();
    })().catch((err) => console.error('[TABAH] alarm failed', err));
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes['tabah:data']) void refreshSettings();
  });

  // -------------------------------------------------------------------------
  // Messaging from popup / dashboard
  // -------------------------------------------------------------------------

  chrome.runtime.onMessage.addListener((message: PopupQuery, _sender, sendResponse) => {
    void (async () => {
      try {
        switch (message.type) {
          case 'flush': {
            await tracker.flush('event');
            await notifyUnlocked();
            sendResponse({ ok: true });
            return;
          }
          case 'achievementSeen': {
            await store.mutate((data) => {
              const s = data.profile.achievements[message.id];
              if (s) s.seen = true;
            });
            sendResponse({ ok: true });
            return;
          }
          case 'getRoast':
          case 'getSnapshot': {
            // UI reads storage directly; ack so callers can await readiness.
            sendResponse({ ok: true });
            return;
          }
          default:
            sendResponse({ ok: false, error: 'unknown message' });
        }
      } catch (err) {
        console.error('[TABAH] message handler failed', err);
        sendResponse({ ok: false });
      }
    })();
    return true; // async sendResponse
  });
}
