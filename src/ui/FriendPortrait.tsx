import type { PolaroidFriendId } from './polaroidSlots';

/**
 * Original 16x16 pixel-art portraits drawn as inline SVG `<rect>` runs (no images). Each character is a palette key:
 * H hair, P headband, B beanie, C beanie cuff, S skin, E eye, M mouth, G glasses frame, A shirt. "." is transparent.
 * Signature accents: Maya #ff6b9d, Leo #ffb347, Sam #38e8ff.
 */
const GRID = 16;

const SKIN = '#f2c29b';
const EYE = '#1a1020';
const MOUTH = '#b4505a';

interface PortraitArt {
  rows: readonly string[];
  palette: Readonly<Record<string, string>>;
}

const ART: Readonly<Record<PolaroidFriendId, PortraitArt>> = {
  maya: {
    // Shoulder-length dark hair, pink headband.
    rows: [
      '................',
      '....HHHHHHHH....',
      '...HHHHHHHHHH...',
      '..HHHHHHHHHHHH..',
      '..HHPPPPPPPPHH..',
      '..HHSSSSSSSSHH..',
      '..HHSSSSSSSSHH..',
      '..HHSEESSEESHH..',
      '..HHSSSSSSSSHH..',
      '..HHSSSMMSSSHH..',
      '..HH.SSSSSS.HH..',
      '..HH..SSSS..HH..',
      '...HAAAAAAAAH...',
      '..AAAAAAAAAAAA..',
      '..AAAAAAAAAAAA..',
      '..AAAAAAAAAAAA..',
    ],
    palette: { H: '#2a1a2e', P: '#ff6b9d', S: SKIN, E: EYE, M: MOUTH, A: '#c2456f' },
  },
  leo: {
    // Tousled, uneven spiky hair.
    rows: [
      '...H..HH..H.....',
      '..HHHHHHHHHHH...',
      '.HHHHHHHHHHHHH..',
      '..HHHHHHHHHHHH..',
      '..HHSSSSSSSSHH..',
      '..HSSSSSSSSSSH..',
      '..HSSEESSEESSH..',
      '..SSSSSSSSSSSS..',
      '..SSSSSMMSSSSS..',
      '...SSSSSSSSSS...',
      '....SSSSSSSS....',
      '.....SSSSSS.....',
      '...AAAAAAAAAA...',
      '..AAAAAAAAAAAA..',
      '..AAAAAAAAAAAA..',
      '..AAAAAAAAAAAA..',
    ],
    palette: { H: '#7a4a22', S: SKIN, E: EYE, M: MOUTH, A: '#ffb347' },
  },
  sam: {
    // Cyan beanie with a darker cuff, round glasses.
    rows: [
      '................',
      '.....BBBBBB.....',
      '...BBBBBBBBBB...',
      '..BBBBBBBBBBBB..',
      '..CCCCCCCCCCCC..',
      '..SSSSSSSSSSSS..',
      '..SSSSSSSSSSSS..',
      '..SGGGSSSSGGGS..',
      '..SGEGSSSSGEGS..',
      '..SGGGSSSSGGGS..',
      '..SSSSSSSSSSSS..',
      '...SSSSMMSSSS...',
      '....SSSSSSSS....',
      '...AAAAAAAAAA...',
      '..AAAAAAAAAAAA..',
      '..AAAAAAAAAAAA..',
    ],
    palette: { B: '#38e8ff', C: '#1b8fa3', S: SKIN, G: '#243044', E: EYE, M: MOUTH, A: '#2a5f78' },
  },
};

interface PixelRun {
  x: number;
  y: number;
  width: number;
  key: string;
}

/** Merges horizontal runs of the same palette key so the SVG stays small. Pure and exported for tests. */
export function portraitRuns(friend: PolaroidFriendId): PixelRun[] {
  const art = ART[friend];
  const runs: PixelRun[] = [];
  art.rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const key = row[x]!;
      let end = x + 1;
      while (end < row.length && row[end] === key) end += 1;
      if (key !== '.' && art.palette[key]) runs.push({ x, y, width: end - x, key });
      x = end;
    }
  });
  return runs;
}

export interface FriendPortraitProps {
  friend: PolaroidFriendId;
  /** Draws every pixel in one faded colour: the developed-but-not-rescued look. */
  silhouette?: boolean;
}

export const SILHOUETTE_COLOR = '#6b5430';

/** Decorative pixel portrait. The caption next to it carries the name, so the SVG is hidden from assistive tech. */
export function FriendPortrait({ friend, silhouette = false }: FriendPortraitProps) {
  const art = ART[friend];
  if (!art) return null;
  return (
    <svg
      className={`friend-portrait friend-portrait--${friend}${silhouette ? ' friend-portrait--silhouette' : ''}`}
      viewBox={`0 0 ${GRID} ${GRID}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {portraitRuns(friend).map((run) => (
        <rect key={`${run.x}-${run.y}`} x={run.x} y={run.y} width={run.width} height={1} fill={silhouette ? SILHOUETTE_COLOR : art.palette[run.key]} />
      ))}
    </svg>
  );
}
