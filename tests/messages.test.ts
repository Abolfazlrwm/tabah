import { describe, expect, it } from 'vitest';
import { parseWorkerMessage } from '../src/background/messages';
import { ACHIEVEMENTS } from '../src/core/gamification/achievements';

describe('parseWorkerMessage', () => {
  it('accepts every documented message shape', () => {
    expect(parseWorkerMessage({ type: 'flush' })).toEqual({ type: 'flush' });
    // Extra fields are dropped, never passed through to the handler.
    expect(parseWorkerMessage({ type: 'flush', evil: true })).toEqual({ type: 'flush' });
    expect(parseWorkerMessage({ type: 'achievementSeen', id: 'night-owl' })).toEqual({
      type: 'achievementSeen',
      id: 'night-owl',
    });
  });

  it('accepts every real achievement id', () => {
    for (const def of ACHIEVEMENTS) {
      expect(parseWorkerMessage({ type: 'achievementSeen', id: def.id })).not.toBeNull();
    }
  });

  it.each([
    null,
    undefined,
    'flush',
    42,
    {},
    { type: 'nope' },
    // Retired: the pages never sent these, so the worker no longer accepts them.
    { type: 'getSnapshot' },
    { type: 'getRoast', kind: 'daily' },
    { type: 'achievementSeen' },
    { type: 'achievementSeen', id: '__proto__' },
    { type: 'achievementSeen', id: 'constructor' },
    { type: 'achievementSeen', id: 'x'.repeat(65) },
    { type: 'achievementSeen', id: 7 },
  ])('rejects %j', (raw) => {
    expect(parseWorkerMessage(raw)).toBeNull();
  });
});
