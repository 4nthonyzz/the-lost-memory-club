/**
 * Unknown Opponent sound mapping (pure). Maps a state transition `prev -> next` to cue events and to a plan
 * of recipe ids and captions. No audio nodes, timers, randomness, or browser access: the view plays the plan
 * through the shared AudioEngine, and audio never feeds back into the engine.
 * All recipes are original procedural data in the shared `CueRecipe` shape (provisional).
 *
 * Batch 08-B (task 4.29): `cueEventsBetween` derives the cue ids quick, heavy, hit, blocked, jump, land,
 * lowDodge, counterReady, counterHit, telegraph, transform, victory, and defeat from state diffs only.
 * Every cue has a caption and/or a visual equivalent (`UO_CUE_VISUALS`), so audio is never required.
 */

import type { CueLayer, CueRecipe, ToneLayer } from '../../shared/audio/cues';
import type { ArcadeSettings } from '../../shared/settings';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG, enemyAttackSpec } from './config';
import type { AttackCategory, AttackKind, UnknownOpponentConfig, UnknownOpponentState } from './config';
import type { SpeakerFilter } from './presentationConfig';

/** Gameplay cue ids derived from state diffs. */
export type UoCueId =
  | 'quick'
  | 'heavy'
  | 'hit'
  | 'blocked'
  | 'jump'
  | 'land'
  | 'lowDodge'
  | 'counterReady'
  | 'counterHit'
  | 'telegraph'
  | 'transform'
  | 'victory'
  | 'defeat';

export const UO_CUE_IDS: readonly UoCueId[] = Object.freeze([
  'quick',
  'heavy',
  'hit',
  'blocked',
  'jump',
  'land',
  'lowDodge',
  'counterReady',
  'counterHit',
  'telegraph',
  'transform',
  'victory',
  'defeat',
] as UoCueId[]);

export type UoRecipeId =
  | 'swingQuick'
  | 'swingHeavy'
  | 'impact'
  | 'blocked'
  | 'chip'
  | 'telegraphQuick'
  | 'telegraphHeavy'
  | 'telegraphLow'
  | 'telegraphHigh'
  | 'jump'
  | 'land'
  | 'lowDodge'
  | 'counterReady'
  | 'counterHit'
  | 'phaseSting'
  | 'revealDrone'
  | 'victory'
  | 'defeat';

export interface UoCaption {
  id: string;
  text: string;
}

export interface UoAudioPlan {
  cues: UoRecipeId[];
  captions: UoCaption[];
}

/** One cue derived from a state diff. */
export interface UoCueEvent {
  readonly id: UoCueId;
  /** The recipe that sounds for this event. */
  readonly recipe: UoRecipeId;
  /** Caption for this event, or null when the visual equivalent is the only description. */
  readonly caption: UoCaption | null;
  /** Category of the telegraphed enemy attack (telegraph events only). */
  readonly category?: AttackCategory;
  /** Extra caption of the event (the reveal adds [whispers]). */
  readonly extraCaption?: UoCaption;
}

export const CAPTION_IMPACT: UoCaption = { id: 'impact', text: '[impact]' };
export const CAPTION_WHISPERS: UoCaption = { id: 'whispers', text: '[whispers]' };
/** Captions of the local ambient samples (task 4.34). They are shown only when the sample actually started. */
export const CAPTION_FOOTSTEPS: UoCaption = { id: 'footsteps', text: '[footsteps]' };
export const CAPTION_HEARTBEAT: UoCaption = { id: 'heartbeat', text: '[heartbeat]' };
export const CAPTION_BLOCK: UoCaption = { id: 'block', text: '[block]' };
export const CAPTION_JUMP: UoCaption = { id: 'jump', text: '[jump]' };
export const CAPTION_LANDING: UoCaption = { id: 'landing', text: '[landing]' };
export const CAPTION_DODGE: UoCaption = { id: 'dodge', text: '[dodge]' };
export const CAPTION_COUNTER_READY: UoCaption = { id: 'counter-ready', text: '[counter ready]' };
export const CAPTION_COUNTER_HIT: UoCaption = { id: 'counter-hit', text: '[counter hit]' };
export const CAPTION_ENEMY_ATTACK: UoCaption = { id: 'enemy-attack', text: '[enemy attack]' };
export const CAPTION_ENEMY_ATTACK_LOW: UoCaption = { id: 'enemy-attack-low', text: '[enemy attack: LOW]' };
export const CAPTION_ENEMY_ATTACK_HIGH: UoCaption = { id: 'enemy-attack-high', text: '[enemy attack: HIGH]' };
export const CAPTION_TRANSFORM: UoCaption = { id: 'transform', text: '[transformation]' };
export const CAPTION_VICTORY: UoCaption = { id: 'victory', text: '[victory]' };
export const CAPTION_DEFEAT: UoCaption = { id: 'defeat', text: '[defeat]' };
/** Visible time of a caption in ms. */
export const UO_CAPTION_MS = 1500;

