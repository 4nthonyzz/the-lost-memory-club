/**
 * Task 3.19: tests of the small pure helpers behind the controller and the view: the finale runner,
 * the knob key routing, the pattern button states and the subtitles preference.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { DF_KEY_BINDINGS } from './deadFrequencyController';
import { createFinaleRunner } from './finaleRunner';
import { defeatTimeline, victoryTimeline } from './finaleTimeline';
import { KNOB_OWNED_KEYS, containerHandlesKey } from './keyRouting';
import { patternStatesFor } from './patternStates';
import { getSubtitlesEnabled, resetSubtitles, setSubtitlesEnabled } from './subtitlePreference';

afterEach(() => {
  resetSubtitles();
});

describe('finale runner', () => {
  it('enters the victory steps once each, in order, even when one frame is longer than the whole timeline', () => {
    const entered: string[] = [];
    const runner = createFinaleRunner(victoryTimeline(true), (step) => entered.push(step.id));
    runner.start();
    expect(entered).toEqual(['silence']);
    runner.advance(3000);
    expect(entered).toEqual(['silence', 'julian-final']);
    runner.advance(1_000_000);
    expect(entered).toEqual(['silence', 'julian-final', 'disconnect', 'final-whisper', 'final-tone', 'completion']);
    expect(runner.done).toBe(true);
    runner.advance(10_000);
    expect(entered).toHaveLength(6);
  });

  it('runs the defeat steps in order: maya-defeat, disconnect, final tone, screen', () => {
    const entered: string[] = [];
    const runner = createFinaleRunner(defeatTimeline(true), (step) => entered.push(step.id));
    runner.start();
    runner.advance(1_000_000);
    expect(entered).toEqual(['maya-defeat', 'disconnect', 'final-tone', 'defeat']);
    expect(runner.step.actions).toEqual(['retry', 'exit']);
  });

  it('holds a step while its recording plays, then moves on when released', () => {
    const entered: string[] = [];
    const runner = createFinaleRunner(victoryTimeline(true), (step) => entered.push(step.id));
    runner.start();
    runner.advance(3000);
    runner.hold(true);
    runner.advance(60_000); // far beyond the 8710 ms step
    expect(runner.step.id).toBe('julian-final');
    runner.hold(false);
    runner.advance(1);
    expect(runner.step.id).not.toBe('julian-final');
  });

  it('finishStep ends the step early and restartStep re-enters the current one', () => {
    const entered: string[] = [];
    const runner = createFinaleRunner(victoryTimeline(true), (step) => entered.push(step.id));
    runner.start();
    runner.advance(3000);
    runner.finishStep();
    expect(entered).toEqual(['silence', 'julian-final', 'disconnect']);
    runner.restartStep();
    expect(entered).toEqual(['silence', 'julian-final', 'disconnect', 'disconnect']);
    expect(runner.elapsedMs).toBe(runner.step.startMs);
  });

  it('ignores invalid time and a start before start()', () => {
    const entered: string[] = [];
    const runner = createFinaleRunner(victoryTimeline(false), (step) => entered.push(step.id));
    runner.advance(5000);
    expect(entered).toEqual([]);
    runner.start();
    runner.advance(Number.NaN);
    runner.advance(-5);
    expect(entered).toEqual(['silence']);
  });
});

describe('knob key routing (no double handling)', () => {
  it('the container ignores the keys the focused knob handles, and forwards everything else', () => {
    for (const code of KNOB_OWNED_KEYS) {
      expect(containerHandlesKey(true, code)).toBe(false);
      expect(containerHandlesKey(false, code)).toBe(true);
    }
    for (const code of ['Digit1', 'Enter', 'Space', 'KeyR', 'Backspace', 'ShiftLeft']) {
      expect(containerHandlesKey(true, code)).toBe(true);
    }
  });

  it('every tuning key of the controller is owned by the knob when the knob has focus', () => {
    const tuningKeys = Object.entries(DF_KEY_BINDINGS)
      .filter(([, action]) => action === 'tuneDown' || action === 'tuneUp')
      .map(([code]) => code);
    // CHANGED (task 4.1): KeyA and KeyD now also tune. Before: only ArrowLeft and ArrowRight.
    expect(tuningKeys.sort()).toEqual(['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD']);
    // Fine keys (task 4.1): W/S and ArrowUp/ArrowDown.
    const fineKeys = Object.entries(DF_KEY_BINDINGS)
      .filter(([, action]) => action === 'tuneFineUp' || action === 'tuneFineDown')
      .map(([code]) => code);
    expect(fineKeys.sort()).toEqual(['ArrowDown', 'ArrowUp', 'KeyS', 'KeyW']);
    // CHANGED (task 4.2): the knob now also owns KeyA/KeyD/KeyW/KeyS. Before: only the arrow keys were checked.
    for (const code of [...tuningKeys, ...fineKeys]) {
      expect(KNOB_OWNED_KEYS.has(code)).toBe(true);
      // From the knob exactly one handler runs (the knob); from elsewhere exactly one (the controller).
      expect(containerHandlesKey(true, code)).toBe(false);
      expect(containerHandlesKey(false, code)).toBe(true);
    }
  });
});

describe('pattern button states', () => {
  const base = { playing: true, lit: null, flash: null, answeringOn: false } as const;

  it('lights the playback cue and the pressed button, and disables the rest outside answering', () => {
    expect(patternStatesFor({ ...base, lit: 'bell' })).toEqual(['disabled', 'lit', 'disabled', 'disabled']);
    expect(patternStatesFor({ ...base, answeringOn: true, flash: 'melody' })).toEqual([
      'normal',
      'normal',
      'normal',
      'lit',
    ]);
  });

  // CHANGED (task 3.24): was "draws a ghost as falseActivation, never as lit, ..." (a `ghost` input produced the
  // falseActivation state). The ghost input and the state path were removed: a button lights only for a valid cue
  // or an accepted press, and no state can be falseActivation.
  it('never produces a falseActivation state: buttons light only for a cue or an accepted press', () => {
    for (const answeringOn of [false, true]) {
      for (const lit of [null, 'bell', 'beep'] as const) {
        for (const flash of [null, 'melody'] as const) {
          expect(patternStatesFor({ ...base, answeringOn, lit, flash })).not.toContain('falseActivation');
        }
      }
    }
    expect(patternStatesFor({ ...base, answeringOn: true })).toEqual(['normal', 'normal', 'normal', 'normal']);
  });

  it('lights nothing once the run is over', () => {
    expect(patternStatesFor({ ...base, playing: false, lit: 'bell', flash: 'melody' })).toEqual([
      'disabled',
      'disabled',
      'disabled',
      'disabled',
    ]);
  });
});

describe('subtitles preference', () => {
  it('is off by default, toggles in memory and ignores non-booleans', () => {
    expect(getSubtitlesEnabled()).toBe(false);
    setSubtitlesEnabled(true);
    expect(getSubtitlesEnabled()).toBe(true);
    setSubtitlesEnabled('yes' as unknown as boolean);
    expect(getSubtitlesEnabled()).toBe(true);
    resetSubtitles();
    expect(getSubtitlesEnabled()).toBe(false);
  });
});
