import { describe, expect, it } from 'vitest';
import { parseWorkerMessage } from '../src/background/messages';
import { ACHIEVEMENTS } from '../src/core/gamification/achievements';

describe('parseWorkerMessage', () => {
  it('accepts every documented message shape', () => {
    expect(parseWorkerMessage({ type: 'flush' })).toEqual({ type: 'flush' });
    expect(parseWorkerMessage({ type: 'getSnapshot' })).toEqual({ type: 'getSnapshot' });
    expect(parseWorkerMessage({ type: 'getRoast', kind: 'daily' })).toEqual({
      type: 'getRoast',
      kind: 'daily',
    });
    expect(parseWorkerMessage({ type: 'getRoast', kind: 'domain', domain: 'x.com' })).toEqual({
      type: 'getRoast',
      kind: 'domain',
      domain: 'x.com',
    });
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
    { type: 'getRoast', kind: 'evil' },
    { type: 'achievementSeen' },
    { type: 'achievementSeen', id: '__proto__' },
    { type: 'achievementSeen', id: 'constructor' },
    { type: 'achievementSeen', id: 'x'.repeat(65) },
    { type: 'achievementSeen', id: 7 },
  ])('rejects %j', (raw) => {
    expect(parseWorkerMessage(raw)).toBeNull();
  });
});
