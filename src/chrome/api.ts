/**
 * TABAH! — chrome API wrappers.
 *
 * Thin, typed helpers so UI code never touches raw chrome.* callbacks and the
 * demo mode (running outside an extension context) can be detected cleanly.
 */

import type { WorkerMessage } from '../core/types';

/** True when running inside a real extension context (popup/dashboard/SW). */
export function isExtensionContext(): boolean {
  return typeof chrome !== 'undefined' && !!chrome.runtime?.id;
}

/** Open the full dashboard in a new tab (reuses an existing one if present). */
export async function openDashboard(): Promise<void> {
  if (!isExtensionContext()) return;
  const url = chrome.runtime.getURL('src/dashboard/index.html');
  const tabs = await chrome.tabs.query({ url });
  if (tabs.length > 0 && tabs[0]?.id !== undefined) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    if (tabs[0].windowId !== undefined)
      await chrome.windows.update(tabs[0].windowId, { focused: true });
    return;
  }
  await chrome.tabs.create({ url });
}

/** Send a typed message to the background worker; resolves with its reply. */
export function sendToBackground<T>(message: WorkerMessage): Promise<T | null> {
  if (!isExtensionContext()) return Promise.resolve(null);
  try {
    return chrome.runtime.sendMessage(message) as Promise<T | null>;
  } catch {
    return Promise.resolve(null);
  }
}

/** Download helper for the export file (only works on extension pages). */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}
