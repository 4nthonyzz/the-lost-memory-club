/**
 * DF Lost Signal optional horror scheduler (pure, deterministic per `(seed, round)`, Req 31.17 to 31.20).
 *
 * It decides which optional horror sample may start and when. It never plays audio, reads the
 * clock, or uses `Math.random`: time is passed in and randomness comes from the seeded RNG.
 *
 * Single source of truth (task 3.24): which ids are allowed per round, the minimum intervals, the
 * absolute gains, the routing and the fade-ins all come from `presentationConfig.ts`
 * (`horror.byRound`, `horror.*`, `audio.gains`, `audio.routing`). This module has no catalog of its own.
 *
 * Priority (Req 31.20): patterns > dialogue > feedback > horror > static. Optional horror is
 * therefore silent during playback, input and prepare. It may start in the pauses between the
 * narrative fragments (`voiceActive` false). While narrative audio is actually sounding
 * (`voiceActive` true) only the subtle breathing ids may start, at the ducked gain. The same id
 * never overlaps itself, at most `maxConcurrent` (never above 2) events are active at once, and an
 * event of the same id as a guaranteed scene sound is suppressed shortly before that scene could
 * start. The caller reports what is really sounding (`active`, with the effective length of each
 * playback), so the concurrency bookkeeping follows the real durations.
 */
import { mixSeed, nextInt } from '../../shared/rng';
import { DF_PRESENTATION_CONFIG } from './presentationConfig';
import type { DfHorrorId, DfPresentationConfig, DfRouting } from './presentationConfig';

export type HorrorId = DfHorrorId;

export interface HorrorEvent {
  readonly id: HorrorId;
  /** Start time in the caller's clock (ms). */
  readonly at: number;
  /** Routing from `audio.routing`. */
  readonly routing: DfRouting;
  /** Final absolute level: the configured gain, times the duck factor when narrative audio is sounding. */
  readonly gain: number;
  readonly fadeInMs: number;
  /** True when the event starts while narrative audio is sounding (its gain was ducked). */
  readonly ducked: boolean;
}

export interface HorrorEffectSpec {
  readonly id: HorrorId;
  readonly routing: DfRouting;
  /** Absolute level from `audio.gains`. */
  readonly gain: number;
  readonly fadeInMs: number;
}

export interface HorrorParams {
  /** Ids allowed per round (1 to 5), including `ambient-whisper` from `ambientWhisperFromRound`. */
  readonly allowedByRound: Readonly<Record<number, readonly HorrorId[]>>;
  /** Minimum interval between two events, by round (1 to 5). 0 or less means no horror. */
  readonly minIntervalMs: Readonly<Record<number, number>>;
  readonly routing: Readonly<Record<HorrorId, DfRouting>>;
  readonly gain: Readonly<Record<HorrorId, number>>;
  readonly fadeInMs: Readonly<Record<HorrorId, number>>;
  /** Random extra interval as a fraction of the minimum (0 to 1). */
  readonly jitterFraction: number;
  /** Hard cap, clamped to 2. */
  readonly maxConcurrent: number;
  /** Gain factor of an event that starts while narrative audio is sounding. */
  readonly narrativeDuckGain: number;
  /** Ids that may start while narrative audio is sounding. */
  readonly duckableIds: readonly HorrorId[];
  /** Delay applied when the scheduler resumes after a suppressed phase. */
  readonly resumeDelayMs: number;
  /** An event of the same id as a guaranteed scene sound is suppressed within this time before the scene could start. */
  readonly sceneGuardMs: number;
}

const ROUNDS = [1, 2, 3, 4, 5] as const;

/** Builds the scheduler parameters from the presentation config (the only source of values). */
export function horrorParamsFrom(pres: DfPresentationConfig): HorrorParams {
  const allowedByRound: Record<number, readonly HorrorId[]> = {};
  const minIntervalMs: Record<number, number> = {};
  for (const r of ROUNDS) {
    const entry = pres.horror.byRound[r];
    const ids: HorrorId[] = [...entry.allowed];
    if (entry.allowed.length > 0 && r >= pres.horror.ambientWhisperFromRound) ids.push('ambient-whisper');
    allowedByRound[r] = Object.freeze(ids);
    minIntervalMs[r] = entry.minIntervalMs;
  }
  const ids: HorrorId[] = [
    'breathing', 'disconnect', 'distant-laugh', 'door-creak', 'entity-breathing', 'final-tone', 'footsteps',
    'heavy-breathing', 'knocking', 'urgent-knocking', 'whisper', 'ambient-whisper',
  ];
  const pick = <T>(table: Readonly<Record<string, T>>): Record<HorrorId, T> =>
    Object.fromEntries(ids.map((id) => [id, table[id]])) as Record<HorrorId, T>;
  return Object.freeze({
    allowedByRound: Object.freeze(allowedByRound),
    minIntervalMs: Object.freeze(minIntervalMs),
    routing: Object.freeze(pick(pres.audio.routing)),
    gain: Object.freeze(pick(pres.audio.gains)),
    fadeInMs: Object.freeze(pick(pres.horror.fadeInMs)),
    jitterFraction: pres.horror.jitterFraction,
    maxConcurrent: pres.horror.maxConcurrent,
    narrativeDuckGain: pres.horror.narrativeDuckGain,
    duckableIds: Object.freeze([...pres.horror.duckableIds]),
    resumeDelayMs: pres.horror.resumeDelayMs,
    sceneGuardMs: pres.horror.sceneGuardMs,
  });
}

