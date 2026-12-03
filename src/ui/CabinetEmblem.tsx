import type { ReactElement } from 'react';
import type { ArcadeKind } from './flowStrings';

/**
 * Original pixel-art emblems for the cabinet menu, drawn as crisp SVG `<rect>` runs on a 16 x 16 grid.
 * No images, no canvas and no textures. Characters: P primary, A accent, D dark, G dim grid, '.' empty.
 */
export interface EmblemPalette {
  P: string;
  A: string;
  D: string;
  G: string;
}

export const EMBLEM_PALETTES: Readonly<Record<ArcadeKind, EmblemPalette>> = {
  snake: { P: '#4cff7a', A: '#d8ffd0', D: '#041208', G: '#1c6b34' },
  shadow: { P: '#d1304a', A: '#ffb347', D: '#1a0509', G: '#6b1a28' },
  dead: { P: '#38e8ff', A: '#ffb347', D: '#04141a', G: '#12515e' },
};

/** SNAKE.EXE: a green snake winding toward an apple. */
const SNAKE_ROWS: readonly string[] = [
  '................',
  '..PPPPPPPPPPPP..',
  '..PPPPPPPPPPPP..',
  '..PP........AA..',
  '..PP........AA..',
  '..PPPPPPPPPPPP..',
  '..PPPPPPPPPPPP..',
  '............PP..',
  '............PP..',
  '..AAPPPPPPPPPP..',
  '..AD............',
  '................',
  '................',
  '................',
  '................',
  '................',
];

/**
 * LAST EXIT (UNKNOWN OPPONENT): a fighter (amber) striking a mirror line (dim) and its crimson reflection striking
 * back. The left half is drawn; the right half is its mirror image in the primary colour.
 */
const SHADOW_LEFT_HALF: readonly string[] = [
  '........',
  '...AA...',
  '...AA..G',
  '..AAAA..',
  '.AAAAAAG',
  '..AAAA..',
  '..AAAA.G',
  '..AAAA..',
  '..A..A.G',
  '..A..A..',
  '.AA..A.G',
  '.A...AA.',
  '.......G',
  'GGGGGGGG',
  '........',
  '........',
];

const SHADOW_ROWS: readonly string[] = SHADOW_LEFT_HALF.map(
  (half) => half + [...half].reverse().map((c) => (c === 'A' ? 'P' : c)).join(''),
);

/** DEAD FREQUENCY: an oscilloscope screen with an amber waveform that flatlines. Built deterministically. */
function oscilloscopeRows(): string[] {
  const grid: string[][] = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => '.'));
  for (let i = 0; i < 16; i += 1) {
    grid[0]![i] = 'P';
    grid[15]![i] = 'P';
    grid[i]![0] = 'P';
    grid[i]![15] = 'P';
  }
  for (let i = 2; i < 14; i += 2) {
    grid[8]![i] = 'G';
    grid[i]![8] = 'G';
  }
  let previous = 8;
  for (let x = 1; x <= 14; x += 1) {
    const amplitude = x <= 10 ? 5 : 0;
    const y = Math.round(8 - amplitude * Math.sin(((x - 1) / 9) * Math.PI * 2.5));
    const from = Math.min(previous, y);
    const to = Math.max(previous, y);
    for (let row = from; row <= to; row += 1) grid[row]![x] = 'A';
    previous = y;
  }
  return grid.map((row) => row.join(''));
}

const ROWS_BY_KIND: Readonly<Record<ArcadeKind, readonly string[]>> = {
  snake: SNAKE_ROWS,
  shadow: SHADOW_ROWS,
  dead: oscilloscopeRows(),
};

/** Horizontal runs of one colour per row keep the number of `<rect>` nodes small. */
export function emblemRects(kind: ArcadeKind): { x: number; y: number; width: number; fill: string }[] {
  const palette = EMBLEM_PALETTES[kind];
  const rects: { x: number; y: number; width: number; fill: string }[] = [];
  ROWS_BY_KIND[kind].forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const key = row[x]!;
      let end = x;
      while (end + 1 < row.length && row[end + 1] === key) end += 1;
      if (key !== '.') rects.push({ x, y, width: end - x + 1, fill: palette[key as keyof EmblemPalette] });
      x = end + 1;
    }
  });
  return rects;
}

/**
 * Fictional attract-mode scores. These are decorative arcade flavour, not player data: nothing here is read from
 * or written to saved state, and they never change.
 */
