/**
 * TABAH! — achievement celebration overlay.
 * Pixel-confetti + the mascot doing its happy dance. Shown once per unlock
 * (the `seen` flag is flipped on dismissal).
 */

import { useEffect, useMemo } from 'react';
import { Trophy } from 'lucide-react';
import type { AchievementDef } from '../core/types';
import { Mascot } from './Mascot';
import { achievementRoast } from '../core/roast/engine';
import { achievementDescription, achievementName } from '../core/gamification/achievementText';
import { getLocale, quote, t } from '../i18n';
import { Button } from './ui';
import { seededRandom } from '../core/time';

const CONFETTI_COLORS = ['#d98c42', '#df7a56', '#8fb573', '#e8c466', '#6a8ea8', '#eab677'];

export function Celebration({
  achievements,
  onDone,
}: {
  achievements: AchievementDef[];
  onDone: () => void;
}) {
  const pieces = useMemo(() => {
    const rng = seededRandom(`confetti:${achievements.map((a) => a.id).join(',')}`);
    return Array.from({ length: 28 }, (_, i) => ({
      id: i,
      left: rng() * 100,
      delay: rng() * 0.9,
      size: 5 + Math.floor(rng() * 5),
      color: CONFETTI_COLORS[Math.floor(rng() * CONFETTI_COLORS.length)] as string,
    }));
  }, [achievements]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') onDone();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);

  const first = achievements[0];
  if (!first) return null;
  const more = achievements.length - 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-black/70 p-4 backdrop-blur-sm">
      {pieces.map((p) => (
        <span
          key={p.id}
          className="animate-confetti-fall absolute top-0"
          style={{
            left: `${p.left}%`,
            width: p.size,
            height: p.size,
            background: p.color,
            animationDelay: `${p.delay}s`,
            borderRadius: 1,
          }}
        />
      ))}
      <div className="animate-pop-in relative w-full max-w-md rounded-card border border-primary/30 bg-surface p-6 text-center shadow-elevated">
        <div className="mb-2 flex items-center justify-center gap-2 text-warning">
          <Trophy size={18} />
          <span className="text-2xs font-semibold uppercase tracking-widest">
            {t('celebration.unlocked')}
          </span>
        </div>
        <div className="mb-3 flex justify-center">
          <Mascot mood="celebrate" size={84} />
        </div>
        <h2 className="text-title font-extrabold tracking-tight">
          {first.icon} {achievementName(first, getLocale())}
        </h2>
        <p className="text-micro text-muted mt-1.5">{achievementDescription(first, getLocale())}</p>
        <p className="text-micro mt-3 font-medium text-primary-soft">
          {quote(achievementRoast(first.id, getLocale()))}
        </p>
        <p className="text-2xs text-muted mt-1">{t('celebration.xp', { xp: first.xp })}</p>
        {more > 0 && (
          <p className="text-2xs text-warning mt-2">{t('celebration.more', { count: more })}</p>
        )}
        <Button className="mt-5" onClick={onDone} size="lg">
          {t('celebration.ok')}
        </Button>
      </div>
    </div>
  );
}