export const DEFAULT_HORROR_PARAMS: HorrorParams = horrorParamsFrom(DF_PRESENTATION_CONFIG);

export interface HorrorPlan {
  readonly seed: number;
  readonly round: number;
  readonly minIntervalMs: number;
  readonly effects: readonly HorrorEffectSpec[];
  readonly params: HorrorParams;
}

/** Deterministic plan of the effects allowed in a round. Round 1 (or invalid rounds) has none. */
export function planHorror(seed: number, round: number, params: HorrorParams = DEFAULT_HORROR_PARAMS): HorrorPlan {
  const interval = Number.isInteger(round) ? params.minIntervalMs[round] ?? 0 : 0;
  const allowed = Number.isInteger(round) ? params.allowedByRound[round] ?? [] : [];
  const effects =
    interval > 0
      ? allowed.map((id): HorrorEffectSpec => ({
          id,
          routing: params.routing[id],
          gain: params.gain[id],
          fadeInMs: params.fadeInMs[id],
        }))
      : [];
  return { seed, round, minIntervalMs: interval, effects, params };
}

export interface HorrorState {
  readonly plan: HorrorPlan;
  readonly rngSeed: number;
  readonly nextAtMs: number | null;
}

export function createHorrorState(seed: number, round: number, params: HorrorParams = DEFAULT_HORROR_PARAMS): HorrorState {
  const plan = planHorror(seed, round, params);
  return { plan, rngSeed: mixSeed(seed, round), nextAtMs: null };
}

/** Phases where horror may play. Everything else (listening, answering, evaluating, prepare, ...) is silent. */
export function horrorAllowedInPhase(phase: string): boolean {
  return phase === 'tuning' || phase === 'stabilized';
}

/** An optional horror sample that is sounding. `endsAtMs` is its start plus its EFFECTIVE length, or null when unknown. */
export interface HorrorActive {
  readonly id: HorrorId;
  readonly endsAtMs: number | null;
}

export interface HorrorInput {
  readonly nowMs: number;
  readonly phase: string;
  /** True while narrative audio (a fragment, its fade or the full message) is actually sounding. */
  readonly voiceActive: boolean;
  /** What is sounding now, as reported by the caller from the real playbacks. */
  readonly active: readonly HorrorActive[];
  /** Ids of the guaranteed scene of this round (empty when none). */
  readonly sceneIds?: readonly HorrorId[];
  /** Time until the guaranteed scene could start, in ms, or null when it cannot start soon. */
  readonly sceneStartsInMs?: number | null;
}

export interface HorrorStep {
  readonly state: HorrorState;
  readonly events: readonly HorrorEvent[];
}

/** Advances the scheduler. Returns the next state and at most one event to start. */
export function nextHorrorEvents(state: HorrorState, input: HorrorInput): HorrorStep {
  const { plan } = state;
  const nowMs = input.nowMs;
  if (plan.effects.length === 0) return { state, events: [] };

  const interval = plan.minIntervalMs;
  const jitterMax = Math.floor(interval * Math.max(0, plan.params.jitterFraction));
  const resumeAt = nowMs + Math.max(0, plan.params.resumeDelayMs);

  if (!horrorAllowedInPhase(input.phase)) {
    const nextAtMs = state.nextAtMs === null ? null : Math.max(state.nextAtMs, resumeAt);
    return { state: { ...state, nextAtMs }, events: [] };
  }

  if (state.nextAtMs === null) {
    const j = nextInt(state.rngSeed, jitterMax + 1);
    return { state: { ...state, rngSeed: j.seed, nextAtMs: nowMs + interval + j.value }, events: [] };
  }
  if (nowMs < state.nextAtMs) return { state, events: [] };

  const stillActive = input.active.filter((a) => a.endsAtMs === null || a.endsAtMs > nowMs);
  const cap = Math.min(2, Math.max(1, Math.floor(plan.params.maxConcurrent)));
  const busy = new Set(stillActive.map((a) => a.id));
  let pool = plan.effects.filter((e) => !busy.has(e.id));
  if (input.voiceActive) pool = pool.filter((e) => plan.params.duckableIds.includes(e.id));
  const sceneIds = input.sceneIds ?? [];
  const soon = input.sceneStartsInMs;
  if (sceneIds.length > 0 && soon !== undefined && soon !== null && soon <= plan.params.sceneGuardMs) {
    pool = pool.filter((e) => !sceneIds.includes(e.id));
  }
  if (stillActive.length >= cap || pool.length === 0) {
    return { state: { ...state, nextAtMs: Math.max(state.nextAtMs, resumeAt) }, events: [] };
  }

  const pick = nextInt(state.rngSeed, pool.length);
  const jit = nextInt(pick.seed, jitterMax + 1);
  const effect = pool[pick.value];
  const ducked = input.voiceActive;
  const event: HorrorEvent = {
    id: effect.id,
    at: nowMs,
    routing: effect.routing,
    gain: ducked ? effect.gain * plan.params.narrativeDuckGain : effect.gain,
    fadeInMs: effect.fadeInMs,
    ducked,
  };
  return {
    state: { plan, rngSeed: jit.seed, nextAtMs: nowMs + interval + jit.value },
    events: [event],
  };
}
