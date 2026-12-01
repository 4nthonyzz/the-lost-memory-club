// rescued-friends task 2.1: the shared figure geometry and materials, the wiring through WorldScene and Props, and the budgets with all three figures shown.
import { describe, expect, it } from 'vitest';
import { Color } from 'three';
import figuresSource from './FriendFigures.tsx?raw';
import propsSource from './Props.tsx?raw';
import worldSource from '../WorldScene.tsx?raw';
import rigSource from '../controller/usePlayerRig.ts?raw';
import friendsSource from '../layout/friends.ts?raw';
import { M3_LIGHT_COUNT } from './Lighting';
import { FIGURE_TRIANGLES, FRIEND_COLOURS, FRIEND_IDS } from '../layout/friends';
import { SCENE_TRIANGLE_BUDGET, sceneDetailReport, strictWorldTriangleCount } from './modelDetail';
import { friendFigureGeometry, friendMaterial } from './FriendFigures';

const DRAW_CALL_BUDGET = 425;

describe('shared figure geometry and materials', () => {
  it('builds one indexed geometry of 40 triangles and shares it', () => {
    const g = friendFigureGeometry();
    expect(g.getIndex()!.count / 3).toBe(FIGURE_TRIANGLES);
    expect(g.getAttribute('position').count).toBe(FIGURE_TRIANGLES * 2);
    expect(g.getAttribute('normal').count).toBe(g.getAttribute('position').count);
    expect(g.getAttribute('uv')).toBeUndefined();
    expect(friendFigureGeometry()).toBe(g);
  });

  it('uses one memoized untextured emissive standard material per friend in the friend colour', () => {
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

  it('adds no light, texture, timer or storage in the figure code, and no import from src/core in the new world files', () => {
    expect(figuresSource).not.toMatch(/<(pointLight|spotLight|directionalLight|ambientLight|hemisphereLight)\b|CanvasTexture|TextureLoader|setTimeout|setInterval|localStorage/);
    for (const src of [figuresSource, friendsSource]) expect(src).not.toMatch(/from\s+['"][./]*core\//);
  });

  it('allocates nothing per frame in the idle callback', () => {
    const frame = figuresSource.slice(figuresSource.indexOf('useFrame('), figuresSource.indexOf('return (', figuresSource.indexOf('useFrame(')));
    expect(frame).not.toMatch(/\bnew\s|\[\s*[^\]]*\]\s*=|=>\s*\(\{|\.map\(|\.filter\(/);
    expect(frame).toContain('breathScaleY(');
    expect(frame).toContain('shimmerIntensity(');
  });
});

describe('budgets with all three figures shown (task 2.1 of rescued-friends)', () => {
  const report = sceneDetailReport();

  it('adds 120 triangles and 3 draw calls to the 19,864 / 402 left by task 1.1', () => {
    expect(report.friendTriangles).toBe(120);
    expect(report.friendDrawCalls).toBe(3);
    expect(report.totalTriangles).toBe(19864 + 120);
    expect(report.totalTriangles).toBe(19984);
    expect(report.totalTriangles).toBeLessThanOrEqual(20000);
    expect(report.totalTriangles).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET);
    expect(strictWorldTriangleCount()).toBe(19824 + 120);
    expect(strictWorldTriangleCount()).toBeLessThanOrEqual(SCENE_TRIANGLE_BUDGET);
    expect(report.totalDrawCalls).toBe(402 + 3);
    expect(report.totalDrawCalls).toBeLessThanOrEqual(DRAW_CALL_BUDGET);
  });

  it('keeps 4 lights, 32 textures and the texture memory unchanged', () => {
    expect(M3_LIGHT_COUNT).toBe(4);
    expect(report.textureCount).toBe(32);
    expect(report.textureMemoryBytes / 1048576).toBeCloseTo(7.703, 3);
    expect(report.textureMemoryBytes).toBeLessThanOrEqual(8 * 1048576);
  });
});
