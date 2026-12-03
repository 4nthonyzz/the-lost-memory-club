/**
 * LAST EXIT (UNKNOWN OPPONENT) canvas renderer (Batch 07 basic presentation, Batch 08-B composition, task 4.28).
 * Pure drawing on an injected context: no React, window, document, Math.random, or Date.now.
 * Time is passed in. It holds no rules: it reads the engine state and the engine helpers only, and never
 * mutates its inputs.
 *
 * COMPOSITION ORDER (fixed, enforced by tests):
 *   1) Environment (`environmentModel` / `drawEnvironment`): Midnight Rentals wall, shelves, spectators, floor.
 *      Arena area only, below the HUD band.
 *   2) Fighters through the sprite module: the player palette for the player, `enemyAppearance` for the enemy
 *      (face fade, limb scale, Reflection morph), poses from `fighterPose`, drawn at `worldToPx` and the simulated y.
 *   3) Indicators, unchanged in meaning: telegraph band shading, reach line, category label (STANDARD, LOW, HIGH),
 *      RECOVERY, BLOCK, QUICK/HEAVY markers, DODGE! label, airborne ground marker.
 *   4) Horror effects (`horrorEffectsModel` / `drawHorrorEffects`), clipped to the arena. The protected rectangles are
 *      the HUD band, the health bars, the telegraph label and band, the reach line, the indicator labels, the ground
 *      markers, and the core rectangle of each fighter, so effects never cover them.
 *   5) Arena-side HUD elements: the phase transition banner and the narrative subtitle strip.
 *   6) Terminal and paused overlays: ready, paused, victory (timeline, photograph, caption, return hint) and
 *      defeat (MEMORY LOST, GAME OVER, score, Retry/Exit hint).
 *   7) The HUD band (health bars, score, phase name, UNKNOWN/YOU label, reveal message, status line, COUNTER indicator)
 *      is drawn LAST and is never covered.
 *
 * Layout: a HUD band on top, then the arena. Everything in steps 1 to 6 only draws at y >= HUD_BAND_PX.
 *
 * REACH / VISUAL ALIGNMENT: damage uses the center-to-center test `|dx| <= range` (damage.ts).
 * The renderer maps world units to pixels with one scale, `px = x / arenaWidth * widthPx`, and
 * draws the reach indicator from the attacker center to `worldToPx(x) + facing * reachPx(...)`, where
 * `reachPx = range / arenaWidth * widthPx` and `range` is the committed attack spec range (legacy instances
 * without a spec use `effectiveAttack(...)` for the enemy and `attacks[kind]` for the player). The sprite attack
 * limb of an impact pose uses the same committed range (`attackReachPx`), so its tip ends at the reach line end
 * (they differ only by floating point rounding).
 *
 * VERTICAL: a fighter is drawn `y / physicsScale` arena units above the ground line, with the same
 * scale as x (`worldToPx`), and the drawn height is `fighterHeight`, so the figure matches the hit box.
 * During an enemy Windup the committed attack spec drives the label (STANDARD, LOW, HIGH), the shaded
 * vertical band `[bandMin, bandMax]` over the reach, and the reach line (`spec.range`, center distance).
 *
 * DODGE (Batch 08-A.1): while `pendingDodgeReward` is true a constant-alpha "DODGE!" label is drawn near the player.
 *
 * CONTROLS HINT: the plain `CONTROLS_HINT` line is NOT drawn on the canvas during play (the cabinet control panel
 * shows the controls). A host without a panel can set `view.showControlsHint`. The ready screen keeps the hint.
 *
 * NEW OPTIONAL RENDER INPUT (all backward compatible):
 *   - `view.presentation`: `{ victoryElapsedMs?, defeatElapsedMs?, skipped?, rewardInput?, photographImage? }`.
 *     Without `victoryElapsedMs` (or with `skipped`) the victory shows its final hold. Without `defeatElapsedMs` the
 *     defeat shows no corruption.
 *   - `view.heavyImpactAtMs`: presentation time of the latest heavy impact (crack decals).
 *   - `view.showControlsHint`: draw the plain controls hint during play.
 *
 * Reduced motion: no time-based offsets (no bob, no sway, no jitter). Reduced distortion: no color separation,
 * no disruption pixels, minimal scanlines, no victory or defeat distortion. Nothing flashes: every alpha is constant
 * per state or follows a monotonic timeline.
 */

