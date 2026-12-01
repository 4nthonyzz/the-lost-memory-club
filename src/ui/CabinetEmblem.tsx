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

export function CabinetEmblem({ kind }: { kind: ArcadeKind }): ReactElement {
  return (
    <svg className={`cabinet-menu__emblem cabinet-menu__emblem--${kind}`} viewBox="0 0 16 16" width="96" height="96" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      {emblemRects(kind).map((rect) => (
        <rect key={`${rect.x}-${rect.y}`} x={rect.x} y={rect.y} width={rect.width} height={1} fill={rect.fill} />
      ))}
    </svg>
  );
}
