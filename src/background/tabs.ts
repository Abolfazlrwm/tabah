/**
 * What the worker reads from a Chrome tab, as pure functions — the shell
 * passes tab objects in, so these rules are unit-testable without chrome.*.
 */

/** The sound-related fields of chrome.tabs.Tab and of its change info. */
export interface TabSound {
  audible?: boolean;
  mutedInfo?: { muted: boolean };
}

/**
 * Is the tab playing sound the user can hear? Chrome keeps `audible` true
 * for a tab the user muted, so a muted video left running is not presence.
 */
export function isHeard(tab: TabSound): boolean {
  return tab.audible === true && tab.mutedInfo?.muted !== true;
}

/** Did this update change what the user hears (sound started/stopped, muted/unmuted)? */
export function soundChanged(change: TabSound): boolean {
  return change.audible !== undefined || change.mutedInfo !== undefined;
}

/**
 * Did the tab just stop being heard? Until now its sound counted as the
 * user's presence, so the moment it stops is the last proof they were
 * there. `tab` is the state after the change.
 */
export function stoppedBeingHeard(change: TabSound, tab: TabSound): boolean {
  if (change.audible === false) return tab.mutedInfo?.muted !== true;
  if (change.mutedInfo?.muted === true) return tab.audible === true;
  return false;
}
