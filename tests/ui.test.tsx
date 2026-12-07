/**
 * UI smoke tests: mascot rendering + the Zustand store in demo mode.
 * The store tests run outside an extension context (jsdom, no chrome), which
 * is exactly the demo path the dashboard uses for previews.
 */

import { describe, expect, it, beforeEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';
import { DomainFavicon } from '../src/components/ui';
import { MASCOT_MOODS, Mascot, moodLabel } from '../src/components/Mascot';
import { useAppStore } from '../src/store/useAppStore';
import { buildDemoData } from '../src/store/demoData';
import { dayKey, MS } from '../src/core/time';

describe('Mascot component', () => {
  beforeEach(cleanup);

  it('renders an SVG with pixel rects for every mood', () => {
    expect(MASCOT_MOODS).toHaveLength(8);
    for (const mood of MASCOT_MOODS) {
      const { container, unmount } = render(<Mascot mood={mood} size={32} />);
      const svg = container.querySelector('svg');
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('aria-label')).toContain(moodLabel(mood));
      const rects = container.querySelectorAll('rect');
      expect(rects.length).toBeGreaterThan(10); // a real body, not an empty shell
      unmount();
    }
  });

  it('different moods render different faces', () => {
    const { container: a, unmount: ua } = render(<Mascot mood="happy" />);
    const happy = a.querySelector('svg')?.innerHTML ?? '';
    ua();
    const { container: b, unmount: ub } = render(<Mascot mood="shocked" />);
    const shocked = b.querySelector('svg')?.innerHTML ?? '';
    ub();
    expect(happy.length).toBeGreaterThan(0);
    expect(happy).not.toBe(shocked); // shocked has bigger eyes + open mouth
  });

  it('falls back to idle for unknown moods', () => {
    const { container } = render(<Mascot mood={'bogus' as never} />);
    expect(container.querySelectorAll('rect').length).toBeGreaterThan(10);
  });
});

describe('demo fixture integrity', () => {
  it('is a plausible 14-day dataset with consistent totals', () => {
    const data = buildDemoData();
    const keys = Object.keys(data.days);
    expect(keys.length).toBe(14);
    for (const day of Object.values(data.days)) {
      const sum = Object.values(day.byDomain).reduce((s, d) => s + d.ms, 0);
      expect(sum).toBe(day.totalMs); // totals must match domains — no fake inconsistencies
      expect(day.totalMs).toBeLessThanOrEqual(24 * MS.hour);
    }
  });

  it('is clearly marked as version 1 and has a sane profile', () => {
    const data = buildDemoData();
    expect(data.version).toBe(1);
    expect(data.profile.xp).toBeGreaterThan(0);
    expect(data.settings.trackingEnabled).toBe(true);
  });
});

describe('app store (demo mode)', () => {
  it('init() loads a ready snapshot with derived aggregates', async () => {
    useAppStore.setState(useAppStore.getInitialState());
    const store = useAppStore.getState();
    await store.init();
    const snap = useAppStore.getState();
    expect(snap.ready).toBe(true);
    expect(snap.demo).toBe(true);
    expect(snap.today).not.toBeNull();
    expect(snap.today?.totalMs).toBeGreaterThan(0);
    expect(snap.history14.length).toBe(14);
    expect(snap.last7.totalMs).toBeGreaterThan(0);
    expect(snap.level.level).toBeGreaterThan(0);
    expect(snap.achievements.length).toBeGreaterThan(0);
  });

  it('updateSettings persists roast intensity + theme', async () => {
    useAppStore.setState(useAppStore.getInitialState());
    await useAppStore.getState().init();
    await useAppStore.getState().updateSettings({ roastIntensity: 'gentle', theme: 'light' });
    const snap = useAppStore.getState();
    expect(snap.settings.roastIntensity).toBe('gentle');
    expect(snap.settings.theme).toBe('light');
    expect(document.documentElement.classList.contains('theme-light')).toBe(true);
  });

  it('addExcludedSite validates input and deduplicates', async () => {
    useAppStore.setState(useAppStore.getInitialState());
    await useAppStore.getState().init();
    expect(await useAppStore.getState().addExcludedSite('annoying.site')).toBe(true);
    expect(await useAppStore.getState().addExcludedSite('*.google.com')).toBe(true);
    expect(await useAppStore.getState().addExcludedSite('annoying.site')).toBe(false);
    expect(await useAppStore.getState().addExcludedSite('not a domain')).toBe(false);
    const snap = useAppStore.getState();
    expect(snap.settings.excludedSites).toContain('annoying.site');
    expect(snap.settings.excludedSites).toContain('*.google.com');
    expect(await useAppStore.getState().addExcludedSite('annoying.site')).toBe(false);
    void dayKey;
  });

  it('removeExcludedSite removes the exact entry', async () => {
    useAppStore.setState(useAppStore.getInitialState());
    await useAppStore.getState().init();
    await useAppStore.getState().addExcludedSite('temp.site');
    await useAppStore.getState().removeExcludedSite('temp.site');
    expect(useAppStore.getState().settings.excludedSites).not.toContain('temp.site');
  });

  it('resetUsage wipes days and profile but keeps settings', async () => {
    useAppStore.setState(useAppStore.getInitialState());
    await useAppStore.getState().init();
    await useAppStore.getState().addExcludedSite('keep.me');
    await useAppStore.getState().resetUsage();
    const snap = useAppStore.getState();
    expect(snap.today?.totalMs ?? 0).toBe(0);
    expect(snap.profile.xp).toBe(0);
    expect(snap.settings.excludedSites).toContain('keep.me');
  });
});

describe('DomainFavicon', () => {
  it('outside the extension shows the letter avatar', () => {
    const { container } = render(<DomainFavicon domain="github.com" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('G');
  });

  it('a favicon that fails to load falls back to the letter, rendered by React', () => {
    vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => `chrome-extension://id${path}` } });
    try {
      const { container } = render(<DomainFavicon domain="github.com" />);
      const img = container.querySelector('img');
      expect(img?.getAttribute('src')).toContain('pageUrl=https%3A%2F%2Fgithub.com');
      fireEvent.error(img!);
      // Regression: the fallback was injected with insertAdjacentHTML.
      expect(container.querySelector('img')).toBeNull();
      expect(container.textContent).toBe('G');
      fireEvent.error(container); // no duplicate avatars on repeated errors
      expect(container.textContent).toBe('G');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('takes the first character, not half of a surrogate pair', () => {
    // 𝕏 (U+1D54F) is outside the Basic Multilingual Plane.
    const { container } = render(<DomainFavicon domain="xn--971h.com" />);
    expect(container.textContent).toBe('𝕏');
  });
});
