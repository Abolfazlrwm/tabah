/**
 * TABAH! — Achievements tab: badge grid + level progress.
 */

import { Lock, Sparkles, Trophy } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { Card, ProgressBar, SectionTitle, Chip } from '../../components/ui';
import { Mascot } from '../../components/Mascot';
import { achievementRoast } from '../../core/roast/engine';

export function AchievementsTab() {
  const snap = useAppStore();
  const unlocked = snap.achievements.filter((a) => a.unlockedAt !== null);
  const locked = snap.achievements.filter((a) => a.unlockedAt === null);
  const nextTierXp = snap.level.nextLevelXp;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-head font-semibold tracking-tight">Achievements</h1>
        <p className="text-2xs text-muted mt-0.5">
          Unlocked by your real stats — moderation counts just as much as marathons.
        </p>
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
              <div className="text-title font-extrabold">Level {snap.level.level}</div>
              <div className="text-2xs text-muted">{snap.profile.xp} XP total</div>
            </div>
          </div>
          <div className="min-w-[220px] flex-1">
            <div className="mb-1.5 flex justify-between text-2xs text-muted tabular-nums">
              <span>{snap.level.intoLevel} XP</span>
              <span>
                Level {snap.level.level + 1} at {nextTierXp} XP
              </span>
            </div>
            <ProgressBar value={snap.level.progress} height="h-2.5" />
            <p className="text-2xs text-muted mt-1.5">
              XP comes from challenges, streaks and achievements — never from raw screen time.
              Grinding hours earns you nothing but a roast.
            </p>
          </div>
          <Chip tone="primary">
            <Trophy size={11} /> {unlocked.length}/{snap.achievements.length}
          </Chip>
        </div>
      </Card>

      {/* Unlocked */}
      <Card>
        <SectionTitle
          title="Unlocked"
          hint={`${unlocked.length} badge${unlocked.length === 1 ? '' : 's'} earned so far`}
        />
        {unlocked.length === 0 ? (
          <p className="text-2xs text-muted py-6 text-center">
            Nothing yet — First Steps unlocks after your first tracked day.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {unlocked.map((a) => (
              <div
                key={a.def.id}
                className="animate-fade-in rounded-card border border-primary/25 bg-primary/5 p-4 transition-all duration-fast hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-card"
              >
                <div className="flex items-start justify-between">
                  <span className="text-3xl" role="img" aria-label={a.def.name}>
                    {a.def.icon}
                  </span>
                  <Chip tone="primary">+{a.def.xp} XP</Chip>
                </div>
                <h3 className="text-micro font-semibold mt-2.5">{a.def.name}</h3>
                <p className="text-2xs text-muted mt-1 leading-snug">{a.def.description}</p>
                <p className="text-2xs italic text-primary-soft mt-2">
                  “{achievementRoast(a.def.id)}”
                </p>
                <p className="text-2xs text-muted mt-2">
                  Unlocked{' '}
                  {new Date(a.unlockedAt ?? 0).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                  })}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Locked */}
      <Card>
        <SectionTitle
          title="Still locked"
          hint={`${locked.length} badge${locked.length === 1 ? '' : 's'} waiting`}
        />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {locked.map((a) => (
            <div
              key={a.def.id}
              className="rounded-card border border-line/15 bg-surface-2/40 p-4 opacity-80 transition-all duration-fast hover:border-line/30 hover:opacity-100"
            >
              <div className="flex items-start justify-between">
                <span className="text-3xl grayscale" role="img" aria-label={a.def.name}>
                  {a.def.icon}
                </span>
                <span className="inline-flex items-center gap-1 text-2xs text-muted">
                  <Lock size={11} /> locked
                </span>
              </div>
              <h3 className="text-micro font-semibold mt-2.5">{a.def.name}</h3>
              <p className="text-2xs text-muted mt-1 leading-snug">{a.def.description}</p>
              <p className="text-2xs text-muted mt-2">Reward: +{a.def.xp} XP</p>
            </div>
          ))}
        </div>
      </Card>

      <div className="flex items-center gap-2 text-2xs text-muted">
        <Sparkles size={12} />
        Healthy habits are worth more XP than heavy usage — Focus Master pays 120 XP, Marathoner
        only 125 for a full 8-hour day.
      </div>
    </div>
  );
}
