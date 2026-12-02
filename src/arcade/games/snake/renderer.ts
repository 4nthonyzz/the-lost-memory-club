/**
 * SNAKE.EXE canvas renderer (baseline).
 *
 * A drawing module with no React, no DOM globals, no randomness, no clock and no state.
 * Every frame is a pure function of (state, view). The renderer holds NO game rules: it never
 * calls the engine, `evaluateGhostThreat`, or any collision helper. It reads only the fields
 * of `SnakeState` it needs to draw (`ghostStatus`, `ghostCells`, `frozenGhostCells`, `body`,
 * `dir`, `fragment`, `fragments`, `score`, `phase`, `session`, `lossReason`).
 *
 * Layout (top to bottom): a HUD band, then the square grid. The HUD band is its own region and
 * is never touched by the grid, the ghost layer, the scanlines or the screen overlays.
 *
 * Draw order inside the grid: background, grid lines, corruption effects (`drawCorruption`,
 * grid area only), ghost cells, snake body, memory fragment, snake head (head and fragment
 * always above the ghost and above every corruption effect), then the optional
 * ready / paused / won / lost overlay, then the HUD band.
 *
 * Horror visuals (task 2.13), all presentation only and never feeding back into the engine:
 *   - From Phase 2 the fragment is drawn as an eye whose detail grows with the fragment count
 *     (`eyeDetail`); Phase 1 keeps the VHS-tape glyph.
 *   - The snake body mutates as a pure function of the fragment count and the segment index
 *     (`segmentLook`): darker irregular segments from 3, gaps and teeth from 5, a rust tint on
 *     tail segments from 7. The head is drawn last and stays the brightest cell.
 *   - Milestone system messages arrive as `view.systemMessage` and use the HUD status line, below
 *     the ghost warning priority.
 *   - Corruption effects come from `effectParameters`. Reduced distortion zeroes bands,
 *     displacement and flashes, and also freezes the scanline drift. The eye and mutation colors
 *     are static, not distortion, so they stay on in reduced modes.
 *
 * Ghost dematerialization (Req 18.26 to 18.28): a distorted translucent silhouette at the same
 * cells, with slow horizontal slice offsets (period >= 2 s, <= maxDisplacementPx) and constant
 * alpha, so nothing pulses. With reduced motion or reduced distortion a static dashed outline
 * is used with no offsets and no time dependence.
 */

import { effectParameters } from '../../shared/corruption/corruption';
import { drawCorruption } from '../../shared/corruption/corruptionDraw';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { DEFAULT_SNAKE_CONFIG } from './config';
import { finaleTextFor, type SnakeFinaleView } from './finale';
import { SNAKE_TEXT, snakeTextFor, type SnakeLanguage } from './snakeText';
import type { Cell, Dir, GhostStatus, SnakeConfig, SnakeState } from './config';

// ---------------------------------------------------------------------------
// Drawing surface (only the members used here; CanvasRenderingContext2D satisfies it)
// ---------------------------------------------------------------------------

/** Any fill or stroke style. `string | object` also admits CanvasGradient and CanvasPattern. */
export type PaintStyle = string | object;

export interface Canvas2DLike {
  fillStyle: PaintStyle;
  strokeStyle: PaintStyle;
  globalAlpha: number;
  lineWidth: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  setLineDash(segments: number[]): void;
  save(): void;
  restore(): void;
  beginPath(): void;
  rect(x: number, y: number, w: number, h: number): void;
  stroke(): void;
  fill(): void;
}

export interface SnakeRenderSettings {
  reducedMotion: boolean;
  reducedDistortion: boolean;
}

