import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { mixSeed, nextInt } from '../../shared/rng';
import { canTransition } from '../../shared/session';
import {
  DEFAULT_DEAD_FREQUENCY_CONFIG,
  INCOMPLETE_HINT,
  SIGNAL_IDS,
} from './config';
import type { DeadFrequencyConfig, DeadFrequencyInput, DeadFrequencyState, SoundButton } from './config';
import { clarityOf, connectedEvent, init, isLocked, maxTickMs, roundPhaseOf, step as engineStep } from './engine';
import { displayMHz, inTolerance, signalClarity, signalStrength } from './signal';
import { buildSchedule, generateRoundTargets, guardedDisplacementTarget, placeDial } from './stabilization';

/**
 * DF Lost Signal: the lock now enters `stabilized`, which waits for the controller's
 * `narrativeDone`. The pre-existing flow tests below exercise everything after the lock, so this
 * local `step` plays the controller role and forwards `narrativeDone` at once. That is the only
 * changed behavior for them (assertions that saw `listening` right after the lock still hold).
 * The `stabilized` gate itself is tested directly with `engineStep` in the "DF Lost Signal" blocks.
 */
function step(
  state: DeadFrequencyState,
  input: DeadFrequencyInput,
  config: DeadFrequencyConfig = DEFAULT_DEAD_FREQUENCY_CONFIG,
): DeadFrequencyState {
  const next = engineStep(state, input, config);
  return next.phase === 'stabilized' ? engineStep(next, { kind: 'narrativeDone' }, config) : next;
}

