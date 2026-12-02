/**
 * SNAKE.EXE finale (pure). Builds the presentation sequence that follows a win and the reveal
 * text. No React, DOM, timers, randomness or clock: time comes in as `dtMs`.
 *
 * The finale never reads or writes engine state. It is built from presentation inputs only
 * (reduced flag, config durations, hidden code, standalone flag). A loss has no finale and
 * shows no code; the view simply never starts one.
 *
 * Normal sequence: attack (simulated screen attack, cracks and "SYSTEM BREACH"), corruption,
 * collapse (one brief blackout at its start, <= maxShutdownMs), reveal. Total <= finaleMaxMs.
 * Reduced sequence (reduced motion or reduced distortion): static text only, no blackout, no
 * flashes: failure, recovering, reveal. Total <= reducedFinaleMs.
 */

import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import {
  advance,
  createTimeline,
  currentStage,
  skip,
  stageElapsedMs,
  stageProgress,
  type TimelineState,
} from '../../shared/timeline';
import { DEFAULT_SNAKE_CONFIG, type SnakeConfig } from './config';
import { SNAKE_TEXT, fillText, snakeTextFor, type SnakeLanguage } from './snakeText';

export type SnakeFinaleStageId =
  | 'attack'
  | 'corruption'
  | 'collapse'
  | 'reveal'
  | 'failure'
  | 'recovering';

export type SnakeFinaleTimeline = TimelineState<SnakeFinaleStageId>;

/** Development placeholder shown in Standalone_Mode. Kept equal to the integration constant. */
export const SNAKE_PLACEHOLDER_CODE = 'PLACEHOLDER-CODE';

/**
 * English finale text, derived from the bilingual table in `snakeText.ts`. Other languages are read
 * with `finaleTextFor(language)`.
 *
 * Integration change: the original "Hidden file recovered. Code unavailable." sentence is gone. With
 * no supplied code the reveal shows atmospheric narrative lines (the impossible date and the secret
 * sentence of Tape 01) and is never presented as a missing code. The reveal never unlocks anything.
 */
export const FINALE_TEXT = Object.freeze({
  breach: SNAKE_TEXT.en.finale.breach,
  corruption: SNAKE_TEXT.en.finale.corruption,
  collapse: SNAKE_TEXT.en.finale.collapse,
  failure: SNAKE_TEXT.en.finale.failure,
  recovering: SNAKE_TEXT.en.finale.recovering,
  revealTitle: SNAKE_TEXT.en.finale.revealTitle,
  placeholderCode: `${SNAKE_PLACEHOLDER_CODE} ${SNAKE_TEXT.en.finale.placeholderSuffix}`,
  collapseCaption: SNAKE_TEXT.en.finale.collapseCaption,
  revealDate: SNAKE_TEXT.en.finale.revealDate,
  revealSentence: SNAKE_TEXT.en.finale.revealSentence,
});

/** The finale text for a language (English for anything but 'es'). */
export function finaleTextFor(language: SnakeLanguage | undefined): Readonly<typeof FINALE_TEXT> {
  const f = snakeTextFor(language).finale;
  return {
    breach: f.breach,
    corruption: f.corruption,
    collapse: f.collapse,
    failure: f.failure,
    recovering: f.recovering,
    revealTitle: f.revealTitle,
    placeholderCode: `${SNAKE_PLACEHOLDER_CODE} ${f.placeholderSuffix}`,
    collapseCaption: f.collapseCaption,
    revealDate: f.revealDate,
    revealSentence: f.revealSentence,
  };
}

/** Nominal stage durations before fitting to the configured maximum. */
const NORMAL_STAGES: ReadonlyArray<{ id: SnakeFinaleStageId; durationMs: number }> = [
  { id: 'attack', durationMs: 1500 },
  { id: 'corruption', durationMs: 1200 },
  { id: 'collapse', durationMs: 1300 },
  { id: 'reveal', durationMs: 900 },
];
const REDUCED_STAGES: ReadonlyArray<{ id: SnakeFinaleStageId; durationMs: number }> = [
  { id: 'failure', durationMs: 500 },
  { id: 'recovering', durationMs: 500 },
  { id: 'reveal', durationMs: 400 },
];

/** Blackout length at the start of 'collapse' (normal mode only). Never above maxShutdownMs. */
export const FINALE_BLACKOUT_MS = Math.min(400, DEFAULT_SHARED_LIMITS.maxShutdownMs);

export interface BuildFinaleOptions {
  /** reducedMotion || reducedDistortion. */
  reduced: boolean;
  config?: Readonly<Pick<SnakeConfig, 'finaleMaxMs' | 'reducedFinaleMs'>>;
}

export interface FinaleStagePlan {
  readonly id: SnakeFinaleStageId;
  readonly durationMs: number;
}

