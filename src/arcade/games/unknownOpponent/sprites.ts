/**
 * UNKNOWN OPPONENT pixel-art fighters and phase transformations (Batch 08-B, tasks 4.26 and 4.33).
 *
 * Pure module: no DOM, no React, no clocks (time is passed in), no randomness, no storage, no external assets.
 * All art is an original procedural silhouette made of filled rectangles on a 4 px grid: hair, head, face, neck,
 * open jacket over a shirt, belt, jeans, sneakers, arms with hands. There is no gore: the defeat pose is a
 * kneeling collapse.
 *
 * DESIGN
 *   - `fighterPose` derives one pose from the simulation only (mode, committed attack, airborne flag, session
 *     status). Impact poses exist ONLY while the mode is `active`, so Windup and Recovery never show an impact frame.
 *   - `enemyAppearance` derives the phase look (face, limb length, palette, anatomy, morph to the player, posture
 *     twist). The anatomy numbers come from `UO_PRESENTATION_CONFIG.anatomy` and are interpolated with the existing
 *     `transitionProgress` (Stranger to Anomaly, Anomaly to Entity) and `revealProgress` (Entity to Reflection).
 *   - `spriteGeometry` returns rects in fighter-local px: x from the fighter centre (positive = in front of the
 *     fighter), y from the floor line (negative = up). `facing` -1 mirrors the whole figure.
 *   - ATTACK ALIGNMENT: an impact pose draws one attack limb from the fighter centre to exactly
 *     `attackReachPx(spec, scale)` px in front, inside the committed vertical band
 *     (LOW near the floor sweep, STANDARD at the torso, HIGH above the standing height). The renderer reach line is
 *     `(range / arenaWidth) * widthPx`, that is `range * scale` with `scale = widthPx / arenaWidth` (`spriteScale`).
 *     The two forms differ only by floating point rounding. Decorative parts (claw prongs) stay inside that reach.
 *     The anatomy never changes the attack limb, its thickness, its band, or the reach.
 *   - IDLE FOOTPRINT: in the idle pose every limb rect (arms, hands, fingers) is clamped to the horizontal extent of
 *     the fighter core rectangle (`fighterCoreRectPx`, half width 0.15 of the standing height, snapped to the grid).
 *   - REFLECTION: when `morphToPlayer` is 1 the reflection enemy has Leo's exact body geometry and palette; only the
 *     face rects (black eyes, broken grin) and the optional pixel-break specks differ.
 *
 * REVEAL TIMELINE (within the existing revealTicks, revealProgress bands, no duration change)
 *   collapse  (0 to 1/3, 0 to 1000 ms at 180 ticks): the Entity anatomy starts collapsing toward Leo.
 *   restore   (1/3 to 2/3):                         Leo's human proportions come back with a normal face.
 *   recognize (2/3 to 1):                           hollow black eyes, then the broken smile.
 *
 * Everything here is presentation. Nothing reads or changes the engine state.
 */

import type { SessionState } from '../../shared/session';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG, ENEMY_PHASES, effectiveAttack } from './config';
import type { AttackCategory, AttackSpec, EnemyPhase, Fighter, UnknownOpponentConfig, UnknownOpponentState } from './config';
import { revealProgress, transitionProgress } from './engine';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';
import type { AnatomyParams, FaceMode, LookColors } from './presentationConfig';

const ANATOMY = UO_PRESENTATION_CONFIG.anatomy;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type FighterPose =
  | 'idle'
  | 'move'
  | 'quickWindup'
  | 'quickImpact'
  | 'heavyWindup'
  | 'heavyImpact'
  | 'block'
  | 'hit'
  | 'recovery'
  | 'jump'
  | 'land'
  | 'victory'
  | 'defeat';

export const FIGHTER_POSES: readonly FighterPose[] = Object.freeze([
  'idle',
  'move',
  'quickWindup',
  'quickImpact',
  'heavyWindup',
  'heavyImpact',
  'block',
  'hit',
  'recovery',
  'jump',
  'land',
  'victory',
  'defeat',
] as FighterPose[]);

/** Attack variant of a pose: the committed attack category (`standard`, `low`, `high`). */
export type PoseVariant = AttackCategory;

export interface PoseResult {
  pose: FighterPose;
  variant: PoseVariant;
}

export function isImpactPose(pose: FighterPose): boolean {
  return pose === 'quickImpact' || pose === 'heavyImpact';
}

/** Color roles of a sprite. Each garment has a base, a darker, and (jacket, jeans) a lighter shade. */
export type SpriteRole =
  | 'skin'
  | 'skinShade'
  | 'hair'
  | 'jacket'
  | 'jacketDark'
  | 'jacketLight'
  | 'shirt'
  | 'shirtDark'
  | 'pants'
  | 'pantsDark'
  | 'pantsLight'
  | 'belt'
  | 'shoe'
  | 'sole'
  | 'accent'
  | 'face'
  | 'void';
export type SpritePalette = Readonly<Record<SpriteRole, string>>;

export interface SpriteRect {
  /** Left edge in px from the fighter centre (already mirrored for facing -1). */
  x: number;
  /** Top edge in px from the floor line (negative is up). */
  y: number;
  w: number;
  h: number;
  role: SpriteRole;
  /** `attack` marks the limb that carries the committed attack reach. `speck` is a Reflection pixel-break speck. */
  part: 'body' | 'limb' | 'attack' | 'face' | 'speck';
  /** Optional alpha 0..1 (face features fade with `faceVisibility`). */
  alpha?: number;
}

