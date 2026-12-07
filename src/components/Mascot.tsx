/**
 * TABAH! — pixel mascot.
 *
 * Original 16×16 pixel artwork generated from compact pixel maps (no external
 * images, no network). Every mood swaps the eye/mouth overlay so the mascot
 * reacts to real stats. Rendered as crisp-edge SVG rects and animated with
 * CSS (idle bob + blink) for a lightweight gaming feel.
 */

import { t, type MessageKey } from '../i18n';
import { useMemo } from 'react';
import type { MascotMood } from '../core/types';

const SIZE = 16;

// palette keys used in the maps below
const PALETTE: Record<string, string> = {
  o: '#5b3a1e', // outline — dark cocoa
  b: '#d98c42', // body — lamp-lit amber
  l: '#eab677', // body highlight
  w: '#faf3ea', // eye white — warm
  k: '#2b1d0e', // pupil
  m: '#5b3a1e', // mouth
  p: '#df7a56', // cheeks — terracotta
  s: '#e8c466', // sparkles — honey
  z: '#e2b271', // sleep z's
};

/** Base body: a round blob with cat ears. Rows 0-15, '.' = transparent. */
const BODY: string[] = [
  '................',
  '...oo......oo...',
  '..obbo....obbo..',
  '..obbbboobbbbo..',
  '.obbbbbbbbbbbbo.',
  '.obllbbbbbbblbo.',
  '.obbbbbbbbbbbbo.',
  '.obbbbbbbbbbbbo.',
  '.obbbbbbbbbbbbo.',
  '.obbbbbbbbbbbbo.',
  '.obbbbbbbbbbbbo.',
  '.obbbbbbbbbbbbo.',
  '..obbbbbbbbbbo..',
  '..obbbbbbbbbbo..',
  '...oobbbbbboo...',
  '....oooooooo....',
];

interface Pixel {
  x: number;
  y: number;
  c: string;
}

type Face = 'eyes' | 'mouth' | 'extra';

/** Eye/mouth/extra pixel overlays per mood. Coordinates are absolute. */
const FACES: Record<MascotMood, Record<Face, Pixel[]>> = {
  idle: {
    eyes: [
      { x: 4, y: 6, c: 'w' },
      { x: 5, y: 6, c: 'w' },
      { x: 4, y: 7, c: 'w' },
      { x: 5, y: 7, c: 'w' },
      { x: 10, y: 6, c: 'w' },
      { x: 11, y: 6, c: 'w' },
      { x: 10, y: 7, c: 'w' },
      { x: 11, y: 7, c: 'w' },
      { x: 5, y: 7, c: 'k' },
      { x: 10, y: 7, c: 'k' },
    ],
    mouth: [
      { x: 7, y: 10, c: 'm' },
      { x: 8, y: 10, c: 'm' },
    ],
    extra: [],
  },
  happy: {
    eyes: [
      { x: 4, y: 7, c: 'w' },
      { x: 5, y: 6, c: 'w' },
      { x: 3, y: 7, c: 'w' },
      { x: 11, y: 7, c: 'w' },
      { x: 10, y: 6, c: 'w' },
      { x: 12, y: 7, c: 'w' },
    ],
    mouth: [
      { x: 7, y: 9, c: 'm' },
      { x: 8, y: 9, c: 'm' },
      { x: 6, y: 10, c: 'm' },
      { x: 9, y: 10, c: 'm' },
    ],
    extra: [
      { x: 3, y: 9, c: 'p' },
      { x: 12, y: 9, c: 'p' },
    ],
  },
  neutral: {
    eyes: [
      { x: 4, y: 6, c: 'w' },
      { x: 5, y: 6, c: 'w' },
      { x: 4, y: 7, c: 'w' },
      { x: 5, y: 7, c: 'w' },
      { x: 10, y: 6, c: 'w' },
      { x: 11, y: 6, c: 'w' },
      { x: 10, y: 7, c: 'w' },
      { x: 11, y: 7, c: 'w' },
      { x: 5, y: 7, c: 'k' },
      { x: 11, y: 7, c: 'k' },
    ],
    mouth: [
      { x: 7, y: 10, c: 'm' },
      { x: 8, y: 10, c: 'm' },
    ],
    extra: [],
  },
  judging: {
    eyes: [
      { x: 4, y: 6, c: 'k' },
      { x: 5, y: 6, c: 'k' },
      { x: 10, y: 6, c: 'k' },
      { x: 11, y: 6, c: 'k' },
    ],
    mouth: [
      { x: 7, y: 10, c: 'm' },
      { x: 8, y: 10, c: 'm' },
      { x: 6, y: 10, c: 'm' },
      { x: 9, y: 10, c: 'm' },
    ],
    extra: [
      { x: 3, y: 5, c: 'k' },
      { x: 12, y: 5, c: 'k' },
    ],
  },
  shocked: {
    eyes: [
      { x: 3, y: 6, c: 'w' },
      { x: 4, y: 6, c: 'w' },
      { x: 5, y: 6, c: 'w' },
      { x: 3, y: 7, c: 'w' },
      { x: 4, y: 7, c: 'w' },
      { x: 5, y: 7, c: 'w' },
      { x: 3, y: 8, c: 'w' },
      { x: 4, y: 8, c: 'w' },
      { x: 5, y: 8, c: 'w' },
      { x: 10, y: 6, c: 'w' },
      { x: 11, y: 6, c: 'w' },
      { x: 12, y: 6, c: 'w' },
      { x: 10, y: 7, c: 'w' },
      { x: 11, y: 7, c: 'w' },
      { x: 12, y: 7, c: 'w' },
      { x: 10, y: 8, c: 'w' },
      { x: 11, y: 8, c: 'w' },
      { x: 12, y: 8, c: 'w' },
      { x: 4, y: 7, c: 'k' },
      { x: 11, y: 7, c: 'k' },
    ],
    mouth: [
      { x: 7, y: 9, c: 'm' },
      { x: 8, y: 9, c: 'm' },
      { x: 7, y: 10, c: 'm' },
      { x: 8, y: 10, c: 'm' },
    ],
    extra: [],
  },
  sleepy: {
    eyes: [
      { x: 4, y: 7, c: 'k' },
      { x: 5, y: 7, c: 'k' },
      { x: 10, y: 7, c: 'k' },
      { x: 11, y: 7, c: 'k' },
    ],
    mouth: [
      { x: 7, y: 10, c: 'm' },
      { x: 8, y: 10, c: 'm' },
    ],
    extra: [
      { x: 13, y: 3, c: 'z' },
      { x: 14, y: 2, c: 'z' },
      { x: 13, y: 1, c: 'z' },
      { x: 14, y: 0, c: 'z' },
    ],
  },
  celebrate: {
    eyes: [
      { x: 4, y: 7, c: 'w' },
      { x: 5, y: 6, c: 'w' },
      { x: 3, y: 7, c: 'w' },
      { x: 11, y: 7, c: 'w' },
      { x: 10, y: 6, c: 'w' },
      { x: 12, y: 7, c: 'w' },
    ],
    mouth: [
      { x: 6, y: 9, c: 'm' },
      { x: 7, y: 10, c: 'm' },
      { x: 8, y: 10, c: 'm' },
      { x: 9, y: 9, c: 'm' },
      { x: 7, y: 9, c: 'w' },
      { x: 8, y: 9, c: 'w' },
    ],
    extra: [
      { x: 1, y: 4, c: 's' },
      { x: 14, y: 4, c: 's' },
      { x: 0, y: 7, c: 's' },
      { x: 15, y: 7, c: 's' },
      { x: 2, y: 1, c: 's' },
      { x: 13, y: 1, c: 's' },
    ],
  },
  sad: {
    eyes: [
      { x: 4, y: 7, c: 'w' },
      { x: 5, y: 7, c: 'w' },
      { x: 10, y: 7, c: 'w' },
      { x: 11, y: 7, c: 'w' },
      { x: 4, y: 8, c: 'k' },
      { x: 11, y: 8, c: 'k' },
    ],
    mouth: [
      { x: 6, y: 10, c: 'm' },
      { x: 9, y: 10, c: 'm' },
      { x: 7, y: 9, c: 'm' },
      { x: 8, y: 9, c: 'm' },
    ],
    extra: [],
  },
};

