import { describe, expect, it } from 'vitest';
import { ACTS, ARCHIVE_TAPE } from './fragments/memoryCatalog';
import { CAPTURE_LEAD, CAPTURE_TAIL, isCaptureWindowOpen, shouldShowMissedMessage } from './captureState';
import { TRANSPORT_FPS, type TapeDefinition, type TransportMode } from './restoration/types';

/** Deterministic PRNG (mulberry32) so table-style property checks are reproducible. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MODES: TransportMode[] = ['stopped', 'playing', 'paused', 'rewind', 'ffwd'];
const RUNS = 300;

function randomTape(rand: () => number, id = 'tape-x', windows = 1 + Math.floor(rand() * 3)): TapeDefinition {
  const duration = 30 + Math.floor(rand() * 90);
  return {
    id,
    title: 't',
    duration,
    idealTracking: 50,
    initialTracking: 50,
    clueWindows: Array.from({ length: windows }, (_, i) => {
      const start = Math.floor(rand() * (duration - 10)) * TRANSPORT_FPS;
      return { clueId: `c${i}`, startFrame: start, endFrame: start + Math.floor(1 + rand() * 5) * TRANSPORT_FPS, trackingMin: 0, trackingMax: 100 };
    }),
  } as TapeDefinition;
}

function referenceOpen(tape: TapeDefinition, position: number, photoTaken: boolean): boolean {
  if (photoTaken) return false;
  return tape.clueWindows.some((w) => position >= w.startFrame / TRANSPORT_FPS - CAPTURE_LEAD && position <= w.endFrame / TRANSPORT_FPS + CAPTURE_TAIL);
}

describe('isCaptureWindowOpen', () => {
  it('Property 1: matches the window formula for random tapes and positions', () => {
    // **Validates: Requirements 1.1, 1.5, 1.6**
    const rand = rng(1);
    for (let i = 0; i < RUNS; i += 1) {
      const tape = randomTape(rand);
      const position = rand() * (tape.duration + 5);
      const photoTaken = rand() < 0.3;
      expect(isCaptureWindowOpen(tape, position, photoTaken)).toBe(referenceOpen(tape, position, photoTaken));
    }
  });

  it('Property 2: capturing always closes the window', () => {
    // **Validates: Requirements 1.6**
    const rand = rng(2);
    for (let i = 0; i < RUNS; i += 1) {
      const tape = randomTape(rand);
      const position = rand() * (tape.duration + 5);
      if (isCaptureWindowOpen(tape, position, false)) expect(isCaptureWindowOpen(tape, position, true)).toBe(false);
    }
  });

  it('respects the lead and tail boundaries on a real tape', () => {
    const tape = ACTS[0]!.tape;
    const w = tape.clueWindows[0]!;
    const start = w.startFrame / TRANSPORT_FPS;
    const end = w.endFrame / TRANSPORT_FPS;
    expect(isCaptureWindowOpen(tape, start - CAPTURE_LEAD, false)).toBe(true);
    expect(isCaptureWindowOpen(tape, start - CAPTURE_LEAD - 0.01, false)).toBe(false);
    expect(isCaptureWindowOpen(tape, end + CAPTURE_TAIL, false)).toBe(true);
    expect(isCaptureWindowOpen(tape, end + CAPTURE_TAIL + 0.01, false)).toBe(false);
    expect(isCaptureWindowOpen(tape, start, true)).toBe(false);
  });
});

describe('shouldShowMissedMessage', () => {
  it('Property 5: true exactly for stopped, finished, un-captured, Polaroid-bearing tapes', () => {
    // **Validates: Requirements 3.1, 3.3, 3.4, 3.7**
    const rand = rng(5);
    for (let i = 0; i < RUNS; i += 1) {
      const tape = randomTape(rand, 'tape-x', Math.floor(rand() * 3));
      const mode = MODES[Math.floor(rand() * MODES.length)]!;
      const position = rand() * (tape.duration + 5);
      const photoTaken = rand() < 0.5;
      const expected = !photoTaken && tape.clueWindows.length > 0 && mode === 'stopped' && position >= tape.duration;
      expect(shouldShowMissedMessage(tape, mode, position, photoTaken)).toBe(expected);
    }
  });

  it('Property 6: never true once the photo is taken, for any mode or position', () => {
    // **Validates: Requirements 3.3, 3.4**
    const rand = rng(6);
    for (let i = 0; i < RUNS; i += 1) {
      const tape = randomTape(rand);
      const mode = MODES[Math.floor(rand() * MODES.length)]!;
      expect(shouldShowMissedMessage(tape, mode, tape.duration + rand() * 5, true)).toBe(false);
    }
  });

  it('shows for each act tape at the end and hides while playing or before the end', () => {
    for (const act of ACTS) {
      expect(shouldShowMissedMessage(act.tape, 'stopped', act.tape.duration, false)).toBe(true);
      expect(shouldShowMissedMessage(act.tape, 'playing', act.tape.duration, false)).toBe(false);
      expect(shouldShowMissedMessage(act.tape, 'stopped', act.tape.duration - 0.1, false)).toBe(false);
    }
  });

  it('Property 7 example: the Archive tape never shows the missed message', () => {
    for (const mode of MODES) {
      for (const position of [0, ARCHIVE_TAPE.duration / 2, ARCHIVE_TAPE.duration, ARCHIVE_TAPE.duration + 1]) {
        expect(shouldShowMissedMessage(ARCHIVE_TAPE, mode, position, false)).toBe(false);
      }
    }
  });
});
