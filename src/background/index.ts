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
import { achievementRoast } from '../core/roast/engine';
import { extractDomain } from '../core/urls';
import { isExtensionContext } from '../chrome/api';
import type { Settings } from '../core/types';
import { ACHIEVEMENT_MAP } from '../core/gamification/achievements';
import { parseWorkerMessage } from './messages';

const HEARTBEAT_ALARM = 'tabah-heartbeat';
const HEARTBEAT_MINUTES = 0.5;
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

async function refreshSettings(): Promise<void> {
  if (!isExtensionContext()) return;
  const data = await store.load();
  applySettings(data.settings);
}

function applySettings(settings: Pick<Settings, 'excludedSites' | 'trackingEnabled'>): void {
  tracker.setSettings({
    excludedSites: settings.excludedSites,
    trackingEnabled: settings.trackingEnabled,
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
async function resolveActiveDomain(): Promise<string | null> {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab || !tab.url) return null;
  return extractDomain(tab.url);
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
    const [domain, idleState] = await Promise.all([resolveActiveDomain(), currentIdleState()]);
    // Switches segments on a domain change / resume; otherwise only refreshes
    // the activity evidence. Stays paused while the system is idle/locked.
    // Atomic inside the tracker's transition queue.
    await tracker.syncActive(domain, idleState);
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
  const unseen = Object.entries(data.profile.achievements)
    .filter(([, state]) => !state.seen)
    .map(([id]) => id);
  if (unseen.length === 0) return;
  for (const id of unseen) {
    const def = ACHIEVEMENT_MAP.get(id);
    await chrome.notifications.create(`tabah-ach-${id}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: `🏆 ${def?.name ?? 'Achievement unlocked'}!`,
      message: achievementRoast(id),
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
      await tracker.heartbeat(await currentIdleState());
      await notifyUnlocked();
    })().catch((err) => console.error('[TABAH] alarm failed', err));
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const change = changes['tabah:data'];
    if (!change) return;
    // The new value is right here — re-parsing the whole store on every write
    // (every heartbeat) was pure overhead. Fall back to a load if malformed.
    const settings = (change.newValue as { settings?: Partial<Settings> } | undefined)?.settings;
    if (
      settings &&
      Array.isArray(settings.excludedSites) &&
      typeof settings.trackingEnabled === 'boolean'
    ) {
      applySettings({
        excludedSites: settings.excludedSites,
        trackingEnabled: settings.trackingEnabled,
      });
    } else {
      void refreshSettings();
    }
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
            await notifyUnlocked();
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
