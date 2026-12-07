/**
 * TABAH! — Achievements tab: badge grid + level progress.
 */

import { Lock, Sparkles, Trophy } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { Card, ProgressBar, SectionTitle, Chip } from '../../components/ui';
import { Mascot } from '../../components/Mascot';
import { achievementRoast } from '../../core/roast/engine';
import { achievementDescription, achievementName } from '../../core/gamification/achievementText';
import { getLocale, quote, t, tp } from '../../i18n';
import { formatDate } from '../../i18n/format';

export function AchievementsTab() {
  const snap = useAppStore();
  const unlocked = snap.achievements.filter((a) => a.unlockedAt !== null);
  const locked = snap.achievements.filter((a) => a.unlockedAt === null);
  const nextTierXp = snap.level.nextLevelXp;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-head font-semibold tracking-tight">{t('ach.title')}</h1>
        <p className="text-2xs text-muted mt-0.5">{t('ach.subtitle')}</p>
      </div>

      {/* Level card */}
      <Card glass>
        <div className="flex flex-wrap items-center gap-5">
          <div className="flex items-center gap-3">
            <Mascot
              mood={unlocked.length >= 6 ? 'celebrate' : unlocked.length >= 1 ? 'happy' : 'idle'}
              size={56}
            />
            <div>
              <div className="text-title font-extrabold">
                {t('ach.level', { level: snap.level.level })}
              </div>
              <div className="text-2xs text-muted">{t('ach.xpTotal', { xp: snap.profile.xp })}</div>
            </div>
          </div>
          <div className="min-w-[220px] flex-1">
            <div className="mb-1.5 flex justify-between text-2xs text-muted tabular-nums">
              <span>{t('ach.xpInto', { xp: snap.level.intoLevel })}</span>
              <span>{t('ach.nextLevel', { level: snap.level.level + 1, xp: nextTierXp })}</span>
            </div>
            <ProgressBar value={snap.level.progress} height="h-2.5" />
            <p className="text-2xs text-muted mt-1.5">{t('ach.xpRule')}</p>
          </div>
          <Chip tone="primary">
            <Trophy size={11} />{' '}
            {t('ach.count', { unlocked: unlocked.length, total: snap.achievements.length })}
          </Chip>
        </div>
      </Card>

      {/* Unlocked */}
      <Card>
        <SectionTitle title={t('ach.unlocked')} hint={tp('ach.earned', unlocked.length)} />
        {unlocked.length === 0 ? (
          <p className="text-2xs text-muted py-6 text-center">{t('ach.noneYet')}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {unlocked.map((a) => (
              <div
                key={a.def.id}
                className="animate-fade-in rounded-card border border-primary/25 bg-primary/5 p-4 transition-all duration-fast hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-card"
              >
                <div className="flex items-start justify-between">
                  <span
                    className="text-3xl"
                    role="img"
                    aria-label={achievementName(a.def, getLocale())}
                  >
                    {a.def.icon}
                  </span>
                  <Chip tone="primary">{t('ach.xpBadge', { xp: a.def.xp })}</Chip>
                </div>
                <h3 className="text-micro font-semibold mt-2.5">
                  {achievementName(a.def, getLocale())}
                </h3>
                <p className="text-2xs text-muted mt-1 leading-snug">
                  {achievementDescription(a.def, getLocale())}
                </p>
                <p className="text-2xs italic text-primary-soft mt-2">
                  {quote(achievementRoast(a.def.id, getLocale()))}
                </p>
                <p className="text-2xs text-muted mt-2">
                  {t('ach.unlockedOn', {
                    date: formatDate(a.unlockedAt ?? 0, { month: 'short', day: 'numeric' }),
                  })}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Locked */}
      <Card>
        <SectionTitle title={t('ach.stillLocked')} hint={tp('ach.waiting', locked.length)} />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {locked.map((a) => (
            <div
              key={a.def.id}
              className="rounded-card border border-line/15 bg-surface-2/40 p-4 opacity-80 transition-all duration-fast hover:border-line/30 hover:opacity-100"
            >
              <div className="flex items-start justify-between">
                <span
                  className="text-3xl grayscale"
                  role="img"
                  aria-label={achievementName(a.def, getLocale())}
                >
                  {a.def.icon}
                </span>
                <span className="inline-flex items-center gap-1 text-2xs text-muted">
                  <Lock size={11} /> {t('ach.locked')}
                </span>
              </div>
              <h3 className="text-micro font-semibold mt-2.5">
                {achievementName(a.def, getLocale())}
              </h3>
              <p className="text-2xs text-muted mt-1 leading-snug">
                {achievementDescription(a.def, getLocale())}
              </p>
              <p className="text-2xs text-muted mt-2">{t('ach.reward', { xp: a.def.xp })}</p>
            </div>
          ))}
        </div>
      </Card>

      <div className="flex items-center gap-2 text-2xs text-muted">
        <Sparkles size={12} />
        {t('ach.healthyNote')}
      </div>
    </div>
  );
}
