/**
 * Language packs. English is built in; Persian — the UI dictionary and the
 * roast templates — is a separate chunk that only Persian sessions
 * download. Loading is idempotent and resolves once everything is
 * registered, so callers switch the locale only after its text exists.
 */

import { registerRoastPools } from '../core/roast/engine';
import { hasMessages, registerMessages } from './index';
import type { Locale } from './units';

export async function loadLocale(locale: Locale): Promise<void> {
  if (locale === 'en' || hasMessages(locale)) return;
  const pack = await import('./pack-fa');
  registerRoastPools('fa', pack.roastPools);
  registerMessages('fa', pack.messages);
}
