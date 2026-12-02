import { describe, expect, it } from 'vitest';
import {
  createRecordingContext,
  estimateTextBounds,
  fingerprint,
  isTextWithin,
  mulberry32,
  textCalls,
} from './sceneTestUtils';

function drawA(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, 10, 20);
  ctx.beginPath();
  ctx.arc(5, 5, 3, 0, Math.PI * 2);
  ctx.fill();
}

describe('sceneTestUtils', () => {
  it('gives the same fingerprint for the same draw sequence', () => {
    const a = createRecordingContext();
    const b = createRecordingContext();
    drawA(a.ctx);
    drawA(b.ctx);
    expect(fingerprint(a.calls)).toBe(fingerprint(b.calls));
  });

  it('gives a different fingerprint for a different draw sequence', () => {
    const a = createRecordingContext();
    const b = createRecordingContext();
    drawA(a.ctx);
    drawA(b.ctx);
    b.ctx.fillRect(1, 1, 2, 2);
    expect(fingerprint(a.calls)).not.toBe(fingerprint(b.calls));

    const c = createRecordingContext();
    c.ctx.fillStyle = '#00ff00';
    c.ctx.fillRect(0, 0, 10, 20);
    c.ctx.beginPath();
    c.ctx.arc(5, 5, 3, 0, Math.PI * 2);
    c.ctx.fill();
    expect(fingerprint(a.calls)).not.toBe(fingerprint(c.calls));
  });

  it('records font and alignment at each fillText call', () => {
    const { ctx, calls } = createRecordingContext();
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HELLO', 240, 180);
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('bye', 4, 10);

    const texts = textCalls(calls);
    expect(texts).toHaveLength(2);
    expect(texts[0]).toMatchObject({
      text: 'HELLO',
      x: 240,
      y: 180,
      font: 'bold 20px monospace',
      textAlign: 'center',
      textBaseline: 'middle',
    });
    expect(texts[1]).toMatchObject({ font: '12px monospace', textAlign: 'left', textBaseline: 'middle' });
  });

  it('estimates text bounds deterministically and honors alignment', () => {
    const call = {
      text: 'ABCDE',
      x: 100,
      y: 50,
      font: '10px monospace',
      textAlign: 'center',
      textBaseline: 'alphabetic',
    };
    const first = estimateTextBounds(call);
    expect(estimateTextBounds({ ...call })).toEqual(first);
    // width = 5 * 10 * 0.6 = 30, centered on x = 100
    expect(first.left).toBe(85);
    expect(first.right).toBe(115);
    expect(estimateTextBounds({ ...call, textAlign: 'left' }).left).toBe(100);
    expect(estimateTextBounds({ ...call, textAlign: 'right' }).right).toBe(100);
  });

  it('flags text outside the 480x360 canvas', () => {
    const base = { text: 'HI', y: 100, font: '10px monospace', textAlign: 'left', textBaseline: 'alphabetic' };
    expect(isTextWithin({ ...base, x: 10 })).toBe(true);
    expect(isTextWithin({ ...base, x: 475 })).toBe(false);
  });

  it('mulberry32 is deterministic per seed', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
