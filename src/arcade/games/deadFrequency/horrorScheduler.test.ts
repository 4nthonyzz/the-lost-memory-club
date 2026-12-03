// CHANGED (task 3.24): rewritten for the new scheduler API. Before: the scheduler owned a catalog (ids, routing
// 'inside-radio'/'outside', intervals 14000..7000, events with durationMs) and `nextHorrorEvents(state, t, phase,
// narrative)`. Now every value is read from `presentationConfig` and the call takes one input object.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HORROR_PARAMS,
  createHorrorState,
  horrorParamsFrom,
  nextHorrorEvents,
  planHorror,
  type HorrorActive,
  type HorrorEvent,
  type HorrorId,
  type HorrorInput,
} from './horrorScheduler';
import { DF_PRESENTATION_CONFIG as CFG, type DfPresentationConfig } from './presentationConfig';

const PHASES = ['tuning', 'stabilized', 'listening', 'answering', 'evaluating', 'prepare', 'interference'];

/** The ids a round may play according to the config: its list, plus ambient-whisper from the configured round. */
function configIds(round: 1 | 2 | 3 | 4 | 5): string[] {
  const entry = CFG.horror.byRound[round];
  const ids: string[] = [...entry.allowed];
  if (entry.allowed.length > 0 && round >= CFG.horror.ambientWhisperFromRound) ids.push('ambient-whisper');
  return ids;
}

interface Logged {
  event: HorrorEvent;
  phase: string;
  voiceActive: boolean;
}

/** Effective playback length per id (the caller reports it, not the event). */
const EFFECTIVE_MS: Readonly<Record<string, number>> = { breathing: 5500, knocking: 2500, 'ambient-whisper': 3000 };
const effectiveMs = (id: string): number => EFFECTIVE_MS[id] ?? 2000;

function run(
  seed: number,
  round: number,
  totalMs: number,
  phaseAt: (t: number) => string,
  voiceAt: (t: number) => boolean,
  extra: Partial<HorrorInput> = {},
  params = DEFAULT_HORROR_PARAMS,
  stepMs = 250,
) {
  let state = createHorrorState(seed, round, params);
  const log: Logged[] = [];
  const active: Array<HorrorActive & { endsAtMs: number }> = [];
  let maxActive = 0;
  for (let t = 0; t < totalMs; t += stepMs) {
    for (let i = active.length - 1; i >= 0; i -= 1) if (active[i].endsAtMs <= t) active.splice(i, 1);
    const phase = phaseAt(t);
    const voiceActive = voiceAt(t);
    const step = nextHorrorEvents(state, { nowMs: t, phase, voiceActive, active, ...extra });
    state = step.state;
    for (const event of step.events) {
      log.push({ event, phase, voiceActive });
      active.push({ id: event.id, endsAtMs: t + effectiveMs(event.id) });
    }
    maxActive = Math.max(maxActive, active.length);
  }
  return { log, maxActive };
}