export const ATTRACT_SCORES: Readonly<Record<ArcadeKind, { name: string; score: number }>> = {
  snake: { name: 'MAYA', score: 9990 },
  shadow: { name: 'LEO', score: 7450 },
  dead: { name: 'SAM', score: 8200 },
};

/** Big pixel banner text for each cabinet. Not localized: these are the cabinet names on the marquee. */
export const ATTRACT_BANNERS: Readonly<Record<ArcadeKind, string>> = {
  snake: 'SNAKE.EXE',
  shadow: 'LAST EXIT',
  dead: 'DEAD FREQUENCY',
};

const SCENE_W = 160;
const SCENE_H = 90;

/** A grid of thin lines, as one SVG path string. */
function gridPath(step: number): string {
  const parts: string[] = [];
  for (let x = 0; x <= SCENE_W; x += step) parts.push(`M${x} 0V${SCENE_H}`);
  for (let y = 0; y <= SCENE_H; y += step) parts.push(`M0 ${y}H${SCENE_W}`);
  return parts.join('');
}

/** One full period (80 units) repeats seamlessly, so the scroll loop has no jump. */
function wavePath(): string {
  const points: string[] = [];
  for (let x = 0; x <= 240; x += 4) {
    const y = 45 - 24 * Math.sin((2 * Math.PI * x) / 80) - 8 * Math.sin((2 * Math.PI * x) / 40);
    points.push(`${points.length === 0 ? 'M' : 'L'}${x} ${y.toFixed(1)}`);
  }
  return points.join('');
}

/** Static y offsets (in px) of the snake body, a stepped wave. Animation adds extra stepped bobbing on top. */
const SNAKE_WAVE: readonly number[] = [0, 4, 4, 0, -4, -4, 0];

function SnakeScene(): ReactElement {
  return (
    <g>
      <path className="cm-grid" d={gridPath(8)} />
      <g className="cm-apple">
        <rect x={128} y={40} width={8} height={8} fill="#ff2a3c" />
        <rect x={130} y={42} width={2} height={2} fill="#ffd0d4" />
        <rect x={132} y={38} width={2} height={2} fill="#4cff7a" />
      </g>
      <g className="cm-snake">
        {SNAKE_WAVE.map((offset, i) => (
          <g key={i} className="cm-seg" style={{ ['--cm-seg-delay' as string]: `${-i * 0.15}s`, transform: `translateY(${offset}px)` }}>
            <rect x={56 - i * 8} y={40} width={8} height={8} fill={i === 0 ? '#d8ffd0' : '#4cff7a'} />
            <rect x={58 - i * 8} y={42} width={4} height={4} fill={i === 0 ? '#4cff7a' : '#1c6b34'} />
            {i === 0 && <rect x={61} y={41} width={2} height={2} fill="#041208" />}
          </g>
        ))}
      </g>
    </g>
  );
}

/** Colours of the two attract fighters: Julian's look and his corrupted reflection (from the game's palettes). */
export const ATTRACT_FIGHTER_LOOKS = {
  player: { hair: '#3a2418', skin: '#d9ab82', shirt: '#c9ccd2', pants: '#3a3f4a', eye: '#1d1a1f', guard: '#d8e4ff' },
  enemy: { hair: '#1a0509', skin: '#8c5a60', shirt: '#4a1a1f', pants: '#2a0c10', eye: '#ffb347', guard: '#ffb347' },
} as const;

/**
 * One simplified pixel fighter in local coordinates: feet at (0, 0), facing +x. The arm (`cm-arm`) extends for an
 * attack and the guard (`cm-guard`) appears for a block. Decorative only: no engine, no state, no result.
 */
function AttractFighter({ side }: { side: 'player' | 'enemy' }): ReactElement {
  const c = ATTRACT_FIGHTER_LOOKS[side];
  return (
    <>
      <rect x={-5} y={-14} width={4} height={14} fill={c.pants} />
      <rect x={1} y={-14} width={4} height={14} fill={c.pants} />
      <rect x={-5} y={-28} width={10} height={14} fill={c.shirt} />
      <rect className="cm-arm" x={4} y={-26} width={18} height={4} fill={c.shirt} />
      <rect x={-4} y={-36} width={8} height={8} fill={c.skin} />
      <rect x={-4} y={-37} width={8} height={3} fill={c.hair} />
      <rect x={2} y={-33} width={2} height={2} fill={c.eye} />
      <rect className="cm-guard" x={6} y={-32} width={3} height={18} fill={c.guard} />
    </>
  );
}

