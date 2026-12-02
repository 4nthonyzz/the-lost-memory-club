/**
 * UNKNOWN OPPONENT procedural photograph (Batch 08-B, task 4.30). PROVISIONAL, development placeholder.
 *
 * Pure module: no DOM, React, storage, randomness source other than a seeded local generator, no assets.
 * `photographPixels` builds an original pixel-art composition on a 96x64 grid: four invented friends
 * (Leo, Maya, Sam, Julian) in front of a Midnight Rentals shelf wall, a "1998" date stamp, warm faded
 * tones and a vignette. No real person is depicted. `drawPhotograph` paints it with `fillRect` only.
 * Presentation only: nothing here reads or changes engine state, and it grants no unlock.
 */

export const PHOTO_GRID_WIDTH = 96;
export const PHOTO_GRID_HEIGHT = 64;
export const DEFAULT_PHOTO_SEED = 1998;

export type PhotoTag =
  | 'wall'
  | 'floor'
  | 'sign'
  | 'shelf'
  | 'grain'
  | 'leo'
  | 'maya'
  | 'sam'
  | 'julian'
  | 'stamp'
  | 'vignette';

export const PHOTO_FIGURE_TAGS = ['leo', 'maya', 'sam', 'julian'] as const;

/** One filled rectangle in grid units. `alpha` (default 1) is multiplied with the draw alpha. */
export interface PhotoRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly color: string;
  readonly tag: PhotoTag;
  readonly alpha?: number;
}

/** The subset of CanvasRenderingContext2D used by `drawPhotograph`. */
export interface PhotoContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  fillRect(x: number, y: number, w: number, h: number): void;
}

function hexToRgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function rgbToHex(r: number, g: number, b: number): string {
  const part = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

const SEPIA = '#b89a6a';

/** Mixes a color toward the faded sepia tone. `amount` is 0..1. */
function fade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const [sr, sg, sb] = hexToRgb(SEPIA);
  return rgbToHex(r + (sr - r) * amount, g + (sg - g) * amount, b + (sb - b) * amount);
}

/** Small deterministic generator (mulberry32). */
function makeRng(seed: number): () => number {
  let s = (Number.isFinite(seed) ? Math.trunc(seed) : DEFAULT_PHOTO_SEED) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface FigureLook {
  readonly tag: (typeof PHOTO_FIGURE_TAGS)[number];
  readonly cx: number;
  /** Height of the figure in grid cells (feet are on the floor line). */
  readonly height: number;
  readonly skin: string;
  readonly hair: string;
  readonly top: string;
  readonly legs: string;
  readonly hairStyle: 'short' | 'long' | 'cap' | 'tall';
}

const FLOOR_Y = 54;

const FIGURES: readonly FigureLook[] = [
  { tag: 'leo', cx: 24, height: 30, skin: '#e0b48c', hair: '#2b1b12', top: '#2f8f8a', legs: '#3a4256', hairStyle: 'short' },
  { tag: 'maya', cx: 40, height: 29, skin: '#a8714a', hair: '#1c1412', top: '#c0504d', legs: '#5a3d6b', hairStyle: 'long' },
  { tag: 'sam', cx: 56, height: 28, skin: '#f0c9a4', hair: '#d4a24a', top: '#e0b83c', legs: '#2e5a8a', hairStyle: 'cap' },
  { tag: 'julian', cx: 72, height: 32, skin: '#8a5a3c', hair: '#4a2a1a', top: '#6a8a4a', legs: '#4a4038', hairStyle: 'tall' },
];

function figureRects(f: FigureLook): PhotoRect[] {
  const out: PhotoRect[] = [];
  const add = (x: number, y: number, w: number, h: number, color: string): void => {
    out.push({ x, y, w, h, color: fade(color, 0.22), tag: f.tag });
  };
  const top = FLOOR_Y - f.height;
  const headH = 7;
  const legH = 11;
  const torsoTop = top + headH;
  const torsoH = f.height - headH - legH;
  const left = f.cx - 4;
  // Legs (two), torso with arms, head, face, hair.
  add(left, FLOOR_Y - legH, 3, legH, f.legs);
  add(left + 5, FLOOR_Y - legH, 3, legH, f.legs);
  add(left - 1, torsoTop, 10, torsoH, f.top);
  add(left - 2, torsoTop + 1, 1, torsoH - 2, f.top);
  add(left + 9, torsoTop + 1, 1, torsoH - 2, f.top);
  add(left + 1, top + 1, 6, headH - 1, f.skin);
  add(left + 2, top + 3, 1, 1, '#2a1c14');
  add(left + 5, top + 3, 1, 1, '#2a1c14');
  switch (f.hairStyle) {
    case 'short':
      add(left + 1, top, 6, 2, f.hair);
      break;
    case 'long':
      add(left + 1, top, 6, 2, f.hair);
      add(left, top + 1, 1, 6, f.hair);
      add(left + 7, top + 1, 1, 6, f.hair);
      break;
    case 'cap':
      add(left + 1, top, 6, 2, f.hair);
      add(left + 1, top + 1, 8, 1, f.top);
      break;
    case 'tall':
      add(left + 1, top - 2, 6, 4, f.hair);
      break;
  }
  return out;
}

// 3x5 pixel glyphs for the date stamp digits.
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  '1': ['010', '110', '010', '010', '111'],
  '9': ['111', '101', '111', '001', '111'],
  '8': ['111', '101', '111', '101', '111'],
};