/**
 * Visual equivalent of every cue (requirement 26.35). This is a documented mapping to the indicators the
 * renderer draws from the same state fields. Status: planned. The renderer wiring is verified in tasks 4.28
 * and 4.31, not here.
 */
export const UO_CUE_VISUALS: Readonly<Record<UoCueId, string>> = Object.freeze({
  quick: 'Player quick-attack windup/active pose and attack visual (player.attack, player.mode)',
  heavy: 'Player heavy-attack windup/active pose and attack visual (player.attack, player.mode)',
  hit: 'Hit pose and impact flash on the struck Fighter, health bar drop (lastHitEvents)',
  blocked: 'Block pose and block spark, small chip on the health bar (lastHitEvents with blocked)',
  jump: 'Player jump pose and vertical offset (player.airborne, player.y)',
  land: 'Player landing pose and landing recovery (player.mode landing)',
  lowDodge: 'Dodge flash and counter indicator opening (stats.lowDodges, counterTicksLeft)',
  counterReady: 'Counter indicator and its remaining window (counterTicksLeft)',
  counterHit: 'Counter impact flash on the enemy (stats.counterHits)',
  telegraph: 'Enemy windup pose, range indicator, and LOW/HIGH category marker (enemy.attack)',
  transform: 'Phase transformation or Reveal_Event look (transition, reveal)',
  victory: 'Victory presentation (session won)',
  defeat: 'Defeat presentation (session lost)',
});

function tone(
  wave: ToneLayer['wave'],
  startHz: number,
  endHz: number,
  startMs: number,
  durationMs: number,
  peak: number,
  extra: Partial<ToneLayer> = {},
): ToneLayer {
  const attackMs = Math.min(20, durationMs / 2);
  return {
    kind: 'tone',
    wave,
    startHz,
    endHz,
    startMs,
    durationMs,
    peak,
    attackMs,
    releaseMs: Math.min(60, durationMs / 2),
    ...extra,
  };
}

