import { describe, expect, it } from 'vitest';
import {
  archiveBeatAt,
  tape02BeatAt,
  tape03BeatAt,
  type SceneBeat,
} from './sceneDirector';
import { ACTS, ARCHIVE_TAPE, SECOND_TAPE_ID, THIRD_TAPE_ID } from './fragments/memoryCatalog';
import { TAPES } from './fragments/memoryCatalog';
import { TRANSPORT_FPS } from './restoration/types';

type Case = [number, SceneBeat];

const tape02Cases: Case[] = [
  [0, 'tape02-counter'],
  [18.999, 'tape02-counter'],
  [19, 'tape02-corridor'],
  [39.999, 'tape02-corridor'],
  [40, 'tape02-anomaly'],
];
const tape03Cases: Case[] = [
  [0, 'tape03-carrier'],
  [19.999, 'tape03-carrier'],
  [20, 'tape03-bridge'],
  [47.999, 'tape03-bridge'],
  [48, 'tape03-anomaly'],
];
const archiveCases: Case[] = [
  [0, 'archive-security'],
  [12.999, 'archive-security'],
  [13, 'archive-vcr'],
  [30.999, 'archive-vcr'],
  [31, 'archive-fire'],
  [49.499, 'archive-fire'],
  [49.5, 'archive-perfect'],
];

describe('sceneDirector boundaries', () => {
  it.each(tape02Cases)('tape02 at %f is %s', (p, beat) => {
    expect(tape02BeatAt(p)).toBe(beat);
  });
  it.each(tape03Cases)('tape03 at %f is %s', (p, beat) => {
    expect(tape03BeatAt(p)).toBe(beat);
  });
  it.each(archiveCases)('archive at %f is %s', (p, beat) => {
    expect(archiveBeatAt(p)).toBe(beat);
  });
});

describe('sceneDirector invalid and extreme positions', () => {
  it.each([NaN, -Infinity, Infinity, -5])('%f behaves as position 0', (p) => {
    expect(tape02BeatAt(p)).toBe(tape02BeatAt(0));
    expect(tape03BeatAt(p)).toBe(tape03BeatAt(0));
    expect(archiveBeatAt(p)).toBe(archiveBeatAt(0));
    expect(tape02BeatAt(p)).toBe('tape02-counter');
    expect(tape03BeatAt(p)).toBe('tape03-carrier');
    expect(archiveBeatAt(p)).toBe('archive-security');
  });

  it.each([60, 61, 1000, 1e9])('position %f returns the final beat', (p) => {
    expect(tape02BeatAt(p)).toBe('tape02-anomaly');
    expect(tape03BeatAt(p)).toBe('tape03-anomaly');
    expect(archiveBeatAt(p)).toBe('archive-perfect');
  });
});

describe('sceneDirector clue windows from the real catalog', () => {
  const windowsFor = (id: string) => {
    const tape = [...ACTS.map((a) => a.tape), ARCHIVE_TAPE].find((t) => t.id === id);
    expect(tape).toBeDefined();
    expect(tape!.clueWindows.length).toBeGreaterThan(0);
    return tape!.clueWindows.map((w) => ({
      start: w.startFrame / TRANSPORT_FPS,
      end: w.endFrame / TRANSPORT_FPS,
    }));
  };

  const check = (id: string, beatAt: (p: number) => SceneBeat, finalBeat: SceneBeat) => {
    for (const { start, end } of windowsFor(id)) {
      expect(end).toBeGreaterThan(start);
      expect(beatAt(start)).toBe(finalBeat);
      expect(beatAt((start + end) / 2)).toBe(finalBeat);
      expect(beatAt(end)).toBe(finalBeat);
    }
  };

  it('tape-002 clue windows lie inside the final beat', () => {
    check(SECOND_TAPE_ID, tape02BeatAt, 'tape02-anomaly');
  });
  it('tape-003 clue windows lie inside the final beat', () => {
    check(THIRD_TAPE_ID, tape03BeatAt, 'tape03-anomaly');
  });
  it('archive-09 clue windows lie inside the final beat', () => {
    expect(TAPES).toContain(ARCHIVE_TAPE);
    check(ARCHIVE_TAPE.id, archiveBeatAt, 'archive-perfect');
  });
});