function stampRects(text: string, x: number, y: number): PhotoRect[] {
  const out: PhotoRect[] = [];
  let cursor = x;
  for (const ch of text) {
    const glyph = GLYPHS[ch];
    if (glyph === undefined) continue;
    glyph.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx++) {
        if (row[rx] === '1') out.push({ x: cursor + rx, y: y + ry, w: 1, h: 1, color: '#ff9a3c', tag: 'stamp' });
      }
    });
    cursor += 4;
  }
  return out;
}

/**
 * Deterministic composition for a seed (default 1998). Draw order is array order: backdrop, shelves,
 * figures, grain, stamp, vignette. The seed only changes shelf tape colors and film grain.
 */
export function photographPixels(seed: number = DEFAULT_PHOTO_SEED): readonly PhotoRect[] {
  const rng = makeRng(seed);
  const rects: PhotoRect[] = [];

  rects.push({ x: 0, y: 0, w: PHOTO_GRID_WIDTH, h: FLOOR_Y, color: fade('#5a4636', 0.3), tag: 'wall' });
  rects.push({ x: 0, y: FLOOR_Y, w: PHOTO_GRID_WIDTH, h: PHOTO_GRID_HEIGHT - FLOOR_Y, color: fade('#3a2c22', 0.3), tag: 'floor' });
  // Storefront sign bar with lit blocks (no lettering).
  rects.push({ x: 8, y: 3, w: 80, h: 7, color: fade('#1c2a3a', 0.3), tag: 'sign' });
  for (let i = 0; i < 16; i++) {
    rects.push({ x: 11 + i * 5, y: 5, w: 3, h: 3, color: fade('#ffd36a', 0.35), tag: 'sign' });
  }
  // Two rows of tape spines on shelves.
  const spinePalette = ['#a33a3a', '#3a6aa3', '#3aa36a', '#a38a3a', '#7a3aa3', '#3a3a3a'];
  for (const rowY of [14, 28]) {
    rects.push({ x: 4, y: rowY + 9, w: 88, h: 1, color: fade('#2a1e16', 0.3), tag: 'shelf' });
    for (let x = 4; x < 92; x += 2) {
      const color = spinePalette[Math.floor(rng() * spinePalette.length)] ?? '#3a3a3a';
      rects.push({ x, y: rowY + 1 + Math.floor(rng() * 2), w: 2, h: 8, color: fade(color, 0.45), tag: 'shelf' });
    }
  }

  for (const f of FIGURES) rects.push(...figureRects(f));

  // Film grain.
  for (let i = 0; i < 90; i++) {
    const light = rng() < 0.5;
    rects.push({
      x: Math.floor(rng() * PHOTO_GRID_WIDTH),
      y: Math.floor(rng() * PHOTO_GRID_HEIGHT),
      w: 1,
      h: 1,
      color: light ? '#e8d4a8' : '#2a1e16',
      tag: 'grain',
      alpha: 0.18,
    });
  }

  rects.push(...stampRects('1998', 78, 58));

  // Vignette: dark frames with growing opacity toward the edge.
  const rings: ReadonlyArray<readonly [number, number]> = [
    [0, 0.5],
    [2, 0.3],
    [4, 0.15],
  ];
  for (const [inset, alpha] of rings) {
    const w = PHOTO_GRID_WIDTH - inset * 2;
    const h = PHOTO_GRID_HEIGHT - inset * 2;
    const band = 2;
    rects.push({ x: inset, y: inset, w, h: band, color: '#1a1008', tag: 'vignette', alpha });
    rects.push({ x: inset, y: inset + h - band, w, h: band, color: '#1a1008', tag: 'vignette', alpha });
    rects.push({ x: inset, y: inset + band, w: band, h: h - band * 2, color: '#1a1008', tag: 'vignette', alpha });
    rects.push({ x: inset + w - band, y: inset + band, w: band, h: h - band * 2, color: '#1a1008', tag: 'vignette', alpha });
  }

  return rects;
}

/**
 * Paints `pixels` into `rect` (canvas units) with `fillRect` only. `alpha` is clamped to 0..1; at 0
 * nothing is drawn. The previous `globalAlpha` is restored.
 */
export function drawPhotograph(
  ctx: PhotoContext,
  rect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  pixels: readonly PhotoRect[],
  alpha: number,
): void {
  const a = Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 0;
  if (a <= 0) return;
  const sx = rect.w / PHOTO_GRID_WIDTH;
  const sy = rect.h / PHOTO_GRID_HEIGHT;
  const previous = ctx.globalAlpha;
  for (const p of pixels) {
    ctx.globalAlpha = a * (p.alpha ?? 1);
    ctx.fillStyle = p.color;
    ctx.fillRect(rect.x + p.x * sx, rect.y + p.y * sy, p.w * sx, p.h * sy);
  }
  ctx.globalAlpha = previous;
}
