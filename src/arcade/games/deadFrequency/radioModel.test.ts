/**
 * Radio presentation model (Batch 06): dial mapping, instruction priority, activity flags,
 * dialogue and failure text, meters, waveform and corruption pass-through. States are forged
 * from a real `playing` state, plus real engine transitions where the engine produces the data.
 */
import { describe, expect, it } from 'vitest';
import { staticLevel } from './audioCues';
import { DEFAULT_DEAD_FREQUENCY_CONFIG, type DeadFrequencyState } from './config';
import { init, step as engineStep } from './engine';

/** DF Lost Signal (Task 3.14): the lock enters `stabilized`; this local `step` plays the controller role and forwards `narrativeDone` at once, so these post-lock tests are unchanged. */
const step: typeof engineStep = (state, input, config) => {
  const next = engineStep(state, input, config);
  return next.phase === 'stabilized' ? engineStep(next, { kind: 'narrativeDone' }, config) : next;
};
import {
  DIAL_MAX_DEG,
  DIAL_MIN_DEG,
  INSTRUCTION_FIND,
  INSTRUCTION_HOLD,
  INSTRUCTION_LISTEN,
  INSTRUCTION_RECOVERED,
  INSTRUCTION_REPEAT,
  INSTRUCTION_UNSTABLE,
  INSTRUCTION_WARNING,
  buttonStateFor,
  corruptionVarsFor,
  formatRound,
  formatScore,
  ledStateFor,
  dialAngleDeg,
  normalizedFromAngle,
  pointerAngleDeg,
  radioModelFor,
} from './radioModel';
import type { RoundModifierSettings } from './roundModifiers';

const CFG = DEFAULT_DEAD_FREQUENCY_CONFIG;
const NORMAL = { reducedMotion: false, reducedDistortion: false } as const;

function playing(seed = 1): DeadFrequencyState {
  return step(init(seed), { kind: 'start' }, CFG);
}

function model(state: DeadFrequencyState, lang: 'en' | 'es' = 'en', settings: RoundModifierSettings = NORMAL) {
  return radioModelFor(state, lang, settings, CFG);
}

describe('dial mapping', () => {
  it('maps 0, 50 and 100 to the sweep ends and the top', () => {
    expect(DIAL_MIN_DEG).toBe(-135);
    expect(DIAL_MAX_DEG).toBe(135);
    expect(dialAngleDeg(0)).toBe(-135);
    expect(dialAngleDeg(50)).toBe(0);
    expect(dialAngleDeg(100)).toBe(135);
  });

  it('clamps out-of-range and non-finite values', () => {
    expect(dialAngleDeg(-20)).toBe(-135);
    expect(dialAngleDeg(250)).toBe(135);
    expect(dialAngleDeg(Number.NaN)).toBe(-135);
  });

  it('round-trips every integer value through the angle', () => {
    for (let n = 0; n <= 100; n += 1) expect(normalizedFromAngle(dialAngleDeg(n))).toBe(n);
  });

  it('is monotonic across the sweep and clamps beyond the ends', () => {
    let last = -1;
    for (let angle = -135; angle <= 135; angle += 1) {
      const value = normalizedFromAngle(angle);
      expect(value).toBeGreaterThanOrEqual(last);
      last = value;
    }
    expect(normalizedFromAngle(-200 + 360)).toBe(100);
    expect(normalizedFromAngle(10)).toBe(normalizedFromAngle(370));
  });

  it('clamps the dead zone at the bottom to the nearest end, with no jump', () => {
    expect(normalizedFromAngle(140)).toBe(100);
    expect(normalizedFromAngle(175)).toBe(100);
    expect(normalizedFromAngle(-140)).toBe(0);
    expect(normalizedFromAngle(-175)).toBe(0);
    // A drag in progress keeps the end it came from while the pointer crosses the bottom.
    expect(normalizedFromAngle(179, 100)).toBe(100);
    expect(normalizedFromAngle(-179, 100)).toBe(100);
    expect(normalizedFromAngle(-180, 100)).toBe(100);
    expect(normalizedFromAngle(180, 3)).toBe(0);
    expect(normalizedFromAngle(160, 0)).toBe(0);
    // Inside the sweep the previous value is ignored.
    expect(normalizedFromAngle(0, 100)).toBe(50);
  });

  it('ignores a non-finite angle', () => {
    expect(normalizedFromAngle(Number.NaN)).toBe(0);
    expect(normalizedFromAngle(Number.NaN, 42)).toBe(42);
  });

  it('computes the pointer angle clockwise from 12 o\'clock', () => {
    expect(pointerAngleDeg(0, -1)).toBeCloseTo(0, 9);
    expect(pointerAngleDeg(1, 0)).toBeCloseTo(90, 9);
    expect(pointerAngleDeg(-1, 0)).toBeCloseTo(-90, 9);
    expect(Math.abs(pointerAngleDeg(0, 1))).toBe(180);
    expect(pointerAngleDeg(0, 0)).toBe(0);
  });
});

