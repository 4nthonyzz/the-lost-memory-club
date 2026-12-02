// rescued-friends task 4.1: cleared cabinet screens. Pure state helper, per-cabinet mapping and independence, the frozen attract frame, wiring and budgets.
import { afterEach, describe, expect, it } from 'vitest';
import driverSource from './MemoryShiftDriver.tsx?raw';
import effectsSource from './Effects.tsx?raw';
import cabinetSource from './cabinetScreen.ts?raw';
import readmeSource from '../README.md?raw';
import worldSource from '../WorldScene.tsx?raw';
import { COMPUTED_DRAW_CALLS, COMPUTED_TRIANGLES, STRICT_RUNTIME_TRIANGLES } from './budgetBaseline';
import { M3_LIGHT_COUNT } from './Lighting';
import { SCENE_TRIANGLE_BUDGET, sceneDetailReport, strictWorldTriangleCount } from './modelDetail';
import { ARCADE_SCREEN_BASE_COLORS, BASE_ARCADE_SCREEN_COLOR } from './memoryShift';
import { ATTRACT_FRAME_DRAWERS, ATTRACT_TEXTURE_IDS, TEXTURE_IDS, TEXTURE_SPECS, totalTextureMemoryBytes, type AttractTextureId } from './proceduralTextures';
import { RecordingContext, fakeCanvas } from './recordingContext';
import { getSharedTexture, materials, setCanvasFactory, updateAnimatedAttractTextures } from './sharedResources';
import {
  CLEARED_SCREEN_TINT,
  FRIEND_CABINETS,
  UNSTABLE_SCREEN_TINT,
  cabinetScreenBaseColor,
  RESCUED_BADGE_TEXT,
  RESCUED_OVERLAY_THEME,
  RESCUED_SUBTITLE_TEXT,
  cabinetScreenState,
  drawRescuedOverlay,
  frozenAttractTextures,
  friendOfGame,
} from './cabinetScreen';
import type { FriendId, RescuedFriends } from '../worldTypes';

const FRIENDS: readonly FriendId[] = ['maya', 'leo', 'sam'];
const ALL_FLAGS: readonly RescuedFriends[] = Array.from({ length: 8 }, (_, i) => ({ maya: (i & 1) === 1, leo: (i & 2) === 2, sam: (i & 4) === 4 }));

afterEach(() => setCanvasFactory(null));

describe('cabinetScreenState', () => {
  it('unrescued and moving: flicker and animation on, neutral tint', () => {
    expect(cabinetScreenState(false, false)).toEqual({ flicker: true, emissiveIntensity: 1, tint: UNSTABLE_SCREEN_TINT, animate: true });
    expect(UNSTABLE_SCREEN_TINT).toBe(BASE_ARCADE_SCREEN_COLOR);
  });

  it('rescued: no flicker, no animation, constant intensity and the warm tint', () => {
    const s = cabinetScreenState(true, false);
    expect(s).toEqual({ flicker: false, emissiveIntensity: 1, tint: CLEARED_SCREEN_TINT, animate: false });
    expect(s.tint).not.toBe(UNSTABLE_SCREEN_TINT);
  });

  it('reduced motion: no flicker and no animation in either state, and the rescued tint is kept', () => {
    expect(cabinetScreenState(false, true)).toMatchObject({ flicker: false, animate: false, tint: UNSTABLE_SCREEN_TINT });
    expect(cabinetScreenState(true, true)).toEqual(cabinetScreenState(true, false));
  });

  it('Property 3: the state is cleared exactly when the flag is true, for every flag combination and motion setting', () => {
    for (const flags of ALL_FLAGS) {
      for (const reduced of [false, true]) {
        for (const f of FRIENDS) {
          const s = cabinetScreenState(flags[f], reduced);
          expect(s.tint === CLEARED_SCREEN_TINT).toBe(flags[f]);
          expect(s.flicker).toBe(!flags[f] && !reduced);
        }
      }
    }
  });
});

