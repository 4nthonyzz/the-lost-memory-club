/**
 * Pure presentation timeline, shared by every game's finale.
 *
 * A timeline is an ordered list of stages with durations. Its state is an immutable value that
 * only moves through `advance(state, dtMs)` and `skip(state)`; both return a new state (or the
 * same object when nothing changes). There is no clock, timer, randomness, React or DOM here:
 * the caller injects elapsed time (for example the loop driver's frame delta).
 *
 * The timeline knows nothing about any game's engine state. It cannot change it.
 */

export interface TimelineStage<Id extends string = string> {
  readonly id: Id;
  readonly durationMs: number;
}

export interface TimelineState<Id extends string = string> {
  /** Sanitised stages: finite, positive durations, clipped so the total is <= the cap. */
  readonly stages: readonly TimelineStage<Id>[];
  readonly totalMs: number;
  readonly elapsedMs: number;
  /** Index of the current stage. The last stage once done. 0 for an empty timeline. */
  readonly stageIndex: number;
  readonly done: boolean;
  /** True only when `skip` ended the timeline before its natural end. */
  readonly skipped: boolean;
}

function validDuration(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Builds the initial state. Stages with an invalid or zero duration are dropped. Stages are
 * kept in order and the total is capped at `maxMs` (later stages are shortened or dropped).
 * An empty result is already done.
 */
export function createTimeline<Id extends string>(
  stages: readonly TimelineStage<Id>[],
  maxMs: number = Number.POSITIVE_INFINITY,
): TimelineState<Id> {
  let remaining = typeof maxMs === 'number' && !Number.isNaN(maxMs) ? Math.max(0, maxMs) : 0;
  const kept: TimelineStage<Id>[] = [];
  let total = 0;
  for (const stage of stages) {
    const duration = Math.min(validDuration(stage.durationMs), remaining);
    if (duration <= 0) continue;
    remaining -= duration;
    total += duration;
    kept.push(Object.freeze({ id: stage.id, durationMs: duration }));
  }
  return Object.freeze({
    stages: Object.freeze(kept),
    totalMs: total,
    elapsedMs: 0,
    stageIndex: 0,
    done: kept.length === 0,
    skipped: false,
  });
}

function indexAt<Id extends string>(stages: readonly TimelineStage<Id>[], elapsedMs: number): number {
  let end = 0;
  for (let i = 0; i < stages.length; i += 1) {
    end += stages[i].durationMs;
    if (elapsedMs < end) return i;
  }
  return Math.max(0, stages.length - 1);
}

/**
 * Moves time forward. Negative, zero, NaN and infinite deltas are ignored (the same state object
 * is returned). A finished timeline never changes.
 */
export function advance<Id extends string>(state: TimelineState<Id>, dtMs: number): TimelineState<Id> {
  if (state.done || typeof dtMs !== 'number' || !Number.isFinite(dtMs) || dtMs <= 0) return state;
  const elapsedMs = Math.min(state.totalMs, state.elapsedMs + dtMs);
  const done = elapsedMs >= state.totalMs;
  return Object.freeze({
    ...state,
    elapsedMs,
    stageIndex: done ? Math.max(0, state.stages.length - 1) : indexAt(state.stages, elapsedMs),
    done,
  });
}

/** Ends the timeline immediately. Skipping a finished timeline returns it unchanged. */
export function skip<Id extends string>(state: TimelineState<Id>): TimelineState<Id> {
  if (state.done) return state;
  return Object.freeze({
    ...state,
    elapsedMs: state.totalMs,
    stageIndex: Math.max(0, state.stages.length - 1),
    done: true,
    skipped: true,
  });
}

/** The current stage, or null for an empty timeline. */
export function currentStage<Id extends string>(state: TimelineState<Id>): TimelineStage<Id> | null {
  return state.stages[state.stageIndex] ?? null;
}

/** Milliseconds spent inside the current stage (its full duration once done). */
export function stageElapsedMs<Id extends string>(state: TimelineState<Id>): number {
  const stage = currentStage(state);
  if (stage === null) return 0;
  if (state.done) return stage.durationMs;
  let start = 0;
  for (let i = 0; i < state.stageIndex; i += 1) start += state.stages[i].durationMs;
  return Math.max(0, Math.min(stage.durationMs, state.elapsedMs - start));
}

/** Progress inside the current stage, 0..1. 1 once done; 1 for an empty timeline. */
export function stageProgress<Id extends string>(state: TimelineState<Id>): number {
  const stage = currentStage(state);
  if (stage === null || state.done) return 1;
  return stageElapsedMs(state) / stage.durationMs;
}