import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG, ENEMY_PHASES, MAX_HEALTH, effectiveAttack } from './config';
import type {
  AttackCategory,
  AttackKind,
  AttackSpec,
  EnemyPhase,
  Fighter,
  UnknownOpponentConfig,
  UnknownOpponentState,
} from './config';
import {
  isEnemyBlockActive,
  isRevealActive,
  isRevealMessageVisible,
  revealProgress,
  transitionProgress,
} from './engine';
import { drawEnvironment, environmentModel } from './environment';
import { drawHorrorEffects, horrorEffectsModel } from './horrorEffects';
import type { HorrorEvents, Rect } from './horrorEffects';
import type { RewardPresentation } from './narrative';
import type { UoLanguage } from './languagePreference';
import { opponentLabelText, uoText } from './uoText';
import { drawPhotograph, photographPixels } from './photograph';
import type { PhotoContext, PhotoRect } from './photograph';
import { drawFighterSprite, enemyAppearance, fighterPose, playerAppearance, spriteGeometry, spriteMetrics } from './sprites';
import type { EnemyAppearance } from './sprites';
import {
  DEV_PLACEHOLDER_LABEL,
  MAX_DEFEAT_CORRUPTION,
  MAX_VICTORY_DISTORT,
  defeatTimeline,
  rewardView,
  victoryTimeline,
} from './victoryPresentation';
import type { RewardViewInput } from './victoryPresentation';

export type PaintStyle = string | object;

/** Minimal drawing surface (CanvasRenderingContext2D satisfies it). */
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
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  closePath(): void;
  stroke(): void;
  fill(): void;
  /** Optional (real contexts have it): turned off per frame so scaled images and sprites keep hard pixels. */
  imageSmoothingEnabled?: boolean;
  /** Optional: used only for a configured photograph image supplied through `presentation.photographImage`. */
  drawImage?(image: unknown, x: number, y: number, w: number, h: number): void;
}

export interface UoRenderSettings {
  reducedMotion: boolean;
  reducedDistortion: boolean;
}

/** Optional victory and defeat presentation input (Batch 08-B). */
export interface UoPresentationInput {
  /** Ms since the `won` state began. Missing means the final hold (as if skipped). */
  victoryElapsedMs?: number;
  /** Ms since the `lost` state began. Missing means no corruption. */
  defeatElapsedMs?: number;
  /** The player skipped the sequence: jump to the final hold and drop the corruption. */
  skipped?: boolean;
  /** Inputs of `rewardView` (configured photograph source, standalone and development flags). */
  rewardInput?: RewardViewInput;
  /** A decoded image of the configured photograph. Drawn only when the context supports `drawImage`. */
  photographImage?: unknown;
}

export interface UoRenderView {
  widthPx: number;
  heightPx: number;
  /** Presentation clock in ms (slow animation only, never rules). */
  timeMs: number;
  settings: UoRenderSettings;
  /** Corruption level 0..100 (static scanline strength). */
  corruptionLevel: number;
  paused?: boolean;
  /** Optional status message for the HUD status line (below the reveal message in priority). */
  statusMessage?: string;
  /** Language of every canvas text. Default English. Presentation only. */
  language?: UoLanguage;
  /** Narrative subtitle (English) shown in the strip at the bottom of the arena. */
  narrativeLine?: string;
  /** Victory reward text (legacy input, used when `presentation.rewardInput` is not supplied). */
  reward?: RewardPresentation;
  /** Batch 08-B: victory and defeat timeline input. */
  presentation?: UoPresentationInput;
  /** Batch 08-B: presentation time (ms) of the latest heavy impact, for the crack decals. */
  heavyImpactAtMs?: number;
  /** Draw the plain controls hint during play (default false: the cabinet control panel shows it). */
  showControlsHint?: boolean;
}

export const HUD_BAND_PX = 76;
export const FLOOR_FRACTION = 0.86;

export const COLORS = Object.freeze({
  hud: '#05050a',
  hudDivider: '#2a2a3a',
  arena: '#0b0b14',
  floor: '#171724',
  floorLine: '#3a3a52',
  text: '#e8e8f0',
  dim: '#9a9ab0',
  playerBar: '#ffb86b',
  enemyBar: '#c9c9d4',
  barBack: '#262636',
  player: '#ffb86b',
  stranger: '#c9c9d4',
  anomaly: '#9a8cff',
  entity: '#ff5a6e',
  reflection: '#7fd6ff',
  playerShield: '#7fffb0',
  enemyShield: '#ffe14d',
  reach: '#ff9f43',
  telegraph: '#ffd75e',
  overlay: '#000000',
  revealTint: '#2a4a6a',
  recovery: '#8fe3ff',
  counter: '#7fffb0',
  bandStandard: '#ffd75e',
  bandLow: '#ff9f43',
  bandHigh: '#ff5a6e',
});

/** Controls hint shown on the ready screen (and during play only when `view.showControlsHint` is set). */
export const CONTROLS_HINT = 'A/D or ←/→ move · W or ↑ jump · J/Z/1 quick · K/X/2 heavy · L/C/3 block · Esc exit';

/** Approximate advance of one glyph in a monospace font, as a fraction of the font size (0.6 em). */
export const MONOSPACE_ADVANCE_EM = 0.6;

/**
 * Splits a ` · `-separated hint into the fewest lines that each fit `maxWidthPx` at `fontPx` monospace
 * (width estimated as `chars * fontPx * 0.6`). Breaks only between segments, so no key group is cut. A single
 * segment wider than the limit stays on its own line (the draw call's maxWidth then compresses it).
 */
