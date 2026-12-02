// friend-art-upgrade task 2.1 (first built in rescued-friends task 2.1): the shared figure geometries and materials, the wiring through WorldScene and Props, and the budgets with all three figures shown.
import { afterEach, describe, expect, it } from 'vitest';
import { Color } from 'three';
import figuresSource from './FriendFigures.tsx?raw';
import propsSource from './Props.tsx?raw';
import worldSource from '../WorldScene.tsx?raw';
import rigSource from '../controller/usePlayerRig.ts?raw';
import friendsSource from '../layout/friends.ts?raw';
import { M3_LIGHT_COUNT } from './Lighting';
import { FRIEND_COLOURS, FRIEND_IDS, FRIEND_PLACEMENT, friendColliders, friendFootprint, friendTargets, friendTriangleCount } from '../layout/friends';
import { friendLabel } from '../logic/worldStrings';
import { COMPUTED_DRAW_CALLS, COMPUTED_TRIANGLES, FRIEND_DRAW_CALLS, FRIEND_TRIANGLES, SCENE_DRAW_CALLS, SCENE_TRIANGLES, STRICT_RUNTIME_TRIANGLES } from './budgetBaseline';
import { SCENE_TRIANGLE_BUDGET, sceneDetailReport, strictWorldTriangleCount } from './modelDetail';
import { friendGeometry, friendMaterial } from './FriendFigures';
import { TEXTURE_IDS, TEXTURE_MEMORY_BUDGET_BYTES, totalTextureMemoryBytes } from './proceduralTextures';
import { getSharedTexture, setCanvasFactory } from './sharedResources';

const DRAW_CALL_BUDGET = 425;

afterEach(() => setCanvasFactory(null));