describe('per-cabinet mapping and independence', () => {
  it('maps maya to snake, leo to maze and sam to frequency, each with its own material and texture', () => {
    expect(FRIEND_CABINETS.maya).toEqual({ game: 'snake', texture: 'attractSnake', material: 'arcadeScreenSnake' });
    expect(FRIEND_CABINETS.leo).toEqual({ game: 'maze', texture: 'attractMaze', material: 'arcadeScreenMaze' });
    expect(FRIEND_CABINETS.sam).toEqual({ game: 'frequency', texture: 'attractFrequency', material: 'arcadeScreenFrequency' });
    expect(new Set(FRIENDS.map((f) => materials[FRIEND_CABINETS[f].material])).size).toBe(3);
    expect(new Set(FRIENDS.map((f) => FRIEND_CABINETS[f].texture)).size).toBe(3);
    for (const f of FRIENDS) expect(friendOfGame(FRIEND_CABINETS[f].game)).toBe(f);
  });

  it('rescuing one friend changes only that cabinet: base colour and frozen texture', () => {
    for (const f of FRIENDS) {
      const flags = { maya: false, leo: false, sam: false, [f]: true } as RescuedFriends;
      const frozen = frozenAttractTextures(flags);
      for (const g of FRIENDS) {
        const c = FRIEND_CABINETS[g];
        expect(frozen[c.texture] === true).toBe(g === f);
        expect(cabinetScreenBaseColor(c.game, true, flags[g])).toBe(g === f ? CLEARED_SCREEN_TINT : BASE_ARCADE_SCREEN_COLOR);
        if (g !== f) expect(cabinetScreenBaseColor(c.game, false, flags[g])).toBe(ARCADE_SCREEN_BASE_COLORS[c.game]);
      }
    }
    expect(frozenAttractTextures(undefined)).toEqual({});
  });

  it('without a canvas the rescued flat colour still differs from the unrescued one', () => {
    for (const f of FRIENDS) {
      const c = FRIEND_CABINETS[f];
      expect(cabinetScreenBaseColor(c.game, false, true)).not.toBe(cabinetScreenBaseColor(c.game, false, false));
    }
  });
});

describe('frozen attract frame', () => {
  function setup() {
    const canvases: Array<ReturnType<typeof fakeCanvas>> = [];
    setCanvasFactory(() => {
      const c = fakeCanvas();
      canvases.push(c);
      return c;
    });
    const ctxOf = {} as Record<AttractTextureId, RecordingContext>;
    for (const id of ATTRACT_TEXTURE_IDS) {
      getSharedTexture(id);
      ctxOf[id] = canvases[canvases.length - 1].ctx;
    }
    return ctxOf;
  }
  const frame0 = (id: AttractTextureId) => {
    const c = new RecordingContext();
    ATTRACT_FRAME_DRAWERS[id](c, TEXTURE_SPECS[id].width, TEXTURE_SPECS[id].height, 0);
    return c;
  };

  it('a rescued screen is drawn once on frame 0 and then skipped, while the others keep animating', () => {
    const ctx = setup();
    const frozen = frozenAttractTextures({ maya: false, leo: true, sam: false });
    updateAnimatedAttractTextures(1.3, frozen);
    const afterFirst = { ...Object.fromEntries(ATTRACT_TEXTURE_IDS.map((id) => [id, ctx[id].calls.length])) } as Record<AttractTextureId, number>;
    updateAnimatedAttractTextures(2.6, frozen);
    expect(ctx.attractMaze.calls.length).toBe(afterFirst.attractMaze);
    expect(ctx.attractSnake.calls.length).toBeGreaterThan(afterFirst.attractSnake);
    expect(ctx.attractFrequency.calls.length).toBeGreaterThan(afterFirst.attractFrequency);
    // What the frozen maze screen shows after its one redraw is exactly the clean frame 0, not the frame at 1.3 s.
    const calls = ctx.attractMaze.calls;
    let last = -1;
    calls.forEach((c, i) => {
      if (c.op === 'clearRect') last = i;
    });
    expect(last).toBeGreaterThanOrEqual(0);
    // Friend-art-upgrade 3.1: the frozen frame is the clean frame 0 followed by the Rescued_Badge overlay (changed expectation).
    const badge = new RecordingContext();
    drawRescuedOverlay(badge, TEXTURE_SPECS.attractMaze.width, TEXTURE_SPECS.attractMaze.height);
    expect(JSON.stringify(calls.slice(last + 1))).toBe(JSON.stringify([...frame0('attractMaze').calls, ...badge.calls]));
  });

  it('un-rescuing resumes the animation', () => {
    const ctx = setup();
    updateAnimatedAttractTextures(1, frozenAttractTextures({ maya: true, leo: false, sam: false }));
    const n = ctx.attractSnake.calls.length;
    updateAnimatedAttractTextures(2, frozenAttractTextures(undefined));
    expect(ctx.attractSnake.calls.length).toBeGreaterThan(n);
  });
});

