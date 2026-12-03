/**
 * Ghost-button scheduler and presenter (Batch 06; Req 32.3 to 32.10; Properties 40, 41).
 * Seeded, deterministic, node environment.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { nextInt } from '../../shared/rng';
import { DEFAULT_DEAD_FREQUENCY_CONFIG, SIGNAL_IDS } from './config';
import type { DeadFrequencyInput, DeadFrequencyState } from './config';
import { currentSequence, init, step as engineStep } from './engine';

/** DF Lost Signal (Task 3.14): the lock enters `stabilized`; this local `step` plays the controller role and forwards `narrativeDone` at once, so these post-lock tests are unchanged. */
const step: typeof engineStep = (state, input, config) => {
  const next = engineStep(state, input, config);
  return next.phase === 'stabilized' ? engineStep(next, { kind: 'narrativeDone' }, config) : next;
};
import {
  GHOST_DURATION_MS,
  buildGhostPlan,
  createGhostScheduler,
  ghostDue,
  ghostOnPlayerPress,
  isEligible,
} from './ghostButtons';
import type { GhostEvent, GhostSchedulerState } from './ghostButtons';
import { GHOST_CAPTION, createGhostPresenter } from './ghostPresenter';

const ITERATIONS = DEFAULT_SHARED_LIMITS.propertyIterations;
const CFG = DEFAULT_DEAD_FREQUENCY_CONFIG;
const DT = 50;

function seeds(count: number = ITERATIONS): number[] {
  const out: number[] = [];
  let seed = 4242;
  for (let i = 0; i < count; i += 1) {
    const r = nextInt(seed, 2147483647);
    out.push(r.value);
    seed = r.seed;
  }
  return out;
}

function make(seed: number, over: Partial<DeadFrequencyState>): DeadFrequencyState {
  return { ...init(seed), session: 'playing', ...over };
}

/** Runs ticks against a constant engine state and returns the start times (ms from the first tick). */
function runConstant(seed: number, engine: DeadFrequencyState, totalMs: number): number[] {
  let sched = createGhostScheduler(seed);
  const starts: number[] = [];
  for (let t = DT; t <= totalMs; t += DT) {
    const r = ghostDue(sched, engine, DT);
    sched = r.schedulerState;
    if (r.start !== undefined) starts.push(t);
  }
  return starts;
}

describe('isEligible', () => {
  const base = make(1, { round: 4, phase: 'answering' });

  it('is true only in tuning or answering of rounds 4 and 5 with nothing else running', () => {
    expect(isEligible(base)).toBe(true);
    expect(isEligible({ ...base, phase: 'tuning' })).toBe(true);
    expect(isEligible({ ...base, round: 5 })).toBe(true);
  });

  it('is false in rounds 1 to 3', () => {
    for (const round of [1, 2, 3] as const) {
      expect(isEligible({ ...base, round })).toBe(false);
      expect(isEligible({ ...base, round, phase: 'tuning' })).toBe(false);
    }
  });

  it('is false in every other phase and while playback, pre-roll, manifestation or dialogue is active', () => {
    expect(isEligible({ ...base, phase: 'listening' })).toBe(false);
    expect(isEligible({ ...base, phase: 'interference' })).toBe(false);
    expect(isEligible({ ...base, phase: 'evaluating' })).toBe(false);
    expect(isEligible({ ...base, phase: 'roundComplete' })).toBe(false);
    expect(isEligible({ ...base, phase: 'finalTransmission' })).toBe(false);
    expect(isEligible({ ...base, phase: 'ended' })).toBe(false);
    expect(isEligible({ ...base, playback: { index: 0, elapsedMs: 0, cue: 'bell' } })).toBe(false);
    expect(isEligible({ ...base, preRollRemainingMs: 100 })).toBe(false);
    expect(isEligible({ ...base, manifestation: { round: 4, remainingMs: 100 } })).toBe(false);
    expect(isEligible({ ...base, dialogue: { round: 4, elapsedMs: 0 } })).toBe(false);
  });

  it('is false unless the session is playing', () => {
    expect(isEligible({ ...base, session: 'ready' })).toBe(false);
    expect(isEligible({ ...base, session: 'won' })).toBe(false);
    expect(isEligible({ ...base, session: 'lost' })).toBe(false);
  });
});