function fit(
  base: ReadonlyArray<FinaleStagePlan>,
  maxMs: number,
): FinaleStagePlan[] {
  const total = base.reduce((sum, s) => sum + s.durationMs, 0);
  const cap = Number.isFinite(maxMs) && maxMs > 0 ? maxMs : 0;
  const scale = total > cap ? cap / total : 1;
  return base.map((s) => ({ id: s.id, durationMs: s.durationMs * scale }));
}

/** The stage list for a finale. Total duration is <= the configured maximum. */
export function buildSnakeFinale(options: BuildFinaleOptions): FinaleStagePlan[] {
  const config = options.config ?? DEFAULT_SNAKE_CONFIG;
  return options.reduced
    ? fit(REDUCED_STAGES, Math.min(config.reducedFinaleMs, config.finaleMaxMs))
    : fit(NORMAL_STAGES, config.finaleMaxMs);
}

export interface RevealInput {
  /** Resolved Hidden_Code. Undefined when none was supplied (the integrated game supplies none). */
  hiddenCode?: string | undefined;
  standalone?: boolean | undefined;
  /** Language of the narrative reveal. Default English. */
  language?: SnakeLanguage | undefined;
}

/** Atmospheric reveal used when no code is supplied: two lines, the date and the sentence. */
export function narrativeRevealText(language?: SnakeLanguage): string {
  const f = snakeTextFor(language).finale;
  return `${f.revealDate}\n${f.revealSentence}`;
}

/**
 * Text for the reveal. A supplied code is shown as given. The development placeholder is
 * labelled and only recognised in Standalone_Mode. With no code the reveal is the atmospheric
 * narrative (`narrativeRevealText`), never a "code unavailable" message. A code is never invented.
 */
export function revealText(input: RevealInput): string {
  const code = typeof input.hiddenCode === 'string' ? input.hiddenCode.trim() : '';
  if (code === '') return narrativeRevealText(input.language);
  if (input.standalone === true && code === SNAKE_PLACEHOLDER_CODE) {
    return finaleTextFor(input.language).placeholderCode;
  }
  return code;
}

/** Sentence for the polite live region once the reveal is visible. */
export function revealAnnouncement(text: string, language?: SnakeLanguage): string {
  const f = snakeTextFor(language).finale;
  if (text === narrativeRevealText(language)) return fillText(f.announcement, { text: text.replace('\n', '. ') });
  return fillText(f.announcementCode, { text });
}

/** Presentation-only run state. It holds no engine data. */
export interface SnakeFinaleRun {
  readonly timeline: SnakeFinaleTimeline;
  readonly reduced: boolean;
  readonly revealText: string;
}

export function startSnakeFinale(
  options: BuildFinaleOptions & RevealInput,
): SnakeFinaleRun {
  const config = options.config ?? DEFAULT_SNAKE_CONFIG;
  const cap = options.reduced
    ? Math.min(config.reducedFinaleMs, config.finaleMaxMs)
    : config.finaleMaxMs;
  return Object.freeze({
    timeline: createTimeline(buildSnakeFinale(options), cap),
    reduced: options.reduced,
    revealText: revealText(options),
  });
}

export function advanceFinale(run: SnakeFinaleRun, dtMs: number): SnakeFinaleRun {
  const timeline = advance(run.timeline, dtMs);
  return timeline === run.timeline ? run : Object.freeze({ ...run, timeline });
}

export function skipFinale(run: SnakeFinaleRun): SnakeFinaleRun {
  const timeline = skip(run.timeline);
  return timeline === run.timeline ? run : Object.freeze({ ...run, timeline });
}

/** What the renderer draws. Over the grid area only. */
export interface SnakeFinaleView {
  stage: SnakeFinaleStageId;
  /** Progress inside the stage, 0..1. */
  progress: number;
  reduced: boolean;
  revealText: string;
  /** True during the one brief full-board blackout (normal mode only). */
  blackout: boolean;
  /** True once the sequence ended or was skipped: the reveal screen stays up. */
  done: boolean;
}

export function finaleView(run: SnakeFinaleRun): SnakeFinaleView {
  const stage = currentStage(run.timeline);
  const id: SnakeFinaleStageId = run.timeline.done ? 'reveal' : (stage?.id ?? 'reveal');
  const blackout =
    !run.reduced &&
    !run.timeline.done &&
    stage !== null &&
    stage.id === 'collapse' &&
    stageElapsedMs(run.timeline) < Math.min(FINALE_BLACKOUT_MS, stage.durationMs);
  return {
    stage: id,
    progress: run.timeline.done ? 1 : stageProgress(run.timeline),
    reduced: run.reduced,
    revealText: run.revealText,
    blackout,
    done: run.timeline.done,
  };
}

/** True once the reveal text should be visible (reveal stage reached, or finished). */
export function revealVisible(run: SnakeFinaleRun): boolean {
  return run.timeline.done || currentStage(run.timeline)?.id === 'reveal';
}
