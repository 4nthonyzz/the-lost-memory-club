/**
 * Snake sound mapping (pure). Maps a state transition to a plan of cue ids, captions, music and
 * heartbeat directives. No audio nodes, timers, randomness or browser access: the view executes
 * the plan through the shared AudioEngine, and audio never feeds back into the engine.
 *
 * Phases: 1 Normality (calm music, collection sounds), 2 Infection (controlled musical
 * distortion, off with reduced distortion), 3 Presence (unsettling ambience, ghost cues),
 * 4 Collapse (tension and interference). Fragment 9 stops the music and starts the heartbeat.
 * Fragment 10 (won) stops everything; the finale audio belongs to a later task.
 *
 * Every gameplay-relevant sound has a visible equivalent: captions here, plus the HUD warning.
 */

import type { ArcadeSettings } from '../../shared/settings';
import type { CueRecipe, MusicPattern, MusicPhase, MusicStep, ToneLayer } from '../../shared/audio/cues';
import type { SnakeState } from './config';

export type SnakeRecipeId =
  | 'collect'
  | 'warning'
  | 'heartbeat'
  | 'static'
  | 'distortion'
  | 'interference';

export interface SnakeCaption {
  id: string;
  text: string;
}

export type SnakePhase = SnakeState['phase'];

export interface MusicDirective {
  action: 'none' | 'start' | 'setPhase' | 'stop';
  phase?: SnakePhase;
}

export type HeartbeatDirective = 'none' | 'start' | 'stop';

export interface SnakeAudioPlan {
  cues: SnakeRecipeId[];
  captions: SnakeCaption[];
  music: MusicDirective;
  heartbeat: HeartbeatDirective;
}

export interface SnakeCueContext {
  /** Cues known to be playing now. Only `interference` is consulted. */
  cuePlaying: Record<string, boolean>;
  settings: Pick<ArcadeSettings, 'reducedDistortion'>;
}

/** Visible time of a Snake caption. */
export const SNAKE_CAPTION_MS = 2000;
/** Interval between heartbeat cues after fragment 9. */
export const HEARTBEAT_INTERVAL_MS = 900;

export const CAPTION_WARNING: SnakeCaption = { id: 'ghost-warning', text: '[ghost warning]' };
export const CAPTION_HEARTBEAT: SnakeCaption = { id: 'heartbeat', text: '[heartbeat]' };
export const CAPTION_STATIC: SnakeCaption = { id: 'static', text: '[static]' };
export const CAPTION_DISTORTION: SnakeCaption = { id: 'distortion', text: '[distortion]' };
export const CAPTION_INTERFERENCE: SnakeCaption = {
  id: 'signal-interference',
  text: '[signal interference]',
};

function emptyPlan(): SnakeAudioPlan {
  return { cues: [], captions: [], music: { action: 'none' }, heartbeat: 'none' };
}

function addCue(plan: SnakeAudioPlan, cue: SnakeRecipeId): void {
  if (!plan.cues.includes(cue)) plan.cues.push(cue);
}

function addCaption(plan: SnakeAudioPlan, caption: SnakeCaption): void {
  if (!plan.captions.some((c) => c.id === caption.id)) plan.captions.push({ ...caption });
}

/**
 * Plan for one transition `prev -> next`. Events only come from `next.lastEvents` of a tick
 * result, so an identical state (a rejected input) yields an empty plan. Never mutates its input.
 */