describe('friend-art-upgrade 3.1: Rescued_Badge on the frozen frame', () => {
  const NONE: RescuedFriends = { maya: false, leo: false, sam: false };
  const { emerald, gold } = RESCUED_OVERLAY_THEME;

  function surfaces() {
    const canvases: Array<ReturnType<typeof fakeCanvas>> = [];
    setCanvasFactory(() => {
      const c = fakeCanvas();
      canvases.push(c);
      return c;
    });
    const ctxOf = {} as Record<AttractTextureId, RecordingContext>;
    for (const id of ATTRACT_TEXTURE_IDS) {
      getSharedTexture(id);
      ctxOf[id] = canvases[canvases.length - 1].ctx;
    }
    return ctxOf;
  }
  /** Calls drawn after the last clearRect: the frame currently on the canvas. */
  const currentFrame = (ctx: RecordingContext) => {
    let last = -1;
    ctx.calls.forEach((c, i) => {
      if (c.op === 'clearRect') last = i;
    });
    return ctx.calls.slice(last + 1);
  };
  const clears = (ctx: RecordingContext) => ctx.calls.filter((c) => c.op === 'clearRect').length;
  const texts = (calls: ReadonlyArray<{ op: string; args: readonly unknown[] }>) => calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));
  /** fillRect calls drawn while the fill style was `color`. */
  const rectsOf = (calls: ReadonlyArray<{ op: string; args: readonly unknown[] }>, color: string) => {
    let style = '';
    const out: number[][] = [];
    for (const c of calls) {
      if (c.op === 'set fillStyle') style = String(c.args[0]);
      else if (c.op === 'fillRect' && style === color) out.push(c.args as number[]);
    }
    return out;
  };

  it('drawRescuedOverlay draws RESCUED and SIGNAL CLEAR text and an emerald and gold status bar on a recorded canvas', () => {
    const ctx = new RecordingContext();
    drawRescuedOverlay(ctx, 256, 256);
    expect(texts(ctx.calls)).toEqual([RESCUED_BADGE_TEXT, RESCUED_BADGE_TEXT, RESCUED_SUBTITLE_TEXT]); // the title has a shadow copy
    expect([RESCUED_BADGE_TEXT, RESCUED_SUBTITLE_TEXT]).toEqual(['RESCUED', 'SIGNAL CLEAR']);
    // The status bar: an emerald fill 216 px wide, a gold end cap and a gold frame, all in the bottom strip, inside the canvas.
    const bar = rectsOf(ctx.calls, emerald).find((r) => r[2] === 212 && r[3] === 8);
    expect(bar).toBeDefined();
    expect(bar![1]).toBeGreaterThan(256 * 0.8);
    expect(rectsOf(ctx.calls, gold).some((r) => r[1] === bar![1] && r[3] === bar![3])).toBe(true);
    expect(ctx.calls.some((c) => c.op === 'strokeRect' && c.args[1] === 228)).toBe(true);
    expect(ctx.calls.some((c) => c.op === 'clearRect')).toBe(false); // it adds to a frame, it never wipes one
    for (const c of ctx.calls.filter((c2) => c2.op === 'fillRect' || c2.op === 'strokeRect')) {
      const [x, y, w, h] = c.args as number[];
      expect(x >= 0 && y >= 0 && x + w <= 256 && y + h <= 256, c.args.join()).toBe(true);
    }
  });

  it('is deterministic, pure (no randomness) and scales with the canvas width', () => {
    const real = Math.random;
    Math.random = () => {
      throw new Error('Math.random used');
    };
    try {
      const a = new RecordingContext();
      const b = new RecordingContext();
      drawRescuedOverlay(a, 256, 256);
      drawRescuedOverlay(b, 256, 256);
      expect(b.hash()).toBe(a.hash());
    } finally {
      Math.random = real;
    }
    const big = new RecordingContext();
    drawRescuedOverlay(big, 512, 512);
    expect(texts(big.calls)).toEqual(['RESCUED', 'RESCUED', 'SIGNAL CLEAR']);
  });

  it('a rescued cabinet shows the badge on its frozen frame; the other cabinets do not and keep animating', () => {
    const ctx = surfaces();
    const frozen = frozenAttractTextures({ maya: false, leo: true, sam: false });
    updateAnimatedAttractTextures(1.3, frozen);
    updateAnimatedAttractTextures(2.6, frozen);
    expect(texts(currentFrame(ctx.attractMaze))).toEqual(expect.arrayContaining(['RESCUED', 'SIGNAL CLEAR']));
    expect(rectsOf(currentFrame(ctx.attractMaze), emerald).length).toBeGreaterThan(0);
    for (const id of ['attractSnake', 'attractFrequency'] as const) {
      expect(texts(currentFrame(ctx[id]))).not.toContain('RESCUED');
      expect(texts(currentFrame(ctx[id]))).not.toContain('SIGNAL CLEAR');
      expect(clears(ctx[id])).toBe(2); // redrawn on every tick
    }
  });

  it('Property 5: for every rescued subset, the badge is on exactly the rescued cabinets', () => {
    for (const flags of ALL_FLAGS) {
      const ctx = surfaces();
      updateAnimatedAttractTextures(0.5, frozenAttractTextures(flags));
      for (const f of FRIENDS) {
        const shown = texts(currentFrame(ctx[FRIEND_CABINETS[f].texture])).includes('RESCUED');
        expect(shown, `${f} ${JSON.stringify(flags)}`).toBe(flags[f]);
      }
      setCanvasFactory(null);
    }
  });

  it('un-rescuing redraws a full normal frame with no badge call left on the canvas', () => {
    const ctx = surfaces();
    updateAnimatedAttractTextures(1, frozenAttractTextures({ maya: true, leo: false, sam: false }));
    expect(texts(currentFrame(ctx.attractSnake))).toContain('RESCUED');
    updateAnimatedAttractTextures(2, frozenAttractTextures(NONE));
    const frame = currentFrame(ctx.attractSnake);
    const expected = new RecordingContext();
    ATTRACT_FRAME_DRAWERS.attractSnake(expected, 256, 256, 2);
    expect(JSON.stringify(frame)).toBe(JSON.stringify(expected.calls));
    expect(texts(frame)).not.toContain('RESCUED');
  });

  it('redraws exactly once per state change: rescue, un-rescue, rescue again', () => {
    const ctx = surfaces();
    const maze = ctx.attractMaze;
    const rescued = frozenAttractTextures({ maya: false, leo: true, sam: false });
    const base = clears(maze);
    for (let i = 1; i <= 5; i++) updateAnimatedAttractTextures(i, rescued);
    expect(clears(maze) - base).toBe(1); // five ticks while rescued: one redraw
    updateAnimatedAttractTextures(6, frozenAttractTextures(NONE));
    expect(clears(maze) - base).toBe(2); // the state change back: one full redraw
    updateAnimatedAttractTextures(7, rescued);
    updateAnimatedAttractTextures(8, rescued);
    expect(clears(maze) - base).toBe(3);
  });

  it('adds no texture and keeps the memory budget: 33 textures, 8,208,061 bytes, 4 lights, 19,878 triangles, 415 draw calls', () => {
    expect(TEXTURE_IDS).toHaveLength(33);
    expect(totalTextureMemoryBytes()).toBe(8208061);
    expect(totalTextureMemoryBytes()).toBeLessThanOrEqual(8 * 1024 * 1024);
    const report = sceneDetailReport();
    expect(report.textureCount).toBe(33);
    expect(report.textureMemoryBytes).toBe(8208061);
    expect(report.totalTriangles).toBe(COMPUTED_TRIANGLES);
    expect(report.totalDrawCalls).toBe(COMPUTED_DRAW_CALLS);
    expect(M3_LIGHT_COUNT).toBe(4);
  });

  it('keeps the badge text in English and documents it in the world README', () => {
    expect(readmeSource).toContain('RESCUED');
    expect(readmeSource).toContain('SIGNAL CLEAR');
  });
});

