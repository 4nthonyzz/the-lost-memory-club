// rescued-friends task 4.1: cleared cabinet screens. Pure state helper, per-cabinet mapping and independence, the frozen attract frame, wiring and budgets.
import { afterEach, describe, expect, it } from 'vitest';
import driverSource from './MemoryShiftDriver.tsx?raw';
import effectsSource from './Effects.tsx?raw';
import cabinetSource from './cabinetScreen.ts?raw';
import worldSource from '../WorldScene.tsx?raw';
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
  cabinetScreenState,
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
    expect(JSON.stringify(calls.slice(last + 1))).toBe(JSON.stringify(frame0('attractMaze').calls));
  });

  it('un-rescuing resumes the animation', () => {
    const ctx = setup();
    updateAnimatedAttractTextures(1, frozenAttractTextures({ maya: true, leo: false, sam: false }));
    const n = ctx.attractSnake.calls.length;
    updateAnimatedAttractTextures(2, frozenAttractTextures(undefined));
    expect(ctx.attractSnake.calls.length).toBeGreaterThan(n);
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

  it('keeps 19,984 triangles, 405 draw calls, 4 lights, 32 textures and 7.703 MiB', () => {
    const report = sceneDetailReport();
    expect(report.totalTriangles).toBe(19984);
    expect(strictWorldTriangleCount()).toBe(19944);
    expect(strictWorldTriangleCount()).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET);
    expect(report.totalDrawCalls).toBe(405);
    expect(M3_LIGHT_COUNT).toBe(4);
    expect(report.textureCount).toBe(32);
    expect(TEXTURE_IDS).toHaveLength(32);
    expect(report.textureMemoryBytes / 1048576).toBeCloseTo(7.703, 3);
    expect(totalTextureMemoryBytes() / 1048576).toBeCloseTo(7.703, 3);
  });
});
