import { describe, expect, it } from 'vitest';

import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import type { GhostStatus, SnakeState } from './config';
import {
  DEMAT_PERIOD_MS,
  GHOST_COLORS,
  HUD_BAND_PX,
  dematSliceOffset,
  eyeDetail,
  segmentLook,
  ghostStyleFor,
  hudText,
  renderSnake,
  statusLineText,
  type Canvas2DLike,
} from './renderer';

const STATUSES: readonly GhostStatus[] = [
  'hidden',
  'harmless',
  'warning',
  'armPending',
  'lethal',
  'dematerialized',
  'fallback',
  'frozen',
];

interface Op {
  op: string;
  args: unknown[];
  fill: unknown;
  stroke: unknown;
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
    fillRect: (...args) => ops.push({ op: 'fillRect', args, fill: ctx.fillStyle, stroke: ctx.strokeStyle }),
    strokeRect: (...args) =>
      ops.push({ op: 'strokeRect', args, fill: ctx.fillStyle, stroke: ctx.strokeStyle }),
    fillText: (...args) => ops.push({ op: 'fillText', args, fill: ctx.fillStyle, stroke: ctx.strokeStyle }),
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

function makeState(overrides: Partial<SnakeState> = {}): SnakeState {
  return {
    session: 'playing',
    rngSeed: 1,
    body: [
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 8, y: 10 },
    ],
    dir: 'right',
    queue: [],
    fragment: { x: 15, y: 3 },
    fragments: 4,
    score: 40,
    history: [],
    ghost: { kind: 'lethal' },
    ghostStatus: 'lethal',
    ghostCells: [{ x: 2, y: 0 }],
    frozenGhostCells: null,
    ghostBody: null,
    ghostDir: null,
    pursuitTick: 0,
    placementTier: 'full',
    phase: 2,
    lastEvents: [],
    ...overrides,
  };
}

const VIEW = {
  cellPx: 24,
  timeMs: 1234,
  settings: { reducedMotion: false, reducedDistortion: false },
  corruptionLevel: 40,
};

describe('ghostStyleFor', () => {
  it('returns null for hidden and a distinct look for every other status', () => {
    expect(ghostStyleFor('hidden', false)).toBeNull();
    const looks = STATUSES.filter((s) => s !== 'hidden').map((s) =>
      JSON.stringify(ghostStyleFor(s, false)),
    );
    expect(new Set(looks).size).toBe(looks.length);
  });

  it('keeps the reduced dematerialized look static, dashed and distinct', () => {
    const reduced = ghostStyleFor('dematerialized', true);
    expect(reduced?.animated).toBe(false);
    expect(reduced?.dash.length).toBeGreaterThan(0);
    for (const s of STATUSES) {
      if (s !== 'dematerialized') {
        expect(JSON.stringify(ghostStyleFor(s, true))).not.toBe(JSON.stringify(reduced));
      }
    }
    expect(ghostStyleFor('dematerialized', false)?.animated).toBe(true);
  });

  it('does not change non-dematerialized looks with reduced modes', () => {
    for (const s of STATUSES) {
      if (s !== 'dematerialized') {
        expect(ghostStyleFor(s, true)).toEqual(ghostStyleFor(s, false));
      }
    }
  });
});

describe('dematSliceOffset', () => {
  it('is deterministic, within the displacement cap, and slow', () => {
    expect(DEMAT_PERIOD_MS).toBeGreaterThanOrEqual(2000);
    for (let t = 0; t < 6000; t += 97) {
      for (let slice = 0; slice < 3; slice += 1) {
        const a = dematSliceOffset({ x: 3, y: 7 }, slice, t);
        expect(a).toBe(dematSliceOffset({ x: 3, y: 7 }, slice, t));
        expect(Math.abs(a)).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxDisplacementPx);
      }
    }
    expect(dematSliceOffset({ x: 3, y: 7 }, 0, 0)).toBe(
      dematSliceOffset({ x: 3, y: 7 }, 0, DEMAT_PERIOD_MS),
    );
  });
});

describe('hudText and statusLineText', () => {
  it('formats the main HUD line', () => {
    expect(hudText({ score: 40, fragments: 4, phase: 2 }, 40)).toBe(
      'SCORE 040  FRAGMENTS 4/10  PHASE 2  CORRUPTION 40%',
    );
  });

  it('shows the ghost warning on the status line and falls back to the message', () => {
    expect(statusLineText({ ghostStatus: 'warning' }, 'hello')).toContain('WARNING');
    expect(statusLineText({ ghostStatus: 'hidden' }, 'hello')).toBe('hello');
    expect(statusLineText({ ghostStatus: 'hidden' })).toBe('');
  });
});

