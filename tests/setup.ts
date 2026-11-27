/**
 * TABAH! — vitest setup.
 * jsdom globals + jest-dom matchers. Core/background modules are chrome-free
 * by design, so no chrome mock is needed for the API test suite; a minimal
 * chrome stub exists only so modules that probe `chrome.runtime.id` behave
 * as "outside extension context" (demo mode) predictably.
 */

import '@testing-library/jest-dom/vitest';

// Ensure code paths treat the test env as "not an extension context".
// (delete instead of define: some libs check `typeof chrome !== 'undefined'`)
try {
  // @ts-expect-error test global
  delete globalThis.chrome;
} catch {
  /* ignore */
}
