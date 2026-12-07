/**
 * TABAH! — validation for messages sent to the service worker.
 *
 * `chrome.runtime.onMessage` hands the worker `unknown` data. Only this
 * extension's own pages can send (no content scripts, no
 * externally_connectable), but the worker still validates shape before acting:
 * a malformed message must never reach storage. It accepts exactly the
 * messages it acts on — the pages read their data from storage directly.
 */

import type { WorkerMessage } from '../core/types';
import { ACHIEVEMENT_MAP } from '../core/gamification/achievements';

export function parseWorkerMessage(raw: unknown): WorkerMessage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const msg = raw as Record<string, unknown>;
  switch (msg.type) {
    case 'flush':
      return { type: 'flush' };
    case 'achievementSeen':
      // Only ids from the real catalogue — never arbitrary keys like `__proto__`.
      return typeof msg.id === 'string' && ACHIEVEMENT_MAP.has(msg.id)
        ? { type: 'achievementSeen', id: msg.id }
        : null;
    default:
      return null;
  }
}