export interface SpriteGeometry {
  pose: FighterPose;
  variant: PoseVariant;
  facing: 1 | -1;
  rects: readonly SpriteRect[];
  /** Signed px from the centre to the attack tip (`facing * reach`), `null` outside impact poses. */
  attackTipPx: number | null;
}

export interface EnemyAppearance {
  phase: EnemyPhase;
  /** 0..1 visibility of the face features. */
  faceVisibility: number;
  /** Arm length multiplier (Entity: the effective reach ratio). */
  limbScale: number;
  /** 0..1 blend toward the player look (Reflection reveal). */
  morphToPlayer: number;
  /** 0..1 progress of the running phase transition (0 when none). */
  transitionProgress: number;
  /** Unnatural idle offset in -1..1 (Anomaly only, 0 in reduced motion). */
  postureTwist: number;
  palette: SpritePalette;
  /** Body proportions and face mode, interpolated between phases (task 4.33). */
  anatomy: AnatomyParams;
  /** Number of pixel-break specks around the Reflection (0 outside the recognise stage or in reduced distortion). */
  specks: number;
  /** 0..2 deterministic speck position step (0 in reduced motion or without a time). */
  speckPhase: number;
}

export interface AppearanceOptions {
  /** Time in ms, passed in by the caller. Without it the posture twist is 0. */
  timeMs?: number;
  reducedMotion?: boolean;
  /** Hides the pixel-break specks. */
  reducedDistortion?: boolean;
  config?: SpriteConfig;
}

export interface SpriteMetrics {
  /** Canvas px per arena unit (`widthPx / arenaWidth`). */
  scale: number;
  /** Standing height in arena units. */
  fighterHeight: number;
  /** Committed attack spec, used by impact poses. */
  spec?: Pick<AttackSpec, 'range' | 'bandMin' | 'bandMax'>;
  /** Pixel grid size, default 4. */
  pixel?: number;
}

export interface SpriteDrawOptions {
  /** Global alpha 0..1, default 1. */
  alpha?: number;
}

/** Minimal Canvas 2D surface used by `drawFighterSprite` (fillStyle, globalAlpha, fillRect only). */
export interface SpriteCanvasLike {
  fillStyle: string | object;
  globalAlpha?: number;
  fillRect(x: number, y: number, w: number, h: number): void;
}

export type SpriteConfig = Pick<
  UnknownOpponentConfig,
  | 'attacks'
  | 'entityRangeMultiplier'
  | 'entityWindupIncrease'
  | 'phaseThresholds'
  | 'revealTicks'
  | 'transitionTicks'
>;

/** What `spriteGeometry` needs from an appearance. The anatomy parts are optional and default to Leo. */
export type GeometryAppearance = Pick<EnemyAppearance, 'faceVisibility' | 'limbScale' | 'postureTwist'> &
  Partial<Pick<EnemyAppearance, 'anatomy' | 'specks' | 'speckPhase'>>;

export const SPRITE_PIXEL = 4;

// ---------------------------------------------------------------------------
// Reveal stages
// ---------------------------------------------------------------------------

/** Visual stage of the Reveal_Event, derived from `revealProgress`. */
export type RevealStage = 'collapse' | 'restore' | 'recognize';

/** `revealProgress` below this value is the `collapse` stage (0 to 1000 ms of 3000 ms). */
export const REVEAL_COLLAPSE_END = 1 / 3;
/** `revealProgress` below this value (and from the collapse end) is the `restore` stage (1000 to 2000 ms). */
export const REVEAL_RESTORE_END = 2 / 3;

/**
 * Stage of the Reveal_Event for a 0..1 `revealProgress`. Boundaries are inclusive at the start of the next stage:
 * `p < 1/3` is `collapse`, `1/3 <= p < 2/3` is `restore`, `p >= 2/3` is `recognize`. Values below 0 and non-finite
 * values count as 0, values above 1 count as 1. Pure.
 */
export function revealStage(progress: number): RevealStage {
  const p = Number.isFinite(progress) ? progress : 0;
  if (p < REVEAL_COLLAPSE_END) return 'collapse';
  if (p < REVEAL_RESTORE_END) return 'restore';
  return 'recognize';
}

// ---------------------------------------------------------------------------
// Pose selection
// ---------------------------------------------------------------------------

/**
 * One pose from the simulation. Terminal states win: in `won` the player celebrates and the enemy is defeated,
 * in `lost` the reverse. Impact poses appear only in mode `active`. The variant is the committed attack category.
 */