export function snakeCuesFor(
  prev: Readonly<SnakeState>,
  next: Readonly<SnakeState>,
  ctx: SnakeCueContext,
): SnakeAudioPlan {
  const plan = emptyPlan();
  if (prev === next) return plan;

  if (prev.session === 'ready' && next.session === 'playing') {
    plan.music = { action: 'start', phase: next.phase };
    return plan;
  }
  if (prev.session !== 'playing') return plan;

  if (next.fragments > prev.fragments) addCue(plan, 'collect');

  if (next.session === 'playing' && next.phase !== prev.phase) {
    plan.music = { action: 'setPhase', phase: next.phase };
  }

  for (const event of next.lastEvents) {
    switch (event.kind) {
      case 'message':
        if (event.fragment === 3 && !ctx.settings.reducedDistortion) {
          addCue(plan, 'distortion');
          addCaption(plan, CAPTION_DISTORTION);
        } else if (event.fragment === 5) {
          addCue(plan, 'static');
          addCaption(plan, CAPTION_STATIC);
        }
        break;
      case 'warning':
        addCue(plan, 'warning');
        addCaption(plan, CAPTION_WARNING);
        break;
      case 'ghostFrozen':
      case 'heartbeatStart':
        plan.music = { action: 'stop' };
        plan.heartbeat = 'start';
        addCaption(plan, CAPTION_HEARTBEAT);
        break;
      case 'ghostDematerialized':
        // One cue per episode; ignored while a previous one is still playing.
        if (ctx.cuePlaying.interference !== true) {
          addCue(plan, 'interference');
          addCaption(plan, CAPTION_INTERFERENCE);
        }
        break;
    }
  }

  if (next.session === 'won') {
    plan.music = { action: 'stop' };
    plan.heartbeat = 'stop';
  } else if (next.session === 'lost') {
    plan.music = { action: 'stop' };
    plan.heartbeat = 'stop';
    addCue(plan, 'static');
    addCaption(plan, CAPTION_STATIC);
  }
  return plan;
}

/* ---------- Music profile and note recipes (pure data) ---------- */

export interface SnakeMusicProfile {
  pattern: MusicPhase;
  /** Multiplies every note frequency (0.5 is one octave lower). */
  freqScale: number;
  /** When above 0 a second, detuned voice is added (controlled musical distortion). */
  detuneCents: number;
  /** Extra level for the phase, 0..1. */
  gain: number;
}

/** Music variant for a phase. Reduced distortion removes the detuned voice. */
export function snakeMusicProfile(
  phase: SnakePhase,
  settings: Pick<ArcadeSettings, 'reducedDistortion'>,
): SnakeMusicProfile {
  const distort = !settings.reducedDistortion;
  switch (phase) {
    case 1:
      return { pattern: 'calm', freqScale: 1, detuneCents: 0, gain: 1 };
    case 2:
      return { pattern: 'calm', freqScale: 1, detuneCents: distort ? 38 : 0, gain: 1 };
    case 3:
      return { pattern: 'tense', freqScale: 0.5, detuneCents: 0, gain: 0.6 };
    default:
      return { pattern: 'tense', freqScale: 1, detuneCents: distort ? 22 : 0, gain: 1 };
  }
}

/** One loop step is an eighth note. */
export function musicStepMs(pattern: Pick<MusicPattern, 'bpm'>): number {
  return 60000 / pattern.bpm / 2;
}

/** Length of a note (its steps) in ms. */
export function musicNoteMs(pattern: Pick<MusicPattern, 'bpm'>, note: MusicStep): number {
  return note.steps * musicStepMs(pattern);
}

/** Recipe for one note of a music pattern, or null for a rest. */
export function musicNoteRecipe(
  pattern: MusicPattern,
  note: MusicStep,
  profile: SnakeMusicProfile,
): CueRecipe | null {
  if (note.hz === null) return null;
  const durationMs = Math.max(60, Math.round(musicNoteMs(pattern, note) * 0.9));
  const hz = note.hz * profile.freqScale;
  const voice = (detuneCents: number, peakScale: number): ToneLayer => ({
    kind: 'tone',
    wave: pattern.wave,
    startHz: hz,
    endHz: hz,
    detuneCents,
    startMs: 0,
    durationMs,
    peak: pattern.peak * peakScale,
    attackMs: 40,
    releaseMs: Math.min(200, durationMs / 2),
  });
  const layers: ToneLayer[] = [voice(0, 1)];
  if (profile.detuneCents > 0) layers.push(voice(profile.detuneCents, 0.7));
  return { id: `${pattern.id}-note`, durationMs, layers };
}