describe('Property 75: horror scheduler', () => {
  it('round 1 has no horror and invalid rounds are empty', () => {
    expect(planHorror(1, 1).effects).toEqual([]);
    expect(planHorror(1, 0).effects).toEqual([]);
    expect(run(1, 1, 120000, () => 'tuning', () => false).log).toEqual([]);
  });

  it('reads ids, routing, gain, fade-in and intervals from presentationConfig (single source of truth)', () => {
    for (const round of [2, 3, 4, 5] as const) {
      const plan = planHorror(1, round);
      expect(plan.effects.map((e) => e.id).sort()).toEqual(configIds(round).sort());
      expect(plan.minIntervalMs).toBe(CFG.horror.byRound[round].minIntervalMs);
      for (const e of plan.effects) {
        expect(e.routing).toBe(CFG.audio.routing[e.id]);
        expect(e.gain).toBe(CFG.audio.gains[e.id]);
        expect(e.fadeInMs).toBe(CFG.horror.fadeInMs[e.id]);
      }
    }
    // A changed config changes the plan: there is no second catalog.
    const changed: DfPresentationConfig = {
      ...CFG,
      horror: { ...CFG.horror, byRound: { ...CFG.horror.byRound, 2: { allowed: ['footsteps'], minIntervalMs: 1234 } } },
    };
    const plan = planHorror(1, 2, horrorParamsFrom(changed));
    expect(plan.effects.map((e) => e.id)).toEqual(['footsteps']);
    expect(plan.minIntervalMs).toBe(1234);
  });

  it('keeps ambient-whisper available from round 4 on, in every later round', () => {
    expect(configIds(3)).not.toContain('ambient-whisper');
    for (const round of [4, 5] as const) expect(planHorror(1, round).effects.map((e) => e.id)).toContain('ambient-whisper');
  });

  it('only configured ids appear per round, with their routing, and minimum intervals hold', () => {
    for (let round = 2; round <= 5; round += 1) {
      for (let seed = 1; seed <= 20; seed += 1) {
        const { log } = run(seed, round, 200000, () => 'tuning', () => false, {}, DEFAULT_HORROR_PARAMS, 250);
        expect(log.length).toBeGreaterThan(0);
        const min = CFG.horror.byRound[round as 2 | 3 | 4 | 5].minIntervalMs;
        log.forEach(({ event }, i) => {
          expect(configIds(round as 2 | 3 | 4 | 5)).toContain(event.id);
          expect(event.routing).toBe(CFG.audio.routing[event.id]);
          expect(event.gain).toBe(CFG.audio.gains[event.id]);
          if (i > 0) expect(event.at - log[i - 1].event.at).toBeGreaterThanOrEqual(min);
        });
      }
    }
  });

  it('minimum intervals decrease by round', () => {
    const m = DEFAULT_HORROR_PARAMS.minIntervalMs;
    expect([m[1], m[2], m[3], m[4], m[5]]).toEqual([60000, 6000, 5000, 4000, 3000]);
  });

  it('is silent during playback, input, prepare and other non-tuning phases', () => {
    for (let seed = 1; seed <= 10; seed += 1) {
      for (let round = 2; round <= 5; round += 1) {
        const { log } = run(seed, round, 200000, (t) => PHASES[Math.floor(t / 3000) % PHASES.length], () => false);
        for (const { phase } of log) expect(['tuning', 'stabilized']).toContain(phase);
        for (const quiet of ['listening', 'answering', 'prepare', 'gate']) {
          expect(run(seed, round, 100000, () => quiet, () => false).log).toEqual([]);
        }
      }
    }
  });

  it('never exceeds 2 concurrent events by their effective durations and never repeats an id while active', () => {
    // Aggressive parameters to stress the cap.
    const params = { ...DEFAULT_HORROR_PARAMS, minIntervalMs: { 1: 0, 2: 500, 3: 500, 4: 500, 5: 500 }, maxConcurrent: 99 };
    for (let seed = 1; seed <= 30; seed += 1) {
      let state = createHorrorState(seed, 5, params);
      const active: HorrorActive[] = [];
      for (let t = 0; t < 120000; t += 100) {
        for (let i = active.length - 1; i >= 0; i -= 1) if ((active[i].endsAtMs ?? 0) <= t) active.splice(i, 1);
        const step = nextHorrorEvents(state, { nowMs: t, phase: 'tuning', voiceActive: false, active });
        state = step.state;
        for (const e of step.events) {
          expect(active.some((a) => a.id === e.id)).toBe(false);
          active.push({ id: e.id, endsAtMs: e.at + effectiveMs(e.id) });
        }
        expect(active.length).toBeLessThanOrEqual(2);
      }
    }
  });

  it('counts a playback of unknown length as active until the caller drops it', () => {
    const state = createHorrorState(3, 2);
    const first = nextHorrorEvents(state, { nowMs: 0, phase: 'tuning', voiceActive: false, active: [] });
    const due = first.state.nextAtMs as number;
    const busy: HorrorActive[] = CFG.horror.byRound[2].allowed.map((id) => ({ id, endsAtMs: null }));
    const blocked = nextHorrorEvents(first.state, { nowMs: due, phase: 'tuning', voiceActive: false, active: busy });
    expect(blocked.events).toEqual([]);
  });

  it('plays in the voice pauses at the full gain; while the voice sounds only a ducked subtle breathing may start', () => {
    const params = DEFAULT_HORROR_PARAMS;
    for (let seed = 1; seed <= 20; seed += 1) {
      for (let round = 2; round <= 5; round += 1) {
        // The voice sounds every other 5 s window: events of the quiet windows are never ducked.
        const { log } = run(seed, round, 200000, () => 'tuning', (t) => Math.floor(t / 5000) % 2 === 0);
        let pauses = 0;
        for (const { event, voiceActive } of log) {
          if (voiceActive) {
            expect(params.duckableIds).toContain(event.id);
            expect(event.ducked).toBe(true);
            expect(event.gain).toBeCloseTo(params.gain[event.id] * params.narrativeDuckGain, 10);
          } else {
            pauses += 1;
            expect(event.ducked).toBe(false);
            expect(event.gain).toBe(params.gain[event.id]);
          }
        }
        expect(pauses).toBeGreaterThan(0);
      }
    }
  });

  it('suppresses an optional event of the same id as its guaranteed scene shortly before the scene could start', () => {
    const sceneIds: HorrorId[] = ['footsteps', 'ambient-whisper'];
    for (let seed = 1; seed <= 15; seed += 1) {
      const guarded = run(seed, 4, 200000, () => 'tuning', () => false, { sceneIds, sceneStartsInMs: CFG.horror.sceneGuardMs });
      expect(guarded.log.length).toBeGreaterThan(0);
      for (const { event } of guarded.log) expect(sceneIds).not.toContain(event.id);
    }
    // Outside the guard window (or with no scene soon) those ids play.
    const far = run(1, 4, 400000, () => 'tuning', () => false, { sceneIds, sceneStartsInMs: CFG.horror.sceneGuardMs + 1 });
    expect(far.log.some(({ event }) => sceneIds.includes(event.id))).toBe(true);
    const none = run(1, 4, 400000, () => 'tuning', () => false, { sceneIds, sceneStartsInMs: null });
    expect(none.log.some(({ event }) => sceneIds.includes(event.id))).toBe(true);
  });

  it('is deterministic per (seed, round) and differs across seeds', () => {
    const a = run(7, 4, 150000, () => 'tuning', () => false).log.map((l) => l.event);
    const b = run(7, 4, 150000, () => 'tuning', () => false).log.map((l) => l.event);
    expect(a).toEqual(b);
    const c = run(8, 4, 150000, () => 'tuning', () => false).log.map((l) => l.event);
    expect(c).not.toEqual(a);
  });
});
