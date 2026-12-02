import { describe, expect, it } from 'vitest';
import { DEFAULT_SNAKE_CONFIG } from './config';
import { init } from './engine';
import {
  HUD_BAND_PX,
  HUD_CANVAS_WIDTH_PX,
  HUD_COMPACT_BAND_PX,
  canvasSizePx,
  hudCanvasHeightPx,
  renderSnake,
  renderSnakeHud,
  renderSnakeOverlayText,
  type Canvas2DLike,
  type SnakeRenderView,
} from './renderer';

interface Op {
  op: 'fillRect' | 'fillText';
  args: unknown[];
  font: string;
}

function fakeCtx(): { ctx: Canvas2DLike; ops: Op[] } {
  const ops: Op[] = [];
  const ctx: Canvas2DLike = {
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    fillRect: (...args) => ops.push({ op: 'fillRect', args, font: ctx.font }),
    strokeRect: () => undefined,
    fillText: (...args) => ops.push({ op: 'fillText', args, font: ctx.font }),
    setLineDash: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    beginPath: () => undefined,
    rect: () => undefined,
    stroke: () => undefined,
    fill: () => undefined,
  };
  return { ctx, ops };
}

const STATE = init(7, DEFAULT_SNAKE_CONFIG);

const VIEW: SnakeRenderView = {
  cellPx: 10,
  timeMs: 0,
  settings: { reducedMotion: false, reducedDistortion: false },
  corruptionLevel: 0,
};

describe('pixel board canvas size', () => {
  it('is exactly the square grid in pixel-board mode and keeps the HUD band by default', () => {
    expect(canvasSizePx(10, DEFAULT_SNAKE_CONFIG, true)).toEqual({ width: 200, height: 200 });
    expect(canvasSizePx(20, DEFAULT_SNAKE_CONFIG)).toEqual({ width: 400, height: 400 + HUD_BAND_PX });
  });
});

describe('renderSnake in pixel-board mode', () => {
  it('draws only inside the square board and draws no HUD text', () => {
    const { ctx, ops } = fakeCtx();
    renderSnake(ctx, STATE, { ...VIEW, boardOnly: true });
    const rects = ops.filter((o) => o.op === 'fillRect');
    expect(rects[0].args).toEqual([0, 0, 200, 200]);
    for (const r of rects) {
      const [x, y, w, h] = r.args as number[];
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(200);
      expect(y + h).toBeLessThanOrEqual(200);
    }
    expect(ops.some((o) => o.op === 'fillText' && String(o.args[0]).startsWith('SCORE '))).toBe(false);
  });

  it('draws the dark overlay panel but no text on the low resolution board', () => {
    const { ctx, ops } = fakeCtx();
    renderSnake(ctx, STATE, { ...VIEW, boardOnly: true });
    expect(ops.filter((o) => o.op === 'fillText')).toHaveLength(0);
    expect(ops.filter((o) => o.op === 'fillRect' && o.args[2] === 200 && o.args[3] === 200).length).toBeGreaterThan(1);
  });

  it('keeps the original layout and fonts by default', () => {
    const { ctx, ops } = fakeCtx();
    renderSnake(ctx, STATE, { ...VIEW, cellPx: 20 });
    expect(ops.find((o) => o.op === 'fillRect')?.args).toEqual([0, 0, 400, 448]);
    expect(ops.some((o) => o.op === 'fillText' && o.font === 'bold 22px monospace')).toBe(true);
    expect(ops.some((o) => o.op === 'fillText' && String(o.args[0]).startsWith('SCORE '))).toBe(true);
  });
});

describe('renderSnakeHud', () => {
  it('draws the HUD text inside its own band and nothing else', () => {
    const { ctx, ops } = fakeCtx();
    renderSnakeHud(ctx, STATE, VIEW);
    expect(ops.some((o) => o.op === 'fillText' && String(o.args[0]).startsWith('SCORE 000'))).toBe(true);
    for (const r of ops.filter((o) => o.op === 'fillRect')) {
      const [x, y, w, h] = r.args as number[];
      expect(x + w).toBeLessThanOrEqual(HUD_CANVAS_WIDTH_PX);
      expect(y + h).toBeLessThanOrEqual(HUD_COMPACT_BAND_PX);
    }
  });

  it('shows all four fields and scales the fonts with the canvas width', () => {
    const base = fakeCtx();
    renderSnakeHud(base.ctx, STATE, { ...VIEW, corruptionLevel: 40 });
    const texts = base.ops.filter((o) => o.op === 'fillText').map((o) => String(o.args[0]));
    expect(texts).toEqual(
      expect.arrayContaining(['SCORE 000', 'FRAGMENTS 0/10', 'PHASE 1', 'CORRUPTION 40%']),
    );

    const wide = fakeCtx();
    renderSnakeHud(wide.ctx, STATE, VIEW, 800);
    const size = (font: string): number => Number(/(\d+)px/.exec(font)?.[1]);
    const baseSize = size(base.ops.find((o) => o.op === 'fillText')!.font);
    const wideSize = size(wide.ops.find((o) => o.op === 'fillText')!.font);
    expect(baseSize).toBe(18);
    expect(wideSize).toBe(36);
    expect(hudCanvasHeightPx(800)).toBe(112);
    for (const r of wide.ops.filter((o) => o.op === 'fillRect')) {
      const [x, y, w, h] = r.args as number[];
      expect(x + w).toBeLessThanOrEqual(800);
      expect(y + h).toBeLessThanOrEqual(112);
    }
  });
});

describe('renderSnakeOverlayText', () => {
  it('draws the ready text on a dark plate, larger than the design fonts, and no panels or game cells', () => {
    const { ctx, ops } = fakeCtx();
    renderSnakeOverlayText(ctx, STATE, VIEW, 400);
    const texts = ops.filter((o) => o.op === 'fillText');
    expect(texts.length).toBeGreaterThan(0);
    for (const t of texts) {
      const size = Number(/(\d+)px/.exec(t.font)?.[1]);
      expect(size).toBeGreaterThanOrEqual(17);
    }
    // The only rectangle is the plate, and it is drawn before the text.
    const rects = ops.filter((o) => o.op === 'fillRect');
    expect(rects).toHaveLength(1);
    expect(ops.indexOf(rects[0])).toBeLessThan(ops.indexOf(texts[0]));
  });

  it('draws nothing while the game is playing and not paused', () => {
    const { ctx, ops } = fakeCtx();
    renderSnakeOverlayText(ctx, { ...STATE, session: 'playing' }, VIEW, 400);
    expect(ops).toHaveLength(0);
  });

  it('draws the won text and scales it with the canvas size', () => {
    const small = fakeCtx();
    const large = fakeCtx();
    const won = { ...STATE, session: 'won' as const };
    renderSnakeOverlayText(small.ctx, won, VIEW, 400);
    renderSnakeOverlayText(large.ctx, won, VIEW, 800);
    const first = (ops: Op[]): Op => ops.find((o) => o.op === 'fillText')!;
    expect(String(first(small.ops).args[0])).toBe('MEMORY RECOVERED');
    const size = (font: string): number => Number(/(\d+)px/.exec(font)?.[1]);
    expect(size(first(large.ops).font)).toBeGreaterThan(size(first(small.ops).font));
  });
});