/** Provisional recipes. Every layer ends within its cue and stays at or below 0.5. */
const RECIPE_DATA: Record<UoRecipeId, CueRecipe> = {
  swingQuick: { id: 'uo-swing-quick', durationMs: 90, layers: [tone('triangle', 520, 300, 0, 90, 0.2)] },
  swingHeavy: { id: 'uo-swing-heavy', durationMs: 200, layers: [tone('triangle', 300, 110, 0, 200, 0.28)] },
  impact: {
    id: 'uo-impact',
    durationMs: 160,
    layers: [
      tone('sine', 150, 50, 0, 160, 0.45),
      { kind: 'noise', seed: 7101, filter: 'lowpass', filterHz: 900, q: 0.7, startMs: 0, durationMs: 100, peak: 0.25, attackMs: 10, releaseMs: 60 },
    ],
  },
  blocked: { id: 'uo-blocked', durationMs: 110, layers: [tone('sine', 240, 200, 0, 110, 0.15)] },
  chip: { id: 'uo-chip', durationMs: 130, layers: [tone('sine', 200, 120, 0, 130, 0.25)] },
  telegraphQuick: { id: 'uo-telegraph-quick', durationMs: 140, layers: [tone('sine', 880, 880, 0, 140, 0.22)] },
  telegraphHeavy: { id: 'uo-telegraph-heavy', durationMs: 320, layers: [tone('sawtooth', 130, 190, 0, 320, 0.25)] },
  telegraphLow: { id: 'uo-telegraph-low', durationMs: 300, layers: [tone('sawtooth', 90, 70, 0, 300, 0.25, { releaseMs: 120 })] },
  telegraphHigh: { id: 'uo-telegraph-high', durationMs: 200, layers: [tone('sine', 1100, 1500, 0, 200, 0.2)] },
  jump: { id: 'uo-jump', durationMs: 110, layers: [tone('sine', 220, 440, 0, 110, 0.18)] },
  land: {
    id: 'uo-land',
    durationMs: 90,
    layers: [
      tone('sine', 120, 70, 0, 90, 0.28),
      { kind: 'noise', seed: 7103, filter: 'lowpass', filterHz: 600, q: 0.7, startMs: 0, durationMs: 60, peak: 0.12, attackMs: 8, releaseMs: 30 },
    ],
  },
  lowDodge: {
    id: 'uo-low-dodge',
    durationMs: 220,
    layers: [tone('triangle', 700, 900, 0, 100, 0.2), tone('triangle', 900, 1200, 90, 130, 0.2, { releaseMs: 80 })],
  },
  counterReady: {
    id: 'uo-counter-ready',
    durationMs: 300,
    layers: [tone('sine', 659, 659, 0, 120, 0.2), tone('sine', 988, 988, 100, 200, 0.2, { releaseMs: 120 })],
  },
  counterHit: {
    id: 'uo-counter-hit',
    durationMs: 200,
    layers: [
      tone('sine', 180, 60, 0, 200, 0.5),
      tone('square', 440, 220, 0, 120, 0.12, { detuneCents: 20 }),
      { kind: 'noise', seed: 7104, filter: 'lowpass', filterHz: 1400, q: 0.7, startMs: 0, durationMs: 120, peak: 0.3, attackMs: 10, releaseMs: 70 },
    ],
  },
  phaseSting: {
    id: 'uo-phase-sting',
    durationMs: 700,
    layers: [
      tone('triangle', 196, 98, 0, 700, 0.3, { attackMs: 80, releaseMs: 300 }),
      tone('triangle', 207, 104, 0, 700, 0.2, { attackMs: 80, releaseMs: 300, detuneCents: 35 }),
    ],
  },
  revealDrone: {
    id: 'uo-reveal-drone',
    durationMs: 1800,
    layers: [
      tone('sine', 82, 78, 0, 1800, 0.3, { attackMs: 400, releaseMs: 600 }),
      tone('sine', 86, 80, 0, 1800, 0.18, { attackMs: 400, releaseMs: 600, detuneCents: 30 }),
      { kind: 'noise', seed: 7102, filter: 'bandpass', filterHz: 1200, q: 3, startMs: 200, durationMs: 1400, peak: 0.08, attackMs: 400, releaseMs: 500 },
    ],
  },
  victory: {
    id: 'uo-victory',
    durationMs: 700,
    layers: [tone('sine', 392, 392, 0, 300, 0.25), tone('sine', 523, 523, 250, 450, 0.25, { releaseMs: 200 })],
  },
  defeat: { id: 'uo-defeat', durationMs: 600, layers: [tone('triangle', 180, 60, 0, 600, 0.3, { releaseMs: 250 })] },
};

export const UO_RECIPES: Readonly<Record<UoRecipeId, CueRecipe>> = Object.freeze(RECIPE_DATA);

/** Recipe for an id. Reduced distortion drops the detuned voices (controlled musical distortion). */
export function recipeFor(id: UoRecipeId, settings: Pick<ArcadeSettings, 'reducedDistortion'>): CueRecipe {
  const base = UO_RECIPES[id];
  if (!settings.reducedDistortion) return base;
  return { ...base, layers: base.layers.filter((l) => !(l.kind === 'tone' && (l.detuneCents ?? 0) > 0)) };
}