export function fighterPose(
  fighter: Pick<Fighter, 'mode' | 'attack' | 'airborne'> & Partial<Pick<Fighter, 'y'>>,
  side: 'player' | 'enemy',
  status: SessionState,
): PoseResult {
  if (status === 'won') return { pose: side === 'player' ? 'victory' : 'defeat', variant: 'standard' };
  if (status === 'lost') return { pose: side === 'player' ? 'defeat' : 'victory', variant: 'standard' };

  const attack = fighter.attack;
  const variant: PoseVariant = attack?.spec?.category ?? 'standard';
  const heavy = (attack?.spec?.kind ?? attack?.kind) === 'heavy';
  const inAir = fighter.airborne === true || (fighter.y ?? 0) > 0;

  switch (fighter.mode) {
    case 'hitstun':
      return { pose: 'hit', variant: 'standard' };
    case 'blocking':
      return { pose: 'block', variant: 'standard' };
    case 'windup':
      return { pose: heavy ? 'heavyWindup' : 'quickWindup', variant };
    case 'active':
      return { pose: heavy ? 'heavyImpact' : 'quickImpact', variant };
    case 'recovery':
      return { pose: 'recovery', variant: 'standard' };
    case 'landing':
      return { pose: 'land', variant: 'standard' };
    case 'moving':
      return { pose: inAir ? 'jump' : 'move', variant: 'standard' };
    case 'idle':
    default:
      return { pose: inAir ? 'jump' : 'idle', variant: 'standard' };
  }
}

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