export function wrapHint(hint: string, maxWidthPx: number, fontPx: number): string[] {
  const maxChars = Math.max(1, Math.floor(maxWidthPx / (fontPx * MONOSPACE_ADVANCE_EM)));
  const lines: string[] = [];
  let current = '';
  for (const segment of hint.split(' \u00b7 ')) {
    const joined = current === '' ? segment : `${current} \u00b7 ${segment}`;
    if (current !== '' && joined.length > maxChars) {
      lines.push(current);
      current = segment;
    } else {
      current = joined;
    }
  }
  if (current !== '') lines.push(current);
  return lines;
}

/** Telegraph labels of the enemy attack categories, shown above the enemy during Windup. */
export const CATEGORY_LABELS: Readonly<Record<AttackCategory, string>> = Object.freeze({
  standard: 'STANDARD',
  low: 'LOW',
  high: 'HIGH',
});
/** Batch 08-A.1: label shown near the player while a Dodge_Reward is pending. */
export const DODGE_LABEL = 'DODGE!';
/** Stroke color reserved for the reach indicator line. */
export const REACH_COLOR = COLORS.reach;
/** Return hint of the victory hold (the Escape exit shortcut always works). */
export const RETURN_HINT = 'Esc: return to the arcade';
/** Hint of the defeat screen (the Retry and Exit controls belong to the view). */
export const DEFEAT_HINT = 'Choose Retry or Exit';

const PHASE_NAMES: Readonly<Record<EnemyPhase, string>> = Object.freeze({
  stranger: 'The Stranger',
  anomaly: 'The Anomaly',
  entity: 'The Entity',
  reflection: 'The Reflection',
});

type RenderConfig = Pick<
  UnknownOpponentConfig,
  | 'arenaWidth'
  | 'attacks'
  | 'entityRangeMultiplier'
  | 'entityWindupIncrease'
  | 'revealTicks'
  | 'transitionTicks'
  | 'physicsScale'
  | 'fighterHeight'
  | 'counterWindowTicks'
  | 'phaseThresholds'
>;

// ---------------------------------------------------------------------------
// Pure helpers (exported for tests)
// ---------------------------------------------------------------------------

/** World x (arena units) to canvas px. */
export function worldToPx(x: number, config: Pick<UnknownOpponentConfig, 'arenaWidth'>, widthPx: number): number {
  return (x / config.arenaWidth) * widthPx;
}

/** Reach of an attack in px: the damage range scaled by the same factor as `worldToPx`. */
export function reachPx(
  config: Pick<UnknownOpponentConfig, 'arenaWidth' | 'attacks' | 'entityRangeMultiplier' | 'entityWindupIncrease'>,
  phase: EnemyPhase,
  kind: AttackKind,
  widthPx: number,
  side: 'player' | 'enemy' = 'enemy',
): number {
  const range = side === 'enemy' ? effectiveAttack(config, phase, kind).range : config.attacks[kind].range;
  return (range / config.arenaWidth) * widthPx;
}

/**
 * Height above the ground in px of a fighter whose simulated `y` is in sub-units. It uses the same scale as
 * `worldToPx` (`y / physicsScale` arena units), so vertical and horizontal distances share one unit.
 */
export function heightToPx(
  ySubUnits: number | undefined,
  config: Pick<UnknownOpponentConfig, 'arenaWidth' | 'physicsScale'>,
  widthPx: number,
): number {
  if (typeof ySubUnits !== 'number' || !(ySubUnits > 0)) return 0;
  return worldToPx(ySubUnits / config.physicsScale, config, widthPx);
}

export function phaseDisplayName(phase: EnemyPhase): string {
  return PHASE_NAMES[phase];
}

/** Phase name in a language (English names are the original `PHASE_NAMES`; Spanish comes from `uoText.ts`). */
export function localizedPhaseName(phase: EnemyPhase, language?: UoLanguage): string {
  return language === 'es' ? uoText('es').phaseNames[phase] : PHASE_NAMES[phase];
}

export function hudText(state: Readonly<UnknownOpponentState>, language?: UoLanguage): {
  player: string;
  opponent: string;
  score: string;
  phase: string;
} {
  return {
    player: `${uoText(language).player} ${state.player.health}`,
    opponent: `${opponentLabelText(state.label, language)} ${state.enemy.health}`,
    score: `${state.score} / 100`,
    phase: localizedPhaseName(state.enemyPhase, language),
  };
}

/** Core silhouette rectangle of a fighter in px (feet at `floorY`, centered at `cx`). Effects never cover it. */
export function fighterCoreRectPx(cx: number, floorY: number, figH: number): Rect {
  return { x: cx - 0.15 * figH, y: floorY - figH, w: 0.3 * figH, h: figH };
}

// ---------------------------------------------------------------------------
// Drawing helpers
// ---------------------------------------------------------------------------

interface Placement {
  fighter: Fighter;
  side: 'player' | 'enemy';
  cx: number;
  /** Feet position: the ground line raised by the simulated height `y`. */
  floorY: number;
  /** Committed attack range in arena units (spec first, config fallback for legacy instances), 0 without an attack. */
  rangeWorld: number;
  /** Reach in px of the fighter's current attack (0 without an attack). */
  reach: number;
}