// ===== BEGIN arcade speaker profile (Batch 08-B.1, task 4.34) =====

/** Gain of a second-order high-pass and low-pass pair at `hz` (Butterworth magnitude). */
export function speakerBandGain(hz: number, band: SpeakerFilter): number {
  const f = Math.max(1, Number.isFinite(hz) ? hz : 1);
  const high = 1 / Math.sqrt(1 + Math.pow(band.highpassHz / f, 4));
  const low = 1 / Math.sqrt(1 + Math.pow(f / band.lowpassHz, 4));
  return high * low;
}

function clampHz(hz: number, band: SpeakerFilter): number {
  return Math.min(band.lowpassHz, Math.max(band.highpassHz, hz));
}

/**
 * Approximates the arcade speaker band on a procedural recipe. The shared audio engine inserts no filter node
 * (a scope plays `CueRecipe` data only and there is no contract change in this task), so the band is applied to the
 * recipe data instead. The recipe id is unchanged. Mono output and a waveshaper are not possible this way.
 * - `cue` (impacts, block, CRT, telegraphs): tone and noise frequencies are clamped into the band, so a thud keeps
 *   its level and sounds like a small speaker.
 * - `music`: layers keep their pitch and their peak is scaled by the band gain, so deep notes thin out like they do
 *   on a small speaker (the supernatural samples carry the low end).
 */
export function applySpeakerProfile(recipe: CueRecipe, band: SpeakerFilter, mode: 'cue' | 'music'): CueRecipe {
  const layers = recipe.layers.map((layer): CueLayer => {
    if (layer.kind === 'tone') {
      if (mode === 'cue') {
        return { ...layer, startHz: clampHz(layer.startHz, band), endHz: clampHz(layer.endHz, band) };
      }
      const hz = Math.sqrt(Math.max(1, layer.startHz) * Math.max(1, layer.endHz));
      return { ...layer, peak: layer.peak * speakerBandGain(hz, band) };
    }
    if (mode === 'cue') return { ...layer, filterHz: clampHz(layer.filterHz, band) };
    return { ...layer, peak: layer.peak * speakerBandGain(layer.filterHz, band) };
  });
  return { ...recipe, layers };
}

// ===== END arcade speaker profile =====

type CueConfig = Pick<
  UnknownOpponentConfig,
  'attacks' | 'entityRangeMultiplier' | 'entityWindupIncrease' | 'verticalBands' | 'quickHitStunTicks' | 'heavyHitStunTicks'
>;

function telegraphEvent(category: AttackCategory, kind: AttackKind): UoCueEvent {
  if (category === 'low') return { id: 'telegraph', recipe: 'telegraphLow', caption: CAPTION_ENEMY_ATTACK_LOW, category };
  if (category === 'high') return { id: 'telegraph', recipe: 'telegraphHigh', caption: CAPTION_ENEMY_ATTACK_HIGH, category };
  return {
    id: 'telegraph',
    recipe: kind === 'heavy' ? 'telegraphHeavy' : 'telegraphQuick',
    caption: CAPTION_ENEMY_ATTACK,
    category,
  };
}

/**
 * Cue events of one transition, derived from state diffs only. At most one `hit` and one `blocked` event per
 * call, and one event per new attack instance, landing, jump, and so on. An identical state, or a state with no
 * newer tick, gives no combat events (only a session change to `won` or `lost` is reported). Never mutates input.
 */
