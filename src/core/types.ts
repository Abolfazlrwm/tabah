/**
 * TABAH! — shared domain types.
 *
 * Everything persisted in chrome.storage.local goes through `TabahData`
 * (schema-versioned). The tracking state lives under a separate storage key
 * so the background service worker can recover after suspension.
 */

// ---------------------------------------------------------------------------
// Schema & persistence
// ---------------------------------------------------------------------------

/** Current persisted-schema version. Bump when `TabahData` changes and add a migration. */
export const SCHEMA_VERSION = 2;

export interface TabahData {
  version: number;
  /** Usage per local calendar day, keyed by `YYYY-MM-DD` (locale-independent local date). */
  days: Record<string, DayStats>;
  profile: Profile;
  settings: Settings;
  meta: Meta;
}

export interface Meta {
  installedAt: number;
  lastWriteAt: number;
  /** Set when usage data was imported rather than tracked live. */
  importedAt?: number;
}

export interface DayStats {
  /** Local date key `YYYY-MM-DD`. */
  date: string;
  /** Summed active time across all domains, milliseconds. */
  totalMs: number;
  /** Number of "visit" activation events across all domains that day. */
  visitCount: number;
  byDomain: Record<string, DomainStats>;
}

export interface DomainStats {
  /** Bare hostname, lower-cased (e.g. `youtube.com`). Never a full URL. */
  domain: string;
  /** Accumulated active time in milliseconds. */
  ms: number;
  /** Activation events ("visits") for this domain that day. */
  visits: number;
  /** Epoch ms of the first activation that day. */
  firstVisit: number;
  /** Epoch ms of the most recent activation/flush that day. */
  lastVisit: number;
  /**
   * Active ms per local hour of the day ("0"–"23"); only hours with time.
   * Kept per site so erasing a site erases its hours too. Absent on days
   * recorded before v1.12, which have no hourly data.
   */
  hours?: Record<string, number>;
}

// ---------------------------------------------------------------------------
// Profile: gamification
// ---------------------------------------------------------------------------

export interface Profile {
  xp: number;
  achievements: Record<string, AchievementState>;
  streak: Streak;
  challenges: DailyChallenges;
  /** Day key when the last "first activity of the day" XP bonus was awarded. */
  dailyBonusDay?: string | null;
}

export interface AchievementState {
  unlockedAt: number;
  /** True once the user has seen the unlock celebration. */
  seen: boolean;
}

export interface Streak {
  /** Consecutive days (ending today or yesterday) with ≥1 tracked minute. */
  current: number;
  best: number;
  /** Last day key that counted towards the streak. */
  lastActiveDay: string | null;
}

export interface DailyChallenges {
  /** Day key the challenge set was generated for. */
  date: string;
  items: ChallengeState[];
}