function text(
  ctx: Canvas2DLike,
  s: string,
  x: number,
  y: number,
  font: string,
  color: string,
  align: 'left' | 'center' | 'right' = 'center',
  maxWidth?: number,
): void {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (maxWidth === undefined) ctx.fillText(s, x, y);
  else ctx.fillText(s, x, y, maxWidth);
}

function line(ctx: Canvas2DLike, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function placementFor(
  fighter: Fighter,
  side: 'player' | 'enemy',
  ctx: { cfg: RenderConfig; w: number; floorY: number; phase: EnemyPhase },
): Placement {
  // The committed spec range (damage.ts center distance) wins; legacy instances fall back to the config.
  let rangeWorld = 0;
  if (fighter.attack !== undefined) {
    rangeWorld =
      fighter.attack.spec !== undefined
        ? fighter.attack.spec.range
        : side === 'enemy'
          ? effectiveAttack(ctx.cfg, ctx.phase, fighter.attack.kind).range
          : ctx.cfg.attacks[fighter.attack.kind].range;
  }
  return {
    fighter,
    side,
    cx: worldToPx(fighter.x, ctx.cfg, ctx.w),
    floorY: ctx.floorY - heightToPx(fighter.y, ctx.cfg, ctx.w),
    rangeWorld,
    reach: worldToPx(rangeWorld, ctx.cfg, ctx.w),
  };
}

/** Draws one fighter with the sprite module. The pose comes from the simulation state only. */
function drawFighter(
  ctx: Canvas2DLike,
  p: Placement,
  appearance: EnemyAppearance,
  state: Readonly<UnknownOpponentState>,
  cfg: RenderConfig,
  w: number,
): void {
  const pose = fighterPose(p.fighter, p.side, state.session);
  const committed = p.fighter.attack?.spec;
  const spec =
    committed !== undefined
      ? { range: committed.range, bandMin: committed.bandMin, bandMax: committed.bandMax }
      : p.fighter.attack !== undefined
        ? { range: p.rangeWorld, bandMin: 0, bandMax: cfg.fighterHeight }
        : undefined;
  const geometry = spriteGeometry(pose.pose, pose.variant, appearance, p.fighter.facing, spriteMetrics(cfg, w, spec));
  drawFighterSprite(ctx, p.cx, p.floorY, geometry, appearance.palette);
}

/** Marker above a fighter: telegraph label, RECOVERY, BLOCK. Returns the protected rectangle, or null. */
function drawMarker(
  ctx: Canvas2DLike,
  p: Placement,
  figH: number,
  state: Readonly<UnknownOpponentState>,
): Rect | null {
  const fighter = p.fighter;
  const enemyBlock = p.side === 'enemy' && isEnemyBlockActive(state);
  const topY = Math.max(HUD_BAND_PX + 8, p.floorY - 0.95 * figH - 12);
  let label: string | null = null;
  let color: string = COLORS.telegraph;
  if (fighter.mode === 'windup' && fighter.attack !== undefined) {
    // The enemy telegraphs its vertical category (STANDARD, LOW, HIGH). The player shows its attack kind.
    label =
      p.side === 'enemy'
        ? CATEGORY_LABELS[fighter.attack.spec?.category ?? 'standard']
        : fighter.attack.kind === 'quick'
          ? 'QUICK'
          : 'HEAVY';
  } else if (p.side === 'enemy' && fighter.mode === 'recovery') {
    label = 'RECOVERY';
    color = COLORS.recovery;
  } else if (enemyBlock) {
    label = 'BLOCK';
    color = COLORS.enemyShield;
  }
  if (label === null) return null;
  text(ctx, label, p.cx, topY, 'bold 13px monospace', color);
  const wPx = label.length * 8 + 8;
  return { x: p.cx - wPx / 2, y: topY - 9, w: wPx, h: 18 };
}

/** Reach indicator on the floor, from the attacker center to center + facing * reach. */
function drawReachLine(ctx: Canvas2DLike, cx: number, floorY: number, facing: 1 | -1, reach: number): void {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = REACH_COLOR;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  line(ctx, cx, floorY - 3, cx + facing * reach, floorY - 3);
  ctx.restore();
}

/** Vertical extent in px of an attack band above the ground line: `[floorY - bandMax, floorY - bandMin]`. */
export function bandRectPx(
  spec: Pick<AttackSpec, 'bandMin' | 'bandMax' | 'range'>,
  config: Pick<UnknownOpponentConfig, 'arenaWidth'>,
  widthPx: number,
  floorY: number,
  cx: number,
  facing: 1 | -1,
): { x: number; y: number; w: number; h: number } {
  const reach = worldToPx(spec.range, config, widthPx);
  const top = Math.max(HUD_BAND_PX, floorY - worldToPx(spec.bandMax, config, widthPx));
  const bottom = floorY - worldToPx(spec.bandMin, config, widthPx);
  return { x: facing === 1 ? cx : cx - reach, y: top, w: reach, h: Math.max(0, bottom - top) };
}

/** Constant-alpha shading of the vertical band an enemy attack can hit, over its horizontal reach. */
function drawBand(
  ctx: Canvas2DLike,
  spec: AttackSpec,
  config: RenderConfig,
  widthPx: number,
  floorY: number,
  cx: number,
  facing: 1 | -1,
): Rect {
  const r = bandRectPx(spec, config, widthPx, floorY, cx, facing);
  const color = spec.category === 'low' ? COLORS.bandLow : spec.category === 'high' ? COLORS.bandHigh : COLORS.bandStandard;
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = color;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.strokeRect(r.x, r.y, r.w, r.h);
  ctx.restore();
  return r;
}

function drawOverlay(ctx: Canvas2DLike, w: number, h: number, alpha: number): void {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = COLORS.overlay;
  ctx.fillRect(0, HUD_BAND_PX, w, h - HUD_BAND_PX);
  ctx.globalAlpha = 1;
}

function drawBar(ctx: Canvas2DLike, x: number, y: number, w: number, h: number, frac: number, color: string): void {
  ctx.fillStyle = COLORS.barBack;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, Math.max(0, Math.min(1, frac)) * w, h);
  ctx.strokeStyle = COLORS.hudDivider;
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, w, h);
}

