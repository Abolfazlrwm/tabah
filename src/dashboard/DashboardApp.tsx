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
import { Brand, Chip, LoadingPanel, Tabs } from '../components/ui';
import { Mascot, moodLabel } from '../components/Mascot';
import { quote, t, type MessageKey } from '../i18n';
import { mascotState } from '../core/mascot/state';
import { Celebration } from '../components/Celebration';
import { OverviewTab } from './tabs/OverviewTab';
import { WebsitesTab } from './tabs/WebsitesTab';
import { InsightsTab } from './tabs/InsightsTab';
import { AchievementsTab } from './tabs/AchievementsTab';
import { SettingsTab } from './tabs/SettingsTab';

type TabId = 'overview' | 'websites' | 'insights' | 'achievements' | 'settings';

const TAB_DEFS: { id: TabId; labelKey: MessageKey; icon: React.ReactNode }[] = [
  { id: 'overview', labelKey: 'nav.overview', icon: <LayoutDashboard size={14} /> },
  { id: 'websites', labelKey: 'nav.websites', icon: <Globe size={14} /> },
  { id: 'insights', labelKey: 'nav.insights', icon: <BarChart3 size={14} /> },
  { id: 'achievements', labelKey: 'nav.achievements', icon: <Sparkles size={14} /> },
  { id: 'settings', labelKey: 'nav.settings', icon: <SettingsIcon size={14} /> },
];

export default function DashboardApp() {
  const snap = useAppStore();
  const [tab, setTab] = useState<TabId>('overview');
  const isWelcome = typeof window !== 'undefined' && window.location.search.includes('welcome=1');

  useEffect(() => {
    void snap.init();
    void snap.requestFlush();
    return snap.watch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ctx = useMemo(() => roastContext(snap), [snap]);
  const { mood, line } = useMemo(
    () => mascotState(ctx, snap.settings.roastIntensity),
    [ctx, snap.settings.roastIntensity],
  );
  const unseen = snap.achievements.filter((a) => a.unlockedAt !== null && !a.seen);
  const tabs = TAB_DEFS.map((def) => ({ id: def.id, label: t(def.labelKey), icon: def.icon }));

  if (!snap.ready) {
    return (
      <div className="min-h-screen bg-bg p-8">
        <LoadingPanel label={t('app.loading')} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-bg pb-16 lg:pb-0 lg:ps-60">
      {/* Demo banner */}
      {snap.demo && (
        <div className="bg-warning/15 border-b border-warning/30 px-4 py-2 text-center text-2xs text-warning">
          {t('banner.preview')}
        </div>
      )}
      {isWelcome && !snap.demo && (
        <div className="bg-primary/15 border-b border-primary/30 px-4 py-2 text-center text-2xs text-primary-soft">
          {t('banner.welcome')}
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-line/15 bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 lg:ps-2">
          {/* The sidebar carries the brand on desktop; the header only needs it below lg. */}
          <div className="flex items-center gap-3 lg:hidden">
            <Brand className="text-title" />
            <span className="hidden text-2xs text-muted sm:block">{t('app.tagline')}</span>
          </div>
          <span className="hidden text-micro font-semibold text-muted lg:block">
            {tabs.find((item) => item.id === tab)?.label}
          </span>
          <div className="flex items-center gap-2">
            <Chip tone="primary">
              <Zap size={11} /> {t('chip.level', { level: snap.level.level, xp: snap.profile.xp })}
            </Chip>
            <Chip tone="default">
              <Flame size={11} /> {t('chip.streak', { days: snap.profile.streak.current })}
            </Chip>
          </div>
        </div>
      </header>

      {/* Mobile tab bar */}
      <div className="sticky top-[57px] z-20 border-b border-line/10 bg-bg/80 px-4 py-2 backdrop-blur-md lg:hidden">
        <Tabs
          tabs={tabs}
          active={tab}
          onChange={setTab}
          label={t('nav.label')}
          className="w-full flex-wrap justify-start"
        />
      </div>

      {/* Sidebar (desktop) */}
      <aside className="fixed start-0 top-0 z-40 hidden h-full w-60 flex-col border-e border-line/15 bg-bg-deep/60 px-4 py-6 lg:flex">
        <div className="mb-8 px-2">
          <Brand className="text-title" />
          <p className="text-2xs text-muted mt-1">{t('app.tagline')}</p>
        </div>
        <nav className="flex-1 space-y-1" aria-label={t('nav.label')}>
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => setTab(item.id)}
              className={`flex w-full items-center gap-2.5 rounded-tile px-3.5 py-2.5 text-micro font-medium transition-all duration-fast ${
                tab === item.id
                  ? 'bg-primary/20 text-primary-soft shadow-glow-sm'
                  : 'text-muted hover:bg-surface hover:text-text'
              }`}
            >
              {item.icon}
              {item.label}
              {item.id === 'achievements' && unseen.length > 0 && (
                <span className="ms-auto rounded-pill bg-accent px-1.5 py-0.5 text-2xs font-bold text-on-accent">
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
              <p className="text-2xs font-semibold capitalize">{moodLabel(mood)}</p>
              <p className="mt-0.5 line-clamp-4 text-2xs italic leading-snug text-muted">
                {quote(line)}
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