function parseHex(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(r: number, g: number, b: number): string {
  const c = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** Linear blend of two `#rrggbb` colors. Returns `a` unchanged at t <= 0 and `b` unchanged at t >= 1. */
export function lerpHex(a: string, b: string, t: number): string {
  if (!(t > 0)) return a;
  if (t >= 1) return b;
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  return toHex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}

function shade(hex: string, factor: number): string {
  const [r, g, b] = parseHex(hex);
  return toHex(r * factor, g * factor, b * factor);
}

const FACE_COLOR = '#0b0b10';
const VOID_COLOR = '#000000';

/** One palette from a jacket color, an accent and a look (skin, hair, shirt, trousers, shoes). */
function buildPalette(jacket: string, accent: string, look: LookColors): SpritePalette {
  return Object.freeze({
    skin: look.skin,
    skinShade: shade(look.skin, 0.75),
    hair: look.hair,
    jacket,
    jacketDark: shade(jacket, 0.7),
    jacketLight: shade(jacket, 1.25),
    shirt: look.shirt,
    shirtDark: shade(look.shirt, 0.75),
    pants: look.pants,
    pantsDark: shade(look.pants, 0.7),
    pantsLight: shade(look.pants, 1.3),
    belt: look.belt,
    shoe: look.shoe,
    sole: look.sole,
    accent,
    face: FACE_COLOR,
    void: VOID_COLOR,
  });
}

/** Palette of an enemy phase. The jacket is the phase `enemyBody`. The Reflection starts from the Entity look. */
function phasePalette(phase: EnemyPhase): SpritePalette {
  const key = phase === 'reflection' ? 'entity' : phase;
  const p = UO_PRESENTATION_CONFIG.palette[key];
  return buildPalette(p.enemyBody, p.accent, ANATOMY.looks[key]);
}

/** The player look (Leo): messy brown hair, teal jacket over a light-grey shirt, dark-grey jeans, white sneakers. */
export function playerSpritePalette(): SpritePalette {
  return buildPalette(
    UO_PRESENTATION_CONFIG.playerPalette.body,
    UO_PRESENTATION_CONFIG.playerPalette.accent,
    ANATOMY.looks.leo,
  );
}

const ROLES: readonly SpriteRole[] = Object.freeze([
  'skin',
  'skinShade',
  'hair',
  'jacket',
  'jacketDark',
  'jacketLight',
  'shirt',
  'shirtDark',
  'pants',
  'pantsDark',
  'pantsLight',
  'belt',
  'shoe',
  'sole',
  'accent',
  'face',
  'void',
] as SpriteRole[]);

function blendPalette(a: SpritePalette, b: SpritePalette, t: number): SpritePalette {
  if (!(t > 0)) return a;
  if (t >= 1) return b;
  const out = {} as Record<SpriteRole, string>;
  for (const role of ROLES) out[role] = lerpHex(a[role], b[role], t);
  return Object.freeze(out);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  if (!(t > 0)) return a;
  if (t >= 1) return b;
  return a + (b - a) * t;
}

// ---------------------------------------------------------------------------
// Anatomy interpolation
// ---------------------------------------------------------------------------

/**
 * Linear blend of two anatomies. Numbers interpolate; the face mode is discrete and switches to `b` at t >= 0.5.
 * Returns `a` unchanged at t <= 0 and `b` unchanged at t >= 1.
 */
export function lerpAnatomy(a: AnatomyParams, b: AnatomyParams, t: number): AnatomyParams {
  if (!(t > 0)) return a;
  if (t >= 1) return b;
  return {
    headTilt: lerp(a.headTilt, b.headTilt, t),
    shoulderAsymmetry: lerp(a.shoulderAsymmetry, b.shoulderAsymmetry, t),
    hunch: lerp(a.hunch, b.hunch, t),
    torsoWidthScale: lerp(a.torsoWidthScale, b.torsoWidthScale, t),
    armLengthScale: lerp(a.armLengthScale, b.armLengthScale, t),
    handSize: lerp(a.handSize, b.handSize, t),
    clawLength: lerp(a.clawLength, b.clawLength, t),
    headDrop: lerp(a.headDrop, b.headDrop, t),
    legBend: lerp(a.legBend, b.legBend, t),
    hairStrands: lerp(a.hairStrands, b.hairStrands, t),
    leanScale: lerp(a.leanScale, b.leanScale, t),
    guard: lerp(a.guard, b.guard, t),
    faceMode: t < 0.5 ? a.faceMode : b.faceMode,
  };
}

// ---------------------------------------------------------------------------
// Appearance
// ---------------------------------------------------------------------------

/** Appearance of the player (full face, normal limbs, player palette, Leo anatomy, no twist). */
export function playerAppearance(): EnemyAppearance {
  return {
    phase: 'stranger',
    faceVisibility: 1,
    limbScale: 1,
    morphToPlayer: 0,
    transitionProgress: 0,
    postureTwist: 0,
    palette: playerSpritePalette(),
    anatomy: ANATOMY.player,
    specks: 0,
    speckPhase: 0,
  };
}

/** Effective reach ratio of The Entity: `effectiveAttack(entity).range / base range` (1.3 with the defaults). */
export function entityLimbScale(config: SpriteConfig = DEFAULT_UNKNOWN_OPPONENT_CONFIG): number {
  return effectiveAttack(config, 'entity', 'quick').range / config.attacks.quick.range;
}

/** Deterministic unnatural sway in -1..1, quantised to half steps so it reads as stuttering. Pure in `timeMs`. */
export function postureTwistAt(timeMs: number): number {
  const t = timeMs / 1000;
  const v = Math.sin(t * 2.7) * 0.6 + Math.sin(t * 10.7 + 1.3) * 0.4;
  return Math.round(Math.max(-1, Math.min(1, v)) * 2) / 2 + 0;
}

/** Face mode of the Reflection for a reveal progress: hollow, then normal, then black eyes, then the broken grin. */
function reflectionFaceMode(morph: number): FaceMode {
  const stage = revealStage(morph);
  if (stage === 'collapse') return 'hollow';
  if (stage === 'restore') return 'normal';
  const q = (morph - REVEAL_RESTORE_END) / (1 - REVEAL_RESTORE_END);
  return q < 0.5 ? 'void' : 'brokenSmile';
}

/**
 * The enemy look for the current state.
 *   - stranger: full face, normal limbs. During its transition the palette and anatomy move toward the Anomaly.
 *   - anomaly: the face fades with health from the top of the phase (75) to the bottom (41, face 0); limbs lengthen
 *     during the transition into the Entity; the posture twist is active (unless reduced motion).
 *   - entity: no face, limbs scaled by the effective reach ratio.
 *   - reflection: starts as the Entity look and morphs into the exact player look with `revealProgress`;
 *     it stays at morph 1 after the reveal. The anatomy reaches Leo's at progress 2/3, then the face turns black
 *     eyed and grinning.
 * Transformations run on the existing transition progress and reveal progress, so they fit those durations.
 */
export function enemyAppearance(
  state: Pick<UnknownOpponentState, 'enemyPhase' | 'enemy' | 'reveal' | 'transition'>,
  options: AppearanceOptions = {},
): EnemyAppearance {
  const config = options.config ?? DEFAULT_UNKNOWN_OPPONENT_CONFIG;
  const phase = state.enemyPhase;
  const tp = transitionProgress(state, config);
  const entityScale = entityLimbScale(config);
  const player = playerSpritePalette();

  let faceVisibility = 1;
  let limbScale = 1;
  let morph = 0;
  let palette: SpritePalette;
  let twist = 0;
  let anatomy: AnatomyParams;
  let specks = 0;
  let speckPhase = 0;

  if (phase === 'reflection') {
    morph = clamp01(revealProgress(state, config));
    faceVisibility = morph;
    limbScale = lerp(entityScale, 1, morph);
    palette = blendPalette(phasePalette('entity'), player, morph);
    const body = lerpAnatomy(ANATOMY.phases.entity, ANATOMY.phases.reflection, clamp01(morph / REVEAL_RESTORE_END));
    anatomy = { ...body, faceMode: reflectionFaceMode(morph) };
    if (revealStage(morph) === 'recognize' && options.reducedDistortion !== true) {
      specks = ANATOMY.reflectionSpecks;
      if (options.reducedMotion !== true && options.timeMs !== undefined) {
        speckPhase = Math.floor(Math.max(0, options.timeMs) / 200) % 3;
      }
    }
  } else {
    const next = state.transition !== null ? ENEMY_PHASES[ENEMY_PHASES.indexOf(phase) + 1] : undefined;
    const base = phasePalette(phase);
    const target = next !== undefined && next !== 'reflection' ? next : undefined;
    palette = target !== undefined ? blendPalette(base, phasePalette(target), tp) : base;
    anatomy = target !== undefined ? lerpAnatomy(ANATOMY.phases[phase], ANATOMY.phases[target], tp) : ANATOMY.phases[phase];
    if (phase === 'anomaly') {
      const top = config.phaseThresholds[0];
      const bottom = config.phaseThresholds[1] + 1;
      faceVisibility = clamp01((state.enemy.health - bottom) / (top - bottom));
      if (next === 'entity') limbScale = lerp(1, entityScale, tp);
      if (options.reducedMotion !== true && options.timeMs !== undefined) twist = postureTwistAt(options.timeMs);
    } else if (phase === 'entity') {
      faceVisibility = 0;
      limbScale = entityScale;
    }
  }

  return {
    phase,
    faceVisibility,
    limbScale,
    morphToPlayer: morph,
    transitionProgress: tp,
    postureTwist: twist,
    palette,
    anatomy,
    specks,
    speckPhase,
  };
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

/** Canvas px per arena unit, the factor shared with the renderer `worldToPx`. */
export function spriteScale(config: Pick<UnknownOpponentConfig, 'arenaWidth'>, widthPx: number): number {
  return widthPx / config.arenaWidth;
}

/** Reach in px of a committed attack: `spec.range * scale`. Equals the renderer reach line. */
export function attackReachPx(spec: Pick<AttackSpec, 'range'>, scale: number): number {
  return spec.range * scale;
}

/**
 * Pixel rects of one pose in fighter-local px (see the module header for the coordinate system).
 * The player and the Reflection at morph 1 produce identical body rects for the same pose and facing.
 */
export function spriteGeometry(
  pose: FighterPose,
  variant: PoseVariant,
  appearance: GeometryAppearance,
  facing: 1 | -1,
  metrics: SpriteMetrics,
): SpriteGeometry {
  const P = metrics.pixel ?? SPRITE_PIXEL;
  const H = metrics.fighterHeight * metrics.scale;
  const sn = (v: number): number => Math.round(v / P) * P + 0;
  const sm = (v: number): number => Math.max(P, sn(v));
  const an = appearance.anatomy ?? ANATOMY.player;
  const limbScale = appearance.limbScale;

  // Proportions.
  const hw = sm(0.1 * H * an.torsoWidthScale);
  const legW = Math.min(sm(0.1 * H), hw);
  const legH = sm(0.36 * H);
  const torsoH = sm(0.32 * H);
  const headS = sm(0.18 * H);
  const armW = sm(0.05 * H);
  /** Thickness of the committed attack limb (unchanged by the anatomy). */
  const atkW = sm(0.08 * H);
  const armLen = sm(0.3 * H * an.armLengthScale * limbScale);
  const guardLen1 = sm(0.12 * H * limbScale);
  const guardLen2 = sm(0.2 * H * limbScale);

  const hunchPx = Math.round(an.hunch) * P;
  const hs = Math.floor(an.hunch / 2) * P;
  const asym = Math.round(an.shoulderAsymmetry) * P;
  const bend = Math.round(an.legBend);
  const dropPx = sn(an.headDrop * H);
  const tiltPx = Math.round(an.headTilt) * P;
  const handPx = Math.max(1, Math.round(an.handSize)) * P;
  const clawPx = Math.round(an.clawLength) * P;
  const guardUp = an.guard >= 0.5 && pose !== 'defeat';

  // Per pose body offsets.
  let crouch = 0;
  let leanRaw = 0;
  switch (pose) {
    case 'move':
      leanRaw = P;
      break;
    case 'quickWindup':
      leanRaw = -P;
      break;
    case 'heavyWindup':
      leanRaw = -2 * P;
      break;
    case 'quickImpact':
      leanRaw = P;
      break;
    case 'heavyImpact':
      leanRaw = 2 * P;
      break;
    case 'block':
      leanRaw = -P;
      crouch = P;
      break;
    case 'hit':
      leanRaw = -2 * P;
      break;
    case 'recovery':
      leanRaw = P;
      crouch = P;
      break;
    case 'land':
      crouch = sm(0.1 * H);
      break;
    case 'defeat':
      leanRaw = -2 * P;
      crouch = sm(0.3 * H);
      break;
    default:
      break;
  }
  if (variant === 'low' && (pose === 'quickWindup' || pose === 'heavyWindup' || pose === 'quickImpact' || pose === 'heavyImpact')) {
    crouch = sm(0.12 * H);
  }
  crouch += bend * P;
  const lean = sn(leanRaw * an.leanScale);
  /** X centre of the upper body (shifted forward by the hunch). */
  const upX = lean + hs;

  const baseUp = Math.max(P, legH - crouch);
  const tb = baseUp;
  const tTop = tb + torsoH;
  const armTop = tTop - P;
  const sTopF = armTop - asym;
  const sTopB = armTop + asym;
  const frontX = upX + hw;
  const backX = upX - hw - armW;

  const rects: SpriteRect[] = [];
  const late: SpriteRect[] = [];
  const push = (
    list: SpriteRect[],
    x: number,
    bottom: number,
    w: number,
    h: number,
    role: SpriteRole,
    part: SpriteRect['part'],
    alpha?: number,
  ): void => {
    if (!(w > 0) || !(h > 0)) return;
    const rect: SpriteRect = { x, y: -(bottom + h), w, h, role, part };
    if (alpha !== undefined && alpha !== 1) rect.alpha = alpha;
    list.push(rect);
  };
  const add = (x: number, bottom: number, w: number, h: number, role: SpriteRole, part: SpriteRect['part'] = 'body', alpha?: number): void =>
    push(rects, x, bottom, w, h, role, part, alpha);

  /** A hand (fist, or open hand with fingers) drawn after the head so the head stays the first skin rect. */
  const addHand = (armX: number, bottom: number, fingers: boolean): void => {
    const hx = armX - sn((handPx - armW) / 2);
    push(late, hx, bottom, handPx, handPx, 'skin', 'limb');
    if (!fingers || clawPx <= 0) return;
    const xs =
      handPx >= 3 * P
        ? [hx, hx + sn((handPx - P) / 2), hx + handPx - P]
        : [hx, hx + handPx - P];
    let longest = 0;
    let longestX = hx;
    xs.forEach((fx, i) => {
      const len = Math.max(P, clawPx - (i % 2) * P);
      push(late, fx, bottom - len, P, len, 'skinShade', 'limb');
      if (len > longest) {
        longest = len;
        longestX = fx;
      }
    });
    // Bent claw tip on the longest finger.
    if (clawPx >= 2 * P) push(late, longestX + P, bottom - longest - P, P, P, 'skinShade', 'limb');
  };

  /** A hanging arm from a shoulder. Long arms stop just above the floor so claws never pass it. */
  const hang = (x: number, sTop: number, role: SpriteRole): void => {
    const minBottom = handPx + clawPx + P;
    const b = Math.min(Math.max(sTop - armLen, minBottom), sTop - P);
    add(x, b, armW, sTop - b, role, 'limb');
    addHand(x, b - handPx, true);
  };

  const attacking = isImpactPose(pose);
  const heavyImpact = pose === 'heavyImpact';

  // Legs, trousers (jeans) and sneakers.
  const backLegX = -hw - (pose === 'move' || pose === 'land' ? P : 0);
  const frontLegX = hw - legW + (pose === 'move' ? P : 0) + (pose === 'land' ? P : 0);
  if (pose === 'jump') {
    add(backLegX, 2 * P, legW, Math.max(P, baseUp - 2 * P), 'pantsDark');
    add(frontLegX + 2 * P, 2 * P, legW, Math.max(P, baseUp - 2 * P), 'pants');
    add(backLegX, P, legW + P, P, 'shoe');
    add(frontLegX + 2 * P, P, legW + P, P, 'shoe');
    add(backLegX, 0, legW + P, P, 'sole');
    add(frontLegX + 2 * P, 0, legW + P, P, 'sole');
  } else {
    if (bend > 0 && baseUp >= 3 * P) {
      // Bent legs with unnatural joints: the knees point in opposite directions.
      const knee = sn(baseUp / 2);
      const bendPx = bend * P;
      add(backLegX, 0, legW, knee, 'pantsDark');
      add(backLegX - bendPx, knee, legW, baseUp - knee, 'pantsDark');
      add(frontLegX, 0, legW, knee, 'pants');
      add(frontLegX + bendPx, knee, legW, baseUp - knee, 'pants');
    } else {
      add(backLegX, 0, legW, baseUp, 'pantsDark');
      add(frontLegX, 0, legW, baseUp, 'pants');
      if (legW >= 2 * P) add(frontLegX + legW - P, sn(baseUp * 0.45), P, Math.max(P, sn(baseUp * 0.4)), 'pantsLight');
    }
    add(backLegX, P, legW + P, P, 'shoe');
    add(frontLegX, P, legW + P, P, 'shoe');
    add(backLegX, 0, legW + P, P, 'sole');
    add(frontLegX, 0, legW + P, P, 'sole');
  }

  // Low windup: the back leg swings out behind the body.
  if (variant === 'low' && (pose === 'quickWindup' || pose === 'heavyWindup')) {
    const swing = sm(0.3 * H);
    add(lean - hw - swing, P, swing, legW, 'pants', 'limb');
  }

  // Hunched back, drawn behind the torso.
  if (hunchPx > 0) {
    const humpW = Math.max(P, sn(hunchPx / 2));
    const humpBottom = tb + sn(torsoH / 2) - P;
    add(upX - hw - humpW, humpBottom, humpW, tTop + sn(hunchPx / 3) - humpBottom, 'jacketDark');
  }

  // Torso: open jacket (two panels) over a shirt, in two halves so the hunch can shift the upper half.
  const split = tb + sn(torsoH / 2);
  const panelW = Math.max(P, sn(hw * 0.4));
  const shirtW = 2 * hw - 2 * panelW;
  const halves: readonly { xc: number; b: number; t: number }[] = [
    { xc: lean, b: tb, t: split },
    { xc: upX, b: split, t: tTop },
  ];
  for (const half of halves) {
    const h = half.t - half.b;
    add(half.xc - hw, half.b, panelW, h, 'jacket');
    add(half.xc + hw - panelW, half.b, panelW, h, 'jacket');
    add(half.xc - hw + panelW, half.b, shirtW, h, 'shirt');
  }
  add(lean - hw, tb, 2 * hw, P, 'belt');
  add(lean - hw, tb + P, panelW, P, 'jacketDark');
  add(lean + hw - panelW, tb + P, panelW, P, 'jacketDark');
  add(upX - hw, tTop - P, panelW, P, 'jacketLight');
  add(upX + hw - panelW, tTop - P, panelW, P, 'jacketLight');
  add(upX - hw + panelW, tTop - P, shirtW, P, 'shirtDark');
  // Uneven shoulders: the back shoulder pad is raised.
  if (asym > 0) add(upX - hw, tTop, panelW, asym, 'jacket');

  // Back arm.
  if (pose === 'victory') {
    add(backX, armTop - armW, armW, armLen + armW, 'jacketDark', 'limb');
  } else if (pose === 'hit') {
    add(upX - hw - sn(armLen * 0.6), armTop - armW, sn(armLen * 0.6) + hw, armW, 'jacketDark', 'limb');
  } else if (guardUp) {
    const elbow = sTopB - guardLen1;
    const fx = frontX - 2 * armW;
    add(backX, elbow, armW, guardLen1, 'jacketDark', 'limb');
    add(fx, elbow, armW, guardLen2 - P, 'jacketDark', 'limb');
    addHand(fx, elbow + guardLen2 - P, false);
  } else {
    hang(backX, sTopB, 'jacketDark');
  }

  // Neck, head, hair, face.
  if (dropPx === 0) add(upX - P, tTop, 2 * P, P, 'skinShade');
  const twistShift = Math.round(appearance.postureTwist * 2) * P;
  const headX = upX + (hunchPx > 0 ? P : 0) - sn(headS / 2) + twistShift;
  const twistDrop = twistShift !== 0 ? P : 0;
  const headBase = tTop + (dropPx === 0 ? P : -dropPx) - twistDrop;
  const jawH = sn(headS / 2);
  const crX = headX + tiltPx;
  const T = headBase + headS;
  const row = (r: number): number => T - (r + 1) * P;
  add(headX, headBase, headS, jawH, 'skin');
  add(crX, headBase + jawH, headS, headS - jawH, 'skin');
  // Messy hair: crown, tufts, a back lock and a fringe lock.
  add(crX, row(0), headS, P, 'hair');
  add(crX + P, T, P, P, 'hair');
  add(crX + 3 * P, T, P, 2 * P, 'hair');
  add(crX + headS - 2 * P, T, P, P, 'hair');
  add(crX, row(3), 2 * P, 3 * P, 'hair');
  add(crX + headS - P, row(1), P, P, 'hair');

  const fv = clamp01(appearance.faceVisibility);
  const mode = an.faceMode;
  if (mode === 'hollow' && fv < 1) {
    // Dark hollow face plate that replaces the features as they fade.
    add(headX + P, headBase + P, headS - 2 * P, headS - 2 * P, 'void', 'body', 1 - fv);
  }
  if (fv > 0) {
    const f = (x: number, bottom: number, w: number, h: number, role: SpriteRole): void => add(x, bottom, w, h, role, 'face', fv);
    const eye1 = crX + sm(headS * 0.3);
    const eye2 = crX + headS - 2 * P;
    const mouthX = headX + sm(headS * 0.3);
    if (mode === 'normal') {
      f(eye1, row(2), P, P, 'face');
      f(eye2, row(2), P, P, 'face');
      f(eye1, row(1), 2 * P, P, 'face');
      f(eye2, row(1), P, P, 'face');
      f(mouthX, row(4), 3 * P, P, 'face');
    } else if (mode === 'smirk') {
      f(eye1, row(2), P, P, 'face');
      f(eye2, row(2), P, P, 'face');
      f(eye1, row(1), 3 * P, P, 'face');
      f(mouthX, row(4), 3 * P, P, 'face');
      f(mouthX + 3 * P, row(3), P, P, 'face');
    } else if (mode === 'hollow') {
      f(eye1, row(3), 2 * P, 2 * P, 'void');
      f(eye2, row(3), 2 * P, 2 * P, 'void');
      f(mouthX, row(5), 2 * P, 2 * P, 'void');
    } else if (mode === 'void') {
      f(eye1, row(3), 2 * P, 2 * P, 'void');
      f(eye2, row(3), 2 * P, 2 * P, 'void');
      f(mouthX, row(4), 2 * P, P, 'face');
    } else {
      // brokenSmile: black eyes and a wide grin with a gap and upturned ends.
      f(eye1, row(3), 2 * P, 2 * P, 'void');
      f(eye2, row(3), 2 * P, 2 * P, 'void');
      f(headX + P, row(4), 2 * P, P, 'void');
      f(headX + 4 * P, row(4), 2 * P, P, 'void');
      f(headX + P, row(3), P, P, 'void');
      f(headX + 5 * P, row(3), P, P, 'void');
    }
  }
  // Long hair-like strands hanging over the face.
  const strands = Math.round(an.hairStrands);
  if (strands > 0) {
    const factors = [1, 0.6, 0.8];
    factors.forEach((k, i) => {
      const len = sm(strands * P * k);
      add(crX + P + i * 2 * P, T - P - len, P, len, 'hair');
    });
  }

  // Front arm and attack limb.
  let tip: number | null = null;
  if (attacking) {
    const spec = metrics.spec ?? { range: (armLen + hw) / metrics.scale, bandMin: 0, bandMax: metrics.fighterHeight };
    const reach = attackReachPx(spec, metrics.scale);
    const bandMin = spec.bandMin * metrics.scale;
    const bandMax = spec.bandMax * metrics.scale;
    const bandH = Math.max(1, bandMax - bandMin);
    let thickness = Math.min(heavyImpact ? atkW + P : atkW, bandH);
    let bottom: number;
    if (variant === 'low') {
      thickness = Math.min(sm(0.1 * H), bandH);
      bottom = bandMin;
      add(0, bottom, reach, thickness, 'pants', 'attack');
    } else if (variant === 'high') {
      bottom = bandMin;
      thickness = Math.min(atkW + P, bandH);
      // Raised arm from the shoulder up to the band, then the attack limb along the band.
      const riseFrom = armTop - atkW;
      if (bottom > riseFrom) add(frontX, riseFrom, armW, bottom - riseFrom, 'jacket', 'limb');
      add(0, bottom, reach, thickness, 'jacket', 'attack');
    } else {
      bottom = Math.min(Math.max(armTop - thickness, bandMin), bandMax - thickness);
      add(0, bottom, reach, thickness, 'jacket', 'attack');
    }
    add(reach - P, bottom, P, thickness, 'accent', 'attack');
    // Decorative claw prongs stay inside the committed reach.
    const prongH = Math.min(Math.round(an.clawLength), 2) * P;
    if (prongH > 0 && reach > 3 * P) {
      add(reach - P, bottom + thickness, P, prongH, 'skinShade', 'limb');
      add(reach - 3 * P, bottom + thickness, P, prongH, 'skinShade', 'limb');
    }
    tip = facing * reach;
  } else if (pose === 'quickWindup' || pose === 'heavyWindup') {
    const hangBottom = Math.max(P, armTop - armLen);
    if (variant === 'high') {
      const top = tTop + headS + P;
      add(frontX - armW, armTop - armW, armW, top - (armTop - armW), 'jacket', 'limb');
    } else if (variant === 'low') {
      add(frontX, hangBottom, armW, armTop - hangBottom, 'jacket', 'limb');
    } else if (pose === 'heavyWindup') {
      add(backX, armTop - armW, armW, armLen + armW, 'jacket', 'limb');
    } else {
      const len = sn(armLen / 2);
      add(upX - hw - len, armTop - armW, len + hw, armW, 'jacket', 'limb');
    }
  } else if (pose === 'block') {
    add(frontX, tb + sn(torsoH * 0.3), armW + P, sm(0.4 * H), 'jacket', 'limb');
  } else if (pose === 'recovery') {
    add(frontX, tb + sn(torsoH * 0.25), sn(armLen / 2), armW, 'jacket', 'limb');
  } else if (pose === 'victory') {
    add(frontX, armTop - armW, armW, armLen + armW, 'jacket', 'limb');
  } else if (pose === 'hit') {
    add(upX - hw - sn(armLen * 0.6), armTop, sn(armLen * 0.6) + hw, armW, 'jacket', 'limb');
  } else if (guardUp) {
    // Fists-up guard: upper arm down, forearm up in front of the chest, a cuff and a fist.
    const elbow = sTopF - guardLen1;
    add(frontX, elbow, armW, guardLen1, 'jacket', 'limb');
    add(frontX - armW, elbow, armW, guardLen2, 'jacket', 'limb');
    add(frontX - armW, elbow + guardLen2 - P, armW, P, 'shirt', 'limb');
    addHand(frontX - armW, elbow + guardLen2, false);
  } else {
    hang(frontX, sTopF, 'jacket');
  }

  const all = rects.concat(late);

  // Idle footprint: limbs stay inside the horizontal extent of the fighter core rectangle.
  if (pose === 'idle') {
    const F = Math.round((0.15 * H) / P) * P;
    for (const r of all) {
      if (r.part !== 'limb') continue;
      if (r.x + r.w > F) r.x = F - r.w;
      if (r.x < -F) r.x = -F;
    }
  }

  // Pixel-break specks (Reflection recognition stage).
  const specks = appearance.specks ?? 0;
  if (specks > 0) {
    const ph = appearance.speckPhase ?? 0;
    for (let i = 0; i < specks; i++) {
      push(all, sn((i % 2 === 0 ? -0.2 : 0.18) * H) + ((i + ph) % 3) * P, sn((0.2 + 0.28 * i) * H), P, P, 'accent', 'speck', 0.7);
    }
  }

  const out = facing === -1 ? all.map((r) => ({ ...r, x: -(r.x + r.w) })) : all;
  return { pose, variant, facing, rects: out, attackTipPx: tip };
}

/** Metrics for a canvas width: scale from the arena width, standing height from the config. */
export function spriteMetrics(
  config: Pick<UnknownOpponentConfig, 'arenaWidth' | 'fighterHeight'>,
  widthPx: number,
  spec?: Pick<AttackSpec, 'range' | 'bandMin' | 'bandMax'>,
): SpriteMetrics {
  const m: SpriteMetrics = { scale: spriteScale(config, widthPx), fighterHeight: config.fighterHeight };
  if (spec !== undefined) m.spec = spec;
  return m;
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

/**
 * Draws the geometry with `fillRect` only. `(x, y)` is the fighter centre on the floor line in canvas px.
 * Alpha is applied through `globalAlpha` and restored to 1.
 */
export function drawFighterSprite(
  ctx: SpriteCanvasLike,
  x: number,
  y: number,
  geometry: SpriteGeometry,
  palette: SpritePalette,
  options: SpriteDrawOptions = {},
): void {
  const base = options.alpha === undefined ? 1 : clamp01(options.alpha);
  let touched = false;
  for (const r of geometry.rects) {
    const a = base * (r.alpha ?? 1);
    if (a !== 1 || touched) {
      ctx.globalAlpha = a;
      touched = true;
    }
    ctx.fillStyle = palette[r.role];
    ctx.fillRect(x + r.x, y + r.y, r.w, r.h);
  }
  if (touched) ctx.globalAlpha = 1;
}