export function cueEventsBetween(
  prev: Readonly<UnknownOpponentState>,
  next: Readonly<UnknownOpponentState>,
  config: CueConfig = DEFAULT_UNKNOWN_OPPONENT_CONFIG,
): UoCueEvent[] {
  const events: UoCueEvent[] = [];
  if (prev === next) return events;

  const terminal: UoCueEvent[] = [];
  if (prev.session === 'playing') {
    if (next.session === 'won') terminal.push({ id: 'victory', recipe: 'victory', caption: CAPTION_VICTORY });
    else if (next.session === 'lost') terminal.push({ id: 'defeat', recipe: 'defeat', caption: CAPTION_DEFEAT });
  }
  if (prev.session !== 'playing' || next.tick <= prev.tick) return terminal;

  const p = next.player.attack;
  if (p !== undefined && p.id !== prev.player.attack?.id) {
    events.push(
      p.kind === 'heavy'
        ? { id: 'heavy', recipe: 'swingHeavy', caption: null }
        : { id: 'quick', recipe: 'swingQuick', caption: null },
    );
  }
  const e = next.enemy.attack;
  if (e !== undefined && e.id !== prev.enemy.attack?.id) {
    const category: AttackCategory =
      e.spec?.category ?? enemyAttackSpec(config, next.enemyPhase, e.kind).category;
    events.push(telegraphEvent(category, e.kind));
  }

  if (!prev.player.airborne && next.player.airborne) {
    events.push({ id: 'jump', recipe: 'jump', caption: CAPTION_JUMP });
  } else if (prev.player.airborne && !next.player.airborne) {
    events.push({ id: 'land', recipe: 'land', caption: CAPTION_LANDING });
  }

  const counterHit = next.stats.counterHits > prev.stats.counterHits;
  let hit = false;
  let blocked = false;
  let heavyBlocked = false;
  let counterAbsorbed = false;
  for (const ev of next.lastHitEvents) {
    if (!ev.blocked) {
      // The counter impact replaces the plain impact of the enemy that was hit by the counter.
      if (counterHit && ev.target === 'enemy' && !counterAbsorbed) counterAbsorbed = true;
      else hit = true;
    } else {
      blocked = true;
      if (ev.kind === 'heavy') heavyBlocked = true;
    }
  }
  if (hit) events.push({ id: 'hit', recipe: 'impact', caption: CAPTION_IMPACT });
  if (counterHit) events.push({ id: 'counterHit', recipe: 'counterHit', caption: CAPTION_COUNTER_HIT });
  if (blocked) events.push({ id: 'blocked', recipe: heavyBlocked ? 'chip' : 'blocked', caption: CAPTION_BLOCK });

  if (next.stats.lowDodges > prev.stats.lowDodges) {
    events.push({ id: 'lowDodge', recipe: 'lowDodge', caption: CAPTION_DODGE });
  }
  if (prev.counterTicksLeft === 0 && next.counterTicksLeft > 0) {
    events.push({ id: 'counterReady', recipe: 'counterReady', caption: CAPTION_COUNTER_READY });
  }

  if (!prev.reveal.started && next.reveal.started) {
    events.push({
      id: 'transform',
      recipe: 'revealDrone',
      caption: CAPTION_TRANSFORM,
      extraCaption: CAPTION_WHISPERS,
    });
  } else if (prev.transition === null && next.transition !== null) {
    events.push({ id: 'transform', recipe: 'phaseSting', caption: CAPTION_TRANSFORM });
  }

  return [...events, ...terminal];
}

function addCue(plan: UoAudioPlan, cue: UoRecipeId): void {
  if (!plan.cues.includes(cue)) plan.cues.push(cue);
}

function addCaption(plan: UoAudioPlan, caption: UoCaption): void {
  if (!plan.captions.some((c) => c.id === caption.id)) plan.captions.push({ ...caption });
}

/**
 * Plan for one transition: the recipes of `cueEventsBetween` (at most one entry per recipe) and their
 * captions (at most one per id). Identical or older states give an empty plan, so a rejected input never
 * repeats a sound.
 */
export function unknownOpponentCuesFor(
  prev: Readonly<UnknownOpponentState>,
  next: Readonly<UnknownOpponentState>,
  config: CueConfig = DEFAULT_UNKNOWN_OPPONENT_CONFIG,
): UoAudioPlan {
  const plan: UoAudioPlan = { cues: [], captions: [] };
  for (const ev of cueEventsBetween(prev, next, config)) {
    addCue(plan, ev.recipe);
    if (ev.caption !== null) addCaption(plan, ev.caption);
    if (ev.extraCaption !== undefined) addCaption(plan, ev.extraCaption);
  }
  return plan;
}