function drawHud(
  ctx: Canvas2DLike,
  state: Readonly<UnknownOpponentState>,
  view: UoRenderView,
  cfg: RenderConfig,
): void {
  const w = view.widthPx;
  const t = hudText(state, view.language);
  const tx = uoText(view.language);
  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.hud;
  ctx.fillRect(0, 0, w, HUD_BAND_PX);
  ctx.fillStyle = COLORS.hudDivider;
  ctx.fillRect(0, HUD_BAND_PX - 1, w, 1);

  const barW = Math.round(w * 0.34);
  text(ctx, t.player, 12, 14, 'bold 14px monospace', COLORS.playerBar, 'left');
  text(ctx, t.opponent, w - 12, 14, 'bold 14px monospace', state.label === 'YOU' ? COLORS.reflection : COLORS.enemyBar, 'right');
  drawBar(ctx, 12, 26, barW, 12, state.player.health / MAX_HEALTH, COLORS.playerBar);
  drawBar(ctx, w - 12 - barW, 26, barW, 12, state.enemy.health / MAX_HEALTH, state.label === 'YOU' ? COLORS.reflection : COLORS.enemyBar);
  text(ctx, t.score, w / 2, 14, 'bold 14px monospace', COLORS.text);
  text(ctx, t.phase, w / 2, 32, 'bold 13px monospace', COLORS.dim);

  // Status line: the reveal message has priority, then the status message.
  if (isRevealMessageVisible(state)) {
    text(ctx, tx.revealMessage, w / 2, 54, 'bold 18px monospace', COLORS.reflection, 'center', w - 24);
  } else if (view.statusMessage !== undefined && view.statusMessage.length > 0) {
    text(ctx, view.statusMessage, w / 2, 54, '14px monospace', COLORS.text, 'center', w - 24);
  }
  if (isRevealActive(state)) {
    const bw = Math.round(w * 0.5);
    drawBar(ctx, (w - bw) / 2, 68, bw, 4, revealProgress(state, cfg), COLORS.reflection);
  }
  // Counter_Window: a text indicator plus a small bar of the Ticks left, near the player's health.
  if (state.counterTicksLeft > 0 && state.session === 'playing') {
    text(ctx, tx.counter, 12, 50, 'bold 13px monospace', COLORS.counter, 'left');
    drawBar(ctx, 12, 60, 80, 6, state.counterTicksLeft / cfg.counterWindowTicks, COLORS.counter);
  }
}

// ---------------------------------------------------------------------------
// Victory and defeat overlays
// ---------------------------------------------------------------------------

let photoCache: readonly PhotoRect[] | null = null;

/** Deterministic procedural photograph, built once (a pure memo of a seeded generator). */
function proceduralPhoto(): readonly PhotoRect[] {
  if (photoCache === null) photoCache = photographPixels();
  return photoCache;
}

interface RewardSlot {
  photo: 'procedural' | 'image' | 'none';
  caption: string | null;
  devLabel: string | null;
  clue: string | null;
}

function canDrawImage(ctx: Canvas2DLike, presentation: UoPresentationInput | undefined): boolean {
  return presentation?.photographImage !== undefined && typeof ctx.drawImage === 'function';
}

