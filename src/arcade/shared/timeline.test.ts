import { describe, expect, it } from 'vitest';
import {
  advance,
  createTimeline,
  currentStage,
  skip,
  stageProgress,
  type TimelineStage,
} from './timeline';

const STAGES: TimelineStage<'a' | 'b' | 'c'>[] = [
  { id: 'a', durationMs: 100 },
  { id: 'b', durationMs: 200 },
  { id: 'c', durationMs: 300 },
];

describe('timeline', () => {
  it('advances across stages and finishes', () => {
    let s = createTimeline(STAGES);
    expect(currentStage(s)?.id).toBe('a');
    s = advance(s, 150);
    expect(currentStage(s)?.id).toBe('b');
    expect(stageProgress(s)).toBeCloseTo(0.25);
    s = advance(s, 200);
    expect(currentStage(s)?.id).toBe('c');
    expect(s.done).toBe(false);
    s = advance(s, 10_000);
    expect(s.done).toBe(true);
    expect(s.skipped).toBe(false);
    expect(s.elapsedMs).toBe(600);
    expect(currentStage(s)?.id).toBe('c');
    expect(stageProgress(s)).toBe(1);
  });

  it('caps the total at maxMs', () => {
    const s = createTimeline(STAGES, 250);
    expect(s.totalMs).toBe(250);
    expect(s.stages.map((x) => x.durationMs)).toEqual([100, 150]);
    expect(advance(s, 1000).done).toBe(true);
  });

  it('skips at any moment and keeps the skipped flag only for early ends', () => {
    const start = createTimeline(STAGES);
    const skippedAtStart = skip(start);
    expect(skippedAtStart.done).toBe(true);
    expect(skippedAtStart.skipped).toBe(true);
    const mid = skip(advance(start, 250));
    expect(mid.done).toBe(true);
    const finished = advance(start, 600);
    expect(skip(finished)).toBe(finished);
    expect(skip(finished).skipped).toBe(false);
    expect(advance(mid, 50)).toBe(mid);
  });

  it('ignores negative, zero, NaN and infinite deltas', () => {
    const s = createTimeline(STAGES);
    for (const dt of [-5, 0, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(advance(s, dt)).toBe(s);
    }
  });

  it('is pure: inputs are not mutated and results are reproducible', () => {
    const s = createTimeline(STAGES);
    const before = JSON.stringify(s);
    const a = advance(s, 120);
    const b = advance(s, 120);
    expect(JSON.stringify(s)).toBe(before);
    expect(a).toEqual(b);
    expect(a).not.toBe(s);
  });

  it('drops invalid stages and treats an empty timeline as done', () => {
    const s = createTimeline([
      { id: 'x', durationMs: Number.NaN },
      { id: 'y', durationMs: -1 },
    ]);
    expect(s.done).toBe(true);
    expect(currentStage(s)).toBeNull();
  });
});