/** A small plus-shaped impact flash. */
function Spark({ n, x, y }: { n: 1 | 2 | 3; x: number; y: number }): ReactElement {
  return (
    <g className={`cm-spark cm-spark--${n}`}>
      <rect x={x - 1} y={y - 4} width={2} height={8} fill="#ffffff" />
      <rect x={x - 4} y={y - 1} width={8} height={2} fill="#ffb347" />
    </g>
  );
}

/**
 * LAST EXIT / UNKNOWN OPPONENT attract demo: Julian and his reflection trade blows on a CRT floor. The loop shows
 * an approach, an attack that the reflection blocks, a counterattack that Julian blocks, and Julian's counter hit.
 * The reduced pose (no animation) is the first clash: Julian's strike against the reflection's guard.
 */
function ShadowScene(): ReactElement {
  return (
    <g>
      <path className="cm-grid" d={gridPath(16)} />
      <rect className="cm-floor" x={0} y={74} width={SCENE_W} height={2} />
      <g className="cm-fighter cm-fighter--player">
        <g transform="translate(62 74)">
          <AttractFighter side="player" />
        </g>
      </g>
      <g className="cm-fighter cm-fighter--enemy">
        <g transform="translate(102 74) scale(-1 1)">
          <AttractFighter side="enemy" />
        </g>
      </g>
      <Spark n={1} x={90} y={50} />
      <Spark n={2} x={70} y={50} />
      <Spark n={3} x={93} y={46} />
    </g>
  );
}

function DeadScene(): ReactElement {
  const d = wavePath();
  return (
    <g>
      <path className="cm-grid" d={gridPath(16)} />
      <line className="cm-axis" x1={0} y1={45} x2={SCENE_W} y2={45} />
      <g className="cm-amp">
        <g className="cm-scroll">
          <path className="cm-wave-glow" d={d} />
          <path className="cm-wave" d={d} />
        </g>
      </g>
      {/* V3 gameplay: the circular tuning knob. The ring is fixed; the pointer turns slowly when animated. */}
      <g className="cm-knob" transform="translate(132 62)">
        <circle className="cm-knob-ring" r={13} />
        <g className="cm-knob-turn">
          <circle className="cm-knob-cap" r={9} />
          <line className="cm-knob-pointer" x1={0} y1={-2} x2={0} y2={-8} />
        </g>
      </g>
    </g>
  );
}

/**
 * Live attract-mode preview for one cabinet, drawn as inline SVG and animated only with CSS (transform and opacity
 * keyframes). When `animated` is false every element still renders, in a fixed readable pose with no animation.
 */
export function AttractPreview({ kind, animated, hiScoreLabel }: { kind: ArcadeKind; animated: boolean; hiScoreLabel: string }): ReactElement {
  const entry = ATTRACT_SCORES[kind];
  return (
    <div className={`cabinet-menu__preview cabinet-menu__preview--${kind}${animated ? ' cabinet-menu__preview--animated' : ''}`} data-attract={kind}>
      <svg className="cabinet-menu__scene" viewBox={`0 0 ${SCENE_W} ${SCENE_H}`} shapeRendering={kind === 'dead' ? 'geometricPrecision' : 'crispEdges'} aria-hidden="true" focusable="false">
        <rect width={SCENE_W} height={SCENE_H} fill="#000000" opacity={0.55} />
        {kind === 'snake' ? <SnakeScene /> : kind === 'shadow' ? <ShadowScene /> : <DeadScene />}
      </svg>
      <div className="cabinet-menu__banner-row">
        <CabinetEmblem kind={kind} />
        <p className="cabinet-menu__banner" aria-hidden="true">{ATTRACT_BANNERS[kind]}</p>
      </div>
      <p className="cabinet-menu__hiscore">{`${hiScoreLabel}: ${entry.name} ${entry.score}`}</p>
    </div>
  );
}

export function CabinetEmblem({ kind }: { kind: ArcadeKind }): ReactElement {
  return (
    <svg className={`cabinet-menu__emblem cabinet-menu__emblem--${kind}`} viewBox="0 0 16 16" width="96" height="96" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      {emblemRects(kind).map((rect) => (
        <rect key={`${rect.x}-${rect.y}`} x={rect.x} y={rect.y} width={rect.width} height={1} fill={rect.fill} />
      ))}
    </svg>
  );
}