/** What the victory shows as the reward: from `rewardView` when `rewardInput` is supplied, else the legacy `reward`. */
function resolveReward(ctx: Canvas2DLike, view: UoRenderView): RewardSlot {
  const presentation = view.presentation;
  const input = presentation?.rewardInput;
  const imageReady = canDrawImage(ctx, presentation);
  if (input !== undefined) {
    const rv = rewardView(input);
    if (rv.kind === 'procedural-placeholder') {
      return { photo: 'procedural', caption: rv.caption, devLabel: rv.devOnlyLabel, clue: rv.clue?.text ?? null };
    }
    if (rv.kind === 'configured') {
      if (imageReady) return { photo: 'image', caption: rv.caption, devLabel: null, clue: rv.clue?.text ?? null };
      // No image to draw: a development context shows the labelled procedural stand-in, production shows nothing.
      if (input.devMode || input.standalone) {
        return { photo: 'procedural', caption: rv.caption, devLabel: DEV_PLACEHOLDER_LABEL, clue: rv.clue?.text ?? null };
      }
      return { photo: 'none', caption: rv.caption, devLabel: null, clue: null };
    }
    return { photo: 'none', caption: rv.caption, devLabel: null, clue: null };
  }
  const legacy = view.reward;
  if (legacy === undefined) return { photo: 'none', caption: null, devLabel: null, clue: null };
  if (legacy.kind === 'placeholder') {
    return { photo: 'procedural', caption: legacy.text, devLabel: DEV_PLACEHOLDER_LABEL, clue: null };
  }
  if (legacy.kind === 'photograph' && imageReady) return { photo: 'image', caption: legacy.text, devLabel: null, clue: null };
  return { photo: 'none', caption: legacy.text, devLabel: null, clue: null };
}

