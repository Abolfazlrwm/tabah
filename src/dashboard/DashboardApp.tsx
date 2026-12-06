/**
 * TABAH! — full dashboard shell.
 * Sections: Overview · Websites · Insights · Achievements · Settings.
 * Responsive: sidebar on desktop, scrollable tab bar on narrow viewports.
 */

import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Flame,
  Globe,
  LayoutDashboard,
  Settings as SettingsIcon,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useAppStore, roastContext } from '../store/useAppStore';
import { Chip, LoadingPanel, Tabs } from '../components/ui';
import { Mascot } from '../components/Mascot';
import { mascotState } from '../core/mascot/state';
import type { RoastContext } from '../core/roast/engine';
import { Celebration } from '../components/Celebration';
import { OverviewTab } from './tabs/OverviewTab';
import { WebsitesTab } from './tabs/WebsitesTab';
import { InsightsTab } from './tabs/InsightsTab';
import { AchievementsTab } from './tabs/AchievementsTab';
import { SettingsTab } from './tabs/SettingsTab';

type TabId = 'overview' | 'websites' | 'insights' | 'achievements' | 'settings';

const TABS: { id: TabId; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard size={14} /> },
  { id: 'websites', label: 'Websites', icon: <Globe size={14} /> },
  { id: 'insights', label: 'Insights', icon: <BarChart3 size={14} /> },
  { id: 'achievements', label: 'Achievements', icon: <Sparkles size={14} /> },
  { id: 'settings', label: 'Settings', icon: <SettingsIcon size={14} /> },
];

export default function DashboardApp() {
  const snap = useAppStore();
  const [tab, setTab] = useState<TabId>('overview');
  const isWelcome = typeof window !== 'undefined' && window.location.search.includes('welcome=1');

  useEffect(() => {
    void snap.init();
    void snap.requestFlush();
    const interval = setInterval(() => void snap.refresh(), 60_000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ctx = useMemo(
    () => ({ ...roastContext(snap), intensity: snap.settings.roastIntensity }) as RoastContext,
    [snap],
  );
  const { mood, line } = useMemo(
    () => mascotState(ctx, snap.settings.roastIntensity),
    [ctx, snap.settings.roastIntensity],
  );
  const unseen = snap.achievements.filter((a) => a.unlockedAt !== null && !a.seen);

  if (!snap.ready) {
    return (
      <div className="min-h-screen bg-bg p-8">
        <LoadingPanel label="Waking up the tracker…" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-bg pb-16 lg:pb-0 lg:pl-60">
      {/* Demo banner */}
      {snap.demo && (
        <div className="bg-warning/15 border-b border-warning/30 px-4 py-2 text-center text-2xs text-warning">
          Preview mode with sample data — the installed extension only ever shows your real, locally
          tracked usage.
        </div>
      )}
      {isWelcome && !snap.demo && (
        <div className="bg-primary/15 border-b border-primary/30 px-4 py-2 text-center text-2xs text-primary-soft">
          Welcome aboard! TABAH! is now quietly taking notes (just hostnames + seconds — see
          Settings → Privacy).
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-line/15 bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 lg:pl-2">
          {/* The sidebar carries the brand on desktop; the header only needs it below lg. */}
          <div className="flex items-center gap-3 lg:hidden">
            <span className="text-title font-extrabold tracking-tight">
              TABAH<span className="text-gradient">!</span>
            </span>
            <span className="hidden text-2xs text-muted sm:block">
              your browser knows what you did today
            </span>
          </div>
          <span className="hidden text-micro font-semibold text-muted lg:block">
            {TABS.find((t) => t.id === tab)?.label}
          </span>
          <div className="flex items-center gap-2">
            <Chip tone="primary">
              <Zap size={11} /> Level {snap.level.level} · {snap.profile.xp} XP
            </Chip>
            <Chip tone="default">
              <Flame size={11} /> {snap.profile.streak.current}-day streak
            </Chip>
          </div>
        </div>
      </header>

      {/* Mobile tab bar */}
      <div className="sticky top-[57px] z-20 border-b border-line/10 bg-bg/80 px-4 py-2 backdrop-blur-md lg:hidden">
        <Tabs
          tabs={TABS}
          active={tab}
          onChange={setTab}
          className="w-full flex-wrap justify-start"
        />
      </div>

      {/* Sidebar (desktop) */}
      <aside className="fixed left-0 top-0 z-40 hidden h-full w-60 flex-col border-r border-line/15 bg-bg-deep/60 px-4 py-6 lg:flex">
        <div className="mb-8 px-2">
          <span className="text-title font-extrabold tracking-tight">
            TABAH<span className="text-gradient">!</span>
          </span>
          <p className="text-2xs text-muted mt-1">your browser knows what you did today</p>
        </div>
        <nav className="flex-1 space-y-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex w-full items-center gap-2.5 rounded-tile px-3.5 py-2.5 text-micro font-medium transition-all duration-fast ${
                tab === t.id
                  ? 'bg-primary/20 text-primary-soft shadow-glow-sm'
                  : 'text-muted hover:bg-surface hover:text-text'
              }`}
            >
              {t.icon}
              {t.label}
              {t.id === 'achievements' && unseen.length > 0 && (
                <span className="ml-auto rounded-pill bg-accent px-1.5 py-0.5 text-2xs font-bold text-on-accent">
                  {unseen.length}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="rounded-card border border-line/15 bg-surface p-3">
          <div className="flex items-start gap-2.5">
            <Mascot mood={mood} size={44} />
            <div className="min-w-0">
              <p className="text-2xs font-semibold capitalize">
                {mood === 'idle' ? 'chilling' : mood}
              </p>
              <p className="mt-0.5 line-clamp-4 text-2xs italic leading-snug text-muted">
                “{line}”
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Content */}
      <main className="mx-auto max-w-6xl animate-fade-in px-4 py-6" key={tab}>
        {tab === 'overview' && <OverviewTab />}
        {tab === 'websites' && <WebsitesTab />}
        {tab === 'insights' && <InsightsTab />}
        {tab === 'achievements' && <AchievementsTab />}
        {tab === 'settings' && <SettingsTab />}
      </main>

      {unseen.length > 0 && (
        <Celebration
          achievements={unseen.map((a) => a.def)}
          onDone={() => void snap.markAchievementsSeen()}
        />
      )}
    </div>
  );
}