const ITERATIONS = DEFAULT_SHARED_LIMITS.propertyIterations;
const CONFIG = DEFAULT_DEAD_FREQUENCY_CONFIG;
const MESSAGES = CONFIG.messages;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function seeds(): number[] {
  const out: number[] = [];
  let seed = 4242;
  for (let i = 0; i < ITERATIONS; i += 1) {
    const r = nextInt(seed, 2147483647);
    out.push(r.value);
    seed = r.seed;
  }
  return out;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function run(state: DeadFrequencyState, inputs: DeadFrequencyInput[]): DeadFrequencyState {
  return inputs.reduce((s, input) => step(s, input), state);
}

function ticks(count: number, dtMs: number): DeadFrequencyInput[] {
  return Array.from({ length: count }, () => ({ kind: 'tick', dtMs }) as DeadFrequencyInput);
}

function playing(seed: number, target?: unknown): DeadFrequencyState {
  return step(init(seed, CONFIG, target), { kind: 'start' });
}

/** Moves the tuner onto the target (always a legal tune input). */
function tuneToTarget(state: DeadFrequencyState): DeadFrequencyState {
  return step(state, { kind: 'tune', delta: state.target - state.tuner });
}

/** Locks the signal: round 1 listening, inside the inactive pre-playback interval. */
function lockSignal(seed: number): DeadFrequencyState {
  return run(tuneToTarget(playing(seed)), ticks(15, 100));
}

/** Ticks 100 ms at a time until the pre-playback interval ends (playback started at index 0). */
function skipPreRoll(state: DeadFrequencyState): DeadFrequencyState {
  let s = state;
  for (let i = 0; i < 100 && s.preRollRemainingMs !== null; i += 1) {
    s = step(s, { kind: 'tick', dtMs: 100 });
  }
  return s;
}

/** Locks the signal and skips the pre-roll: round 1 playback has just lit the first cue. */
function lockedPlaying(seed: number): DeadFrequencyState {
  return skipPreRoll(lockSignal(seed));
}

/** Ticks 100 ms at a time until the phase leaves listening/interference. */
function finishPlayback(state: DeadFrequencyState, config: DeadFrequencyConfig = CONFIG): DeadFrequencyState {
  let s = state;
  for (let i = 0; i < 2000 && (s.phase === 'listening' || s.phase === 'interference'); i += 1) {
    s = step(s, { kind: 'tick', dtMs: 100 }, config);
  }
  return s;
}

/**
 * Aligned bot: while the phase is `tuning`, moves the dial toward the ACTIVE target by at most
 * 10 units (a legal Shift-arrow tune) and then sends one 100 ms tick, until tuning ends.
 */
function botTune(state: DeadFrequencyState, config: DeadFrequencyConfig = CONFIG): DeadFrequencyState {
  let s = state;
  for (let i = 0; i < 1000 && s.phase === 'tuning' && s.session === 'playing'; i += 1) {
    const delta = Math.max(-10, Math.min(10, s.target - s.tuner));
    if (delta !== 0) s = step(s, { kind: 'tune', delta }, config);
    s = step(s, { kind: 'tick', dtMs: 100 }, config);
  }
  return s;
}

/** Ticks through the dialogue gate (at least the minimum interval) and sends `advance`. */
function passGate(state: DeadFrequencyState, config: DeadFrequencyConfig = CONFIG): DeadFrequencyState {
  let s = state;
  for (let i = 0; i < 100 && s.phase === 'roundComplete' && s.dialogue !== null; i += 1) {
    if (s.dialogue.elapsedMs >= config.dialogueMinMs) return step(s, { kind: 'advance' }, config);
    s = step(s, { kind: 'tick', dtMs: 100 }, config);
  }
  return s;
}

function seqOf(state: DeadFrequencyState): SoundButton[] {
  return state.sequences[state.round - 1];
}

function pressAll(state: DeadFrequencyState, buttons: readonly SoundButton[]): DeadFrequencyState {
  return buttons.reduce((s, button) => step(s, { kind: 'press', button }), state);
}

function wrongBuffer(sequence: readonly SoundButton[]): SoundButton[] {
  const wrong = SIGNAL_IDS.find((id) => id !== sequence[0]) as SoundButton;
  return [wrong, ...sequence.slice(1)];
}

/** Answers the current round correctly from an `answering` state. */
function answerCorrect(state: DeadFrequencyState): DeadFrequencyState {
  return step(pressAll(step(state, { kind: 'clear' }), seqOf(state)), { kind: 'confirm' });
}

/**
 * Answers the current round (rounds 1 to 4) correctly, passes the dialogue gate, and lets the
 * aligned bot lock the next round: the result is the start of the next round's listening
 * (manifestation window in rounds 4 and 5, otherwise the fresh pre-roll).
 */
function toNextRound(state: DeadFrequencyState, config: DeadFrequencyConfig = CONFIG): DeadFrequencyState {
  const answered = step(pressAll(step(state, { kind: 'clear' }, config), seqOf(state)), { kind: 'confirm' }, config);
  return botTune(passGate(answered, config), config);
}

/** Reaches the `answering` phase of round `n` with only correct answers. */
function answeringAtRound(seed: number, n: number): DeadFrequencyState {
  let s = finishPlayback(lockSignal(seed));
  while (s.round < n) {
    s = finishPlayback(toNextRound(s));
  }
  return s;
}

function wrongConfirm(state: DeadFrequencyState): DeadFrequencyState {
  return step(pressAll(step(state, { kind: 'clear' }), wrongBuffer(seqOf(state))), { kind: 'confirm' });
}

// ---------------------------------------------------------------------------
// Init, ready, tuning
// ---------------------------------------------------------------------------

describe('init and ready', () => {
  it('starts ready in the tuning phase with a clean state', () => {
    const s = init(7);
    expect(s.session).toBe('ready');
    expect(s.phase).toBe('tuning');
    expect(s.score).toBe(0);
    expect(s.errors).toBe(0);
    expect(s.round).toBe(1);
    expect(s.holdMs).toBe(0);
    expect(s.playback).toBeNull();
    expect(s.manifestation).toBeNull();
    expect(s.preRollRemainingMs).toBeNull();
    expect(s.pointsAwarded).toEqual([false, false, false, false, false]);
    expect(s.sequences.map((q) => q.length)).toEqual([1, 2, 3, 5, 6]);
    // Batch 06 fields: round 1 has no displacements, full stability, no dialogue, no failure.
    expect(s.baseTarget).toBe(62);
    // Changed in 3.22: `target` was 62; it is now the seeded round 1 target (high or low zone).
    expect(s.target).toBe(s.roundTargets[0]);
    expect(s.stability).toBe(100);
    expect(s.stabilizationMs).toBe(0);
    expect(s.schedule).toEqual([]);
    expect(s.displacementsApplied).toBe(0);
    expect(s.driftWarning).toBeNull();
    expect(s.graceRemainingMs).toBe(0);
    expect(s.dialogue).toBeNull();
    expect(s.deliveredDialogue).toEqual([false, false, false, false, false]);
    expect(s.connectionFailure).toBeNull();
  });

  it('ignores every input except start while ready, and start moves to playing', () => {
    const inputs: DeadFrequencyInput[] = [
      { kind: 'tune', delta: 10 },
      { kind: 'tick', dtMs: 100 },
      { kind: 'press', button: 'bell' },
      { kind: 'undo' },
      { kind: 'clear' },
      { kind: 'replay' },
      { kind: 'confirm' },
      { kind: 'advance' },
    ];
    const ready = deepFreeze(init(11));
    for (const input of inputs) expect(step(ready, input)).toBe(ready);
    const started = step(ready, { kind: 'start' });
    expect(started.session).toBe('playing');
    expect(started.phase).toBe('tuning');
    expect(step(started, { kind: 'start' })).toBe(started);
  });
});

describe('tuning', () => {
  // Changed in 3.22: the first test iterated every narrative target 0..100 and asserted
  // `s.target === target`. The narrative target now only sets `baseTarget` (MHz base); the round
  // target is seeded. It now asserts the start distance for every seed and narrative target.
  it('starts at least minInitialDistance from the round target for every seed and narrative target', () => {
    for (let narrative = 0; narrative <= 100; narrative += 10) {
      for (const seed of [1, 2, 3, 99, 12345]) {
        const s = init(seed, CONFIG, narrative);
        expect(s.baseTarget).toBe(narrative);
        expect(s.target).toBe(s.roundTargets[0]);
        expect(Math.abs(s.tuner - s.target)).toBeGreaterThanOrEqual(CONFIG.minInitialDistance);
        expect(isLocked(s.tuner, s.target, CONFIG)).toBe(false);
        expect(s.tuner).toBeGreaterThanOrEqual(0);
        expect(s.tuner).toBeLessThanOrEqual(100);
      }
    }
  });

  // Changed in 3.22: asserted `t.target === expected` (the narrative target). Now the narrative
  // target is the MHz base and the round target is the seeded one.
  it('works with the lowest narrative base, the highest, a mid one, and the default', () => {
    for (const target of [0, 100, 37, undefined]) {
      const expected = target ?? CONFIG.defaultTuningTarget;
      const start = playing(5, target);
      const t = run(tuneToTarget(start), ticks(15, 100));
      expect(t.baseTarget).toBe(expected);
      expect(t.target).toBe(start.roundTargets[0]);
      expect(t.phase).toBe('listening');
      expect(t.round).toBe(1);
      expect(t.score).toBe(0);
      expect(t.errors).toBe(0);
    }
  });

  it('falls back to the default narrative base for invalid narrative targets', () => {
    for (const bad of [-1, 101, 3.5, Number.NaN, '62', null]) {
      expect(init(1, CONFIG, bad).baseTarget).toBe(62); // was: `.target`
    }
  });

  it('feeds signal strength from the tuner and clamps tuning to 0..100', () => {
    let s = tuneToTarget(playing(3));
    expect(signalStrength(s.tuner, s.target)).toBe(100);
    const before = signalStrength(s.tuner, s.target);
    s = step(s, { kind: 'tune', delta: -10 });
    expect(signalStrength(s.tuner, s.target)).toBeLessThan(before);
    s = step(s, { kind: 'tune', delta: -1000 });
    expect(s.tuner).toBe(0);
    s = step(s, { kind: 'tune', delta: 1000 });
    expect(s.tuner).toBe(100);
    expect(step(s, { kind: 'tune', delta: 1 })).toBe(s);
    expect(step(s, { kind: 'tune', delta: Number.NaN })).toBe(s);
  });

  it('locks at exactly 1500 ms of continuous time in the window', () => {
    let s = tuneToTarget(playing(8));
    s = run(s, ticks(14, 100));
    expect(s.phase).toBe('tuning');
    expect(s.holdMs).toBe(1400);
    s = step(s, { kind: 'tick', dtMs: 99 });
    expect(s.phase).toBe('tuning');
    expect(s.holdMs).toBe(1499);
    s = step(s, { kind: 'tick', dtMs: 1 });
    expect(s.phase).toBe('listening');
    expect(s.round).toBe(1);
    // Batch 05: the lock now enters the inactive pre-playback interval instead of lighting at once.
    expect(s.playback).toBeNull();
    expect(s.preRollRemainingMs).toBe(CONFIG.preRollMs);
  });

  it('keeps progress while moving inside the window and counts the edge of the window', () => {
    let s = run(tuneToTarget(playing(8)), ticks(5, 100));
    s = step(s, { kind: 'tune', delta: CONFIG.toleranceSteps });
    expect(s.holdMs).toBe(500);
    s = run(s, ticks(10, 100));
    expect(s.phase).toBe('listening');
  });

  it('resets the hold timer when the tuner leaves the window', () => {
    let s = run(tuneToTarget(playing(8)), ticks(10, 100));
    expect(s.holdMs).toBe(1000);
    s = step(s, { kind: 'tune', delta: CONFIG.toleranceSteps + 1 });
    expect(s.holdMs).toBe(0);
    s = run(s, ticks(5, 100));
    expect(s.holdMs).toBe(0);
    s = step(s, { kind: 'tune', delta: -(CONFIG.toleranceSteps + 1) });
    s = run(s, ticks(14, 100));
    expect(s.phase).toBe('tuning');
    s = step(s, { kind: 'tick', dtMs: 100 });
    expect(s.phase).toBe('listening');
  });

  it('never changes score or errors during tuning', () => {
    const s = run(tuneToTarget(playing(9)), [...ticks(7, 100), { kind: 'tune', delta: 10 }, ...ticks(3, 50)]);
    expect(s.score).toBe(0);
    expect(s.errors).toBe(0);
  });

  it('ignores non-positive and NaN tick deltas and non-tuning inputs', () => {
    const s = run(tuneToTarget(playing(8)), ticks(3, 100));
    for (const dtMs of [0, -5, Number.NaN]) expect(step(s, { kind: 'tick', dtMs })).toBe(s);
    for (const input of [
      { kind: 'press', button: 'bell' },
      { kind: 'undo' },
      { kind: 'clear' },
      { kind: 'replay' },
      { kind: 'confirm' },
      { kind: 'advance' },
    ] as DeadFrequencyInput[]) {
      expect(step(s, input)).toBe(s);
    }
  });

  it('caps a single tick so a huge delta cannot lock or catch up', () => {
    expect(maxTickMs(CONFIG)).toBe(100);
    for (const dtMs of [1e9, Number.POSITIVE_INFINITY]) {
      const s = step(tuneToTarget(playing(8)), { kind: 'tick', dtMs });
      expect(s.phase).toBe('tuning');
      expect(s.holdMs).toBe(100);
    }
  });

  it('does not advance the hold timer without ticks (pause)', () => {
    const s = run(tuneToTarget(playing(8)), ticks(6, 100));
    const resumed = step(s, { kind: 'tick', dtMs: 1e6 }); // first tick after a long pause
    expect(s.holdMs).toBe(600);
    expect(resumed.holdMs).toBe(700);
  });
});

// ---------------------------------------------------------------------------
// Listening and playback
// ---------------------------------------------------------------------------

describe('listening and playback', () => {
  it('lights each cue for cueOnMs then a gap of cueGapMs, then moves to answering', () => {
    const s0 = lockedPlaying(21); // pre-roll already elapsed: first cue lit at elapsed 0
    const seq = seqOf(s0);
    expect(s0.playback?.cue).toBe(seq[0]);
    const s1 = step(s0, { kind: 'tick', dtMs: 100 });
    expect(s1.playback).toEqual({ index: 0, elapsedMs: 100, cue: seq[0] });
    const s2 = run(s0, ticks(5, 100)); // 500 ms: past cueOnMs (450), inside the gap
    expect(s2.phase).toBe('listening');
    expect(s2.playback).toEqual({ index: 0, elapsedMs: 500, cue: null });
    const s3 = run(s0, ticks(7, 100)); // 700 ms = one slot; round 1 has one entry
    expect(s3.phase).toBe('answering');
    expect(s3.playback).toBeNull();
    expect(s3.buffer).toEqual([]);
  });

  it('separates two identical adjacent signals with an inactive gap', () => {
    let seed = 0;
    while (seed < 5000) {
      const q = init(seed).sequences[1];
      if (q[0] === q[1]) break;
      seed += 1;
    }
    expect(seed).toBeLessThan(5000);
    let s = finishPlayback(lockSignal(seed));
    // Batch 06: a correct answer now passes the dialogue gate and round 2's tuning first. The bot
    // locks round 2 and stops at the start of its `listening` (fresh pre-roll); draining it here
    // would skip the playback this test must observe.
    s = toNextRound(s);
    expect(s.phase).toBe('listening');
    expect(s.round).toBe(2);
    const seq = seqOf(s);
    expect(seq[0]).toBe(seq[1]);
    const STEP_MS = 50;
    const cues: (SoundButton | null)[] = [];
    let t = s;
    while (t.phase === 'listening') {
      cues.push(t.playback ? t.playback.cue : null);
      t = step(t, { kind: 'tick', dtMs: STEP_MS });
    }
    expect(t.phase).toBe('answering');
    const collapsed = cues.filter((c, i) => i === 0 || c !== cues[i - 1]);
    // Leading inactive pre-roll, first cue, inactive gap, identical second cue, trailing gap.
    expect(collapsed).toEqual([null, seq[0], null, seq[1], null]);
    // The inactive gap between the two identical cues lasts exactly cueGapMs.
    const firstLit = cues.indexOf(seq[0]);
    const gapStart = cues.indexOf(null, firstLit);
    const secondLit = cues.indexOf(seq[1], gapStart);
    expect(firstLit).toBe(CONFIG.preRollMs / STEP_MS);
    expect((secondLit - gapStart) * STEP_MS).toBe(CONFIG.cueGapMs);
  });

  it('ignores answer input, tuning, and replay during playback', () => {
    const s = lockedPlaying(23);
    expect(s.playback).not.toBeNull();
    const inputs: DeadFrequencyInput[] = [
      { kind: 'press', button: 'bell' },
      { kind: 'undo' },
      { kind: 'clear' },
      { kind: 'replay' },
      { kind: 'confirm' },
      { kind: 'tune', delta: 10 },
      { kind: 'start' },
    ];
    deepFreeze(s);
    for (const input of inputs) expect(step(s, input)).toBe(s);
  });

  it('ignores answer input during interference', () => {
    const s = wrongConfirm(answeringAtRound(24, 1));
    expect(s.phase).toBe('interference');
    deepFreeze(s);
    for (const input of [
      { kind: 'press', button: 'bell' },
      { kind: 'undo' },
      { kind: 'clear' },
      { kind: 'replay' },
      { kind: 'confirm' },
    ] as DeadFrequencyInput[]) {
      expect(step(s, input)).toBe(s);
    }
  });

  it('caps a huge tick so a playback tick cannot skip cues', () => {
    const s = answeringAtRound(25, 2);
    const replay = step(s, { kind: 'replay' });
    const t = step(replay, { kind: 'tick', dtMs: 1e9 });
    // Batch 05: a replay now starts with the pre-roll, so the capped tick only shortens it.
    expect(t.phase).toBe('listening');
    expect(t.playback).toBeNull();
    expect(t.preRollRemainingMs).toBe(CONFIG.preRollMs - 100);
    // A second huge tick still cannot skip the rest of the pre-roll plus the first cue.
    const u = step(t, { kind: 'tick', dtMs: 1e9 });
    expect(u.preRollRemainingMs).toBe(CONFIG.preRollMs - 200);
    expect(u.playback).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Pre-playback interval (Batch 05, Req 29.14 to 29.16)
// ---------------------------------------------------------------------------

describe('pre-playback interval', () => {
  /** Asserts the state is inside a full, untouched pre-roll of the given phase. */
  function expectFreshPreRoll(s: DeadFrequencyState, phase: 'listening' | 'interference'): void {
    expect(s.session).toBe('playing');
    expect(s.phase).toBe(phase);
    expect(s.preRollRemainingMs).toBe(CONFIG.preRollMs);
    expect(s.playback).toBeNull();
    expect(s.manifestation).toBeNull();
    expect(s.buffer).toEqual([]);
  }

  /** Asserts that 4 ticks of 100 ms end the pre-roll with the first cue lit at elapsed 0. */
  function expectPreRollThenFirstCue(s: DeadFrequencyState): void {
    let t = s;
    for (let i = 0; i < 3; i += 1) {
      t = step(t, { kind: 'tick', dtMs: 100 });
      expect(t.playback).toBeNull();
      expect(t.preRollRemainingMs).toBe(CONFIG.preRollMs - 100 * (i + 1));
    }
    t = step(t, { kind: 'tick', dtMs: 100 });
    expect(t.preRollRemainingMs).toBeNull();
    expect(t.playback).toEqual({ index: 0, elapsedMs: 0, cue: seqOf(t)[0] });
  }

  it('runs after the tuning lock', () => {
    const s = lockSignal(71);
    expectFreshPreRoll(s, 'listening');
    expect(s.round).toBe(1);
    expectPreRollThenFirstCue(s);
  });

  it('runs after the tuning lock that follows a correct confirmation (rounds 2 and 3)', () => {
    let s = answeringAtRound(72, 1);
    for (const round of [2, 3] as const) {
      s = toNextRound(s);
      expect(s.round).toBe(round);
      expectFreshPreRoll(s, 'listening');
      expectPreRollThenFirstCue(s);
      s = finishPlayback(s);
    }
  });

  it('runs after the manifestation window of rounds 4 and 5 (manifestation, then pre-roll, then playback)', () => {
    let s = answeringAtRound(73, 3);
    for (const round of [4, 5] as const) {
      // Batch 06: the window now starts at the tuning lock of the round, not at the confirm.
      s = toNextRound(s);
      expect(s.round).toBe(round);
      expect(s.manifestation).toEqual({ round, remainingMs: CONFIG.manifestationLeadMs });
      expect(s.preRollRemainingMs).toBeNull();
      for (let i = 0; i < CONFIG.manifestationLeadMs / 100 - 1; i += 1) {
        s = step(s, { kind: 'tick', dtMs: 100 });
        expect(s.manifestation).not.toBeNull();
        expect(s.preRollRemainingMs).toBeNull();
      }
      s = step(s, { kind: 'tick', dtMs: 100 });
      expectFreshPreRoll(s, 'listening');
      expectPreRollThenFirstCue(s);
      s = finishPlayback(s);
    }
  });

  it('runs after an incorrect confirmation that replays the same sequence (interference)', () => {
    const s0 = answeringAtRound(74, 2);
    const seq = seqOf(s0);
    const s = wrongConfirm(s0);
    expect(s.errors).toBe(1);
    expect(s.message).toBe(MESSAGES.mismatch);
    expectFreshPreRoll(s, 'interference');
    expectPreRollThenFirstCue(s);
    expect(seqOf(s)).toEqual(seq);
  });

  it('runs after a manual replay (R)', () => {
    const s0 = pressAll(answeringAtRound(75, 3), ['bell']);
    const s = step(s0, { kind: 'replay' });
    expectFreshPreRoll(s, 'listening');
    expect(s.errors).toBe(s0.errors);
    expect(s.score).toBe(s0.score);
    expectPreRollThenFirstCue(s);
  });

  it('keeps every response input, tuning, and start ignored (identity) during the pre-roll', () => {
    const starts: DeadFrequencyState[] = [
      lockSignal(76),
      step(answeringAtRound(76, 2), { kind: 'replay' }),
      wrongConfirm(answeringAtRound(76, 2)),
    ];
    for (const start of starts) {
      expect(start.preRollRemainingMs).not.toBeNull();
      deepFreeze(start);
      for (const input of [
        { kind: 'press', button: 'bell' },
        { kind: 'undo' },
        { kind: 'clear' },
        { kind: 'replay' },
        { kind: 'confirm' },
        { kind: 'tune', delta: 10 },
        { kind: 'start' },
      ] as DeadFrequencyInput[]) {
        expect(step(start, input)).toBe(start);
      }
    }
  });

  it('never lights a cue during the pre-roll for any tick size', () => {
    for (const dtMs of [1, 7, 33, 50, 99, 100]) {
      let s = lockSignal(77);
      while (s.preRollRemainingMs !== null) {
        expect(s.playback).toBeNull();
        s = step(s, { kind: 'tick', dtMs });
      }
      expect(s.playback?.cue).toBe(seqOf(s)[0]);
    }
  });

  it('is frozen without ticks (pause) and resumes without catch-up', () => {
    let s = step(lockSignal(78), { kind: 'tick', dtMs: 100 });
    expect(s.preRollRemainingMs).toBe(300);
    // A pause feeds no ticks: invalid or zero deltas leave the identical state.
    for (const dtMs of [0, -1, Number.NaN]) expect(step(s, { kind: 'tick', dtMs })).toBe(s);
    expect(s.preRollRemainingMs).toBe(300);
    s = step(s, { kind: 'tick', dtMs: 100 });
    expect(s.preRollRemainingMs).toBe(200);
  });

  it('cannot be skipped together with the first cue by a huge tick (cap)', () => {
    for (const dtMs of [1e9, Number.POSITIVE_INFINITY]) {
      const s = step(lockSignal(79), { kind: 'tick', dtMs });
      expect(s.preRollRemainingMs).toBe(CONFIG.preRollMs - maxTickMs(CONFIG));
      expect(s.playback).toBeNull();
    }
  });

  it('leaves the cue duration and gap unchanged after the pre-roll', () => {
    const s0 = lockedPlaying(80);
    expect(s0.playback).toEqual({ index: 0, elapsedMs: 0, cue: seqOf(s0)[0] });
    expect(run(s0, ticks(4, 100)).playback).toEqual({ index: 0, elapsedMs: 400, cue: seqOf(s0)[0] }); // lit < 450
    expect(run(s0, ticks(5, 100)).playback).toEqual({ index: 0, elapsedMs: 500, cue: null }); // gap 450..700
    expect(run(s0, ticks(7, 100)).phase).toBe('answering');
    expect(CONFIG.cueOnMs).toBe(450);
    expect(CONFIG.cueGapMs).toBe(250);
  });

  it('honors a configured preRollMs and rejects a non-positive one', () => {
    const config: DeadFrequencyConfig = { ...CONFIG, preRollMs: 200 };
    let s = step(init(81, config), { kind: 'start' }, config);
    s = step(s, { kind: 'tune', delta: s.target - s.tuner }, config);
    for (let i = 0; i < 15; i += 1) s = step(s, { kind: 'tick', dtMs: 100 }, config);
    expect(s.preRollRemainingMs).toBe(200);
    expect(() => init(1, { ...CONFIG, preRollMs: 0 })).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------
// Answering
// ---------------------------------------------------------------------------

describe('answering', () => {
  it('appends presses, undoes, and clears', () => {
    const s0 = answeringAtRound(31, 3);
    expect(seqOf(s0).length).toBe(3);
    let s = step(s0, { kind: 'press', button: 'bell' });
    s = step(s, { kind: 'press', button: 'beep' });
    expect(s.buffer).toEqual(['bell', 'beep']);
    s = step(s, { kind: 'undo' });
    expect(s.buffer).toEqual(['bell']);
    s = step(s, { kind: 'clear' });
    expect(s.buffer).toEqual([]);
    expect(step(s, { kind: 'undo' })).toBe(s);
    expect(step(s, { kind: 'clear' })).toBe(s);
    expect(s.errors).toBe(0);
    expect(s.score).toBe(s0.score);
  });

  it('never lets the buffer exceed the sequence length', () => {
    const s0 = answeringAtRound(32, 2);
    const full = pressAll(s0, ['bell', 'bell']);
    expect(full.buffer.length).toBe(2);
    expect(step(full, { kind: 'press', button: 'beep' })).toBe(full);
  });

  it('shows a hint for an incomplete confirm without a strike or other change', () => {
    const s0 = answeringAtRound(33, 2);
    const one = step(s0, { kind: 'press', button: 'bell' });
    const hinted = step(one, { kind: 'confirm' });
    expect(hinted).toEqual({ ...one, hint: INCOMPLETE_HINT });
    expect(hinted.errors).toBe(0);
    expect(step(step(s0, { kind: 'clear' }), { kind: 'confirm' }).hint).toBe(INCOMPLETE_HINT);
    expect(step(hinted, { kind: 'confirm' })).toBe(hinted);
    expect(step(hinted, { kind: 'press', button: 'beep' }).hint).toBeNull();
  });

  it('replays the same sequence from answering at no cost and clears the buffer', () => {
    const s0 = answeringAtRound(34, 3);
    const before = s0.sequences;
    const partial = pressAll(s0, ['bell', 'beep']);
    const replay = step(partial, { kind: 'replay' });
    expect(replay.phase).toBe('listening');
    expect(replay.buffer).toEqual([]);
    // Batch 05: playback now starts after the inactive pre-roll.
    expect(replay.playback).toBeNull();
    expect(replay.preRollRemainingMs).toBe(CONFIG.preRollMs);
    expect(skipPreRoll(replay).playback).toEqual({ index: 0, elapsedMs: 0, cue: seqOf(s0)[0] });
    expect(replay.errors).toBe(partial.errors);
    expect(replay.score).toBe(partial.score);
    expect(replay.sequences).toBe(before);
    const again = step(finishPlayback(replay), { kind: 'replay' });
    expect(again.phase).toBe('listening');
    expect(seqOf(again)).toEqual(seqOf(s0));
  });
});

// ---------------------------------------------------------------------------
// Evaluation, errors, points, victory
// ---------------------------------------------------------------------------

describe('evaluation', () => {
  it('awards round points on a correct answer and starts the next round', () => {
    let s = answeringAtRound(41, 1);
    s = answerCorrect(s);
    expect(s.score).toBe(10);
    expect(s.pointsAwarded).toEqual([true, false, false, false, false]);
    // Batch 06: a correct answer enters the dialogue gate of the completed round (round stays 1).
    expect(s.round).toBe(1);
    expect(s.phase).toBe('roundComplete');
    expect(s.dialogue).toEqual({ round: 1, elapsedMs: 0 });
    expect(s.session).toBe('playing');
    expect(s.playback).toBeNull();
    expect(s.preRollRemainingMs).toBeNull();
    expect(s.buffer).toEqual([]);
    // After the gate the next round starts in tuning; its lock enters the inactive pre-roll.
    s = passGate(s);
    expect(s.round).toBe(2);
    expect(s.phase).toBe('tuning');
    expect(s.dialogue).toBeNull();
    s = botTune(s);
    expect(s.phase).toBe('listening');
    expect(s.playback).toBeNull();
    expect(s.preRollRemainingMs).toBe(CONFIG.preRollMs);
    expect(skipPreRoll(s).playback?.index).toBe(0);
  });

  it('gives progressive messages, replays the same sequence, then terminates on the third error', () => {
    let s = answeringAtRound(42, 1);
    const seq = seqOf(s);
    const sequences = s.sequences;

    s = wrongConfirm(s);
    expect(s.errors).toBe(1);
    expect(s.message).toBe('SIGNAL MISMATCH');
    expect(s.phase).toBe('interference');
    expect(s.session).toBe('playing');
    // Batch 05: the interference replay starts after the inactive pre-roll (no lit cue yet).
    expect(s.playback).toBeNull();
    expect(s.preRollRemainingMs).toBe(CONFIG.preRollMs);
    expect(skipPreRoll(s).playback?.cue).toBe(seq[0]);
    s = finishPlayback(s);
    expect(s.phase).toBe('answering');
    expect(s.buffer).toEqual([]);
    expect(seqOf(s)).toEqual(seq);

    s = wrongConfirm(s);
    expect(s.errors).toBe(2);
    expect(s.message).toBe('CONNECTION UNSTABLE — LAST CHANCE');
    expect(s.phase).toBe('interference');
    s = finishPlayback(s);
    expect(s.phase).toBe('answering');

    s = wrongConfirm(s);
    expect(s.errors).toBe(3);
    expect(s.session).toBe('lost');
    expect(s.phase).toBe('ended');
    expect(s.message).toBe('CONNECTION TERMINATED');
    expect(s.playback).toBeNull();
    expect(s.sequences).toBe(sequences);
    expect(MESSAGES.terminated).toBe('CONNECTION TERMINATED');
  });

  it('keeps points after mistakes and keeps errors across rounds', () => {
    let s = answeringAtRound(43, 1);
    s = finishPlayback(toNextRound(s));
    expect(s.round).toBe(2);
    s = finishPlayback(wrongConfirm(s));
    expect(s.errors).toBe(1);
    expect(s.score).toBe(10);
    s = finishPlayback(toNextRound(s));
    expect(s.round).toBe(3);
    expect(s.errors).toBe(1);
    expect(s.score).toBe(25);
    s = finishPlayback(wrongConfirm(s));
    expect(s.errors).toBe(2);
    s = wrongConfirm(s);
    expect(s.session).toBe('lost');
    expect(s.score).toBe(25);
    expect(s.message).toBe('CONNECTION TERMINATED');
  });

  it('awards the points of a round at most once even if the flag is already set', () => {
    const s0 = answeringAtRound(44, 1);
    const forged: DeadFrequencyState = { ...s0, pointsAwarded: [true, false, false, false, false], score: 10 };
    const s = answerCorrect(forged);
    expect(s.score).toBe(10);
    // Batch 06: the correct answer enters the dialogue gate of round 1 (it no longer starts round 2).
    expect(s.round).toBe(1);
    expect(s.phase).toBe('roundComplete');
  });

  it('does not change score on replay or non-penalized actions in later rounds', () => {
    let s = answeringAtRound(45, 3);
    expect(s.score).toBe(25);
    s = step(pressAll(s, ['bell']), { kind: 'replay' });
    s = finishPlayback(s);
    s = step(step(s, { kind: 'clear' }), { kind: 'confirm' });
    expect(s.score).toBe(25);
    expect(s.errors).toBe(0);
  });

  it('wins after round 5 in one step with exactly 100 points', () => {
    const s0 = answeringAtRound(46, 5);
    expect(s0.score).toBe(70);
    const s = answerCorrect(s0);
    expect(s.session).toBe('won');
    expect(s.phase).toBe('finalTransmission');
    expect(s.score).toBe(100);
    expect(s.errors).toBe(0);
    expect(s.pointsAwarded).toEqual([true, true, true, true, true]);
  });
});

// ---------------------------------------------------------------------------
// Manifestation window
// ---------------------------------------------------------------------------

describe('manifestation window', () => {
  it('does not exist at rounds 1 to 3', () => {
    let s = lockSignal(51);
    expect(s.manifestation).toBeNull();
    for (let round = 2; round <= 3; round += 1) {
      s = toNextRound(finishPlayback(s));
      expect(s.round).toBe(round);
      expect(s.manifestation).toBeNull();
      // Batch 05: rounds 2 and 3 go straight to the pre-roll (no manifestation window).
      expect(s.preRollRemainingMs).toBe(CONFIG.preRollMs);
      expect(skipPreRoll(s).playback).not.toBeNull();
    }
  });

  it('runs before playback at rounds 4 and 5 without lighting a cue or touching gameplay state', () => {
    let s = answeringAtRound(52, 3);
    for (const round of [4, 5] as const) {
      const prev = s;
      // Batch 06: the window starts at the tuning lock of the round (after the gate and tuning).
      s = toNextRound(s);
      expect(s.round).toBe(round);
      expect(s.phase).toBe('listening');
      expect(s.manifestation).toEqual({ round, remainingMs: 800 });
      expect(s.playback).toBeNull();
      const start = s;
      deepFreeze(start);
      for (const input of [
        { kind: 'press', button: 'bell' },
        { kind: 'undo' },
        { kind: 'clear' },
        { kind: 'replay' },
        { kind: 'confirm' },
      ] as DeadFrequencyInput[]) {
        expect(step(start, input)).toBe(start);
      }
      for (let i = 0; i < 7; i += 1) {
        s = step(s, { kind: 'tick', dtMs: 100 });
        expect(s.playback).toBeNull();
        expect(s.manifestation?.round).toBe(round);
        expect(s.sequences).toEqual(start.sequences);
        expect(s.buffer).toEqual([]);
        expect(s.errors).toBe(start.errors);
        expect(s.score).toBe(start.score);
      }
      expect(s.manifestation?.remainingMs).toBe(100);
      s = step(s, { kind: 'tick', dtMs: 100 });
      expect(s.manifestation).toBeNull();
      // Batch 05: the manifestation window is followed by the pre-roll, then the first cue.
      expect(s.playback).toBeNull();
      expect(s.preRollRemainingMs).toBe(CONFIG.preRollMs);
      expect(skipPreRoll(s).playback).toEqual({ index: 0, elapsedMs: 0, cue: seqOf(s)[0] });
      s = finishPlayback(s);
      expect(s.phase).toBe('answering');
      expect(s.score).toBe(prev.score + CONFIG.roundPoints[round - 2]);
      // A player replay in this round does not trigger a new manifestation.
      expect(step(s, { kind: 'replay' }).manifestation).toBeNull();
    }
  });

  it('is skipped when the configured lead is 0', () => {
    const config: DeadFrequencyConfig = { ...CONFIG, manifestationLeadMs: 0 };
    let s = step(init(53, config), { kind: 'start' }, config);
    s = botTune(s, config);
    expect(s.phase).toBe('listening');
    while (s.round < 4) {
      s = finishPlayback(s, config);
      expect(s.phase).toBe('answering');
      s = toNextRound(s, config);
    }
    expect(s.round).toBe(4);
    expect(s.manifestation).toBeNull();
    // Batch 05: with no manifestation window the round goes straight to the pre-roll.
    expect(s.preRollRemainingMs).toBe(config.preRollMs);
  });
});

// ---------------------------------------------------------------------------
// Terminal immutability and full runs
// ---------------------------------------------------------------------------

const ALL_INPUTS: DeadFrequencyInput[] = [
  { kind: 'start' },
  { kind: 'tune', delta: 10 },
  { kind: 'tick', dtMs: 100 },
  { kind: 'press', button: 'melody' },
  { kind: 'undo' },
  { kind: 'clear' },
  { kind: 'replay' },
  { kind: 'confirm' },
  { kind: 'advance' },
];

function winRun(seed: number): DeadFrequencyState {
  let s = answeringAtRound(seed, 5);
  s = answerCorrect(s);
  return s;
}

function loseRun(seed: number): DeadFrequencyState {
  let s = answeringAtRound(seed, 1);
  s = finishPlayback(wrongConfirm(s));
  s = finishPlayback(wrongConfirm(s));
  return wrongConfirm(s);
}

describe('terminal states and full runs', () => {
  it('returns the identical state for every input once won or lost', () => {
    for (const terminal of [winRun(61), loseRun(62)]) {
      deepFreeze(terminal);
      for (const input of ALL_INPUTS) expect(step(terminal, input)).toBe(terminal);
    }
  });

  it('a correct-answer bot reaches won with 0 errors and score 100 for every seed (Property 38)', () => {
    for (const seed of seeds()) {
      const s = winRun(seed);
      expect(s.session).toBe('won');
      expect(s.errors).toBe(0);
      expect(s.score).toBe(100);
    }
    // Bounded workload (seeds x full runs); local timeout only.
  }, 30000);

  it('three wrong confirmations lose with the terminated message and preserved points', () => {
    let s = answeringAtRound(63, 2);
    expect(s.score).toBe(10);
    s = finishPlayback(wrongConfirm(s));
    s = finishPlayback(wrongConfirm(s));
    s = wrongConfirm(s);
    expect(s.session).toBe('lost');
    expect(s.phase).toBe('ended');
    expect(s.message).toBe('CONNECTION TERMINATED');
    expect(s.score).toBe(10);
    expect(s.errors).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Seeded random scripts: Properties 1, 2, 3, 35, 36, 37, 39
// ---------------------------------------------------------------------------

interface Script {
  inputs: DeadFrequencyInput[];
  states: DeadFrequencyState[];
}

/** Phase-aware seeded input generator. `skill` is the percentage of correct answer presses. */
function generateScript(seed: number, skill: number, length: number): Script {
  let rng = mixSeed(seed, 99);
  const roll = (n: number): number => {
    const r = nextInt(rng, n);
    rng = r.seed;
    return r.value;
  };
  let state = init(seed);
  const inputs: DeadFrequencyInput[] = [{ kind: 'start' }];
  const states: DeadFrequencyState[] = [];
  state = step(state, inputs[0]);
  states.push(state);
  for (let i = 0; i < length; i += 1) {
    let input: DeadFrequencyInput;
    if (state.phase === 'tuning') {
      if (roll(100) < 50) {
        const toward = Math.max(-10, Math.min(10, state.target - state.tuner));
        input = { kind: 'tune', delta: roll(100) < 85 ? toward : [-10, -1, 1, 10][roll(4)] };
      } else {
        input = { kind: 'tick', dtMs: 1 + roll(250) };
      }
    } else if (state.phase === 'roundComplete') {
      // Batch 06: the dialogue gate needs ticks, then an advance.
      input = roll(100) < 30 ? { kind: 'advance' } : { kind: 'tick', dtMs: 1 + roll(250) };
    } else if (state.phase === 'listening' || state.phase === 'interference') {
      if (roll(100) < 10) {
        input = ALL_INPUTS[1 + roll(ALL_INPUTS.length - 1)];
      } else {
        input = { kind: 'tick', dtMs: 1 + roll(250) };
      }
    } else if (state.phase === 'answering') {
      const r = roll(100);
      const seq = state.sequences[state.round - 1];
      if (r < 55) {
        const good = roll(100) < skill;
        input = {
          kind: 'press',
          button: good ? (seq[state.buffer.length] ?? 'bell') : SIGNAL_IDS[roll(4)],
        };
      } else if (r < 60) {
        input = { kind: 'undo' };
      } else if (r < 63) {
        input = { kind: 'clear' };
      } else if (r < 68) {
        input = { kind: 'replay' };
      } else if (r < 90) {
        input = { kind: 'confirm' };
      } else {
        input = { kind: 'tick', dtMs: 1 + roll(250) };
      }
    } else {
      input = ALL_INPUTS[roll(ALL_INPUTS.length)];
    }
    state = step(deepFreeze(state), input);
    inputs.push(input);
    states.push(state);
  }
  return { inputs, states };
}

describe('seeded random scripts', () => {
  // Batch 06: 4000 steps (was 2500) because every round now also needs a stabilization lock and a
  // dialogue gate before its sequence, so a full run takes more inputs.
  const scripts = seeds().map((seed, i) => ({ seed, ...generateScript(seed, [0, 60, 100][i % 3], 4000) }));

  it('reaches both won and lost outcomes so the properties are exercised', () => {
    const finals = scripts.map((s) => s.states[s.states.length - 1].session);
    expect(finals).toContain('won');
    expect(finals).toContain('lost');
  });

  it('Property 1: only legal session transitions, and terminal states never change', () => {
    for (const { states, inputs } of scripts) {
      for (let i = 1; i < states.length; i += 1) {
        const from = states[i - 1].session;
        const to = states[i].session;
        if (from !== to) expect(canTransition(from, to)).toBe(true);
        if (from === 'won' || from === 'lost') expect(states[i]).toBe(states[i - 1]);
        expect(inputs.length).toBe(states.length);
      }
    }
    // Bounded workload (scripts x steps); local timeout only.
  }, 30000);

  it('Property 2: score is an integer in 0..100 and never decreases', () => {
    for (const { states } of scripts) {
      for (let i = 0; i < states.length; i += 1) {
        const score = states[i].score;
        expect(Number.isInteger(score)).toBe(true);
        expect(score).toBeGreaterThanOrEqual(0);
        expect(score).toBeLessThanOrEqual(100);
        if (i > 0) expect(score).toBeGreaterThanOrEqual(states[i - 1].score);
      }
    }
    // Bounded workload (scripts x steps); local timeout only.
  }, 30000);

  it('Property 3: the same inputs give identical states, and inputs are never mutated', () => {
    for (const { seed, inputs, states } of scripts.slice(0, 20)) {
      let state = init(seed);
      for (let i = 0; i < inputs.length; i += 1) {
        state = step(deepFreeze(state), deepFreeze(inputs[i]));
        expect(state).toEqual(states[i]);
      }
    }
    // Bounded workload (scripts x steps); local timeout only.
  }, 30000);

  it('Property 35: sequences never change and every playback plays the stored sequence', () => {
    for (const { seed, states } of scripts) {
      const sequences = init(seed).sequences;
      for (const s of states) {
        expect(s.sequences).toEqual(sequences);
        if (s.playback !== null) {
          expect(s.playback.cue === null || s.playback.cue === sequences[s.round - 1][s.playback.index]).toBe(true);
        }
      }
    }
    // Bounded workload (scripts x steps); local timeout only.
  }, 30000);

  it('Property 36: undo, clear, replay, and incomplete confirm change neither errors nor score', () => {
    for (const { inputs, states } of scripts) {
      for (let i = 1; i < states.length; i += 1) {
        const before = states[i - 1];
        const input = inputs[i];
        const incomplete =
          input.kind === 'confirm' && before.buffer.length !== before.sequences[before.round - 1].length;
        if (input.kind === 'undo' || input.kind === 'clear' || input.kind === 'replay' || incomplete) {
          expect(states[i].errors).toBe(before.errors);
          expect(states[i].score).toBe(before.score);
        }
        expect(states[i].buffer.length).toBeLessThanOrEqual(states[i].sequences[states[i].round - 1].length);
      }
    }
    // Bounded workload (scripts x steps); local timeout only.
  }, 30000);

  it('Property 37: points are awarded at most once per round', () => {
    for (const { states } of scripts) {
      for (let i = 0; i < states.length; i += 1) {
        const s = states[i];
        const expected = s.pointsAwarded.reduce((sum, done, r) => sum + (done ? CONFIG.roundPoints[r] : 0), 0);
        expect(s.score).toBe(expected);
        if (i > 0) {
          s.pointsAwarded.forEach((done, r) => {
            if (states[i - 1].pointsAwarded[r]) expect(done).toBe(true);
          });
          const gained = s.score - states[i - 1].score;
          expect([0, ...CONFIG.roundPoints]).toContain(gained);
        }
      }
    }
    // Bounded workload (scripts x steps); local timeout only.
  }, 30000);

  it('Property 39: the third confirmed error ends the run at that moment and not before', () => {
    for (const { states } of scripts) {
      for (let i = 0; i < states.length; i += 1) {
        const s = states[i];
        expect(s.errors).toBeLessThanOrEqual(3);
        expect(s.session === 'lost').toBe(s.errors === 3);
        if (s.errors === 3) {
          expect(s.phase).toBe('ended');
          expect(s.message).toBe('CONNECTION TERMINATED');
          expect(s.playback).toBeNull();
        }
        if (i > 0 && states[i - 1].errors < 3 && s.errors === 3) {
          // Batch 06: the third error comes from a wrong confirm (answering) or a connection failure (tuning).
          expect(['answering', 'tuning']).toContain(states[i - 1].phase);
          expect(s.errors - states[i - 1].errors).toBe(1);
        }
        if (i > 0) expect(s.errors).toBeGreaterThanOrEqual(states[i - 1].errors);
      }
    }
    // Bounded workload (scripts x steps); local timeout only.
  }, 30000);
});

// ---------------------------------------------------------------------------
// Batch 06: stabilization, connection stability, connection failure, dialogue gate
// (Req 27.8, 27.20 to 27.28, 30.13 to 30.17; Properties 48 to 50)
// ---------------------------------------------------------------------------

type BotMode = 'eager' | 'lazy';

/** The state at the start of `round`'s tuning (dial where the previous round left it). */
function roundStart(seed: number, round: 1 | 2 | 3 | 4 | 5): DeadFrequencyState {
  if (round === 1) return playing(seed);
  return passGate(answerCorrect(answeringAtRound(seed, round - 1)));
}

/** Drives idle 100 ms ticks (no tuning input) until the first error change; returns that step. */
function runUntilErrorChange(state: DeadFrequencyState): { prev: DeadFrequencyState; next: DeadFrequencyState } {
  let s = state;
  for (let i = 0; i < 5000; i += 1) {
    const prev = s;
    s = step(s, { kind: 'tick', dtMs: 100 });
    if (s.errors !== prev.errors) return { prev, next: s };
  }
  throw new Error('no error change within 5000 idle ticks');
}

interface RunAnalysis {
  seed: number;
  final: DeadFrequencyState;
  minStability: number;
  violations: string[];
  gateRounds: number[];
  warnings: number;
  displacements: number;
  locks: number;
}

/**
 * Plays a complete run from `init` with a bot (tuning, correct answers, gate advances) and
 * checks the stabilization rules on every transition. `eager` follows the Active_Target at most
 * 10 units per 100 ms tick; `lazy` waits until the last 100 ms of the grace interval after every
 * displacement and then jumps onto the target (the slowest player the avoidability rule allows).
 */
function analyzeRun(seed: number, mode: BotMode): RunAnalysis {
  const violations: string[] = [];
  const gateRounds: number[] = [];
  let warnings = 0;
  let displacements = 0;
  let locks = 0;
  let minStability = 100;
  let s = playing(seed);

  const observe = (prev: DeadFrequencyState, next: DeadFrequencyState): void => {
    const where = `seed ${seed} ${mode} round ${next.round} ${prev.phase}->${next.phase}`;
    if (next.stability < 0 || next.stability > 100) violations.push(`${where}: stability out of range`);
    if (next.errors - prev.errors > 1) violations.push(`${where}: more than one error in one step`);
    if (next.phase === 'tuning') minStability = Math.min(minStability, next.stability);
    const bothTuning = prev.phase === 'tuning' && next.phase === 'tuning' && prev.round === next.round;
    if (bothTuning && prev.driftWarning === null && next.driftWarning !== null) {
      warnings += 1;
      if (next.driftWarning.remainingMs !== CONFIG.stability.warningLeadMs) violations.push(`${where}: warning lead`);
    }
    if (bothTuning && next.displacementsApplied === prev.displacementsApplied + 1) {
      displacements += 1;
      const applied = prev.schedule[prev.displacementsApplied];
      if (prev.driftWarning === null) violations.push(`${where}: displacement without a warning`);
      if (next.target !== applied.target) violations.push(`${where}: target not displaced`);
      if (next.holdMs !== 0) violations.push(`${where}: displacement kept the hold timer`);
      if (next.graceRemainingMs !== CONFIG.stability.graceMs) violations.push(`${where}: grace not started`);
    }
    if (next.phase === 'tuning' && next.displacementsApplied < next.schedule.length && next.holdMs !== 0) {
      violations.push(`${where}: hold advanced before the last displacement`);
    }
    if (prev.phase === 'tuning' && next.phase === 'listening') {
      locks += 1;
      const last = prev.schedule[prev.schedule.length - 1];
      const lastAt = last === undefined ? 0 : last.atMs;
      if (prev.displacementsApplied !== prev.schedule.length) violations.push(`${where}: lock before the last displacement`);
      if (next.stabilizationMs - lastAt < CONFIG.lockHoldMs) violations.push(`${where}: lock window shorter than the hold`);
    }
    if (prev.phase !== 'tuning' && next.phase !== 'tuning') {
      const same =
        prev.stabilizationMs === next.stabilizationMs &&
        prev.stability === next.stability &&
        prev.graceRemainingMs === next.graceRemainingMs &&
        prev.displacementsApplied === next.displacementsApplied &&
        prev.target === next.target &&
        prev.driftWarning === next.driftWarning;
      if (!same) violations.push(`${where}: stabilization changed outside tuning`);
    }
    if (prev.phase !== 'roundComplete' && next.phase === 'roundComplete') {
      gateRounds.push(next.round);
      if (next.dialogue === null || next.dialogue.round !== next.round || next.dialogue.elapsedMs !== 0) {
        violations.push(`${where}: gate entry state`);
      }
      if (next.errors !== prev.errors || next.stability !== prev.stability) violations.push(`${where}: gate cost`);
    }
    if (prev.phase === 'roundComplete' && next.phase === 'roundComplete') {
      if (next.score !== prev.score || next.errors !== prev.errors || next.stability !== prev.stability) {
        violations.push(`${where}: dialogue pause changed score, errors or stability`);
      }
    }
  };
  const apply = (input: DeadFrequencyInput): void => {
    const prev = s;
    s = step(s, input);
    observe(prev, s);
  };

  for (let guard = 0; guard < 20000 && s.session === 'playing'; guard += 1) {
    switch (s.phase) {
      case 'tuning': {
        const gap = s.target - s.tuner;
        let delta = 0;
        if (mode === 'eager') delta = Math.max(-10, Math.min(10, gap));
        else if (s.displacementsApplied === 0 || s.graceRemainingMs <= 100) delta = gap;
        if (delta !== 0) apply({ kind: 'tune', delta });
        apply({ kind: 'tick', dtMs: 100 });
        break;
      }
      case 'answering': {
        apply({ kind: 'clear' });
        for (const button of seqOf(s)) apply({ kind: 'press', button });
        apply({ kind: 'confirm' });
        break;
      }
      case 'roundComplete': {
        if (s.dialogue !== null && s.dialogue.elapsedMs >= CONFIG.dialogueMinMs) apply({ kind: 'advance' });
        else apply({ kind: 'tick', dtMs: 100 });
        break;
      }
      default:
        apply({ kind: 'tick', dtMs: 100 });
    }
  }
  return { seed, final: s, minStability, violations, gateRounds, warnings, displacements, locks };
}

const analysisCache = new Map<BotMode, RunAnalysis[]>();

function analyses(mode: BotMode): RunAnalysis[] {
  let cached = analysisCache.get(mode);
  if (cached === undefined) {
    cached = seeds().map((seed) => analyzeRun(seed, mode));
    analysisCache.set(mode, cached);
  }
  return cached;
}

describe('stabilization rounds (Batch 06)', () => {
  it('starts every round in tuning with the dial kept, a reset stability, and the seeded schedule', () => {
    for (const seed of seeds().slice(0, 15)) {
      const first = roundStart(seed, 1);
      expect(first.phase).toBe('tuning');
      expect(first.schedule).toEqual([]);
      for (const round of [2, 3, 4, 5] as const) {
        const before = answeringAtRound(seed, round - 1);
        const s = passGate(answerCorrect(before));
        expect(s.session).toBe('playing');
        expect(s.phase).toBe('tuning');
        expect(s.round).toBe(round);
        // Changed in 3.22: the dial is kept when viable, else moved to 12+ units from the new target.
        expect(s.tuner).toBe(placeDial(before.tuner, s.roundTargets[round - 1], CONFIG.minInitialDistance));
        expect(s.target).toBe(s.roundTargets[round - 1]); // was: the shared base target
        expect(s.stability).toBe(CONFIG.stability.initial);
        expect(s.stabilizationMs).toBe(0);
        expect(s.displacementsApplied).toBe(0);
        expect(s.driftWarning).toBeNull();
        expect(s.graceRemainingMs).toBe(0);
        expect(s.holdMs).toBe(0);
        expect(s.schedule.length).toBeGreaterThanOrEqual(CONFIG.difficulty[round].minDisplacements);
        expect(s.schedule.length).toBeLessThanOrEqual(CONFIG.difficulty[round].maxDisplacements);
        expect(s.sequences).toEqual(before.sequences);
      }
    }
  });

  it('keeps round 1 free: no displacements and no drain however long the dial is left off target', () => {
    let s = playing(5);
    expect(inTolerance(s.tuner, s.target, CONFIG.toleranceSteps)).toBe(false);
    for (let i = 0; i < 300; i += 1) s = step(s, { kind: 'tick', dtMs: 100 });
    expect(s.phase).toBe('tuning');
    expect(s.stability).toBe(100);
    expect(s.target).toBe(s.roundTargets[0]); // changed in 3.22: was the fixed 62
    expect(s.displacementsApplied).toBe(0);
    expect(s.driftWarning).toBeNull();
    expect(s.errors).toBe(0);
  });

  it('does not drain before the first displacement, nor during its grace, then drains at the round rate', () => {
    for (const seed of seeds().slice(0, 20)) {
      let s: DeadFrequencyState = { ...roundStart(seed, 2), tuner: 0 };
      const first = s.schedule[0];
      expect(s.schedule.length).toBe(1);
      while (s.displacementsApplied === 0) {
        expect(s.stability).toBe(100); // the initial search for the signal costs nothing
        s = step(s, { kind: 'tick', dtMs: 100 });
      }
      expect(s.stabilizationMs).toBe(first.atMs);
      // Changed in 3.22: was `first.target`; a displacement that would land on the dial is guarded.
      expect(s.target).toBe(guardedDisplacementTarget(0, s.roundTargets[1], first, CONFIG));
      expect(isLocked(s.tuner, s.target, CONFIG)).toBe(false);
      expect(s.graceRemainingMs).toBe(CONFIG.stability.graceMs);
      for (let i = 0; i < 10; i += 1) {
        s = step(s, { kind: 'tick', dtMs: 100 });
        expect(s.stability).toBe(100); // grace: no drain for 1000 ms after the displacement
      }
      expect(s.graceRemainingMs).toBe(0);
      for (let k = 1; k <= 10; k += 1) {
        s = step(s, { kind: 'tick', dtMs: 100 });
        expect(s.stability).toBeCloseTo(100 - CONFIG.difficulty[2].drainPerSec * 0.1 * k, 6);
      }
    }
  });

  it('drains at 7, 9 and 12 per second in rounds 3, 4 and 5 once the grace has passed', () => {
    for (const round of [3, 4, 5] as const) {
      let s: DeadFrequencyState = { ...roundStart(11, round), tuner: 0 };
      while (s.displacementsApplied === 0) s = step(s, { kind: 'tick', dtMs: 100 });
      s = run(s, ticks(10, 100)); // grace
      const before = s.stability;
      expect(before).toBe(100);
      s = step(s, { kind: 'tick', dtMs: 100 });
      expect(s.stability).toBeCloseTo(before - CONFIG.difficulty[round].drainPerSec * 0.1, 6);
    }
  });

  it('recovers at 20 per second inside the window and clamps at 100', () => {
    let s: DeadFrequencyState = { ...roundStart(12, 2), tuner: 0 };
    while (s.displacementsApplied === 0) s = step(s, { kind: 'tick', dtMs: 100 });
    s = run(s, ticks(10 + 30, 100)); // grace, then three seconds of drain at 5 per second
    expect(s.stability).toBeCloseTo(85, 6);
    s = tuneToTarget(s);
    for (let k = 1; k <= 7; k += 1) {
      s = step(s, { kind: 'tick', dtMs: 100 });
      expect(s.stability).toBeCloseTo(Math.min(100, 85 + 2 * k), 6);
    }
    s = step(s, { kind: 'tick', dtMs: 100 });
    expect(s.stability).toBe(100);
  });

  it('uses the Active_Target for the signal strength and keeps the narrative base', () => {
    // Changed in 3.22: the drift is relative to the round's seeded target, and `baseTarget` stays the MHz base.
    const round2 = roundStart(13, 2);
    const origin = round2.target;
    expect(origin).toBe(round2.roundTargets[1]);
    let s: DeadFrequencyState = { ...round2, tuner: origin };
    expect(signalStrength(s.tuner, s.target)).toBe(100);
    while (s.displacementsApplied === 0) s = step(s, { kind: 'tick', dtMs: 100 });
    expect(s.baseTarget).toBe(62);
    expect(s.target).not.toBe(origin);
    expect(signalStrength(s.tuner, s.target)).toBe(100 - Math.abs(origin - s.target));
    expect(Math.abs(s.target - origin)).toBeGreaterThanOrEqual(8);
    expect(Math.abs(s.target - origin)).toBeLessThanOrEqual(12);
  });

  it('resets the lock progress at a displacement', () => {
    let s: DeadFrequencyState = { ...roundStart(14, 2), tuner: 62, holdMs: 1200 };
    while (s.displacementsApplied === 0) s = step(s, { kind: 'tick', dtMs: 100 });
    expect(s.holdMs).toBe(0);
    expect(s.phase).toBe('tuning');
  });

  it('exposes the warning exactly 1000 ms before every displacement, along full bot runs (Property 48)', () => {
    for (const mode of ['eager', 'lazy'] as const) {
      for (const a of analyses(mode)) {
        expect(a.violations).toEqual([]);
        expect(a.warnings).toBe(a.displacements);
      }
    }
    // Bounded workload (seeds x full bot runs); local timeout only.
  }, 30000);

  it('locks only after the last displacement and only after a full hold window (Properties 48, 49)', () => {
    for (const a of analyses('eager')) {
      expect(a.locks).toBe(5); // one lock per round: the lock stays reachable after every schedule
      expect(a.final.session).toBe('won');
    }
    // Bounded workload (seeds x full bot runs); local timeout only.
  }, 30000);

  it('is avoidable: the eager and the slowest allowed bot never lose stability or a connection (Property 49)', () => {
    for (const mode of ['eager', 'lazy'] as const) {
      for (const a of analyses(mode)) {
        expect(a.minStability).toBe(100);
        expect(a.final.errors).toBe(0);
        expect(a.final.connectionFailure).toBeNull();
        expect(a.final.session).toBe('won');
        expect(a.final.score).toBe(100);
      }
    }
    // Bounded workload (seeds x full bot runs); local timeout only.
  }, 30000);

  it('freezes drift, drain, recovery and hold outside tuning and across replays', () => {
    const base = roundStart(15, 3);
    const sample = (s: DeadFrequencyState) => [
      s.stability,
      s.stabilizationMs,
      s.graceRemainingMs,
      s.displacementsApplied,
      s.target,
      s.driftWarning,
      s.holdMs,
    ];
    // A locked round-3 state with a forged, distinctive stability and grace so any change shows.
    const locked: DeadFrequencyState = { ...botTune(base), stability: 55, graceRemainingMs: 300 };
    expect(locked.phase).toBe('listening');
    const answeringState = finishPlayback(locked);
    expect(answeringState.phase).toBe('answering');
    const interference = wrongConfirm(answeringState);
    expect(interference.phase).toBe('interference');
    const replaying = step(answeringState, { kind: 'replay' });
    const gate = answerCorrect(answeringState);
    expect(gate.phase).toBe('roundComplete');
    for (const state of [locked, answeringState, interference, replaying, gate]) {
      const frozen = sample(state);
      let s = state;
      for (let i = 0; i < 40; i += 1) s = step(s, { kind: 'tick', dtMs: 100 });
      s = step(s, { kind: 'replay' });
      expect(sample(s)).toEqual(frozen);
      expect(s.errors).toBe(state.errors);
    }
    // Pause: without ticks nothing advances, and invalid ticks are identity.
    for (const dtMs of [0, -3, Number.NaN]) expect(step(base, { kind: 'tick', dtMs })).toBe(base);
  });
});

describe('connection failure (Batch 06)', () => {
  it('registers exactly one error per failure, restarts the same round, and loses on the third (Property 50)', () => {
    for (const seed of seeds()) {
      const start: DeadFrequencyState = { ...roundStart(seed, 2), tuner: 0 };
      expect(start.score).toBe(10);
      let s = start;
      for (let failures = 1; failures <= 3; failures += 1) {
        const { prev, next } = runUntilErrorChange(s);
        expect(prev.errors).toBe(failures - 1);
        expect(next.errors).toBe(failures);
        expect(prev.phase).toBe('tuning');
        expect(prev.stability).toBeGreaterThan(0);
        expect(next.score).toBe(10);
        expect(next.pointsAwarded).toEqual(start.pointsAwarded);
        expect(next.sequences).toEqual(start.sequences);
        expect(next.round).toBe(2);
        expect(next.deliveredDialogue).toEqual(start.deliveredDialogue);
        expect(next.connectionFailure).toBe(failures);
        if (failures < 3) {
          expect(next.session).toBe('playing');
          expect(next.phase).toBe('tuning');
          expect(next.message).toBe('CONNECTION LOST');
          expect(next.stability).toBe(CONFIG.stability.initial);
          expect(next.stabilizationMs).toBe(0);
          expect(next.schedule).toEqual(start.schedule);
          expect(next.displacementsApplied).toBe(0);
          // Changed in 3.22: a retune keeps the round's assigned target (was: the shared base target).
          expect(next.target).toBe(start.roundTargets[1]);
          expect(next.roundTargets).toEqual(start.roundTargets);
          expect(next.driftWarning).toBeNull();
          expect(next.graceRemainingMs).toBe(0);
          expect(next.holdMs).toBe(0);
          expect(next.dialogue).toBeNull();
          expect(next.tuner).toBe(0);
        } else {
          expect(next.session).toBe('lost');
          expect(next.phase).toBe('ended');
          expect(next.message).toBe('CONNECTION TERMINATED');
        }
        s = next;
      }
      // Terminal identity after the third connection failure.
      deepFreeze(s);
      for (const input of ALL_INPUTS) expect(step(s, input)).toBe(s);
    }
    // Bounded workload (seeds x three failures of idle ticks); local timeout only.
  }, 30000);

  it('counts errors from wrong answers and connection failures together and loses at the third, not before', () => {
    for (const seed of seeds().slice(0, 25)) {
      // One wrong answer in round 1, then two connection failures in round 2.
      let s = finishPlayback(wrongConfirm(answeringAtRound(seed, 1)));
      expect(s.errors).toBe(1);
      s = { ...passGate(answerCorrect(s)), tuner: 0 };
      expect(s.errors).toBe(1);
      expect(s.phase).toBe('tuning');
      const first = runUntilErrorChange(s);
      expect(first.next.errors).toBe(2);
      expect(first.next.session).toBe('playing');
      expect(first.next.message).toBe('CONNECTION LOST');
      const second = runUntilErrorChange(first.next);
      expect(second.next.errors).toBe(3);
      expect(second.next.session).toBe('lost');
      expect(second.next.phase).toBe('ended');
      expect(second.next.message).toBe('CONNECTION TERMINATED');
      expect(second.next.score).toBe(10);

      // Two connection failures, then a wrong confirmation is the third error.
      let t: DeadFrequencyState = { ...roundStart(seed, 2), tuner: 0 };
      t = runUntilErrorChange(t).next;
      t = runUntilErrorChange(t).next;
      expect(t.errors).toBe(2);
      expect(t.session).toBe('playing');
      t = finishPlayback(botTune(t));
      expect(t.phase).toBe('answering');
      t = wrongConfirm(t);
      expect(t.errors).toBe(3);
      expect(t.session).toBe('lost');
      expect(t.phase).toBe('ended');
      expect(t.score).toBe(10);
    }
  });

  it('keeps the same sequence after a failure so the round can still be completed', () => {
    const seed = 21;
    let s: DeadFrequencyState = { ...roundStart(seed, 3), tuner: 0 };
    const sequences = s.sequences;
    s = runUntilErrorChange(s).next;
    expect(s.phase).toBe('tuning');
    s = finishPlayback(botTune(s));
    expect(s.phase).toBe('answering');
    expect(s.sequences).toBe(sequences);
    expect(s.round).toBe(3);
    s = answerCorrect(s);
    expect(s.phase).toBe('roundComplete');
    expect(s.score).toBe(10 + 15 + 20);
    expect(s.errors).toBe(1);
  });

  it('clears the connection failure data at the next lock', () => {
    let s: DeadFrequencyState = { ...roundStart(22, 2), tuner: 0 };
    s = runUntilErrorChange(s).next;
    expect(s.connectionFailure).toBe(1);
    s = botTune(s);
    expect(s.phase).toBe('listening');
    expect(s.connectionFailure).toBeNull();
    expect(s.message).toBeNull();
    expect(s.errors).toBe(1);
  });
});

describe('dialogue gate (Batch 06)', () => {
  it('holds after a correct confirm in rounds 1 to 4 and accepts advance only after the minimum interval (Property 50)', () => {
    for (const seed of seeds().slice(0, 25)) {
      for (const round of [1, 2, 3, 4] as const) {
        const before = answeringAtRound(seed, round);
        let g = answerCorrect(before);
        const points = CONFIG.roundPoints.slice(0, round).reduce((a, b) => a + b, 0);
        expect(g.phase).toBe('roundComplete');
        expect(g.session).toBe('playing');
        expect(g.round).toBe(round);
        expect(g.dialogue).toEqual({ round, elapsedMs: 0 });
        expect(g.deliveredDialogue.filter(Boolean).length).toBe(round);
        expect(g.deliveredDialogue[round - 1]).toBe(true);
        expect(g.score).toBe(points);
        expect(g.errors).toBe(0);
        expect(g.stability).toBe(before.stability);

        // Every other input is ignored, and an early advance is ignored too.
        deepFreeze(g);
        for (const input of [
          { kind: 'tune', delta: 5 },
          { kind: 'press', button: 'bell' },
          { kind: 'undo' },
          { kind: 'clear' },
          { kind: 'replay' },
          { kind: 'confirm' },
          { kind: 'start' },
          { kind: 'advance' },
        ] as DeadFrequencyInput[]) {
          expect(step(g, input)).toBe(g);
        }
        for (let i = 0; i < 24; i += 1) g = step(g, { kind: 'tick', dtMs: 100 });
        expect(g.dialogue?.elapsedMs).toBe(2400);
        expect(step(g, { kind: 'advance' })).toBe(g);
        g = step(g, { kind: 'tick', dtMs: 100 });
        expect(g.dialogue?.elapsedMs).toBe(CONFIG.dialogueMinMs);
        // No drift, drain, or hold and no cost while the pause runs.
        expect(g.stability).toBe(before.stability);
        expect(g.stabilizationMs).toBe(before.stabilizationMs);
        expect(g.errors).toBe(0);
        expect(g.score).toBe(points);

        const next = step(g, { kind: 'advance' });
        expect(next.phase).toBe('tuning');
        expect(next.round).toBe(round + 1);
        expect(next.dialogue).toBeNull();
        expect(next.stability).toBe(CONFIG.stability.initial);
        expect(next.stabilizationMs).toBe(0);
        expect(next.score).toBe(points);
        expect(next.errors).toBe(0);
        expect(next.deliveredDialogue).toEqual(g.deliveredDialogue);
        // A second advance does nothing: the fragment is delivered once per successful round.
        expect(step(next, { kind: 'advance' })).toBe(next);
      }
    }
    // Bounded workload (seeds x rounds played to the gate); local timeout only.
  }, 30000);

  it('caps a huge tick so a single tick cannot skip the minimum readable interval', () => {
    const g = answerCorrect(answeringAtRound(31, 2));
    const t = step(g, { kind: 'tick', dtMs: 1e9 });
    expect(t.dialogue?.elapsedMs).toBe(100);
    expect(step(t, { kind: 'advance' })).toBe(t);
    expect(step(g, { kind: 'tick', dtMs: 0 })).toBe(g);
    // Elapsed time never exceeds the minimum interval.
    const long = run(g, ticks(60, 100));
    expect(long.dialogue?.elapsedMs).toBe(CONFIG.dialogueMinMs);
    expect(step(long, { kind: 'tick', dtMs: 100 })).toBe(long);
  });

  it('delivers each fragment exactly once per successful round over a whole run and never at round 5', () => {
    for (const a of analyses('eager')) {
      expect(a.gateRounds).toEqual([1, 2, 3, 4]);
      expect(a.final.deliveredDialogue).toEqual([true, true, true, true, false]);
      expect(a.final.dialogue).toBeNull();
    }
    // Bounded workload (seeds x full bot runs); local timeout only.
  }, 30000);

  it('does not deliver a fragment again after a connection failure restarts the round', () => {
    for (const seed of seeds().slice(0, 10)) {
      let s: DeadFrequencyState = { ...roundStart(seed, 3), tuner: 0 };
      const delivered = s.deliveredDialogue;
      expect(delivered).toEqual([true, true, false, false, false]);
      const { prev, next } = runUntilErrorChange(s);
      expect(prev.phase).toBe('tuning');
      expect(next.phase).toBe('tuning');
      expect(next.dialogue).toBeNull();
      expect(next.deliveredDialogue).toEqual(delivered);
      s = finishPlayback(botTune(next));
      s = answerCorrect(s);
      expect(s.phase).toBe('roundComplete');
      expect(s.deliveredDialogue).toEqual([true, true, true, false, false]);
    }
  });

  it('wins at round 5 without a dialogue gate', () => {
    const s = answerCorrect(answeringAtRound(32, 5));
    expect(s.session).toBe('won');
    expect(s.phase).toBe('finalTransmission');
    expect(s.score).toBe(100);
    expect(s.dialogue).toBeNull();
    expect(s.deliveredDialogue).toEqual([true, true, true, true, false]);
  });
});

describe('complete runs and replays (Batch 06)', () => {
  it('a bot completes a full run from init: tuning, correct answers, and advances reach won with 100', () => {
    const a = analyzeRun(41, 'eager');
    expect(a.violations).toEqual([]);
    expect(a.final.session).toBe('won');
    expect(a.final.phase).toBe('finalTransmission');
    expect(a.final.score).toBe(100);
    expect(a.final.errors).toBe(0);
    expect(a.gateRounds).toEqual([1, 2, 3, 4]);
    expect(a.locks).toBe(5);
  });

  it('a run lost to three connection failures from init ends lost with the preserved score', () => {
    // Round 1 cannot drain, so the bot plays round 1, then the dial is left idle in round 2.
    let s = answerCorrect(finishPlayback(botTune(playing(42))));
    s = { ...passGate(s), tuner: 0 };
    expect(s.score).toBe(10);
    for (let failures = 1; failures <= 3; failures += 1) s = runUntilErrorChange(s).next;
    expect(s.session).toBe('lost');
    expect(s.phase).toBe('ended');
    expect(s.errors).toBe(3);
    expect(s.score).toBe(10);
    expect(s.message).toBe('CONNECTION TERMINATED');
    expect(s.connectionFailure).toBe(3);
  });

  it('keeps unlimited replay penalty-free and leaves stability untouched', () => {
    let s = answeringAtRound(43, 3);
    const stability = s.stability;
    for (let i = 0; i < 15; i += 1) {
      s = finishPlayback(step(s, { kind: 'replay' }));
      expect(s.phase).toBe('answering');
    }
    expect(s.errors).toBe(0);
    expect(s.score).toBe(25);
    expect(s.stability).toBe(stability);
  });
});

// ---------------------------------------------------------------------------
// DF Lost Signal (Task 3.14): clarity lock, stabilized gate, round phase order
// These blocks use `engineStep` (the raw engine) so the `stabilized` gate is visible.
// ---------------------------------------------------------------------------

/** Raw-engine tuning bot: tunes toward the active target and ticks 100 ms until tuning ends. */
function rawBotTune(state: DeadFrequencyState): DeadFrequencyState {
  let s = state;
  for (let i = 0; i < 1000 && s.phase === 'tuning' && s.session === 'playing'; i += 1) {
    const delta = Math.max(-10, Math.min(10, s.target - s.tuner));
    if (delta !== 0) s = engineStep(s, { kind: 'tune', delta });
    s = engineStep(s, { kind: 'tick', dtMs: 100 });
  }
  return s;
}

describe('DF Lost Signal: clarity lock and stabilized gate', () => {
  it('keeps the old window: the default lock holds exactly within toleranceSteps of the target', () => {
    for (let target = 0; target <= 100; target += 1) {
      for (let tuned = 0; tuned <= 100; tuned += 1) {
        expect(isLocked(tuned, target, CONFIG)).toBe(inTolerance(tuned, target, CONFIG.toleranceSteps));
      }
    }
  });

  it('enters stabilized at the lock with the connected event, and waits for narrativeDone', () => {
    let s = engineStep(init(8), { kind: 'start' });
    s = engineStep(s, { kind: 'tune', delta: s.target - s.tuner });
    for (let i = 0; i < 14; i += 1) s = engineStep(s, { kind: 'tick', dtMs: 100 });
    expect(s.phase).toBe('tuning');
    const locked = engineStep(s, { kind: 'tick', dtMs: 100 });
    expect(locked.phase).toBe('stabilized');
    expect(connectedEvent(s, locked)).toBe(true);
    expect(locked.playback).toBeNull();
    expect(locked.preRollRemainingMs).toBeNull();
    deepFreeze(locked);
    // Ticks, knob input and answer input are all ignored while stabilized.
    for (const input of [
      { kind: 'tick', dtMs: 100 },
      { kind: 'tune', delta: 10 },
      { kind: 'tune', delta: -1 },
      { kind: 'press', button: 'bell' },
      { kind: 'undo' },
      { kind: 'clear' },
      { kind: 'replay' },
      { kind: 'confirm' },
      { kind: 'advance' },
      { kind: 'start' },
    ] as DeadFrequencyInput[]) {
      expect(engineStep(locked, input)).toBe(locked);
    }
    const prepared = engineStep(locked, { kind: 'narrativeDone' });
    expect(prepared.phase).toBe('listening');
    expect(prepared.preRollRemainingMs).toBe(CONFIG.preRollMs);
    expect(roundPhaseOf(prepared)).toBe('prepare');
    // narrativeDone is ignored outside stabilized.
    expect(engineStep(prepared, { kind: 'narrativeDone' })).toBe(prepared);
  });

  it('honors a custom lockThreshold and lockHoldMs', () => {
    const config: DeadFrequencyConfig = { ...CONFIG, lockThreshold: 1, lockHoldMs: 300 };
    let s = engineStep(init(8, config), { kind: 'start' }, config);
    s = engineStep(s, { kind: 'tune', delta: s.target - s.tuner + 1 }, config);
    for (let i = 0; i < 10; i += 1) s = engineStep(s, { kind: 'tick', dtMs: 100 }, config);
    expect(s.phase).toBe('tuning'); // one step off is below a threshold of 1
    s = engineStep(s, { kind: 'tune', delta: -1 }, config);
    s = engineStep(s, { kind: 'tick', dtMs: 100 }, config);
    s = engineStep(s, { kind: 'tick', dtMs: 100 }, config);
    expect(s.phase).toBe('tuning');
    s = engineStep(s, { kind: 'tick', dtMs: 100 }, config);
    expect(s.phase).toBe('stabilized');
  });

  it('exposes clarity in 0..1, 1 on target in round 1, lower off target', () => {
    const s = engineStep(init(3), { kind: 'start' });
    const on = { ...s, tuner: s.target };
    expect(clarityOf(on)).toBe(1);
    expect(clarityOf({ ...s, tuner: s.target - 10 })).toBeLessThan(1);
    expect(clarityOf({ ...s, tuner: 0, target: 100 })).toBe(0);
    // Round modifiers narrow the falloff but never change clarity on target.
    expect(clarityOf({ ...on, round: 5, stability: 20 })).toBe(1);
    expect(clarityOf({ ...s, tuner: s.target - 5, round: 5 })).toBeLessThan(clarityOf({ ...s, tuner: s.target - 5 }));
  });
});

describe('DF Lost Signal: Property 73 (the lock needs a continuous hold)', () => {
  // **Validates: Requirements 27.32, 27.8**
  it('emits connected only after lockHoldMs of continuous ticks at or above the threshold', () => {
    for (const seed of seeds().slice(0, 60)) {
      let rng = mixSeed(seed, 73);
      const roll = (n: number): number => {
        const r = nextInt(rng, n);
        rng = r.seed;
        return r.value;
      };
      let s = engineStep(init(seed), { kind: 'start' });
      // Continuous hold measured by the test from ticks only.
      let held = 0;
      for (let i = 0; i < 3000 && s.phase === 'tuning' && s.session === 'playing'; i += 1) {
        const r = roll(100);
        let input: DeadFrequencyInput;
        if (r < 35) {
          const toward = Math.max(-10, Math.min(10, s.target - s.tuner));
          input = { kind: 'tune', delta: roll(100) < 80 ? toward : [-10, -4, -1, 1, 4, 10][roll(6)] };
        } else {
          input = { kind: 'tick', dtMs: 1 + roll(150) };
        }
        const prev = s;
        s = engineStep(s, input);
        const where = `seed ${seed} step ${i}`;
        if (input.kind === 'tick') {
          const dt = Math.min(input.dtMs, maxTickMs(CONFIG));
          const allApplied = prev.displacementsApplied >= prev.schedule.length;
          const displacedNow = s.displacementsApplied !== prev.displacementsApplied;
          if (s.round !== prev.round || s.errors !== prev.errors) held = 0;
          else if (displacedNow) {
            // A Displacement resets the hold; only the rest of this one tick may count again.
            expect(s.holdMs, `${where}: hold after a displacement`).toBeLessThanOrEqual(dt);
            held = s.holdMs;
          } else if (allApplied && isLocked(prev.tuner, prev.target, CONFIG)) held += dt;
          else held = 0;
        } else if (!isLocked(s.tuner, s.target, CONFIG)) {
          held = 0;
          expect(s.holdMs, `${where}: leaving the threshold resets the hold`).toBe(0);
        }
        if (connectedEvent(prev, s)) {
          expect(held, `${where}: connected before a continuous hold`).toBeGreaterThanOrEqual(CONFIG.lockHoldMs);
          expect(prev.displacementsApplied, `${where}: lock before the last displacement`).toBe(prev.schedule.length);
        } else if (s.phase === 'tuning' && s.round === prev.round && s.errors === prev.errors) {
          expect(s.holdMs, `${where}: engine hold matches the continuous hold`).toBe(held);
        }
      }
    }
  });
});

describe('DF Lost Signal: Property 74 (tuning and memorization never overlap)', () => {
  // **Validates: Requirements 29.25, 30.18**
  // Allowed successors of each round phase (order incoming, tuning, stabilized, prepare, playback,
  // input, evaluate, reaction; `incoming` is controller-timed and never held by the engine).
  const allowed: Record<string, readonly string[]> = {
    tuning: ['tuning', 'stabilized', 'finished'],
    stabilized: ['stabilized', 'prepare'],
    prepare: ['prepare', 'playback'],
    playback: ['playback', 'input'],
    // `evaluate` is resolved inside `confirm`, so input goes on to reaction, prepare (mismatch
    // replay or manual replay), the next round's tuning (defensive path), or the end of the run.
    input: ['input', 'prepare', 'reaction', 'finished', 'tuning'],
    reaction: ['reaction', 'tuning'],
  };

  it('visits phases in order, never tunes while a cue plays or an answer is accepted, ignores knob input outside tuning', () => {
    let wins = 0;
    for (const [n, seed] of seeds().slice(0, 40).entries()) {
      let rng = mixSeed(seed, 74);
      const roll = (k: number): number => {
        const r = nextInt(rng, k);
        rng = r.seed;
        return r.value;
      };
      const skill = [100, 90, 60][n % 3];
      let s = engineStep(init(seed), { kind: 'start' });
      for (let i = 0; i < 6000 && s.session === 'playing'; i += 1) {
        const phase = roundPhaseOf(s);
        let input: DeadFrequencyInput;
        if (roll(100) < 8) {
          input = { kind: 'tune', delta: [-10, -1, 1, 10][roll(4)] };
        } else if (s.phase === 'tuning') {
          input = roll(100) < 50
            ? { kind: 'tune', delta: Math.max(-10, Math.min(10, s.target - s.tuner)) }
            : { kind: 'tick', dtMs: 1 + roll(150) };
        } else if (s.phase === 'stabilized') {
          input = roll(100) < 50 ? { kind: 'narrativeDone' } : { kind: 'tick', dtMs: 100 };
        } else if (s.phase === 'roundComplete') {
          input = s.dialogue !== null && s.dialogue.elapsedMs >= CONFIG.dialogueMinMs
            ? { kind: 'advance' }
            : { kind: 'tick', dtMs: 100 };
        } else if (s.phase === 'answering') {
          const seq = s.sequences[s.round - 1];
          if (s.buffer.length < seq.length) {
            const good = roll(100) < skill;
            input = { kind: 'press', button: good ? seq[s.buffer.length] : SIGNAL_IDS[roll(4)] };
          } else {
            input = { kind: 'confirm' };
          }
        } else {
          input = { kind: 'tick', dtMs: 1 + roll(150) };
        }
        const prev = s;
        s = engineStep(s, input);
        const next = roundPhaseOf(s);
        const where = `seed ${seed} step ${i} ${phase}->${next} (${input.kind})`;
        expect(allowed[phase] ?? [phase], where).toContain(next);
        if (input.kind === 'tune' && prev.phase !== 'tuning') expect(s, `${where}: knob outside tuning`).toBe(prev);
        if (s.phase === 'tuning') {
          expect(s.playback, `${where}: cue during tuning`).toBeNull();
          expect(s.buffer, `${where}: answer during tuning`).toEqual([]);
          expect(s.preRollRemainingMs, where).toBeNull();
        }
        if (input.kind === 'press' && prev.phase !== 'answering') expect(s, where).toBe(prev);
      }
      if (s.session === 'won') {
        wins += 1;
        expect(s.score).toBe(100);
      }
      if (s.session === 'lost') expect(s.errors).toBe(3);
    }
    expect(wins).toBeGreaterThan(0);
  }, 60000);

  it('runs a perfect round in the order tuning, stabilized, prepare, playback, input, reaction', () => {
    let s = engineStep(init(21), { kind: 'start' });
    const seen: string[] = [roundPhaseOf(s)];
    const note = (): void => {
      const p = roundPhaseOf(s);
      if (seen[seen.length - 1] !== p) seen.push(p);
    };
    s = rawBotTune(s);
    note();
    s = engineStep(s, { kind: 'narrativeDone' });
    note();
    while (s.phase === 'listening') {
      s = engineStep(s, { kind: 'tick', dtMs: 50 });
      note();
    }
    for (const button of s.sequences[0]) s = engineStep(s, { kind: 'press', button });
    s = engineStep(s, { kind: 'confirm' });
    note();
    expect(seen).toEqual(['tuning', 'stabilized', 'prepare', 'playback', 'input', 'reaction']);
    expect(s.score).toBe(10);
  });
});

describe('DF Lost Signal: sequences are never altered by false signals or the new gate', () => {
  it('keeps the five sequences identical from init to the end of a run', () => {
    for (const seed of seeds().slice(0, 20)) {
      const initial = init(seed).sequences.map((q) => q.slice());
      let s = engineStep(init(seed), { kind: 'start' });
      for (let r = 0; r < 5 && s.session === 'playing'; r += 1) {
        s = rawBotTune(s);
        s = engineStep(s, { kind: 'narrativeDone' });
        while (s.phase === 'listening') s = engineStep(s, { kind: 'tick', dtMs: 100 });
        for (const button of s.sequences[s.round - 1]) s = engineStep(s, { kind: 'press', button });
        s = engineStep(s, { kind: 'confirm' });
        while (s.phase === 'roundComplete') {
          s = engineStep(s, s.dialogue !== null && s.dialogue.elapsedMs >= CONFIG.dialogueMinMs ? { kind: 'advance' } : { kind: 'tick', dtMs: 100 });
        }
        expect(s.sequences).toEqual(initial);
      }
      expect(s.session).toBe('won');
      expect(s.score).toBe(100);
      expect(s.sequences.map((q) => q.length)).toEqual([1, 2, 3, 5, 6]);
    }
  }, 60000);
});

describe('DF Lost Signal: clarity never exposes more than a number', () => {
  it('signalClarity on the state target equals clarityOf with neutral round 1 modifiers', () => {
    const s = engineStep(init(4), { kind: 'start' });
    for (let tuned = 0; tuned <= 100; tuned += 5) {
      expect(clarityOf({ ...s, tuner: tuned })).toBe(signalClarity(tuned, s.target, { falloffSteps: CONFIG.clarityFalloffSteps }));
    }
  });
});

describe('Task 3.22: seeded round targets and dial continuity', () => {
  type Zone = 'low' | 'center' | 'high';
  const zoneOf = (value: number): Zone | null => {
    const z = CONFIG.targetZones;
    if (value >= z.low.min && value <= z.low.max) return 'low';
    if (value >= z.center.min && value <= z.center.max) return 'center';
    if (value >= z.high.min && value <= z.high.max) return 'high';
    return null;
  };

  it('generates the same five targets for the same seed', () => {
    for (const seed of seeds().slice(0, 20)) {
      expect(init(seed).roundTargets).toEqual(init(seed).roundTargets);
      expect(init(seed).roundTargets).toEqual(generateRoundTargets(seed, CONFIG));
      expect(init(seed).roundTargets).toHaveLength(5);
    }
  });

  it('varies the targets across seeds, and the narrative override never changes them', () => {
    const distinct = new Set(seeds().map((seed) => init(seed).roundTargets.join(',')));
    expect(distinct.size).toBeGreaterThan(10);
    for (const seed of seeds().slice(0, 20)) {
      expect(init(seed, CONFIG, 5).roundTargets).toEqual(init(seed).roundTargets);
    }
  });

  it('keeps the zone pattern: R1/R2 opposite, R3 center, R4/R5 opposite, over many seeds', () => {
    const firsts = new Set<Zone | null>();
    const fourths = new Set<Zone | null>();
    const pairs = new Set<string>();
    for (const seed of seeds()) {
      const zones = init(seed).roundTargets.map(zoneOf);
      expect(zones.every((z) => z !== null)).toBe(true);
      expect(['high', 'low']).toContain(zones[0]);
      expect(zones[1]).toBe(zones[0] === 'high' ? 'low' : 'high');
      expect(zones[2]).toBe('center');
      expect(['high', 'low']).toContain(zones[3]);
      expect(zones[4]).toBe(zones[3] === 'high' ? 'low' : 'high');
      firsts.add(zones[0]);
      fourths.add(zones[3]);
      pairs.add(`${zones[0]}/${zones[3]}`);
    }
    expect(firsts.size).toBe(2); // both choices occur
    expect(fourths.size).toBe(2);
    expect(pairs.size).toBe(4); // R4 is independent of R1
  });

  it('moves the dial in both directions within a run and never starts a round locked or closer than 12', () => {
    for (const seed of seeds().slice(0, 12)) {
      const signs = new Set<number>();
      for (const round of [1, 2, 3, 4, 5] as const) {
        const s = roundStart(seed, round);
        expect(s.phase).toBe('tuning');
        expect(s.target).toBe(s.roundTargets[round - 1]);
        expect(Math.abs(s.target - s.tuner)).toBeGreaterThanOrEqual(CONFIG.minInitialDistance);
        expect(isLocked(s.tuner, s.target, CONFIG)).toBe(false);
        expect(s.tuner).toBeGreaterThanOrEqual(0);
        expect(s.tuner).toBeLessThanOrEqual(100);
        signs.add(Math.sign(s.target - s.tuner));
      }
      expect(signs).toEqual(new Set([-1, 1]));
    }
  }, 30000);

  it('keeps the round target when a connection failure retunes the same round', () => {
    for (const seed of seeds().slice(0, 10)) {
      const start: DeadFrequencyState = { ...roundStart(seed, 3), tuner: 0 };
      const { next } = runUntilErrorChange(start);
      expect(next.round).toBe(3);
      expect(next.target).toBe(start.roundTargets[2]);
      expect(Math.abs(next.target - next.tuner)).toBeGreaterThanOrEqual(CONFIG.minInitialDistance);
      expect(isLocked(next.tuner, next.target, CONFIG)).toBe(false);
    }
  });

  it('keeps drift inside the safe range and never moves a target within the lock window', () => {
    const low = CONFIG.toleranceSteps;
    const high = 100 - CONFIG.toleranceSteps;
    for (const seed of seeds()) {
      const targets = init(seed).roundTargets;
      for (const round of [1, 2, 3, 4, 5] as const) {
        let previous = targets[round - 1];
        for (const d of buildSchedule(seed, round, previous, CONFIG)) {
          expect(d.target).toBeGreaterThanOrEqual(low);
          expect(d.target).toBeLessThanOrEqual(high);
          expect(Math.abs(d.target - previous)).toBeGreaterThanOrEqual(CONFIG.difficulty[round].minDelta);
          expect(isLocked(previous, d.target, CONFIG)).toBe(false);
          previous = d.target;
        }
      }
    }
  });

  it('keeps the MHz scale: the mapping of every tuner position is the pre-3.22 one in every round', () => {
    // Block 08: canonical label 89.4 MHz (was 104.9); the 0.1 MHz per unit scale around tuner 62 is unchanged.
    const expected = (position: number): number => (894 + (position - 62)) / 10;
    expect(displayMHz(62, CONFIG, init(1).baseTarget)).toBe(89.4);
    expect(displayMHz(0, CONFIG, init(1).baseTarget)).toBe(83.2);
    expect(displayMHz(100, CONFIG, init(1).baseTarget)).toBe(93.2);
    for (const seed of seeds().slice(0, 8)) {
      for (const round of [1, 3, 5] as const) {
        const s = roundStart(seed, round);
        expect(s.baseTarget).toBe(62);
        for (let position = 0; position <= 100; position += 1) {
          expect(displayMHz(position, CONFIG, s.baseTarget)).toBe(expected(position));
        }
      }
    }
  }, 30000);

  it('never lets a displacement land the target on the idle dial (no free lock)', () => {
    for (const seed of seeds()) {
      for (const tuner of [0, 100]) {
        let s: DeadFrequencyState = { ...roundStart(seed, 2), tuner };
        for (let i = 0; i < 200 && s.phase === 'tuning' && s.displacementsApplied < s.schedule.length; i += 1) {
          s = step(s, { kind: 'tick', dtMs: 100 });
          if (s.phase === 'tuning' && s.displacementsApplied > 0) {
            expect(isLocked(s.tuner, s.target, CONFIG)).toBe(false);
            expect(s.target).toBeGreaterThanOrEqual(CONFIG.toleranceSteps);
            expect(s.target).toBeLessThanOrEqual(100 - CONFIG.toleranceSteps);
          }
        }
      }
    }
    // Unit cases: unchanged when not locked, mirrored when the scheduled target hits the dial.
    expect(guardedDisplacementTarget(50, 20, { atMs: 0, delta: 10, target: 30 }, CONFIG)).toBe(30);
    expect(guardedDisplacementTarget(4, 15, { atMs: 0, delta: -12, target: 3 }, CONFIG)).toBe(27);
  }, 30000);

  it('places the dial deterministically: kept when far enough, else 12 away on its own side', () => {
    expect(placeDial(10, 50, 12)).toBe(10);
    expect(placeDial(90, 50, 12)).toBe(90);
    expect(placeDial(45, 50, 12)).toBe(38); // below the target: stays below
    expect(placeDial(55, 50, 12)).toBe(62); // above the target: stays above
    expect(placeDial(50, 50, 12)).toBe(62); // equal: the upper side
    expect(placeDial(10, 15, 12)).toBe(3);
    expect(placeDial(5, 10, 12)).toBe(22); // the own side does not fit the dial: the other side
    expect(placeDial(95, 90, 12)).toBe(78); // above does not fit: below
  });
});