/** Thin dark tear strips with a small bounded horizontal shift. Only below the HUD band. Constant alpha. */
function drawTearBars(ctx: Canvas2DLike, w: number, h: number, amount: number, maxAmount: number, color: string): void {
  if (!(amount > 0) || !(maxAmount > 0)) return;
  const arenaH = h - HUD_BAND_PX;
  const n = Math.max(1, Math.round((6 * amount) / maxAmount));
  const shift = Math.round((DEFAULT_SHARED_LIMITS.maxDisplacementPx * amount) / maxAmount);
  ctx.save();
  for (let i = 0; i < n; i += 1) {
    const y = HUD_BAND_PX + Math.floor((((i * 53 + 17) % 97) / 97) * Math.max(0, arenaH - 6));
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = COLORS.overlay;
    ctx.fillRect(0, y, w, 4);
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = color;
    ctx.fillRect(i % 2 === 0 ? shift : -shift, y, w, 2);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawVictory(ctx: Canvas2DLike, state: Readonly<UnknownOpponentState>, view: UoRenderView): void {
  const w = view.widthPx;
  const h = view.heightPx;
  const arenaH = h - HUD_BAND_PX;
  const pres = view.presentation;
  const elapsed = pres?.victoryElapsedMs;
  const tl = victoryTimeline(elapsed ?? 0, {
    skipped: pres?.skipped === true || elapsed === undefined,
    reducedMotion: view.settings.reducedMotion,
    reducedDistortion: view.settings.reducedDistortion,
  });

  drawOverlay(ctx, w, h, tl.darken);
  drawTearBars(ctx, w, h, tl.distortAmount, MAX_VICTORY_DISTORT, COLORS.recovery);
  if (!tl.textVisible && tl.photoAlpha <= 0) return;

  // Backing panel keeps the text readable over the lighter hold darkening.
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = COLORS.overlay;
  ctx.fillRect(w * 0.06, HUD_BAND_PX + 6, w * 0.88, arenaH - 12);
  ctx.globalAlpha = 1;

  const reward = resolveReward(ctx, view);
  const tx = uoText(view.language);
  let ph = arenaH * 0.36;
  let pw = ph * 1.5;
  if (pw > w * 0.6) {
    pw = w * 0.6;
    ph = pw / 1.5;
  }
  const px = (w - pw) / 2;
  const py = HUD_BAND_PX + arenaH * 0.23;

  if (tl.textVisible) {
    text(ctx, tx.victoryTitle, w / 2, HUD_BAND_PX + arenaH * 0.09, 'bold 22px monospace', COLORS.playerShield, 'center', w - 24);
    text(ctx, `${tx.scoreLabel}: ${state.score} / 100`, w / 2, HUD_BAND_PX + arenaH * 0.17, '16px monospace', COLORS.text);
  }

  if (reward.photo !== 'none' && tl.photoAlpha > 0) {
    ctx.globalAlpha = tl.photoAlpha;
    ctx.fillStyle = '#e8e0d0';
    ctx.fillRect(px - 3, py - 3, pw + 6, ph + 6);
    ctx.globalAlpha = 1;
    if (reward.photo === 'image') {
      const image = pres?.photographImage;
      if (image !== undefined && typeof ctx.drawImage === 'function') {
        ctx.globalAlpha = tl.photoAlpha;
        ctx.drawImage(image, px, py, pw, ph);
        ctx.globalAlpha = 1;
      }
    } else {
      // The PhotoContext fillStyle type is narrower than Canvas2DLike; the drawn values are plain CSS strings.
      drawPhotograph(ctx as unknown as PhotoContext, { x: px, y: py, w: pw, h: ph }, proceduralPhoto(), tl.photoAlpha);
    }
  }

  if (tl.textVisible) {
    let y = py + ph + 16;
    if (reward.caption !== null) {
      text(ctx, reward.caption, w / 2, y, '12px monospace', COLORS.dim, 'center', w - 24);
      y += 16;
    }
    if (reward.devLabel !== null) {
      text(ctx, reward.devLabel, w / 2, y, 'bold 12px monospace', COLORS.telegraph, 'center', w - 24);
      y += 16;
    }
    if (reward.clue !== null) {
      text(ctx, reward.clue, w / 2, y, '12px monospace', COLORS.recovery, 'center', w - 24);
    }
    if (tl.stage === 'hold') {
      text(ctx, tx.returnHint, w / 2, HUD_BAND_PX + arenaH * 0.95, '12px monospace', COLORS.dim, 'center', w - 24);
    }
  }
}

function drawDefeat(ctx: Canvas2DLike, state: Readonly<UnknownOpponentState>, view: UoRenderView): void {
  const w = view.widthPx;
  const h = view.heightPx;
  const mid = HUD_BAND_PX + (h - HUD_BAND_PX) / 2;
  const pres = view.presentation;
  const elapsed = pres?.defeatElapsedMs;
  const dl = defeatTimeline(elapsed ?? 0, {
    skipped: pres?.skipped === true || elapsed === undefined,
    reducedMotion: view.settings.reducedMotion,
    reducedDistortion: view.settings.reducedDistortion,
  });
  const tx = uoText(view.language);
  drawOverlay(ctx, w, h, 0.8);
  drawTearBars(ctx, w, h, dl.corruptionAmount, MAX_DEFEAT_CORRUPTION, COLORS.entity);
  text(ctx, tx.defeatTitle, w / 2, mid - 36, 'bold 24px monospace', COLORS.entity, 'center', w - 24);
  text(ctx, tx.defeatSubtitle, w / 2, mid - 6, 'bold 16px monospace', COLORS.dim, 'center', w - 24);
  if (dl.showScore) text(ctx, `${tx.scoreLabel}: ${state.score} / 100`, w / 2, mid + 22, '16px monospace', COLORS.text);
  text(ctx, tx.defeatHint, w / 2, mid + 50, '12px monospace', COLORS.dim, 'center', w - 24);
}

function drawScreens(ctx: Canvas2DLike, state: Readonly<UnknownOpponentState>, view: UoRenderView): void {
  const w = view.widthPx;
  const h = view.heightPx;
  const mid = HUD_BAND_PX + (h - HUD_BAND_PX) / 2;
  const tx = uoText(view.language);
  if (state.session === 'ready') {
    drawOverlay(ctx, w, h, 0.8);
    // The long hint is wrapped (the 600 px canvas fits about 68 characters at 14px monospace).
    const hintLines = wrapHint(tx.controlsHint, w - 24, 14);
    const hintTop = mid - 8 - (hintLines.length - 1) * 6;
    text(ctx, tx.title, w / 2, hintTop - 26, 'bold 26px monospace', COLORS.text, 'center', w - 24);
    hintLines.forEach((line, i) => {
      text(ctx, line, w / 2, hintTop + i * 17, '14px monospace', COLORS.dim, 'center', w - 24);
    });
    text(ctx, tx.pressEnter, w / 2, hintTop + (hintLines.length - 1) * 17 + 30, 'bold 16px monospace', COLORS.telegraph, 'center', w - 24);
  } else if (state.session === 'won') {
    drawVictory(ctx, state, view);
  } else if (state.session === 'lost') {
    drawDefeat(ctx, state, view);
  } else if (view.paused === true) {
    drawOverlay(ctx, w, h, 0.6);
    text(ctx, tx.paused, w / 2, mid, 'bold 24px monospace', COLORS.text);
  }
}

/** Draws one full frame. Idempotent for the same arguments (reduced motion: identical across timeMs). */
export function renderUnknownOpponent(
  ctx: Canvas2DLike,
  state: Readonly<UnknownOpponentState>,
  view: UoRenderView,
  config: Readonly<UnknownOpponentConfig> = DEFAULT_UNKNOWN_OPPONENT_CONFIG,
): void {
  const w = view.widthPx;
  const h = view.heightPx;
  const arenaH = h - HUD_BAND_PX;
  const floorY = HUD_BAND_PX + arenaH * FLOOR_FRACTION;
  // Drawn height equals the simulated hit-box height, in the same px scale as the horizontal axis.
  const figH = worldToPx(config.fighterHeight, config, w);
  const { reducedMotion, reducedDistortion } = view.settings;
  const calm = reducedMotion || reducedDistortion;
  const phase = state.enemyPhase;
  const terminal = state.session === 'won' || state.session === 'lost';
  const reveal = revealProgress(state, config);

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  // Presentation only: hard pixel edges for images and sprites. Contexts without the property are left alone.
  if ('imageSmoothingEnabled' in ctx) ctx.imageSmoothingEnabled = false;

  // 1) Environment (arena only).
  drawEnvironment(
    ctx,
    environmentModel(phase, view.corruptionLevel, view.timeMs, { reducedMotion, reducedDistortion }, reveal),
    { widthPx: w, heightPx: h },
  );

  // 2) Fighters.
  const base = { cfg: config, w, floorY, phase };
  const player = placementFor(state.player, 'player', base);
  const enemy = placementFor(state.enemy, 'enemy', base);
  const enemyLook = enemyAppearance(state, { timeMs: view.timeMs, reducedMotion: calm, reducedDistortion, config });
  drawFighter(ctx, player, playerAppearance(), state, config, w);
  drawFighter(ctx, enemy, enemyLook, state, config, w);

  // 3) Indicators (kept unchanged in meaning). Every drawn indicator area is recorded as a protected rectangle.
  const protectedRects: Rect[] = [
    { x: 0, y: 0, w, h: HUD_BAND_PX },
    fighterCoreRectPx(player.cx, player.floorY, figH),
    fighterCoreRectPx(enemy.cx, enemy.floorY, figH),
  ];
  const enemySpec = enemy.fighter.attack?.spec;
  if (enemy.fighter.mode === 'windup' && enemySpec !== undefined) {
    protectedRects.push(drawBand(ctx, enemySpec, config, w, floorY, enemy.cx, enemy.fighter.facing));
  }
  for (const f of [player, enemy]) {
    if (f.fighter.mode === 'windup' && f.fighter.attack !== undefined) {
      drawReachLine(ctx, f.cx, floorY, f.fighter.facing, f.reach);
      const x0 = f.fighter.facing === 1 ? f.cx : f.cx - f.reach;
      protectedRects.push({ x: x0, y: floorY - 6, w: f.reach, h: 8 });
    }
  }
  // Ground marker under an airborne fighter, so the jump height reads against the floor.
  for (const f of [player, enemy]) {
    if (f.fighter.airborne === true || f.floorY < floorY) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = f.side === 'player' ? COLORS.player : COLORS[phase];
      ctx.lineWidth = 2;
      line(ctx, f.cx - 14, floorY + 3, f.cx + 14, floorY + 3);
      ctx.restore();
      protectedRects.push({ x: f.cx - 14, y: floorY + 1, w: 28, h: 4 });
    }
  }
  for (const f of [player, enemy]) {
    const marker = drawMarker(ctx, f, figH, state);
    if (marker !== null) protectedRects.push(marker);
  }
  // Batch 08-A.1: a pending Dodge_Reward shows a constant "DODGE!" label near the player (no flash, no time
  // dependence, so it is also safe with reduced distortion). The COUNTER indicator takes over once the window opens.
  if (state.pendingDodgeReward === true && state.session === 'playing') {
    const labelY = Math.max(HUD_BAND_PX + 8, player.floorY - 1.05 * figH);
    text(ctx, uoText(view.language).dodge, player.cx, labelY, 'bold 14px monospace', COLORS.counter);
    protectedRects.push({ x: player.cx - 38, y: labelY - 10, w: 76, h: 20 });
  }

  // 4) Horror effects, clipped to the arena, never over the protected rectangles.
  const transition = transitionProgress(state, config);
  const events: HorrorEvents = {
    transitionProgress: transition,
    revealActive: isRevealActive(state),
    revealProgress: reveal,
    ...(view.heavyImpactAtMs !== undefined ? { heavyImpactAtMs: view.heavyImpactAtMs } : {}),
  };
  const effects = horrorEffectsModel(
    phase,
    view.corruptionLevel,
    view.timeMs,
    events,
    { reducedMotion, reducedDistortion },
    fighterCoreRectPx(enemy.cx, enemy.floorY, figH),
  );
  drawHorrorEffects(ctx, effects, { x: 0, y: HUD_BAND_PX, w, h: arenaH }, protectedRects);

  // Optional plain controls hint under the floor line (the cabinet control panel normally shows the controls).
  if (state.session === 'playing' && view.showControlsHint === true) {
    text(ctx, uoText(view.language).controlsHint, w / 2, floorY + 16, '11px monospace', COLORS.dim, 'center', w - 24);
  }

  // 5) Phase transition banner with its progress (constant alpha, no flashing).
  if (state.transition !== null && state.session === 'playing') {
    const next = ENEMY_PHASES[ENEMY_PHASES.indexOf(phase) + 1];
    if (next !== undefined) {
      const by = HUD_BAND_PX + arenaH * 0.14;
      text(ctx, localizedPhaseName(next, view.language), w / 2, by, 'bold 22px monospace', COLORS[next], 'center', w - 24);
      const bw = Math.round(w * 0.4);
      drawBar(ctx, (w - bw) / 2, by + 18, bw, 6, transition, COLORS[next]);
    }
  }

  // Narrative subtitle strip at the bottom of the arena (the terminal screens carry their own text).
  if (!terminal && view.narrativeLine !== undefined && view.narrativeLine.length > 0) {
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = COLORS.overlay;
    ctx.fillRect(0, h - 22, w, 22);
    ctx.globalAlpha = 1;
    text(ctx, view.narrativeLine, w / 2, h - 11, '13px monospace', COLORS.text, 'center', w - 24);
  }

  // 6) Ready, paused, victory, and defeat screens.
  drawScreens(ctx, state, view);
  ctx.restore();
  // 7) The HUD band is drawn last and is never covered.
  drawHud(ctx, state, view, config);
}