function buildGrid(mood: MascotMood): (string | null)[][] {
  const grid: (string | null)[][] = [];
  for (let y = 0; y < SIZE; y++) {
    const row: (string | null)[] = [];
    const line = BODY[y] ?? '';
    for (let x = 0; x < SIZE; x++) {
      const ch = line[x] ?? '.';
      row.push(ch === '.' ? null : ch);
    }
    grid.push(row);
  }
  const face = FACES[mood] ?? FACES['idle'];
  for (const facePart of [face.eyes, face.mouth, face.extra]) {
    for (const px of facePart) {
      const row = grid[px.y];
      if (row) row[px.x] = px.c;
    }
  }
  return grid;
}

export function Mascot({
  mood = 'idle',
  size = 64,
  animated = true,
  className = '',
}: {
  mood?: MascotMood;
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  const grid = useMemo(() => buildGrid(mood), [mood]);
  const eyesGroup = useMemo(() => {
    const face = FACES[mood] ?? FACES['idle'];
    return face.eyes.map((px) => `${px.x}-${px.y}`).join('|');
  }, [mood]);

  const rects: { x: number; y: number; c: string; eye: boolean }[] = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const c = grid[y]?.[x];
      if (c) {
        rects.push({ x, y, c, eye: eyesGroup.includes(`${x}-${y}`) });
      }
    }
  }

  return (
    <div
      className={`inline-block ${animated ? 'animate-bounce-soft' : ''} ${className}`}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        width={size}
        height={size}
        shapeRendering="crispEdges"
        role="img"
        aria-label={t('mascot.label', { mood: moodLabel(mood) })}
      >
        {rects.map((r, i) =>
          r.eye && animated ? (
            <rect
              key={i}
              x={r.x}
              y={r.y}
              width={1}
              height={1}
              fill={PALETTE[r.c] ?? r.c}
              className="tabah-eye"
            />
          ) : (
            <rect key={i} x={r.x} y={r.y} width={1} height={1} fill={PALETTE[r.c] ?? r.c} />
          ),
        )}
      </svg>
      <style>{`
        .tabah-eye { transform-box: fill-box; transform-origin: center; animation: tabah-blink 4.2s ease-in-out infinite; }
        @keyframes tabah-blink { 0%, 92%, 100% { transform: scaleY(1); } 95% { transform: scaleY(0.1); } }
      `}</style>
    </div>
  );
}

/** Every mood the mascot can draw. */
export const MASCOT_MOODS = Object.keys(FACES) as MascotMood[];

/** Localized label for a mascot mood ("judging you"). */
export function moodLabel(mood: MascotMood): string {
  return t(`mood.${FACES[mood] ? mood : 'idle'}` as MessageKey);
}