describe('shared figure geometries and materials', () => {
  it('builds two indexed geometries per friend (body and head) with uvs, memoized, 95 to 105 triangles per friend', () => {
    for (const id of FRIEND_IDS) {
      const body = friendGeometry(id, 'body');
      const head = friendGeometry(id, 'head');
      expect(friendGeometry(id, 'body')).toBe(body);
      expect(friendGeometry(id, 'head')).toBe(head);
      expect(body).not.toBe(head);
      const tris = (body.getIndex()!.count + head.getIndex()!.count) / 3;
      expect(tris).toBe(friendTriangleCount(id));
      expect(tris).toBeGreaterThanOrEqual(95);
      expect(tris).toBeLessThanOrEqual(105);
      for (const g of [body, head]) {
        expect(g.getAttribute('position').count).toBe((g.getIndex()!.count / 3) * 2);
        expect(g.getAttribute('normal').count).toBe(g.getAttribute('position').count);
        expect(g.getAttribute('uv').count).toBe(g.getAttribute('position').count);
        const uv = g.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) {
          expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
          expect(uv.getX(i)).toBeLessThanOrEqual(1);
          expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
          expect(uv.getY(i)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('uses one memoized standard material per friend: without a canvas the flat friend colour, as the old figures', () => {
    const seen = new Set<unknown>();
    for (const id of FRIEND_IDS) {
      const m = friendMaterial(id);
      expect(friendMaterial(id)).toBe(m);
      expect(m.type).toBe('MeshStandardMaterial');
      expect(m.map).toBeNull();
      expect(m.emissiveMap).toBeNull();
      expect(m.color.getHexString()).toBe(new Color(FRIEND_COLOURS[id]).getHexString());
      expect(m.emissive.getHexString()).toBe(new Color(FRIEND_COLOURS[id]).getHexString());
      expect(m.emissiveIntensity).toBeGreaterThan(0);
      seen.add(m);
    }
    expect(seen.size).toBe(3);
  });

  it('with a canvas all three materials show the one shared atlas as colour and emissive map, and fall back when the textures are disposed', () => {
    const canvas = () => ({ width: 0, height: 0, getContext: () => ({ fillStyle: '', globalAlpha: 1, fillRect: () => undefined }) });
    setCanvasFactory(canvas as never);
    const atlas = getSharedTexture('friendAtlas');
    expect(atlas).not.toBeNull();
    for (const id of FRIEND_IDS) {
      const m = friendMaterial(id);
      expect(m.map).toBe(atlas);
      expect(m.emissiveMap).toBe(atlas);
      expect(m.color.getHexString()).toBe('ffffff');
      expect(m.emissive.getHexString()).toBe('ffffff');
    }
    setCanvasFactory(null);
    for (const id of FRIEND_IDS) {
      const m = friendMaterial(id);
      expect(m.map).toBeNull();
      expect(m.color.getHexString()).toBe(new Color(FRIEND_COLOURS[id]).getHexString());
    }
  });
});

describe('wiring', () => {
  it('passes the flags and reducedDistortion WorldScene -> Props -> FriendFigures, and the shown figures to the player rig as colliders', () => {
    expect(worldSource).toMatch(/<Props\b[^>]*\brescuedFriends=\{rescuedFriends\}[^>]*\breducedDistortion=\{reducedDistortion\}/);
    expect(worldSource).toMatch(/<WorldInteractive\b[^>]*\brescuedFriends=\{rescuedFriends\}/);
    expect(worldSource).toMatch(/<PlayerRigHost[\s\S]*?extraColliders=\{extraColliders\}/);
    expect(worldSource).toContain('friendColliders(');
    expect(propsSource).toMatch(/<FriendFigures rescued=\{rescuedFriends\} reducedDistortion=\{reducedDistortion\} \/>/);
    expect(rigSource).toContain('extraColliders');
  });

  it('adds no light, texture creation, timer or storage in the figure code, and no import from src/core in the world files', () => {
    expect(figuresSource).not.toMatch(/<(pointLight|spotLight|directionalLight|ambientLight|hemisphereLight)\b|CanvasTexture|TextureLoader|setTimeout|setInterval|localStorage/);
    for (const src of [figuresSource, friendsSource]) expect(src).not.toMatch(/from\s+['"][./]*core\//);
  });

  it('allocates nothing per frame in the idle callback and animates only through the pure pose functions', () => {
    const frame = figuresSource.slice(figuresSource.indexOf('useFrame('), figuresSource.indexOf('return (', figuresSource.indexOf('useFrame(')));
    expect(frame).not.toMatch(/\bnew\s|\[\s*[^\]]*\]\s*=|=>\s*\(\{|\.map\(|\.filter\(/);
    expect(frame).toContain('breathScaleY(');
    expect(frame).toContain('headSwayYaw(');
    expect(frame).toContain('headTiltRoll(');
    expect(frame).toContain('shimmerIntensity(');
    // The head sub-mesh is the only extra node: two meshes per figure that share one material.
    expect(figuresSource.match(/<mesh\b/g)).toHaveLength(2);
  });
});

describe('colliders, anchors and labels stay unchanged (friend-art-upgrade 2.1)', () => {
  const ALL = { maya: true, leo: true, sam: true };

  it('keeps the 0.46 x 0.20 m footprints at the same placements', () => {
    expect(FRIEND_PLACEMENT).toEqual({ maya: { x: 2.3, z: -2.45 }, leo: { x: 2.85, z: -2.45 }, sam: { x: 3.4, z: -2.45 } });
    expect(friendColliders(ALL)).toEqual([
      { minX: 2.07, maxX: 2.53, minZ: -2.55, maxZ: -2.35 },
      { minX: 2.62, maxX: 3.08, minZ: -2.55, maxZ: -2.35 },
      { minX: 3.17, maxX: 3.63, minZ: -2.55, maxZ: -2.35 },
    ].map((b) => expect.objectContaining({ minX: expect.closeTo(b.minX, 9), maxX: expect.closeTo(b.maxX, 9), minZ: expect.closeTo(b.minZ, 9), maxZ: expect.closeTo(b.maxZ, 9) })));
  });

  it('keeps the targeting anchors at the centre of the front face, inside the same collider', () => {
    const targets = friendTargets(ALL);
    expect(targets.map((t) => t.id)).toEqual(['maya', 'leo', 'sam']);
    for (const t of targets) {
      expect(t.anchor.x).toBeCloseTo(FRIEND_PLACEMENT[t.id].x, 9);
      expect(t.anchor.z).toBeCloseTo(FRIEND_PLACEMENT[t.id].z + 0.1, 9);
      expect(t.collider).toEqual(friendFootprint(t.id));
    }
  });

  it('keeps the bilingual greeting prompts', () => {
    expect(FRIEND_IDS.map((id) => friendLabel(id, 'en'))).toEqual(['Maya \u2014 Rescued [E]', 'Leo \u2014 Rescued [E]', 'Sam \u2014 Rescued [E]']);
    expect(FRIEND_IDS.map((id) => friendLabel(id, 'es'))).toEqual(['Maya \u2014 Rescatada [E]', 'Leo \u2014 Rescatado [E]', 'Sam \u2014 Rescatado [E]']);
  });
});

describe('budgets with all three figures shown (friend-art-upgrade task 2.1)', () => {
  const report = sceneDetailReport();

  it('adds 294 triangles and 6 draw calls to the 19,448 / 402 scene and the 40-triangle tape beacon and the 96-triangle FOR J. case: 19,878 computed triangles, 415 draw calls', () => {
    expect(report.friendTriangles).toBe(FRIEND_TRIANGLES);
    expect(report.friendDrawCalls).toBe(FRIEND_DRAW_CALLS);
    expect(FRIEND_TRIANGLES).toBe(294);
    expect(FRIEND_DRAW_CALLS).toBe(6);
    expect(report.totalTriangles - report.friendTriangles - report.beaconTriangles - report.forJCaseTriangles).toBe(SCENE_TRIANGLES);
    expect(SCENE_TRIANGLES).toBe(19448); // 19,668 before visual-camera-polish 3.1 part A (-220)
    expect(report.totalTriangles).toBe(COMPUTED_TRIANGLES);
    expect(COMPUTED_TRIANGLES).toBe(19878); // 19,846 before intro-beacon-polish 2.1 (the beacon grew by 32), 19,750 before visual-camera-polish 3.1 part B (+96, the FOR J. case)
    expect(report.totalTriangles).toBeLessThanOrEqual(20000);
    expect(report.totalTriangles).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET);
    expect(strictWorldTriangleCount()).toBe(STRICT_RUNTIME_TRIANGLES);
    expect(STRICT_RUNTIME_TRIANGLES).toBe(19836); // 19,804 before intro-beacon-polish 2.1, 19,710 before visual-camera-polish 3.1 part B
    expect(strictWorldTriangleCount()).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET);
    expect(report.totalDrawCalls - report.friendDrawCalls - report.beaconDrawCalls - report.forJCaseDrawCalls).toBe(SCENE_DRAW_CALLS);
    expect(report.totalDrawCalls).toBe(COMPUTED_DRAW_CALLS);
    expect(COMPUTED_DRAW_CALLS).toBe(415); // 409 before visual-camera-polish 3.1 part B (+6, the FOR J. case)
    expect(report.totalDrawCalls).toBeLessThanOrEqual(DRAW_CALL_BUDGET);
  });

  it('keeps 4 lights and counts 33 textures; the texture memory stays under 8 MiB with margin', () => {
    expect(M3_LIGHT_COUNT).toBe(4);
    expect(report.textureCount).toBe(33);
    expect(TEXTURE_IDS).toHaveLength(33);
    expect(report.textureMemoryBytes).toBe(totalTextureMemoryBytes());
    expect(report.textureMemoryBytes / 1048576).toBeCloseTo(7.828, 2); // 7.703 MiB + the 0.125 MiB atlas
    expect(report.textureMemoryBytes).toBeLessThanOrEqual(TEXTURE_MEMORY_BUDGET_BYTES);
    expect(TEXTURE_MEMORY_BUDGET_BYTES - report.textureMemoryBytes).toBeGreaterThan(0.15 * 1048576);
  });
});