describe('frequency, strength and meters', () => {
  it('shows 89.4 MHz at the narrative tuner value 62 and one decimal elsewhere', () => {
    expect(model({ ...playing(), tuner: 62 }).frequencyText).toBe('89.4');
    expect(model({ ...playing(), tuner: 0 }).frequencyText).toBe('83.2');
    expect(model({ ...playing(), tuner: 100 }).frequencyText).toBe('93.2');
  });

  it('reports the strength, the dial angle and the lock progress', () => {
    const base = playing();
    const m = model({ ...base, tuner: base.target, holdMs: CFG.lockHoldMs / 2 });
    expect(m.strength).toBe(100);
    expect(m.normalized).toBe(base.target);
    expect(m.dialAngleDeg).toBe(dialAngleDeg(base.target));
    expect(m.lockProgress).toBe(0.5);
    expect(model({ ...base, tuner: base.target - 10 }).strength).toBe(90);
  });

  it('classifies the stability as ok, unstable or critical', () => {
    const base = playing();
    expect(model({ ...base, stability: 100 }).stabilityLevel).toBe('ok');
    expect(model({ ...base, stability: 70 }).stabilityLevel).toBe('ok');
    expect(model({ ...base, stability: 69 }).stabilityLevel).toBe('unstable');
    expect(model({ ...base, stability: 30 }).stabilityLevel).toBe('unstable');
    expect(model({ ...base, stability: 29 }).stabilityLevel).toBe('critical');
    expect(model({ ...base, stability: 12 }).stability).toBe(12);
  });
});

describe('instruction priority', () => {
  const base = (): DeadFrequencyState => playing();

  it('says FIND THE STRONGEST SIGNAL. when tuning outside the window', () => {
    const s = base();
    expect(model({ ...s, tuner: Math.max(0, s.target - 40) }).instruction).toBe(INSTRUCTION_FIND);
  });

  it('says HOLD THE FREQUENCY. when tuning inside the window', () => {
    const s = base();
    expect(model({ ...s, tuner: s.target }).instruction).toBe(INSTRUCTION_HOLD);
    expect(model({ ...s, tuner: s.target + CFG.toleranceSteps }).instruction).toBe(INSTRUCTION_HOLD);
  });

  it('says CONNECTION UNSTABLE. while the stability drains or is critical outside the window', () => {
    const s = base();
    const draining = { ...s, tuner: s.target - 20, displacementsApplied: 1, graceRemainingMs: 0, stability: 80 };
    expect(model(draining).instruction).toBe(INSTRUCTION_UNSTABLE);
    const critical = { ...s, tuner: s.target - 20, stability: 10, graceRemainingMs: 500, displacementsApplied: 1 };
    expect(model(critical).instruction).toBe(INSTRUCTION_UNSTABLE);
    // Draining is never aligned, so unstable outranks aligned; an aligned dial that is recovering holds.
    expect(model({ ...s, tuner: s.target, stability: 10 }).instruction).toBe(INSTRUCTION_HOLD);
  });

  it('says WARNING — SIGNAL DRIFT. above every other tuning instruction', () => {
    const s = base();
    const warning = { driftWarning: { remainingMs: 800 } };
    expect(model({ ...s, tuner: s.target, ...warning }).instruction).toBe(INSTRUCTION_WARNING);
    expect(model({ ...s, tuner: 0, target: 100, ...warning }).instruction).toBe(INSTRUCTION_WARNING);
    const draining = { ...s, tuner: s.target - 20, displacementsApplied: 1, graceRemainingMs: 0, ...warning };
    expect(model(draining).instruction).toBe(INSTRUCTION_WARNING);
    expect(INSTRUCTION_WARNING).toBe('WARNING — SIGNAL DRIFT.');
  });

  it('uses the listening, answering and recovered instructions outside tuning', () => {
    const s = base();
    const listening = [
      { ...s, phase: 'listening' as const, preRollRemainingMs: 300 },
      { ...s, phase: 'listening' as const, playback: { index: 0, elapsedMs: 0, cue: 'bell' as const } },
      { ...s, phase: 'listening' as const, manifestation: { round: 4 as const, remainingMs: 500 } },
      { ...s, phase: 'interference' as const, preRollRemainingMs: 300 },
    ];
    for (const state of listening) expect(model(state).instruction).toBe(INSTRUCTION_LISTEN);
    expect(model({ ...s, phase: 'answering' }).instruction).toBe(INSTRUCTION_REPEAT);
    expect(model({ ...s, phase: 'roundComplete', dialogue: { round: 1, elapsedMs: 0 } }).instruction).toBe(
      INSTRUCTION_RECOVERED,
    );
    expect(model({ ...s, phase: 'finalTransmission' }).instruction).toBe('');
    expect(model({ ...s, phase: 'ended' }).instruction).toBe('');
    expect(INSTRUCTION_LISTEN).toBe('LISTEN TO THE TRANSMISSION.');
    expect(INSTRUCTION_REPEAT).toBe('REPEAT THE SEQUENCE.');
    expect(INSTRUCTION_RECOVERED).toBe('MESSAGE RECOVERED.');
  });
});