describe('wiring and budgets', () => {
  it('passes the flags WorldScene -> Lighting -> MemoryShiftDriver and WorldScene -> Effects, with no new core import', () => {
    expect(worldSource).toMatch(/<Lighting [^\n]*\brescuedFriends=\{rescuedFriends\}/);
    expect(worldSource).toMatch(/<Effects [^\n]*\brescuedFriends=\{rescuedFriends\}/);
    expect(driverSource).toContain('cabinetScreenBaseColor(');
    expect(effectsSource).toContain('updateAnimatedAttractTextures(attract.clock.elapsed, frozenAttract)');
    for (const src of [cabinetSource, driverSource, effectsSource]) expect(src).not.toMatch(/from\s+['"][./]*core\//);
  });

  it('adds no light, mesh, texture or timer in the helper', () => {
    expect(cabinetSource).not.toMatch(/<(pointLight|spotLight|mesh)\b|CanvasTexture|TextureLoader|setTimeout|setInterval|Math\.random|localStorage/);
  });

  it('keeps 19,878 triangles (19,846 before intro-beacon-polish 2.1, 19,750 before visual-camera-polish 3.1 part B, 19,970 before part A, 19,962 before the active-tape beacon, 19,984 before friend-art-upgrade 1.1 and 2.1), 415 draw calls, 4 lights, 33 textures and 7.828 MiB', () => {
    const report = sceneDetailReport();
    expect(report.totalTriangles).toBe(COMPUTED_TRIANGLES);
    expect(strictWorldTriangleCount()).toBe(STRICT_RUNTIME_TRIANGLES);
    expect(strictWorldTriangleCount()).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET);
    expect(report.totalDrawCalls).toBe(COMPUTED_DRAW_CALLS);
    expect(M3_LIGHT_COUNT).toBe(4);
    expect(report.textureCount).toBe(33);
    expect(TEXTURE_IDS).toHaveLength(33);
    expect(report.textureMemoryBytes / 1048576).toBeCloseTo(7.828, 3); // 7.703 MiB + the 0.125 MiB Character_Atlas
    expect(totalTextureMemoryBytes() / 1048576).toBeCloseTo(7.828, 3);
  });
});