export interface SnakeRenderView {
  /** Size of one grid cell in canvas pixels. */
  cellPx: number;
  /** Presentation clock in ms. Used only for slow animation; never for rules. */
  timeMs: number;
  settings: SnakeRenderSettings;
  /** Corruption level 0..100 (HUD text and baseline scanlines). */
  corruptionLevel: number;
  /** Optional system message shown on the status line. */
  statusMessage?: string;
  /**
   * Milestone system message (fragments 3, 5, 7, 9, 10) while it is inside its presentation time.
   * Drawn on the HUD status line; the ghost warning and danger text take priority over it.
   */
  systemMessage?: string;
  /** Run seed for the corruption effects. Defaults to 0. Presentation only. */
  seed?: number;
  /** True while the view is paused (draws the "Paused" overlay). */
  paused?: boolean;
  /**
   * Finale view (task 2.12). Honoured only when the state is 'won'. It is drawn over the grid
   * area only; the HUD band is never covered.
   */
  finale?: SnakeFinaleView;
  /**
   * Pixel-board mode (task 2.18). The canvas holds ONLY the square grid (no HUD band), at a low
   * internal resolution with an integer number of art pixels per cell (`cellPx`). Strokes and the
   * tape glyph are snapped to whole pixels, and the glitch and dematerialization offsets are
   * limited to one art pixel (so they stay within the shared displacement limit once the canvas
   * is scaled up). Overlay screens draw only their dark panels and cracks here; their text is
   * drawn by `renderSnakeOverlayText` on a separate high resolution canvas. The HUD is drawn by
   * `renderSnakeHud` on its own canvas. Cell positions are `x * cellPx`, `y * cellPx`, exactly as in the default mode.
   * Default (undefined or false): the original layout with the HUD band on top.
   */
  boardOnly?: boolean;
  /**
   * Language of every text the renderer draws (overlays, HUD labels, finale). Default English.
   * Presentation only: it never changes a rule, a collision or a score.
   */
  language?: SnakeLanguage;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Height of the HUD band above the grid, in canvas pixels. */
export const HUD_BAND_PX = 48;

/**
 * Design height of the separate HUD canvas used with the pixel board (`renderSnakeHud`), at the
 * design width `HUD_CANVAS_WIDTH_PX`. Three text rows: score and fragments, phase and corruption,
 * then the status line. The real canvas is larger (see `renderSnakeHud`), with the same ratio.
 */
export const HUD_COMPACT_BAND_PX = 56;
/**
 * Design width of the HUD canvas and of the overlay text canvas. Both are drawn at the displayed
 * size in device pixels: every size is multiplied by `width / HUD_CANVAS_WIDTH_PX`.
 */
export const HUD_CANVAS_WIDTH_PX = 400;
/** Overlay text on the pixel board is drawn this much larger than the design fonts. */
const OVERLAY_TEXT_BOOST = 1.1;
/** Opacity of the dark plate behind the overlay text. */
const OVERLAY_PLATE_ALPHA = 0.78;
/** Cell size the overlay text and spacing were designed for. Pixel-board text scales from it. */
const DESIGN_CELL_PX = 20;
/** Smallest overlay font (px) in the pixel board, so text never turns to mush. */
const FONT_MIN_PX = 8;
/** Largest horizontal glitch or dematerialization offset (art px) in the pixel board. */
const BOARD_ONLY_MAX_SHIFT_PX = 1;

const PALETTE = Object.freeze({
  background: '#000000',
  gridLine: '#0b3a1a',
  text: '#33ff66',
  textBright: '#a8ffbf',
  warningText: '#ffd75e',
  dangerText: '#ff6b81',
  hudDivider: '#0f3d20',
  snakeBody: '#1fbf4a',
  snakeHead: '#b6ffc8',
  snakeEye: '#031208',
  fragment: '#ffd75e',
  fragmentReel: '#2b1d00',
  overlay: '#000000',
  scanline: '#000000',
});

/** Colors per ghost status. Exported so tests and docs can reference them. */
export const GHOST_COLORS = Object.freeze({
  harmless: '#6fae7f',
  warning: '#ffb000',
  armPending: '#ffb000',
  lethalFill: '#dc143c',
  lethalStroke: '#ff5070',
  dematerialized: '#b48cff',
  fallback: '#8a8a8a',
  frozenFill: '#bfefff',
  frozenStroke: '#ffffff',
});

const GRID_LINE_ALPHA = 0.9;
const GRID_LINE_PX = 1;

const CELL_INSET_PX = 1;
const OUTLINE_MIN_INSET_PX = 1;

// Head eyes: fractions of the cell. "Front" is toward the travel direction.
const EYE_SIZE_DIVISOR = 6;
const EYE_MIN_PX = 2;
const EYE_FRONT_FRACTION = 0.62;
const EYE_BACK_FRACTION = 0.38;
const EYE_SIDE_NEAR_FRACTION = 0.22;
const EYE_SIDE_FAR_FRACTION = 0.62;

// Fragment glyph (VHS tape): fractions of the cell.
const TAPE_X_FRACTION = 0.08;
const TAPE_Y_FRACTION = 0.24;
const TAPE_W_FRACTION = 0.84;
const TAPE_H_FRACTION = 0.52;
const REEL_LEFT_FRACTION = 0.3;
const REEL_RIGHT_FRACTION = 0.7;
const REEL_Y_FRACTION = 0.5;
const REEL_SIZE_DIVISOR = 5;
const REEL_MIN_PX = 2;

// Ghost presentation.
const GHOST_HARMLESS_ALPHA = 0.35;
const GHOST_FALLBACK_ALPHA = 0.7;
const GHOST_LETHAL_ALPHA = 0.9;
const GHOST_FROZEN_FILL_ALPHA = 0.55;
const GHOST_FROZEN_STROKE_ALPHA = 0.9;
const GHOST_DEMAT_FILL_ALPHA = 0.28;
const GHOST_DEMAT_STATIC_FILL_ALPHA = 0.14;
const GHOST_DEMAT_STATIC_STROKE_ALPHA = 0.7;
const GHOST_DEMAT_SLICES = 3;
/** Slice offsets repeat every 3 s (>= 2 s requirement). Frequency 0.33 Hz, far below the flash cap. */
export const DEMAT_PERIOD_MS = 3000;
/** Per-cell phase hash multipliers (arbitrary small primes). */
const DEMAT_HASH_X = 73;
const DEMAT_HASH_Y = 151;
const DEMAT_HASH_SLICE = 37;
const DEMAT_HASH_MOD = 360;

const CORRUPTION_MAX = 100;

// Eye fragment (Phase 2 and up): fractions of the cell.
const EYE_PLATE = '#ffd75e';
const EYE_SCLERA = '#fff3d0';
const EYE_IRIS = '#ff8c1a';
const EYE_PUPIL = '#000000';
const EYE_VEIN = '#b3122e';
const EYE_SCLERA_X = 0.12;
const EYE_SCLERA_Y = 0.27;
const EYE_SCLERA_W = 0.76;
const EYE_SCLERA_H = 0.46;
const EYE_IRIS_FRACTION = 0.34;
const EYE_PUPIL_FRACTION = 0.16;
/** Fragment counts at which the eye gains a pupil and veins. */
const EYE_PUPIL_FROM = 5;
const EYE_VEINS_FROM = 7;
const EYE_IRIS_FROM = 3;

// Snake mutation thresholds (fragment counts) and colors.
const MUTATION_IRREGULAR_FROM = 3;
const MUTATION_GAPS_FROM = 5;
const MUTATION_TAIL_TINT_FROM = 7;
/** Segment indexes (0 is the head) from this one on count as the tail. */
const MUTATION_TAIL_FROM_INDEX = 4;
const SEGMENT_DARK = '#14803a';
const SEGMENT_TAIL = '#9c4a2a';
const SEGMENT_TAIL_DARK = '#6e3420';
const SEGMENT_TOOTH = '#d8ffe0';
const GAP_MIN_PX = 2;
const GAP_DIVISOR = 6;
const TOOTH_PX = 2;

// Text layout.
const HUD_PAD_PX = 8;
// The existing system monospace stack of the arcade shell (no external fonts).
const HUD_FONT_STACK = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const HUD_FONT = `bold 14px ${HUD_FONT_STACK}`;
const HUD_STATUS_FONT = `13px ${HUD_FONT_STACK}`;
const HUD_LINE1_Y = 6;
const HUD_LINE2_Y = 26;
const HUD_DIVIDER_PX = 1;
const OVERLAY_ALPHA = 0.82;
const READY_OVERLAY_ALPHA = 0.9;
const PAUSE_OVERLAY_ALPHA = 0.7;
const TITLE_FONT = 'bold 22px monospace';
const BODY_FONT = '16px monospace';
const TITLE_LINE_GAP_PX = 34;
const BODY_LINE_GAP_PX = 26;
const SCORE_PAD_DIGITS = 3;

// English text, derived from the bilingual table in snakeText.ts (other languages: `snakeTextFor`).
export const TEXT = Object.freeze({ ...SNAKE_TEXT.en.overlay });

export const LOSS_REASON_TEXT: Readonly<Record<NonNullable<SnakeState['lossReason']>, string>> =
  Object.freeze({ ...SNAKE_TEXT.en.lossReason });

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

export interface GhostStyle {
  /** Fill color, or null for outline only. */
  fill: string | null;
  fillAlpha: number;
  /** Stroke color, or null for no outline. */
  stroke: string | null;
  strokeAlpha: number;
  lineWidth: number;
  /** Line dash pattern; empty means solid. */
  dash: readonly number[];
  /** True when the style is drawn as horizontally offset slices that depend on time. */
  animated: boolean;
}

const NO_DASH: readonly number[] = Object.freeze([]);

/**
 * Look for each ghost status. `reduced` is true when reduced motion OR reduced distortion is on.
 * Only `dematerialized` changes with `reduced`: the reduced variant is static (dashed outline,
 * no offsets, `animated: false`). Returns null for `hidden` (nothing is drawn).
 */
export function ghostStyleFor(status: GhostStatus, reduced: boolean): GhostStyle | null {
  switch (status) {
    case 'hidden':
      return null;
    case 'harmless':
      return {
        fill: null,
        fillAlpha: 0,
        stroke: GHOST_COLORS.harmless,
        strokeAlpha: GHOST_HARMLESS_ALPHA,
        lineWidth: 1,
        dash: NO_DASH,
        animated: false,
      };
    case 'warning':
      return {
        fill: null,
        fillAlpha: 0,
        stroke: GHOST_COLORS.warning,
        strokeAlpha: 1,
        lineWidth: 2,
        dash: NO_DASH,
        animated: false,
      };
    case 'armPending':
      return {
        fill: null,
        fillAlpha: 0,
        stroke: GHOST_COLORS.armPending,
        strokeAlpha: 1,
        lineWidth: 4,
        dash: NO_DASH,
        animated: false,
      };
    case 'lethal':
      return {
        fill: GHOST_COLORS.lethalFill,
        fillAlpha: GHOST_LETHAL_ALPHA,
        stroke: GHOST_COLORS.lethalStroke,
        strokeAlpha: 1,
        lineWidth: 1,
        dash: NO_DASH,
        animated: false,
      };
    case 'dematerialized':
      return reduced
        ? {
            fill: GHOST_COLORS.dematerialized,
            fillAlpha: GHOST_DEMAT_STATIC_FILL_ALPHA,
            stroke: GHOST_COLORS.dematerialized,
            strokeAlpha: GHOST_DEMAT_STATIC_STROKE_ALPHA,
            lineWidth: 2,
            dash: Object.freeze([5, 3]),
            animated: false,
          }
        : {
            fill: GHOST_COLORS.dematerialized,
            fillAlpha: GHOST_DEMAT_FILL_ALPHA,
            stroke: null,
            strokeAlpha: 0,
            lineWidth: 0,
            dash: NO_DASH,
            animated: true,
          };
    case 'fallback':
      return {
        fill: null,
        fillAlpha: 0,
        stroke: GHOST_COLORS.fallback,
        strokeAlpha: GHOST_FALLBACK_ALPHA,
        lineWidth: 2,
        dash: Object.freeze([1, 3]),
        animated: false,
      };
    case 'frozen':
      return {
        fill: GHOST_COLORS.frozenFill,
        fillAlpha: GHOST_FROZEN_FILL_ALPHA,
        stroke: GHOST_COLORS.frozenStroke,
        strokeAlpha: GHOST_FROZEN_STROKE_ALPHA,
        lineWidth: 1,
        dash: NO_DASH,
        animated: false,
      };
  }
}

/**
 * Deterministic horizontal offset (integer px, |offset| <= maxPx) for one slice of one
 * dematerialized cell. Depends only on the cell, the slice, and a slow time factor.
 */
export function dematSliceOffset(
  cell: Cell,
  slice: number,
  timeMs: number,
  maxPx: number = DEFAULT_SHARED_LIMITS.maxDisplacementPx,
): number {
  const hash =
    Math.abs(cell.x * DEMAT_HASH_X + cell.y * DEMAT_HASH_Y + slice * DEMAT_HASH_SLICE) %
    DEMAT_HASH_MOD;
  const phase = hash / DEMAT_HASH_MOD;
  const wave = Math.sin(2 * Math.PI * (timeMs / DEMAT_PERIOD_MS + phase));
  const offset = Math.round(wave * maxPx);
  return Math.max(-maxPx, Math.min(maxPx, offset)) + 0; // + 0 turns -0 into 0
}

/**
 * Eye detail level for a fragment count: 0 none, 1 iris (from 3), 2 iris and pupil (from 5),
 * 3 iris, pupil and veins (from 7). Pure; depends on the count only.
 */
export function eyeDetail(fragments: number): 0 | 1 | 2 | 3 {
  if (fragments >= EYE_VEINS_FROM) return 3;
  if (fragments >= EYE_PUPIL_FROM) return 2;
  if (fragments >= EYE_IRIS_FROM) return 1;
  return 0;
}

export interface SegmentLook {
  /** Fill color of the segment. Never the head color. */
  color: string;
  /** True when the segment is drawn split by a centered gap with two teeth. */
  gap: boolean;
}

/**
 * Look of the body segment at `index` (0 is the head, which is drawn separately) for a fragment
 * count. A pure function of its two arguments: no time, score, ghost or randomness.
 */
export function segmentLook(index: number, fragments: number): SegmentLook {
  const dark = fragments >= MUTATION_IRREGULAR_FROM && index % 3 === 1;
  const tail = fragments >= MUTATION_TAIL_TINT_FROM && index >= MUTATION_TAIL_FROM_INDEX;
  const color = tail
    ? dark
      ? SEGMENT_TAIL_DARK
      : SEGMENT_TAIL
    : dark
      ? SEGMENT_DARK
      : PALETTE.snakeBody;
  return { color, gap: fragments >= MUTATION_GAPS_FROM && index % 2 === 0 };
}

function clampCorruption(level: number): number {
  if (typeof level !== 'number' || Number.isNaN(level)) return 0;
  return Math.max(0, Math.min(CORRUPTION_MAX, level));
}

/** HUD main line, for example 'SCORE 040  FRAGMENTS 4/10  PHASE 2  CORRUPTION 40%'. */
export function hudText(
  state: Readonly<Pick<SnakeState, 'score' | 'fragments' | 'phase'>>,
  corruptionLevel: number,
  config: Readonly<Pick<SnakeConfig, 'fragmentsToWin'>> = DEFAULT_SNAKE_CONFIG,
  language?: SnakeLanguage,
): string {
  const h = snakeTextFor(language).hud;
  const score = String(Math.max(0, Math.trunc(state.score))).padStart(SCORE_PAD_DIGITS, '0');
  const corruption = Math.round(clampCorruption(corruptionLevel));
  return (
    `${h.score} ${score}  ${h.fragments} ${state.fragments}/${config.fragmentsToWin}` +
    `  ${h.phase} ${state.phase}  ${h.corruption} ${corruption}%`
  );
}

/** The four HUD fields as separate strings (same values and format as `hudText`). */
export function hudFields(
  state: Readonly<Pick<SnakeState, 'score' | 'fragments' | 'phase'>>,
  corruptionLevel: number,
  config: Readonly<Pick<SnakeConfig, 'fragmentsToWin'>> = DEFAULT_SNAKE_CONFIG,
  language?: SnakeLanguage,
): { score: string; fragments: string; phase: string; corruption: string } {
  const h = snakeTextFor(language).hud;
  const score = String(Math.max(0, Math.trunc(state.score))).padStart(SCORE_PAD_DIGITS, '0');
  const corruption = Math.round(clampCorruption(corruptionLevel));
  return {
    score: `${h.score} ${score}`,
    fragments: `FRAGMENTS ${state.fragments}/${config.fragmentsToWin}`,
    phase: `${h.phase} ${state.phase}`,
    corruption: `${h.corruption} ${corruption}%`,
  };
}

/**
 * HUD status line. Ghost warning cues come first so the warning is never hidden by another
 * message; otherwise the optional system message is shown. Empty string when nothing to say.
 */
export function statusLineText(
  state: Readonly<Pick<SnakeState, 'ghostStatus'>>,
  statusMessage?: string,
  language?: SnakeLanguage,
): string {
  const o = snakeTextFor(language).overlay;
  switch (state.ghostStatus) {
    case 'warning':
      return o.ghostWarning;
    case 'armPending':
      return o.ghostArmPending;
    case 'lethal':
      return o.ghostLethal;
    default:
      return statusMessage ?? '';
  }
}

/**
 * Canvas size in pixels for a grid and cell size. By default the HUD band is on top; with
 * `boardOnly` (pixel-board mode) the canvas is exactly the square grid.
 */
export function canvasSizePx(
  cellPx: number,
  config: Readonly<Pick<SnakeConfig, 'gridSize'>> = DEFAULT_SNAKE_CONFIG,
  boardOnly: boolean = false,
): { width: number; height: number } {
  const grid = config.gridSize * cellPx;
  return { width: grid, height: boardOnly ? grid : HUD_BAND_PX + grid };
}

/** Scales the first `NNpx` size of a font string, never below `FONT_MIN_PX`. Scale 1 is the identity. */
function scaleFont(font: string, scale: number): string {
  if (scale === 1) return font;
  return font.replace(/(\d+(?:\.\d+)?)px/, (_match, size: string) => {
    return `${Math.max(FONT_MIN_PX, Math.round(Number(size) * scale))}px`;
  });
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

interface Layout {
  cellPx: number;
  gridPx: number;
  /** Top of the grid; everything except the HUD band is drawn at y >= this. */
  gridTop: number;
  /** 1 in the default mode; cell size over the design cell size in the pixel board. */
  fontScale: number;
  /** True in the pixel board: strokes and glyph rectangles snap to whole pixels. */
  snap: boolean;
  /** Largest horizontal offset (px) of dematerialization slices. */
  maxShiftPx: number;
  /**
   * Which part of the overlay screens is drawn: 'all' (default), 'panels' (dark panels and cracks
   * only, used by the low resolution pixel board) or 'text' (text on a plate only, used by the
   * high resolution overlay text canvas).
   */
  textPass: 'all' | 'panels' | 'text';
}

function cellOrigin(layout: Layout, cell: Cell): { x: number; y: number } {
  return { x: cell.x * layout.cellPx, y: layout.gridTop + cell.y * layout.cellPx };
}

function drawBackground(ctx: Canvas2DLike, layout: Layout, config: Readonly<SnakeConfig>): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = PALETTE.background;
  ctx.fillRect(0, 0, layout.gridPx, layout.gridTop + layout.gridPx);

  ctx.fillStyle = PALETTE.gridLine;
  ctx.globalAlpha = GRID_LINE_ALPHA;
  for (let i = 0; i <= config.gridSize; i += 1) {
    const offset = i * layout.cellPx;
    const lineX = Math.min(offset, layout.gridPx - GRID_LINE_PX);
    ctx.fillRect(lineX, layout.gridTop, GRID_LINE_PX, layout.gridPx);
    const lineY = Math.min(offset, layout.gridPx - GRID_LINE_PX);
    ctx.fillRect(0, layout.gridTop + lineY, layout.gridPx, GRID_LINE_PX);
  }
  ctx.globalAlpha = 1;
}

/**
 * Corruption effects over the grid area only (never the HUD band). Reduced distortion also
 * freezes the scanline drift by asking for the reduced-motion parameters.
 */
function drawCorruptionLayer(
  ctx: Canvas2DLike,
  layout: Layout,
  level: number,
  view: SnakeRenderView,
): void {
  if (level <= 0) return;
  const base = effectParameters(level, view.seed ?? 0, {
    reducedMotion: view.settings.reducedMotion || view.settings.reducedDistortion,
    reducedDistortion: view.settings.reducedDistortion,
    inPresentationSequence: false,
  });
  // Pixel board: one art pixel is several screen pixels, so the band shift is capped at one.
  const params =
    layout.snap && base.displacementPx > layout.maxShiftPx
      ? { ...base, displacementPx: layout.maxShiftPx }
      : base;
  drawCorruption(
    ctx,
    params,
    { x: 0, y: layout.gridTop, w: layout.gridPx, h: layout.gridPx },
    view.timeMs,
  );
  ctx.globalAlpha = 1;
}

function drawGhostOutline(
  ctx: Canvas2DLike,
  layout: Layout,
  cell: Cell,
  style: GhostStyle,
): void {
  const { x, y } = cellOrigin(layout, cell);
  const inset = Math.max(OUTLINE_MIN_INSET_PX, style.lineWidth / 2);
  const size = layout.cellPx - inset * 2;
  if (style.fill !== null) {
    ctx.fillStyle = style.fill;
    ctx.globalAlpha = style.fillAlpha;
    ctx.fillRect(x + inset, y + inset, size, size);
  }
  if (style.stroke !== null) {
    ctx.strokeStyle = style.stroke;
    ctx.globalAlpha = style.strokeAlpha;
    ctx.lineWidth = style.lineWidth;
    ctx.setLineDash(style.dash.slice());
    // Pixel board: an odd-width line centred on a pixel edge would blur over two pixels, so it is
    // moved by half a pixel to cover exactly `lineWidth` pixels. The covered cells do not change.
    const shift = layout.snap && style.lineWidth % 2 === 1 ? 0.5 : 0;
    ctx.strokeRect(x + inset + shift, y + inset + shift, size - shift * 2, size - shift * 2);
    ctx.setLineDash([]);
  }
}

function drawDematerializedCell(
  ctx: Canvas2DLike,
  layout: Layout,
  cell: Cell,
  style: GhostStyle,
  timeMs: number,
): void {
  const { x, y } = cellOrigin(layout, cell);
  ctx.fillStyle = style.fill ?? GHOST_COLORS.dematerialized;
  ctx.globalAlpha = style.fillAlpha;
  for (let slice = 0; slice < GHOST_DEMAT_SLICES; slice += 1) {
    const top = Math.round((slice * layout.cellPx) / GHOST_DEMAT_SLICES);
    const bottom = Math.round(((slice + 1) * layout.cellPx) / GHOST_DEMAT_SLICES);
    const offset = dematSliceOffset(cell, slice, timeMs, layout.maxShiftPx);
    // Horizontal shift only, clamped to the grid so nothing leaves the playfield.
    const left = Math.max(0, x + offset);
    const right = Math.min(layout.gridPx, x + layout.cellPx + offset);
    if (right > left && bottom > top) {
      ctx.fillRect(left, y + top, right - left, bottom - top);
    }
  }
}

function drawGhost(
  ctx: Canvas2DLike,
  layout: Layout,
  state: Readonly<SnakeState>,
  timeMs: number,
  reduced: boolean,
): void {
  const style = ghostStyleFor(state.ghostStatus, reduced);
  if (style === null) return;
  const cells =
    state.ghostStatus === 'frozen' && state.frozenGhostCells !== null
      ? state.frozenGhostCells
      : state.ghostCells;
  ctx.save();
  for (const cell of cells) {
    if (style.animated) {
      drawDematerializedCell(ctx, layout, cell, style, timeMs);
    } else {
      drawGhostOutline(ctx, layout, cell, style);
    }
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

function drawBody(
  ctx: Canvas2DLike,
  layout: Layout,
  body: readonly Cell[],
  fragments: number,
): void {
  ctx.globalAlpha = 1;
  const size = layout.cellPx - CELL_INSET_PX * 2;
  const gapPx = Math.max(GAP_MIN_PX, Math.floor(layout.cellPx / GAP_DIVISOR));
  // Index 0 is the head; it is drawn separately after the fragment.
  for (let i = 1; i < body.length; i += 1) {
    const { x, y } = cellOrigin(layout, body[i]);
    const look = segmentLook(i, fragments);
    ctx.fillStyle = look.color;
    const left = x + CELL_INSET_PX;
    const top = y + CELL_INSET_PX;
    if (!look.gap || size <= gapPx * 2) {
      ctx.fillRect(left, top, size, size);
      continue;
    }
    // Two halves with a centered vertical gap, plus a tooth at each end of the gap.
    const half = Math.floor((size - gapPx) / 2);
    ctx.fillRect(left, top, half, size);
    ctx.fillRect(left + size - half, top, half, size);
    ctx.fillStyle = SEGMENT_TOOTH;
    ctx.fillRect(left + half, top, TOOTH_PX, TOOTH_PX);
    ctx.fillRect(left + size - half - TOOTH_PX, top + size - TOOTH_PX, TOOTH_PX, TOOTH_PX);
  }
}

/** Eye glyph on an amber plate (the same amber as the tape, so it stays the collectible). */
function drawEyeFragment(ctx: Canvas2DLike, layout: Layout, cell: Cell, fragments: number): void {
  const { x, y } = cellOrigin(layout, cell);
  const c = layout.cellPx;
  const detail = eyeDetail(fragments);
  ctx.globalAlpha = 1;
  ctx.fillStyle = EYE_PLATE;
  ctx.fillRect(x + CELL_INSET_PX, y + CELL_INSET_PX, c - CELL_INSET_PX * 2, c - CELL_INSET_PX * 2);

  const sx = Math.round(x + c * EYE_SCLERA_X);
  const sy = Math.round(y + c * EYE_SCLERA_Y);
  const sw = Math.round(c * EYE_SCLERA_W);
  const sh = Math.round(c * EYE_SCLERA_H);
  ctx.fillStyle = EYE_SCLERA;
  ctx.fillRect(sx, sy, sw, sh);

  const cx = x + c / 2;
  const cy = y + c / 2;
  if (detail >= 3) {
    // Veins: thin red lines from the sclera edges toward the iris.
    ctx.fillStyle = EYE_VEIN;
    const vein = Math.max(1, Math.floor(c / 14));
    ctx.fillRect(sx, Math.round(cy - sh / 4), Math.round(sw / 4), vein);
    ctx.fillRect(sx + sw - Math.round(sw / 4), Math.round(cy + sh / 4), Math.round(sw / 4), vein);
    ctx.fillRect(Math.round(cx - sw / 4), sy, vein, Math.round(sh / 4));
    ctx.fillRect(Math.round(cx + sw / 4), sy + sh - Math.round(sh / 4), vein, Math.round(sh / 4));
  }
  if (detail >= 1) {
    const iris = Math.max(3, Math.round(c * EYE_IRIS_FRACTION));
    ctx.fillStyle = EYE_IRIS;
    ctx.fillRect(Math.round(cx - iris / 2), Math.round(cy - iris / 2), iris, iris);
  }
  if (detail >= 2) {
    const pupil = Math.max(2, Math.round(c * EYE_PUPIL_FRACTION));
    ctx.fillStyle = EYE_PUPIL;
    ctx.fillRect(Math.round(cx - pupil / 2), Math.round(cy - pupil / 2), pupil, pupil);
  }
}

function drawFragment(
  ctx: Canvas2DLike,
  layout: Layout,
  cell: Cell,
  phase: number,
  fragments: number,
): void {
  if (phase >= 2) {
    drawEyeFragment(ctx, layout, cell, fragments);
    return;
  }
  const { x, y } = cellOrigin(layout, cell);
  const c = layout.cellPx;
  ctx.globalAlpha = 1;
  ctx.fillStyle = PALETTE.fragment;
  // Pixel board: whole-pixel edges. The default mode keeps its fractional values.
  const snapPx = (value: number): number => (layout.snap ? Math.round(value) : value);
  ctx.fillRect(
    snapPx(x + c * TAPE_X_FRACTION),
    snapPx(y + c * TAPE_Y_FRACTION),
    snapPx(c * TAPE_W_FRACTION),
    snapPx(c * TAPE_H_FRACTION),
  );
  const reel = Math.max(REEL_MIN_PX, Math.floor(c / REEL_SIZE_DIVISOR));
  ctx.fillStyle = PALETTE.fragmentReel;
  for (const fx of [REEL_LEFT_FRACTION, REEL_RIGHT_FRACTION]) {
    ctx.fillRect(
      Math.round(x + c * fx - reel / 2),
      Math.round(y + c * REEL_Y_FRACTION - reel / 2),
      reel,
      reel,
    );
  }
}

function eyeFractions(dir: Dir): Array<{ fx: number; fy: number }> {
  const f = EYE_FRONT_FRACTION;
  const b = EYE_BACK_FRACTION;
  const n = EYE_SIDE_NEAR_FRACTION;
  const far = EYE_SIDE_FAR_FRACTION;
  switch (dir) {
    case 'right':
      return [
        { fx: f, fy: n },
        { fx: f, fy: far },
      ];
    case 'left':
      return [
        { fx: b - n, fy: n },
        { fx: b - n, fy: far },
      ];
    case 'up':
      return [
        { fx: n, fy: b - n },
        { fx: far, fy: b - n },
      ];
    case 'down':
      return [
        { fx: n, fy: f },
        { fx: far, fy: f },
      ];
  }
}

function drawHead(ctx: Canvas2DLike, layout: Layout, head: Cell, dir: Dir): void {
  const { x, y } = cellOrigin(layout, head);
  const size = layout.cellPx - CELL_INSET_PX * 2;
  ctx.globalAlpha = 1;
  ctx.fillStyle = PALETTE.snakeHead;
  ctx.fillRect(x + CELL_INSET_PX, y + CELL_INSET_PX, size, size);
  const eye = Math.max(EYE_MIN_PX, Math.floor(layout.cellPx / EYE_SIZE_DIVISOR));
  ctx.fillStyle = PALETTE.snakeEye;
  for (const { fx, fy } of eyeFractions(dir)) {
    ctx.fillRect(Math.round(x + layout.cellPx * fx), Math.round(y + layout.cellPx * fy), eye, eye);
  }
}

function drawCenteredLines(
  ctx: Canvas2DLike,
  layout: Layout,
  lines: ReadonlyArray<{ text: string; font: string; color: string; gap: number }>,
): void {
  if (layout.textPass === 'panels') return;
  const gapOf = (gap: number): number => (layout.fontScale === 1 ? gap : Math.round(gap * layout.fontScale));
  const total = lines.reduce((sum, line) => sum + gapOf(line.gap), 0);
  let y = layout.gridTop + (layout.gridPx - total) / 2;
  if (layout.snap || layout.textPass === 'text') y = Math.round(y);
  if (layout.textPass === 'text') {
    // Dark plate behind the text so it stays readable over the board, cracks and effects.
    const pad = Math.round(8 * layout.fontScale);
    ctx.globalAlpha = OVERLAY_PLATE_ALPHA;
    ctx.fillStyle = PALETTE.overlay;
    ctx.fillRect(0, y - pad, layout.gridPx, total + pad * 2);
    ctx.globalAlpha = 1;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const line of lines) {
    ctx.font = scaleFont(line.font, layout.fontScale);
    ctx.fillStyle = line.color;
    ctx.fillText(line.text, layout.gridPx / 2, y, layout.gridPx - HUD_PAD_PX * 2);
    y += gapOf(line.gap);
  }
}

function drawOverlayPanel(ctx: Canvas2DLike, layout: Layout, alpha: number): void {
  if (layout.textPass === 'text') return;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = PALETTE.overlay;
  ctx.fillRect(0, layout.gridTop, layout.gridPx, layout.gridPx);
  ctx.globalAlpha = 1;
}

function drawScreens(
  ctx: Canvas2DLike,
  layout: Layout,
  state: Readonly<SnakeState>,
  paused: boolean,
  language?: SnakeLanguage,
): void {
  const t = snakeTextFor(language);
  const title = (text: string, color: string = PALETTE.text) => ({
    text,
    font: TITLE_FONT,
    color,
    gap: TITLE_LINE_GAP_PX,
  });
  const body = (text: string, color: string = PALETTE.textBright) => ({
    text,
    font: BODY_FONT,
    color,
    gap: BODY_LINE_GAP_PX,
  });

  if (state.session === 'ready') {
    drawOverlayPanel(ctx, layout, READY_OVERLAY_ALPHA);
    drawCenteredLines(ctx, layout, [
      title(t.overlay.readyTitle),
      body(t.overlay.readyStart),
      body(t.overlay.readyMove),
    ]);
  } else if (state.session === 'won') {
    drawOverlayPanel(ctx, layout, OVERLAY_ALPHA);
    drawCenteredLines(ctx, layout, [title(t.overlay.wonTitle), body(`${t.hud.score} ${state.score}`)]);
  } else if (state.session === 'lost') {
    drawOverlayPanel(ctx, layout, OVERLAY_ALPHA);
    const reason = state.lossReason !== undefined ? t.lossReason[state.lossReason] : '';
    drawCenteredLines(ctx, layout, [
      title(t.overlay.lostTitle, PALETTE.dangerText),
      ...(reason !== '' ? [body(reason)] : []),
      body(`${t.hud.score} ${state.score}`),
      body(t.overlay.endHint),
    ]);
  } else if (paused) {
    drawOverlayPanel(ctx, layout, PAUSE_OVERLAY_ALPHA);
    drawCenteredLines(ctx, layout, [title(t.overlay.paused)]);
  }
}

// Finale drawing (task 2.12). Slow, steady, grid area only.
const CRACK_COUNT = 5;
const CRACK_STEPS = 24;
const CRACK_STEP_PX = 8;
const CRACK_WIDTH_PX = 2;
const CRACK_COLOR = '#a8ffbf';
const FINALE_ATTACK_SHARE = 0.6;

/** Share (0..1) of the crack lines that are visible at a finale stage and progress. */
export function crackFraction(stage: SnakeFinaleView['stage'], progress: number): number {
  const p = Math.max(0, Math.min(1, progress));
  if (stage === 'attack') return p * FINALE_ATTACK_SHARE;
  if (stage === 'corruption') return FINALE_ATTACK_SHARE + p * (1 - FINALE_ATTACK_SHARE);
  return 1;
}

function drawCracks(ctx: Canvas2DLike, layout: Layout, fraction: number): void {
  if (layout.textPass === 'text') return;
  const visible = Math.floor(fraction * CRACK_STEPS);
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = CRACK_COLOR;
  for (let c = 0; c < CRACK_COUNT; c += 1) {
    let x = layout.gridPx * (0.12 + 0.19 * c);
    let y = c % 2 === 0 ? 0 : layout.gridPx * 0.1;
    for (let i = 0; i < visible; i += 1) {
      x += (((i * 7 + c * 3) % 3) - 1) * 4;
      const cx = Math.max(0, Math.min(layout.gridPx - CRACK_WIDTH_PX, x));
      if (y + CRACK_STEP_PX > layout.gridPx) break;
      ctx.fillRect(cx, layout.gridTop + y, CRACK_WIDTH_PX, CRACK_STEP_PX);
      y += CRACK_STEP_PX;
    }
  }
  ctx.globalAlpha = 1;
}

function drawFinale(
  ctx: Canvas2DLike,
  layout: Layout,
  state: Readonly<SnakeState>,
  finale: SnakeFinaleView,
  language?: SnakeLanguage,
): void {
  const title = (text: string, color: string = PALETTE.text) => ({
    text,
    font: TITLE_FONT,
    color,
    gap: TITLE_LINE_GAP_PX,
  });
  const body = (text: string, color: string = PALETTE.textBright) => ({
    text,
    font: BODY_FONT,
    color,
    gap: BODY_LINE_GAP_PX,
  });
  const p = Math.max(0, Math.min(1, finale.progress));
  const FINALE_TEXT = finaleTextFor(language);

  if (finale.stage === 'reveal') {
    drawOverlayPanel(ctx, layout, 0.95);
    // The reveal may hold several lines (the date and the secret sentence); each is its own line.
    // Integration change: no "Retry or Esc" hint here, because the host leaves the game when the
    // finale completes.
    drawCenteredLines(ctx, layout, [
      title(FINALE_TEXT.revealTitle),
      ...finale.revealText.split('\n').map((line) => body(line, PALETTE.fragment)),
      body(`${snakeTextFor(language).hud.score} ${state.score}`),
    ]);
    return;
  }
  if (finale.reduced) {
    // Static text on a dark background: no motion, no flashes, no time dependence.
    drawOverlayPanel(ctx, layout, 1);
    drawCenteredLines(ctx, layout, [
      title(finale.stage === 'recovering' ? FINALE_TEXT.recovering : FINALE_TEXT.failure),
    ]);
    return;
  }
  if (finale.stage === 'attack') {
    drawOverlayPanel(ctx, layout, 0.25 * p);
    drawCracks(ctx, layout, crackFraction('attack', p));
    drawCenteredLines(ctx, layout, [title(FINALE_TEXT.breach, PALETTE.dangerText)]);
  } else if (finale.stage === 'corruption') {
    drawOverlayPanel(ctx, layout, 0.25 + 0.4 * p);
    drawCracks(ctx, layout, crackFraction('corruption', p));
    drawCenteredLines(ctx, layout, [title(FINALE_TEXT.corruption, PALETTE.warningText)]);
  } else {
    // collapse: one brief full-board blackout, then a slow fade to near black.
    drawOverlayPanel(ctx, layout, finale.blackout ? 1 : 0.65 + 0.3 * p);
    if (!finale.blackout) {
      drawCracks(ctx, layout, 1);
      drawCenteredLines(ctx, layout, [title(FINALE_TEXT.collapse, PALETTE.dangerText)]);
    }
  }
}

function drawHud(
  ctx: Canvas2DLike,
  layout: Layout,
  state: Readonly<SnakeState>,
  view: SnakeRenderView,
): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = PALETTE.background;
  ctx.fillRect(0, 0, layout.gridPx, layout.gridTop);
  ctx.fillStyle = PALETTE.hudDivider;
  ctx.fillRect(0, layout.gridTop - HUD_DIVIDER_PX, layout.gridPx, HUD_DIVIDER_PX);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const maxWidth = layout.gridPx - HUD_PAD_PX * 2;

  ctx.font = HUD_FONT;
  ctx.fillStyle = PALETTE.text;
  ctx.fillText(hudText(state, view.corruptionLevel, DEFAULT_SNAKE_CONFIG, view.language), HUD_PAD_PX, HUD_LINE1_Y, maxWidth);

  const status = statusLineText(state, view.systemMessage ?? view.statusMessage, view.language);
  if (status !== '') {
    const isWarning =
      state.ghostStatus === 'warning' ||
      state.ghostStatus === 'armPending' ||
      state.ghostStatus === 'lethal';
    ctx.font = HUD_STATUS_FONT;
    ctx.fillStyle = isWarning ? PALETTE.warningText : PALETTE.textBright;
    ctx.fillText(status, HUD_PAD_PX, HUD_LINE2_Y, maxWidth);
  }
}

/**
 * Draws one frame. Reads `state` and `view` only; mutates nothing but the context.
 * The canvas should be `canvasSizePx(view.cellPx, config)` pixels.
 */
export function renderSnake(
  ctx: Canvas2DLike,
  state: Readonly<SnakeState>,
  view: SnakeRenderView,
  config: Readonly<SnakeConfig> = DEFAULT_SNAKE_CONFIG,
): void {
  const boardOnly = view.boardOnly === true;
  const layout: Layout = {
    cellPx: view.cellPx,
    gridPx: config.gridSize * view.cellPx,
    gridTop: boardOnly ? 0 : HUD_BAND_PX,
    fontScale: boardOnly ? view.cellPx / DESIGN_CELL_PX : 1,
    snap: boardOnly,
    maxShiftPx: boardOnly ? BOARD_ONLY_MAX_SHIFT_PX : DEFAULT_SHARED_LIMITS.maxDisplacementPx,
    // Pixel board: the dark panels stay on the low resolution board; the text is drawn on its own
    // high resolution canvas by `renderSnakeOverlayText`, so the 200 x 200 upscale never blurs it.
    textPass: boardOnly ? 'panels' : 'all',
  };
  const reducedGhost = view.settings.reducedMotion || view.settings.reducedDistortion;
  const level = clampCorruption(view.corruptionLevel);

  ctx.save();
  ctx.setLineDash([]);

  drawBackground(ctx, layout, config);
  // Corruption first (grid area only), so ghost, body, fragment and head stay readable on top.
  drawCorruptionLayer(ctx, layout, level, view);
  drawGhost(ctx, layout, state, view.timeMs, reducedGhost);

  drawBody(ctx, layout, state.body, state.fragments);
  if (state.fragment !== null) {
    drawFragment(ctx, layout, state.fragment, state.phase, state.fragments);
  }
  if (state.body.length > 0) drawHead(ctx, layout, state.body[0], state.dir);

  if (state.session === 'won' && view.finale !== undefined) {
    drawFinale(ctx, layout, state, view.finale, view.language);
  } else {
    drawScreens(ctx, layout, state, view.paused === true, view.language);
  }
  // In the pixel board the HUD lives on its own canvas (`renderSnakeHud`).
  if (!boardOnly) drawHud(ctx, layout, state, view);

  ctx.restore();
}

/** Height (canvas px) of the HUD canvas for a given width: the design ratio 56 / 400. */
export function hudCanvasHeightPx(widthPx: number): number {
  return Math.round((widthPx * HUD_COMPACT_BAND_PX) / HUD_CANVAS_WIDTH_PX);
}

/**
 * Draws the HUD on its own canvas for the pixel board, in three rows: score and fragments, phase
 * and corruption, then the status line (all fields and the same priority rules as the HUD band of
 * `renderSnake`). The canvas should be `widthPx` by `hudCanvasHeightPx(widthPx)` pixels. Pass the
 * displayed width in device pixels, so the text is drawn at its final size and stays crisp: every
 * size is the 400 px design value times `widthPx / HUD_CANVAS_WIDTH_PX`. No effect is drawn here.
 * Reads `state` and `view` only.
 */
export function renderSnakeHud(
  ctx: Canvas2DLike,
  state: Readonly<SnakeState>,
  view: SnakeRenderView,
  widthPx: number = HUD_CANVAS_WIDTH_PX,
  config: Readonly<Pick<SnakeConfig, 'fragmentsToWin'>> = DEFAULT_SNAKE_CONFIG,
): void {
  const scale = widthPx / HUD_CANVAS_WIDTH_PX;
  const s = (value: number): number => Math.round(value * scale);
  const height = hudCanvasHeightPx(widthPx);
  const pad = s(10);
  const maxWidth = widthPx - pad * 2;
  const rowFont = `bold ${s(18)}px ${HUD_FONT_STACK}`;
  const fields = hudFields(state, view.corruptionLevel, config, view.language);

  ctx.save();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.fillStyle = PALETTE.background;
  ctx.fillRect(0, 0, widthPx, height);
  const divider = Math.max(1, s(HUD_DIVIDER_PX));
  ctx.fillStyle = PALETTE.hudDivider;
  ctx.fillRect(0, height - divider, widthPx, divider);

  ctx.textBaseline = 'top';
  ctx.font = rowFont;
  ctx.fillStyle = PALETTE.text;
  ctx.textAlign = 'left';
  ctx.fillText(fields.score, pad, s(3));
  ctx.fillText(fields.phase, pad, s(22));
  ctx.textAlign = 'right';
  ctx.fillText(fields.fragments, widthPx - pad, s(3));
  ctx.fillText(fields.corruption, widthPx - pad, s(22));

  const status = statusLineText(state, view.systemMessage ?? view.statusMessage, view.language);
  if (status !== '') {
    const isWarning =
      state.ghostStatus === 'warning' ||
      state.ghostStatus === 'armPending' ||
      state.ghostStatus === 'lethal';
    ctx.textAlign = 'left';
    ctx.font = `bold ${s(13)}px ${HUD_FONT_STACK}`;
    ctx.fillStyle = isWarning ? PALETTE.warningText : PALETTE.textBright;
    ctx.fillText(status, pad, s(41), maxWidth);
  }
  ctx.restore();
}

/**
 * Draws only the text of the ready, paused, won, lost and finale screens, on a transparent
 * canvas laid over the pixel board (the dark panels and cracks are drawn by `renderSnake`).
 * The canvas is square, `sizePx` pixels (the displayed side in device pixels), and must be cleared
 * by the caller before each call. Fonts and gaps are the design values times
 * `sizePx / HUD_CANVAS_WIDTH_PX` times 1.1, and each text block sits on a dark plate, so the text
 * is crisp and readable. Content, stages and reduced-mode branches are the same as in `renderSnake`.
 * Reads `state` and `view` only.
 */
export function renderSnakeOverlayText(
  ctx: Canvas2DLike,
  state: Readonly<SnakeState>,
  view: SnakeRenderView,
  sizePx: number = HUD_CANVAS_WIDTH_PX,
): void {
  const layout: Layout = {
    cellPx: view.cellPx,
    gridPx: sizePx,
    gridTop: 0,
    fontScale: (sizePx / HUD_CANVAS_WIDTH_PX) * OVERLAY_TEXT_BOOST,
    snap: false,
    maxShiftPx: 0,
    textPass: 'text',
  };
  ctx.save();
  ctx.setLineDash([]);
  if (state.session === 'won' && view.finale !== undefined) {
    drawFinale(ctx, layout, state, view.finale, view.language);
  } else {
    drawScreens(ctx, layout, state, view.paused === true, view.language);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}
