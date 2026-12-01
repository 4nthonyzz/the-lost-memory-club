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

/** LAST EXIT: a labyrinth around a lit doorway with a shadow figure in it. */
const SHADOW_ROWS: readonly string[] = [
  'PPPPPPPPPPPPPPPP',
  'P..............P',
  'P.PPPPPPPPPPPP.P',
  'P.P..AAAAAA..P.P',
  'P.P..AAAAAA..P.P',
  'P.P..AADDAA..P.P',
  'P.P..AADDAA..P.P',
  'P.P..ADDDDA..P.P',
  'P.P..DDDDDD..P.P',
  'P.P..ADDDDA..P.P',
  'P.P..AADDAA..P.P',
  'P.P..AADDAA..P.P',
  'P.P..AD..DA..P.P',
  'P.P..AD..DA..P.P',
  'P.PPPPPPPPPPPP.P',
  'PPPPPPPPPPPPPPPP',
];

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

/** Point on a circle around (80, 45). Angle 0 is straight up and grows clockwise. */
function polar(radius: number, degrees: number): { x: number; y: number } {
  const rad = (degrees * Math.PI) / 180;
  return { x: 80 + radius * Math.sin(rad), y: 45 - radius * Math.cos(rad) };
}

function arcPath(radius: number, from: number, to: number): string {
  const a = polar(radius, from);
  const b = polar(radius, to);
  const large = to - from > 180 ? 1 : 0;
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)}A${radius} ${radius} 0 ${large} 1 ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

function spokePath(from: number, to: number, degrees: number): string {
  const a = polar(from, degrees);
  const b = polar(to, degrees);
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

/** Labyrinth walls: three broken rings joined by spokes, leaving a winding route to the centre. */
const MAZE_PATH = [
  arcPath(40, 0, 150),
  arcPath(40, 185, 335),
  arcPath(28, 20, 200),
  arcPath(28, 235, 350),
  arcPath(16, 70, 250),
  arcPath(16, 285, 355),
  spokePath(28, 40, 100),
  spokePath(16, 28, 215),
  spokePath(28, 40, 270),
].join('');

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

function ShadowScene(): ReactElement {
  const wedgeEnd = polar(40, -40);
  return (
    <g>
      <circle className="cm-ring" cx={80} cy={45} r={43} />
      <path className="cm-grid" d={`M80 0V${SCENE_H}M0 45H${SCENE_W}`} />
      <path className="cm-maze" d={MAZE_PATH} />
      <rect x={77} y={42} width={6} height={6} fill="#ffb347" />
      <g className="cm-sweep">
        <path className="cm-wedge" d={`M80 45L80 5A40 40 0 0 0 ${wedgeEnd.x.toFixed(1)} ${wedgeEnd.y.toFixed(1)}Z`} />
        <line className="cm-sweep-line" x1={80} y1={45} x2={80} y2={5} />
      </g>
      <g className="cm-blip">
        <circle cx={polar(22, 300).x} cy={polar(22, 300).y} r={3} />
        <circle className="cm-blip-halo" cx={polar(22, 300).x} cy={polar(22, 300).y} r={6} />
      </g>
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
      <svg className="cabinet-menu__scene" viewBox={`0 0 ${SCENE_W} ${SCENE_H}`} shapeRendering={kind === 'snake' ? 'crispEdges' : 'geometricPrecision'} aria-hidden="true" focusable="false">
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