describe('control activity flags', () => {
  const s = playing();
  const flags = (state: DeadFrequencyState) => model(state).controls;

  it('activates the dial only while tuning in a running session', () => {
    expect(flags(s)).toEqual({ dialActive: true, answerButtonsActive: false, replayActive: false, advanceActive: false });
    expect(flags(init(1)).dialActive).toBe(false);
    for (const phase of ['listening', 'interference', 'answering', 'roundComplete'] as const) {
      expect(flags({ ...s, phase }).dialActive).toBe(false);
    }
  });

  it('activates the answer buttons and replay only while answering', () => {
    expect(flags({ ...s, phase: 'answering' })).toEqual({
      dialActive: false,
      answerButtonsActive: true,
      replayActive: true,
      advanceActive: false,
    });
    for (const phase of ['tuning', 'listening', 'interference', 'roundComplete'] as const) {
      const f = flags({ ...s, phase });
      expect(f.answerButtonsActive).toBe(false);
      expect(f.replayActive).toBe(false);
    }
  });

  it('activates advance only in the dialogue gate after the minimum interval', () => {
    const gate = (elapsedMs: number): DeadFrequencyState => ({
      ...s,
      phase: 'roundComplete',
      dialogue: { round: 1, elapsedMs },
    });
    expect(flags(gate(0)).advanceActive).toBe(false);
    expect(flags(gate(CFG.dialogueMinMs - 1)).advanceActive).toBe(false);
    expect(flags(gate(CFG.dialogueMinMs)).advanceActive).toBe(true);
    expect(flags({ ...s, phase: 'answering', dialogue: { round: 1, elapsedMs: CFG.dialogueMinMs } }).advanceActive).toBe(false);
  });
});