export interface ChallengeState {
  id: string;
  status: 'active' | 'done';
  completedAt?: number;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export type RoastIntensity = 'gentle' | 'savage' | 'nuclear';
export type Theme = 'dark' | 'light';

export interface Settings {
  /** Master switch for time tracking. When false nothing is recorded. */
  trackingEnabled: boolean;
  /** Excluded hostnames (with optional leading `*.` wildcard subdomains). */
  excludedSites: string[];
  roastIntensity: RoastIntensity;
  /** Notify when achievements unlock. */
  achievementNotifications: boolean;
  theme: Theme;
  /** Show today's total on the toolbar icon. */
  showBadge: boolean;
  /** Keep time running while the active tab plays audio/video, even without input. */
  countMedia: boolean;
  /** Daily budgets in minutes, keyed by site pattern (same matching as exclusions). */
  siteLimits: Record<string, number>;
  /** UI language; `auto` follows the browser. */
  language: 'auto' | 'en' | 'fa';
}

export interface TrackingState {
  /** Domain currently accruing time, or null (nothing active). */
  activeDomain: string | null;
  /** Epoch ms when the current accrual segment started. */
  segmentStart: number;
  /** Epoch ms of the last successful flush. */
  lastFlushAt: number;
  /** Epoch ms of the last tracking event (used to detect stale recovery). */
  lastEventAt: number;
  /** Whether accrual is currently paused (idle / unfocused window). */
  paused: boolean;
  /**
   * Time credited within the last idle-detection window, newest last. When
   * the OS reports `idle`, the user actually stopped interacting one full
   * threshold EARLIER — these entries let the tracker take that time back.
   * Short-lived (pruned on every flush); absent in older persisted states.
   */
  recentCredits?: { domain: string; start: number; end: number }[];
  /** Last moment the user was demonstrably present without input (media playback). */
  lastPresenceAt?: number;
}

// ---------------------------------------------------------------------------
// Aggregations (computed, never persisted directly)
// ---------------------------------------------------------------------------

export interface DomainUsage {
  domain: string;
  ms: number;
  visits: number;
  share: number;
}

export interface DayAggregate {
  date: string;
  totalMs: number;
  visits: number;
  domains: DomainUsage[];
}

export interface PeriodAggregate {
  totalMs: number;
  visits: number;
  dayCount: number;
  activeDays: DayAggregate[];
  domains: DomainUsage[];
  dailyAvgMs: number;
}

// ---------------------------------------------------------------------------
// Roasts
// ---------------------------------------------------------------------------

export type RoastKind = 'daily' | 'domain' | 'weekly' | 'achievement' | 'oneLiner';

export interface Roast {
  kind: RoastKind;
  text: string;
  /** Stable within one day for `daily`/`weekly` so the UI does not flicker. */
  seed: string;
}

// ---------------------------------------------------------------------------
// Mascot
// ---------------------------------------------------------------------------

export type MascotMood =
  'idle' | 'happy' | 'neutral' | 'judging' | 'shocked' | 'sleepy' | 'celebrate' | 'sad';

export interface MascotState {
  mood: MascotMood;
  /** One-liner the mascot is currently saying. */
  line: string;
}

// ---------------------------------------------------------------------------
// Achievements
// ---------------------------------------------------------------------------

export interface AchievementContext {
  today: DayStats | null;
  yesterday: DayStats | null;
  week: PeriodAggregate;
  /** All known day keys with their totals, ascending. */
  history: { date: string; totalMs: number }[];
  profile: Profile;
  settings: Settings;
  now: number;
}

export interface AchievementDef {
  id: string;
  /** English name; also what the service worker's notifications fall back to. */
  name: string;
  /** Emoji-ish icon rendered in the badge (kept as text for i18n-friendly art). */
  icon: string;
  xp: number;
  /** Evaluates against real data; must be pure. */
  check: (ctx: AchievementContext) => boolean;
}

// ---------------------------------------------------------------------------
// Export / import
// ---------------------------------------------------------------------------

export interface ExportBundle {
  app: 'tabah';
  /** Schema version the data was exported with. */
  version: number;
  exportedAt: number;
  days: Record<string, DayStats>;
  profile: Profile;
  settings: Settings;
}

export type ImportMode = 'replace' | 'merge';

export type ImportErrorCode =
  'tooLarge' | 'notJson' | 'badStructure' | 'notTabah' | 'noDays' | 'badDayKey' | 'badDay';

export interface ImportPreview {
  valid: boolean;
  /** English description (logs, tests). Show `errorCode` to users instead. */
  error?: string;
  errorCode?: ImportErrorCode;
  /** Offending value for codes that have one (a day key). */
  errorDetail?: string;
  dayCount: number;
  daySpan: { from: string; to: string } | null;
  totalMs: number;
  exportDate: number | null;
  importedVersion: number | null;
}

// ---------------------------------------------------------------------------
// Chrome messaging
// ---------------------------------------------------------------------------

/** Everything the pages may ask of the service worker — nothing else is accepted. */
export type WorkerMessage = { type: 'flush' } | { type: 'achievementSeen'; id: string };