describe('buildGhostPlan', () => {
  it('is empty for rounds 1 to 3 and non-empty, ordered and spaced for rounds 4 and 5', () => {
    for (const seed of seeds()) {
      for (const round of [1, 2, 3]) expect(buildGhostPlan(seed, round)).toEqual([]);
      for (const round of [4, 5]) {
        const plan = buildGhostPlan(seed, round);
        expect(plan.length).toBeGreaterThan(0);
        plan.forEach((ev, i) => {
          expect(SIGNAL_IDS).toContain(ev.button);
          expect(ev.durationMs).toBe(GHOST_DURATION_MS);
          expect(ev.atMs).toBeGreaterThanOrEqual(CFG.ghostGuardMs);
          if (i > 0) expect(ev.atMs - plan[i - 1].atMs).toBeGreaterThanOrEqual(CFG.ghostMinIntervalMs);
        });
      }
    }
  });

  it('is deterministic and varies with the seed', () => {
    for (const seed of seeds(20)) expect(buildGhostPlan(seed, 4)).toEqual(buildGhostPlan(seed, 4));
    const distinct = new Set(seeds().map((s) => JSON.stringify(buildGhostPlan(s, 4))));
    expect(distinct.size).toBeGreaterThan(1);
  });
});

describe('ghostDue: suppression', () => {
  const variants: Array<[string, Partial<DeadFrequencyState>]> = [
    ['round 1 answering', { round: 1, phase: 'answering' }],
    ['round 2 tuning', { round: 2, phase: 'tuning' }],
    ['round 3 answering', { round: 3, phase: 'answering' }],
    ['listening playback', { round: 4, phase: 'listening', playback: { index: 0, elapsedMs: 0, cue: 'bell' } }],
    ['pre-roll', { round: 4, phase: 'listening', preRollRemainingMs: 400 }],
    ['manifestation', { round: 5, phase: 'listening', manifestation: { round: 5, remainingMs: 800 } }],
    ['interference pre-roll', { round: 5, phase: 'interference', preRollRemainingMs: 400 }],
    ['interference playback', { round: 5, phase: 'interference', playback: { index: 1, elapsedMs: 10, cue: null } }],
    ['roundComplete dialogue', { round: 4, phase: 'roundComplete', dialogue: { round: 4, elapsedMs: 0 } }],
    ['finalTransmission', { round: 5, phase: 'finalTransmission', session: 'won' }],
    ['ended', { round: 5, phase: 'ended', session: 'lost' }],
    ['ready', { round: 4, phase: 'tuning', session: 'ready' }],
  ];

  it('never starts a ghost in a suppressed state (100 seeds)', () => {
    for (const seed of seeds()) {
      for (const [, over] of variants) {
        expect(runConstant(seed, make(seed, over), 20000)).toEqual([]);
      }
    }
  }, 30000); // 100 seeds x 12 states x 400 ticks.

  it('starts ghosts in eligible states of rounds 4 and 5', () => {
    for (const seed of seeds(20)) {
      for (const round of [4, 5] as const) {
        for (const phase of ['tuning', 'answering'] as const) {
          expect(runConstant(seed, make(seed, { round, phase }), 6000).length).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe('ghostDue: guard time and minimum interval', () => {
  it('keeps at least the minimum interval between starts and the guard after entering eligibility', () => {
    for (const seed of seeds()) {
      const starts = runConstant(seed, make(seed, { round: 4, phase: 'answering' }), 60000);
      expect(starts.length).toBeGreaterThan(3);
      expect(starts[0]).toBeGreaterThanOrEqual(CFG.ghostGuardMs);
      starts.forEach((t, i) => {
        if (i > 0) expect(t - starts[i - 1]).toBeGreaterThanOrEqual(CFG.ghostMinIntervalMs);
      });
    }
  });

  it('re-arms the guard on every ineligible tick (counts from the end of a valid cue)', () => {
    const seed = 7;
    const eligible = make(seed, { round: 4, phase: 'answering' });
    const playing = make(seed, { round: 4, phase: 'listening', playback: { index: 0, elapsedMs: 0, cue: 'bell' } });
    let sched: GhostSchedulerState = { ...createGhostScheduler(seed), round: 4, plan: [{ atMs: 0, button: 'bell', durationMs: 300 }], clockMs: 5000, guardMs: 0 };
    sched = ghostDue(sched, playing, DT).schedulerState;
    for (let t = DT; t < CFG.ghostGuardMs; t += DT) {
      const r = ghostDue(sched, eligible, DT);
      expect(r.start).toBeUndefined();
      sched = r.schedulerState;
    }
    expect(ghostDue(sched, eligible, DT).start).toBeDefined();
  });

  it('a player press cancels due events and re-arms the guard (Property 41, scheduler side)', () => {
    const seed = 3;
    const eligible = make(seed, { round: 4, phase: 'answering' });
    const due: GhostEvent = { atMs: 0, button: 'beep', durationMs: 300 };
    const later: GhostEvent = { atMs: 1100, button: 'melody', durationMs: 300 };
    const armed = (plan: GhostEvent[]): GhostSchedulerState => ({
      ...createGhostScheduler(seed),
      round: 4,
      plan,
      clockMs: 1000,
      guardMs: 0,
    });

    // A due event is cancelled by the press and never starts.
    let s = ghostOnPlayerPress(armed([due]));
    for (let i = 0; i < 40; i += 1) {
      const r = ghostDue(s, eligible, DT);
      expect(r.start).toBeUndefined();
      s = r.schedulerState;
    }

    // A later event waits for the guard: no start in the first 9 ticks, start on the 10th.
    s = ghostOnPlayerPress(armed([later]));
    for (let i = 1; i <= 10; i += 1) {
      const r = ghostDue(s, eligible, DT);
      s = r.schedulerState;
      if (i < 10) expect(r.start).toBeUndefined();
      else expect(r.start).toEqual(later);
    }
  });
});

describe('ghostDue: determinism', () => {
  it('same seed and same engine states give identical results', () => {
    for (const seed of seeds(20)) {
      const eng = make(seed, { round: 5, phase: 'tuning' });
      expect(runConstant(seed, eng, 30000)).toEqual(runConstant(seed, eng, 30000));
    }
  });

  it('ignores non-positive dt', () => {
    const eng = make(1, { round: 4, phase: 'answering' });
    const s = createGhostScheduler(1);
    expect(ghostDue(s, eng, 0).start).toBeUndefined();
    expect(ghostDue(s, eng, -5).start).toBeUndefined();
    expect(ghostDue(s, eng, Number.NaN).start).toBeUndefined();
  });
});

describe('ghost presenter', () => {
  const ev = (button: GhostEvent['button'] = 'bell', durationMs = 300): GhostEvent => ({ atMs: 0, button, durationMs });

  function recorder() {
    const stops: number[] = [];
    const played: string[] = [];
    return {
      stops,
      played,
      play: (button: GhostEvent['button']) => {
        played.push(button);
        return { stop: (rampMs: number) => void stops.push(rampMs) };
      },
    };
  }

  it('shows a ghost highlight with the caption, then expires after its duration', () => {
    const p = createGhostPresenter();
    expect(p.active()).toBeNull();
    expect(p.caption()).toBeNull();
    p.show(ev('melody'));
    expect(p.active()).toEqual({ button: 'melody', style: 'ghost' });
    expect(p.caption()).toBe(GHOST_CAPTION);
    expect(GHOST_CAPTION).toBe('[ghost signal]');
    p.update(299);
    expect(p.active()).not.toBeNull();
    p.update(1);
    expect(p.active()).toBeNull();
    expect(p.caption()).toBeNull();
  });

  it('queues a second ghost behind the active one instead of overlapping', () => {
    const p = createGhostPresenter();
    p.show(ev('bell'));
    p.show(ev('beep'));
    expect(p.active()?.button).toBe('bell');
    expect(p.pendingCount()).toBe(1);
    p.update(300);
    expect(p.active()?.button).toBe('beep');
    expect(p.pendingCount()).toBe(0);
  });

  it('a player press clears active and pending in the same call and fades the sound with at least 50 ms', () => {
    const rec = recorder();
    const p = createGhostPresenter({ playGhostSound: rec.play });
    p.show(ev('bell'));
    p.show(ev('beep'));
    p.show(ev('melody'));
    p.onPlayerPress();
    expect(p.active()).toBeNull();
    expect(p.caption()).toBeNull();
    expect(p.pendingCount()).toBe(0);
    expect(rec.stops).toHaveLength(1);
    expect(rec.stops[0]).toBeGreaterThanOrEqual(50);
    p.update(5000);
    expect(p.active()).toBeNull();
    expect(rec.played).toEqual(['bell']);
  });

  it('stops the sound when a ghost expires and when disposed; dispose ignores later input', () => {
    const rec = recorder();
    const p = createGhostPresenter({ playGhostSound: rec.play });
    p.show(ev('bell'));
    p.update(300);
    expect(rec.stops).toEqual([50]);
    p.show(ev('beep'));
    p.show(ev('melody'));
    p.dispose();
    expect(rec.stops).toHaveLength(2);
    expect(p.active()).toBeNull();
    expect(p.pendingCount()).toBe(0);
    p.show(ev('heartbeat'));
    p.update(100);
    expect(p.active()).toBeNull();
    expect(rec.played).toEqual(['bell', 'beep']);
  });

  it('never throws when the audio player or its stop handle throws', () => {
    const p = createGhostPresenter({
      playGhostSound: (button) => {
        if (button === 'bell') throw new Error('audio failed');
        return {
          stop: () => {
            throw new Error('stop failed');
          },
        };
      },
    });
    expect(() => {
      p.show(ev('bell'));
      p.show(ev('beep'));
      p.update(300);
      p.onPlayerPress();
      p.show(ev('melody'));
      p.dispose();
    }).not.toThrow();
    expect(p.active()).toBeNull();
  });

  it('works without a sound player and with a player that returns null', () => {
    const p = createGhostPresenter({ playGhostSound: () => null });
    p.show(ev());
    p.onPlayerPress();
    expect(p.active()).toBeNull();
  });

  it('Property 41: after any press there is nothing pending or active (100 seeds)', () => {
    for (const seed of seeds()) {
      const rec = recorder();
      const p = createGhostPresenter({ playGhostSound: rec.play });
      let s = seed;
      for (let i = 0; i < 60; i += 1) {
        const op = nextInt(s, 3);
        s = op.seed;
        const arg = nextInt(s, 400);
        s = arg.seed;
        if (op.value === 0) p.show(ev(SIGNAL_IDS[arg.value % 4], 100 + arg.value));
        else if (op.value === 1) p.update(arg.value);
        else {
          p.onPlayerPress();
          expect(p.active()).toBeNull();
          expect(p.caption()).toBeNull();
          expect(p.pendingCount()).toBe(0);
        }
      }
      p.dispose();
      expect(p.active()).toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------
// Independence (Property 40): a bot plays the real engine; the ghost layer only observes.
// ---------------------------------------------------------------------------

interface BotResult {
  states: DeadFrequencyState[];
  starts: Array<{ timeMs: number; state: DeadFrequencyState; sinceIneligibleMs: number; sincePressMs: number }>;
}

function playBot(seed: number, withGhost: boolean): BotResult {
  let state = init(seed);
  const states: DeadFrequencyState[] = [state];
  const starts: BotResult['starts'] = [];
  let sched = createGhostScheduler(seed);
  const presenter = createGhostPresenter();
  let time = 0;
  let lastIneligible = 0;
  let lastPress = -Infinity;
  let waited = 0;

  const send = (input: DeadFrequencyInput): void => {
    state = step(state, input);
    states.push(state);
    if (!withGhost) return;
    if (input.kind === 'press') {
      sched = ghostOnPlayerPress(sched);
      presenter.onPlayerPress();
      lastPress = time;
    } else if (input.kind === 'tick') {
      time += input.dtMs;
      if (!isEligible(state)) lastIneligible = time;
      const r = ghostDue(sched, state, input.dtMs);
      sched = r.schedulerState;
      presenter.update(input.dtMs);
      if (r.start !== undefined) {
        presenter.show(r.start);
        starts.push({ timeMs: time, state, sinceIneligibleMs: time - lastIneligible, sincePressMs: time - lastPress });
      }
    }
  };

  send({ kind: 'start' });
  for (let n = 0; n < 12000 && state.session === 'playing'; n += 1) {
    switch (state.phase) {
      case 'tuning':
        if (state.tuner !== state.target) send({ kind: 'tune', delta: state.target - state.tuner });
        else send({ kind: 'tick', dtMs: DT });
        break;
      case 'answering': {
        const hold = state.round >= 4 ? 3000 : 0;
        if (waited < hold) {
          waited += DT;
          send({ kind: 'tick', dtMs: DT });
        } else {
          const seq = currentSequence(state);
          if (state.buffer.length < seq.length) send({ kind: 'press', button: seq[state.buffer.length] });
          else {
            waited = 0;
            send({ kind: 'confirm' });
          }
        }
        break;
      }
      case 'roundComplete':
        if (state.dialogue !== null && state.dialogue.elapsedMs >= CFG.dialogueMinMs) send({ kind: 'advance' });
        else send({ kind: 'tick', dtMs: DT });
        break;
      default:
        send({ kind: 'tick', dtMs: DT });
    }
  }
  return { states, starts };
}

describe('independence from the engine (Property 40)', () => {
  const botSeeds = seeds(20);

  it('the real engine reaches the end of the run in the bot script', () => {
    const { states } = playBot(botSeeds[0], false);
    expect(states[states.length - 1].session).toBe('won');
  });

  it('identical engine states with and without the ghost scheduler and presenter attached', () => {
    for (const seed of botSeeds) {
      expect(playBot(seed, true).states).toEqual(playBot(seed, false).states);
    }
  }, 30000); // Two full seeded engine runs per seed.

  it('ghosts occur in the real run only in eligible states, respecting guard and interval', () => {
    let total = 0;
    for (const seed of botSeeds) {
      const { starts } = playBot(seed, true);
      total += starts.length;
      starts.forEach((s, i) => {
        expect(isEligible(s.state)).toBe(true);
        expect([4, 5]).toContain(s.state.round);
        expect(['tuning', 'answering']).toContain(s.state.phase);
        expect(s.sinceIneligibleMs).toBeGreaterThanOrEqual(CFG.ghostGuardMs);
        expect(s.sincePressMs).toBeGreaterThanOrEqual(CFG.ghostGuardMs);
        if (i > 0) expect(s.timeMs - starts[i - 1].timeMs).toBeGreaterThanOrEqual(CFG.ghostMinIntervalMs);
      });
    }
    expect(total).toBeGreaterThan(0);
  }, 30000); // Full seeded engine runs.
});