describe('dialogue', () => {
  const gate = (round: 1 | 2 | 3 | 4, elapsedMs: number): DeadFrequencyState => ({
    ...playing(),
    phase: 'roundComplete',
    dialogue: { round, elapsedMs },
  });

  it('shows the round fragment in English and Spanish', () => {
    const en = model(gate(1, 0), 'en').dialogue;
    expect(en?.title).toBe('First Contact');
    expect(en?.text).toBe('Is anyone there? Julian, can you hear me?');
    const es = model(gate(1, 0), 'es').dialogue;
    expect(es?.title).toBe('First Contact');
    expect(es?.text).toBe('¿Hay alguien ahí? Julian, ¿puedes escucharme?');
    // Block 08: the round 4 fragment title follows the canon (the smoke warning).
    expect(model(gate(4, 0), 'en').dialogue?.title).toBe('Smoke');
  });

  it('allows advancing only after dialogueMinMs and reports the progress', () => {
    expect(model(gate(2, 0)).dialogue).toMatchObject({ canAdvance: false, progress: 0 });
    expect(model(gate(2, CFG.dialogueMinMs / 2)).dialogue).toMatchObject({ canAdvance: false, progress: 0.5 });
    expect(model(gate(2, CFG.dialogueMinMs)).dialogue).toMatchObject({ canAdvance: true, progress: 1 });
  });

  it('has no dialogue outside the gate, and follows a real engine gate', () => {
    expect(model(playing()).dialogue).toBeNull();
    const base = playing();
    const answering: DeadFrequencyState = {
      ...base,
      phase: 'answering',
      buffer: [...base.sequences[0]],
    };
    const gated = step(answering, { kind: 'confirm' }, CFG);
    expect(gated.phase).toBe('roundComplete');
    const m = model(gated);
    expect(m.dialogue).toMatchObject({ round: 1, canAdvance: false });
    expect(m.controls.advanceActive).toBe(false);
    let ticked = gated;
    for (let i = 0; i < CFG.dialogueMinMs / 100; i += 1) ticked = step(ticked, { kind: 'tick', dtMs: 100 }, CFG);
    expect(model(ticked).dialogue?.canAdvance).toBe(true);
    expect(model(ticked).controls.advanceActive).toBe(true);
  });
});

describe('technical message and failure dialogue', () => {
  const failed = (errors: number, message: string | null): DeadFrequencyState => ({
    ...playing(),
    errors,
    message,
  });

  it('pairs the technical message with the failure line of the error count', () => {
    const lines = ["Julian? I can't hear you anymore.", 'Julian, the signal is breaking up! Hurry!', 'Julian... the signal is gone...'];
    const spanish = ['¿Julian? Ya no te escucho.', '¡Julian, la señal se corta! ¡Date prisa!', 'Julian... la señal se ha ido...'];
    for (const errors of [1, 2, 3]) {
      const m = model(failed(errors, CFG.messages.connectionLost));
      expect(m.technicalMessage).toBe(CFG.messages.connectionLost);
      expect(m.failureDialogue).toBe(lines[errors - 1]);
      expect(model(failed(errors, CFG.messages.mismatch), 'es').failureDialogue).toBe(spanish[errors - 1]);
    }
  });

  it('shows neither without an engine message, and no line before the first error', () => {
    expect(model(failed(2, null))).toMatchObject({ technicalMessage: null, failureDialogue: null });
    expect(model(failed(0, 'SIGNAL MISMATCH')).failureDialogue).toBeNull();
  });

  it('follows a real wrong confirmation', () => {
    const base = playing();
    const wrong = base.sequences[0][0] === 'bell' ? 'beep' : 'bell';
    const answering: DeadFrequencyState = { ...base, phase: 'answering', buffer: [wrong] };
    const m = model(step(answering, { kind: 'confirm' }, CFG));
    expect(m.technicalMessage).toBe(CFG.messages.mismatch);
    expect(m.failureDialogue).toBe("Julian? I can't hear you anymore.");
    expect(m.errors).toBe(1);
  });

  it('passes the incomplete-confirm hint through', () => {
    expect(model({ ...playing(), hint: 'ENTER ALL TONES' }).hint).toBe('ENTER ALL TONES');
  });
});

describe('waveform and corruption', () => {
  const at = (round: 1 | 2 | 3 | 4 | 5): DeadFrequencyState => ({ ...playing(), round, tuner: 0, target: 100 });

  it('derives the amplitude from the strength and the noise from the static level', () => {
    const s = at(1);
    const m = model(s);
    expect(m.waveform.amplitude).toBe(m.strength / 100);
    expect(m.waveform.noise).toBe(staticLevel(s));
    expect(m.staticLevel).toBe(staticLevel(s));
    expect(model({ ...s, tuner: 100 }).waveform).toMatchObject({ amplitude: 1, noise: 0 });
  });

  it('flags unnatural shapes from round 3 and removes the distortion in reduced distortion', () => {
    expect(model(at(2)).waveform).toMatchObject({ unnatural: false, distorted: false });
    expect(model(at(3)).waveform).toMatchObject({ unnatural: true, distorted: true });
    expect(model(at(5), 'en', { reducedMotion: false, reducedDistortion: true }).waveform).toMatchObject({
      unnatural: true,
      distorted: false,
    });
  });

  it('stops the animation in reduced motion', () => {
    expect(model(at(3)).waveform.animated).toBe(true);
    expect(model(at(3), 'en', { reducedMotion: true, reducedDistortion: false }).waveform.animated).toBe(false);
  });

  it('flags a lit Valid_Cue', () => {
    const s: DeadFrequencyState = { ...at(1), phase: 'listening', playback: { index: 0, elapsedMs: 0, cue: 'beep' } };
    expect(model(s).waveform.cueLit).toBe(true);
    expect(model({ ...s, playback: { index: 0, elapsedMs: 500, cue: null } }).waveform.cueLit).toBe(false);
  });

  it('passes the corruption level of the completed rounds through', () => {
    const s = playing();
    expect(model(s).corruptionLevel).toBe(0);
    expect(model({ ...s, pointsAwarded: [true, true, false, false, false] }).corruptionLevel).toBe(
      CFG.corruptionByCompletedRounds[2],
    );
    expect(model({ ...s, pointsAwarded: [true, true, true, true, true] }).corruptionLevel).toBe(100);
  });

  it('passes the round, score and errors through', () => {
    expect(model({ ...playing(), round: 3, score: 25, errors: 1 })).toMatchObject({ round: 3, score: 25, errors: 1 });
  });
});

