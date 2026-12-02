import { describe, expect, it } from 'vitest';
import { FIRST_TAPE_ID, MEMORY_ID, SECOND_TAPE_ID, THIRD_TAPE_ID } from '../core/contracts';
import { createRecordingContext, fingerprint } from './sceneTestUtils';
import { drawStory } from './vhsStory';
import type { Language } from './i18n';

function frame(tapeId: string, t: number, calm: boolean, language?: Language): { ok: boolean; fp: string } {
  const r = createRecordingContext();
  const ok = language === undefined ? drawStory(r.ctx, tapeId, t, calm) : drawStory(r.ctx, tapeId, t, calm, language);
  return { ok, fp: fingerprint(r.calls) };
}

// Captured by running the unmodified tapeOne (its body is identical to HEAD).
const TAPE_ONE_FINGERPRINTS: ReadonlyArray<readonly [boolean, number, string]> = [
  [false, 0.5, '299:921c66f4'],
  [false, 6, '160:b4e2fd58'],
  [false, 24, '150:e463124e'],
  [false, 30, '153:9e6c7a6a'],
  [false, 38, '90:811b85fb'],
  [false, 42, '33:c7c106e5'],
  [false, 50, '150:fc1a94ff'],
  [true, 0.5, '299:8ac815e6'],
  [true, 6, '160:c9dea7d3'],
  [true, 24, '150:cb08fb43'],
  [true, 30, '153:9bbef24c'],
  [true, 38, '42:edc8ae39'],
  [true, 42, '38:996e3a7a'],
  [true, 50, '150:2b0e45c9'],
];

const BEAT_POSITIONS: Record<string, number[]> = {
  [SECOND_TAPE_ID]: [5, 25, 45],
  [THIRD_TAPE_ID]: [5, 30, 55],
  [MEMORY_ID]: [5, 20, 40, 55],
};

describe('drawStory', () => {
  it.each(TAPE_ONE_FINGERPRINTS)('tape 01 is unchanged (calm=%s, t=%s)', (calm, t, expected) => {
    const result = frame(FIRST_TAPE_ID, t, calm);
    expect(result.ok).toBe(true);
    expect(result.fp).toBe(expected);
  });

  it('returns false and draws nothing for an unknown tape ID', () => {
    const r = createRecordingContext();
    expect(drawStory(r.ctx, 'tape-999', 5, false)).toBe(false);
    expect(r.calls.filter((c) => c.name === 'fillRect' || c.name === 'fillText')).toHaveLength(0);
  });

  it.each([false, true])('tape-002, tape-003 and archive-09 differ at the same positions (calm=%s)', (calm) => {
    for (const t of [5, 25, 45, 55]) {
      const fps = [SECOND_TAPE_ID, THIRD_TAPE_ID, MEMORY_ID].map((id) => frame(id, t, calm).fp);
      expect(new Set(fps).size).toBe(3);
    }
  });

  it.each([false, true])('every beat of a tape has a distinct fingerprint (calm=%s)', (calm) => {
    for (const [tapeId, positions] of Object.entries(BEAT_POSITIONS)) {
      const fps = positions.map((t) => frame(tapeId, t, calm).fp);
      expect(new Set(fps).size, tapeId).toBe(positions.length);
    }
  });

  it('treats an omitted language as en', () => {
    for (const tapeId of [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID, MEMORY_ID]) {
      for (const calm of [false, true]) {
        for (const t of [5, 25, 45, 55]) {
          expect(frame(tapeId, t, calm).fp).toBe(frame(tapeId, t, calm, 'en').fp);
        }
      }
    }
  });
});