describe('renderSnake draw order', () => {
  it('draws the head and fragment after the ghost, and the ghost never enters the HUD band', () => {
    const { ctx, ops } = fakeCtx();
    renderSnake(ctx, makeState(), VIEW);

    const ghostOps = ops.filter((o) => o.fill === GHOST_COLORS.lethalFill);
    expect(ghostOps.length).toBeGreaterThan(0);
    for (const o of ghostOps) {
      expect(o.args[1] as number).toBeGreaterThanOrEqual(HUD_BAND_PX);
    }

    const lastGhost = ops.lastIndexOf(ghostOps[ghostOps.length - 1]);
    const headIndex = ops.findIndex((o) => o.fill === '#b6ffc8');
    const fragmentIndex = ops.findIndex((o) => o.fill === '#ffd75e' && o.op === 'fillRect');
    expect(headIndex).toBeGreaterThan(lastGhost);
    expect(fragmentIndex).toBeGreaterThan(lastGhost);
  });

  it('keeps dematerialized slices below the HUD band at the top row', () => {
    const { ctx, ops } = fakeCtx();
    renderSnake(ctx, makeState({ ghostStatus: 'dematerialized' }), VIEW);
    const slices = ops.filter((o) => o.fill === GHOST_COLORS.dematerialized);
    expect(slices.length).toBeGreaterThan(0);
    for (const o of slices) expect(o.args[1] as number).toBeGreaterThanOrEqual(HUD_BAND_PX);
  });

  it('draws the reduced dematerialized look identically at different times', () => {
    const reducedView = { ...VIEW, settings: { reducedMotion: true, reducedDistortion: false } };
    const a = fakeCtx();
    const b = fakeCtx();
    const state = makeState({ ghostStatus: 'dematerialized' });
    renderSnake(a.ctx, state, { ...reducedView, timeMs: 0 });
    renderSnake(b.ctx, state, { ...reducedView, timeMs: 1500 });
    expect(a.ops).toEqual(b.ops);
  });
});

describe('horror visuals (task 2.13)', () => {
  const GRID_PX = 24 * 20; // default 20-cell grid at 24 px

  it('draws corruption effects before the ghost, body, fragment and head', () => {
    const { ctx, ops } = fakeCtx();
    renderSnake(ctx, makeState({ fragments: 8, phase: 4 }), { ...VIEW, corruptionLevel: 80, seed: 3 });
    const scan = ops
      .map((o, i) => ({ o, i }))
      .filter(({ o }) => o.op === 'fillRect' && o.fill === '#000000' && o.args[3] === 1 && o.args[2] === GRID_PX);
    expect(scan.length).toBeGreaterThan(0);
    const firstGhost = ops.findIndex((o) => o.fill === GHOST_COLORS.lethalFill);
    const firstHead = ops.findIndex((o) => o.fill === '#b6ffc8');
    const firstFragment = ops.findIndex((o) => o.fill === '#ffd75e' && o.op === 'fillRect');
    const firstBody = ops.findIndex((o) => o.fill === '#1fbf4a' || o.fill === '#14803a');
    const lastScan = scan[scan.length - 1].i;
    for (const later of [firstGhost, firstHead, firstFragment, firstBody]) {
      expect(later).toBeGreaterThan(lastScan);
    }
    for (const { o } of scan) expect(o.args[1] as number).toBeGreaterThanOrEqual(HUD_BAND_PX);
  });

  it('computes the eye detail and body mutation from the fragment count only', () => {
    expect([0, 2, 3, 4, 5, 6, 7, 10].map(eyeDetail)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    for (let i = 1; i < 12; i += 1) {
      expect(segmentLook(i, 2)).toEqual({ color: '#1fbf4a', gap: false });
      expect(segmentLook(i, 7)).toEqual(segmentLook(i, 7));
    }
    expect(segmentLook(1, 3).color).not.toBe('#1fbf4a');
    expect(segmentLook(2, 3).gap).toBe(false);
    expect(segmentLook(2, 5).gap).toBe(true);
    expect(segmentLook(5, 7).color).not.toBe(segmentLook(5, 4).color);
    for (let f = 0; f <= 10; f += 1) {
      for (let i = 1; i < 12; i += 1) expect(segmentLook(i, f).color).not.toBe('#b6ffc8');
    }
  });

  it('keeps the tape glyph in Phase 1 and draws an eye from Phase 2', () => {
    const tape = fakeCtx();
    renderSnake(tape.ctx, makeState({ phase: 1, fragments: 1 }), VIEW);
    expect(tape.ops.some((o) => o.fill === '#2b1d00')).toBe(true);
    expect(tape.ops.some((o) => o.fill === '#ff8c1a')).toBe(false);

    const eye = fakeCtx();
    renderSnake(eye.ctx, makeState({ phase: 2, fragments: 3 }), VIEW);
    expect(eye.ops.some((o) => o.fill === '#ff8c1a')).toBe(true);
    const veins = fakeCtx();
    renderSnake(veins.ctx, makeState({ phase: 4, fragments: 8 }), VIEW);
    expect(veins.ops.some((o) => o.fill === '#b3122e')).toBe(true);
  });

  it('shows the system message in the HUD band, below the ghost warning priority', () => {
    const shown = fakeCtx();
    renderSnake(shown.ctx, makeState({ ghostStatus: 'harmless' }), { ...VIEW, systemMessage: 'MSG ONE' });
    const msg = shown.ops.find((o) => o.op === 'fillText' && o.args[0] === 'MSG ONE');
    expect(msg).toBeDefined();
    expect(msg?.args[2] as number).toBeLessThan(HUD_BAND_PX);

    const warn = fakeCtx();
    renderSnake(warn.ctx, makeState({ ghostStatus: 'warning' }), { ...VIEW, systemMessage: 'MSG ONE' });
    expect(warn.ops.some((o) => o.op === 'fillText' && o.args[0] === 'MSG ONE')).toBe(false);
    expect(warn.ops.some((o) => o.op === 'fillText' && String(o.args[0]).startsWith('WARNING'))).toBe(true);
  });

  it('draws a steady frame in reduced distortion', () => {
    const view = { ...VIEW, corruptionLevel: 100, seed: 9, settings: { reducedMotion: false, reducedDistortion: true } };
    const state = makeState({ fragments: 10, phase: 4, ghostStatus: 'dematerialized' });
    const a = fakeCtx();
    const b = fakeCtx();
    renderSnake(a.ctx, state, { ...view, timeMs: 0 });
    renderSnake(b.ctx, state, { ...view, timeMs: 7777 });
    expect(a.ops).toEqual(b.ops);
  });
});
