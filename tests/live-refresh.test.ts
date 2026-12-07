/**
 * Live pages: the popup and dashboard follow storage changes as they happen,
 * and overlapping refreshes can never publish older data over newer.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { coalesce, useAppStore } from '../src/store/useAppStore';
import { onStoredDataChanged } from '../src/chrome/api';
import { DATA_KEY, TabahStore, defaultData } from '../src/core/storage';
import { MS } from '../src/core/time';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('coalesce', () => {
  it('runs once per burst, after the delay', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const live = coalesce(fn, 250);
    live.trigger();
    live.trigger();
    live.trigger();
    vi.advanceTimersByTime(249);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledOnce();
    live.trigger();
    vi.advanceTimersByTime(250);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('cancel drops a pending run', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const live = coalesce(fn, 250);
    live.trigger();
    live.cancel();
    vi.advanceTimersByTime(1000);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('onStoredDataChanged', () => {
  it('is a no-op outside the extension', () => {
    const stop = onStoredDataChanged(() => undefined);
    expect(() => stop()).not.toThrow();
  });

  it('fires for local writes of the usage data only, and unsubscribes', () => {
    const handlers = new Set<(changes: Record<string, unknown>, area: string) => void>();
    vi.stubGlobal('chrome', {
      runtime: { id: 'test-extension' },
      storage: {
        onChanged: {
          addListener: (h: never) => handlers.add(h),
          removeListener: (h: never) => handlers.delete(h),
        },
      },
    });
    try {
      const listener = vi.fn();
      const stop = onStoredDataChanged(listener);
      const emit = (changes: Record<string, unknown>, area: string) =>
        handlers.forEach((h) => h(changes, area));

      emit({ [DATA_KEY]: {} }, 'local');
      emit({ 'tabah:limit-alerts': {} }, 'local');
      emit({ [DATA_KEY]: {} }, 'sync');
      expect(listener).toHaveBeenCalledOnce();

      stop();
      expect(handlers.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('store.watch', () => {
  it('refreshes every minute until cleaned up', async () => {
    vi.useFakeTimers();
    const refresh = vi.spyOn(useAppStore.getState(), 'refresh').mockResolvedValue();
    // watch() reads refresh through get(), so patch the live state too.
    useAppStore.setState({ refresh });
    const stop = useAppStore.getState().watch();
    vi.advanceTimersByTime(MS.minute + 250);
    expect(refresh).toHaveBeenCalledOnce();
    stop();
    vi.advanceTimersByTime(5 * MS.minute);
    expect(refresh).toHaveBeenCalledOnce();
    useAppStore.setState(useAppStore.getInitialState());
  });
});

describe('overlapping refreshes', () => {
  it('a slow older refresh never publishes over a newer one', async () => {
    useAppStore.setState(useAppStore.getInitialState());
    const older = defaultData(1);
    older.profile.xp = 111;
    const newer = defaultData(1);
    newer.profile.xp = 222;

    let releaseOlder: (data: typeof older) => void = () => undefined;
    const load = vi
      .spyOn(TabahStore.prototype, 'load')
      .mockImplementationOnce(() => new Promise((resolve) => (releaseOlder = resolve)))
      .mockResolvedValueOnce(newer);

    const first = useAppStore.getState().refresh();
    const second = useAppStore.getState().refresh();
    await second;
    expect(useAppStore.getState().profile.xp).toBe(222);

    releaseOlder(older); // the older read finally arrives
    await first;
    expect(useAppStore.getState().profile.xp).toBe(222);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
