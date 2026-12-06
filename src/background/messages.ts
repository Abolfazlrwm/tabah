/**
 * TABAH! — validation for messages sent to the service worker.
 *
 * `chrome.runtime.onMessage` hands the worker `unknown` data. Only this
 * extension's own pages can send (no content scripts, no
 * externally_connectable), but the worker still validates shape before acting:
 * a malformed message must never reach storage.
 */

import type { PopupQuery, RoastKind } from '../core/types';
import { ACHIEVEMENT_MAP } from '../core/gamification/achievements';

const ROAST_KINDS: readonly RoastKind[] = ['daily', 'domain', 'weekly', 'achievement', 'oneLiner'];

export function parseWorkerMessage(raw: unknown): PopupQuery | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const msg = raw as Record<string, unknown>;
  switch (msg.type) {
    case 'flush':
      return { type: 'flush' };
    case 'getSnapshot':
      return { type: 'getSnapshot' };
    case 'getRoast': {
      const kind = msg.kind;
      if (typeof kind !== 'string' || !ROAST_KINDS.includes(kind as RoastKind)) return null;
      const domain = typeof msg.domain === 'string' ? msg.domain : undefined;
      return domain
        ? { type: 'getRoast', kind: kind as RoastKind, domain }
        : { type: 'getRoast', kind: kind as RoastKind };
    }
    case 'achievementSeen':
      // Only ids from the real catalogue — never arbitrary keys like `__proto__`.
      return typeof msg.id === 'string' && ACHIEVEMENT_MAP.has(msg.id)
        ? { type: 'achievementSeen', id: msg.id }
        : null;
    default:
      return null;
  }
}