describe('DF Lost Signal radio case helpers (Task 3.18)', () => {
  it('formats the round counter and the score with zero padding', () => {
    expect(formatRound(2, 5)).toBe('ROUND 02 / 05');
    expect(formatRound(5, 5)).toBe('ROUND 05 / 05');
    expect(formatScore(10)).toBe('SCORE 0010');
    expect(formatScore(0)).toBe('SCORE 0000');
    expect(formatScore(123456)).toBe('SCORE 123456');
    expect(formatScore(Number.NaN)).toBe('SCORE 0000');
    expect(formatScore(-5)).toBe('SCORE 0000');
  });

  it('resolves a single button state by priority and keeps falseActivation distinct from lit', () => {
    expect(buttonStateFor(0, {})).toBe('normal');
    expect(buttonStateFor(0, { pressed: true })).toBe('pressed');
    expect(buttonStateFor(0, { disabled: true })).toBe('disabled');
    expect(buttonStateFor(0, { disabled: true, pressed: true })).toBe('disabled');
    expect(buttonStateFor(1, { lit: true, disabled: true })).toBe('lit');
    expect(buttonStateFor(2, { falseActivation: true })).toBe('falseActivation');
    expect(buttonStateFor(2, { falseActivation: true, lit: true })).toBe('falseActivation');
    expect(buttonStateFor(2, { falseActivation: true })).not.toBe(buttonStateFor(2, { lit: true }));
  });

  it('derives the LED state from errors, phase and connection', () => {
    expect(ledStateFor('tuning', false, 0)).toBe('idle');
    expect(ledStateFor('answering', true, 0)).toBe('connected');
    expect(ledStateFor('answering', true, 2)).toBe('danger');
    expect(ledStateFor('ended', false, 3)).toBe('danger');
    expect(ledStateFor('ended', true, 0)).toBe('connected');
  });

  it('builds corruption variables that grow by round and shrink with accessibility flags', () => {
    const normal = { reducedMotion: false, reducedDistortion: false };
    const r1 = corruptionVarsFor(1, normal);
    const r5 = corruptionVarsFor(5, normal);
    expect(Number(r5['--df-interference'])).toBeGreaterThan(Number(r1['--df-interference']));
    expect(Number(r5['--df-distortion'])).toBeGreaterThan(Number(r1['--df-distortion']));
    expect(corruptionVarsFor(99, normal)).toEqual(r5);
    expect(corruptionVarsFor(Number.NaN, normal)).toEqual(r1);

    const calm = corruptionVarsFor(5, { reducedMotion: false, reducedDistortion: true });
    expect(calm['--df-distortion']).toBe('0.000');
    expect(calm['--df-glitch']).toBe('0.000');
    expect(calm['--df-jitter']).toBe('0.000');
    expect(Number(calm['--df-interference'])).toBeLessThan(Number(r5['--df-interference']));

    const still = corruptionVarsFor(5, { reducedMotion: true, reducedDistortion: false });
    expect(still['--df-glitch']).toBe('0.000');
    expect(still['--df-jitter']).toBe('0.000');
    expect(still['--df-distortion']).toBe(r5['--df-distortion']);
  });
});
