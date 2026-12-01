// friend-art-upgrade task 2.1: the Character_Atlas. Layout, deterministic pixel art, texture registration (33rd texture, nearest filter) and memory.
import { afterEach, describe, expect, it } from 'vitest';
import { NearestFilter, SRGBColorSpace } from 'three';
import { ATLAS_COLUMN, ATLAS_COLUMN_WIDTH, ATLAS_HEIGHT, ATLAS_WIDTH, FRIEND_CELLS, cellUv, friendRegion, packCells } from '../layout/friendAtlas';
import { FRIEND_COLOURS, FRIEND_IDS, buildFriendParts } from '../layout/friends';
import {
  TEXTURE_IDS,
  TEXTURE_MEMORY_BUDGET_BYTES,
  TEXTURE_SPECS,
  drawTexture,
  isPowerOfTwo,
  textureMemoryBytes,
  totalTextureMemoryBytes,
  type Ctx2D,
} from './proceduralTextures';
import { drawFriendAtlas } from './friendAtlasArt';
import { getSharedTexture, liveTextureCount, setCanvasFactory } from './sharedResources';

/** A tiny rasteriser that implements only what the atlas painter may use: opaque fillRect with a #rrggbb fill. Any other call throws. */
class PixelContext {
  readonly data = new Uint8Array(ATLAS_WIDTH * ATLAS_HEIGHT * 4);
  fillStyle: unknown = '#000000';
  globalAlpha = 1;
  fillRect(x: number, y: number, w: number, h: number): void {
    if (this.globalAlpha !== 1) throw new Error('Atlas art must be opaque');
    const m = /^#([0-9a-f]{6})$/i.exec(String(this.fillStyle));
    if (!m) throw new Error(`Unexpected fillStyle ${String(this.fillStyle)}`);
    const v = parseInt(m[1], 16);
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        if (xx < 0 || xx >= ATLAS_WIDTH || yy < 0 || yy >= ATLAS_HEIGHT) throw new Error(`pixel ${xx},${yy} outside the atlas`);
        const i = (yy * ATLAS_WIDTH + xx) * 4;
        this.data[i] = (v >> 16) & 255;
        this.data[i + 1] = (v >> 8) & 255;
        this.data[i + 2] = v & 255;
        this.data[i + 3] = 255;
      }
    }
  }
}

const paint = (): PixelContext => {
  const ctx = new PixelContext();
  drawFriendAtlas(ctx as unknown as Ctx2D, ATLAS_WIDTH, ATLAS_HEIGHT, 135);
  return ctx;
};

const pixel = (ctx: PixelContext, x: number, y: number): string => {
  const i = (y * ATLAS_WIDTH + x) * 4;
  return '#' + [ctx.data[i], ctx.data[i + 1], ctx.data[i + 2]].map((n) => n.toString(16).padStart(2, '0')).join('');
};

afterEach(() => setCanvasFactory(null));

describe('atlas layout', () => {
  it('is a 256 x 128 power-of-two canvas with one 80 px column per friend', () => {
    expect(TEXTURE_SPECS.friendAtlas).toMatchObject({ width: 256, height: 128, filter: 'nearest', wrap: 'clamp' });
    expect(isPowerOfTwo(ATLAS_WIDTH) && isPowerOfTwo(ATLAS_HEIGHT)).toBe(true);
    expect(FRIEND_IDS.map((id) => friendRegion(id).x0)).toEqual([0, 80, 160]);
    expect(ATLAS_COLUMN).toEqual({ maya: 0, leo: 1, sam: 2 });
    expect(3 * ATLAS_COLUMN_WIDTH).toBeLessThanOrEqual(ATLAS_WIDTH);
  });

  it('packs the cells of each friend inside its own column without overlap, and every part face has a cell', () => {
    for (const id of FRIEND_IDS) {
      const region = friendRegion(id);
      const cells = Object.entries(FRIEND_CELLS[id]);
      const used = new Set<string>();
      for (const [key, r] of cells) {
        expect(r.x, `${id} ${key}`).toBeGreaterThanOrEqual(region.x0);
        expect(r.x + r.w, `${id} ${key}`).toBeLessThanOrEqual(region.x1);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.y + r.h).toBeLessThanOrEqual(ATLAS_HEIGHT);
        for (let yy = r.y; yy < r.y + r.h; yy++) {
          for (let xx = r.x; xx < r.x + r.w; xx++) {
            const k = `${xx},${yy}`;
            expect(used.has(k), `${id} ${key} overlaps at ${k}`).toBe(false);
            used.add(k);
          }
        }
      }
      for (const p of buildFriendParts(id)) for (const f of p.faces) expect(FRIEND_CELLS[id][f.cell], `${id} ${p.name} ${f.cell}`).toBeDefined();
    }
  });

  it('packs deterministically and throws when the cells do not fit', () => {
    const a = packCells([{ key: 'a', w: 10, h: 10 }, { key: 'b', w: 10, h: 10 }], 20, 10);
    expect(a).toEqual(packCells([{ key: 'b', w: 10, h: 10 }, { key: 'a', w: 10, h: 10 }], 20, 10));
    expect(() => packCells([{ key: 'a', w: 10, h: 10 }, { key: 'b', w: 10, h: 10 }], 10, 10)).toThrow();
  });

  it('gives each cell a UV window inside [0, 1] that sits in the friend column', () => {
    for (const id of FRIEND_IDS) {
      const region = friendRegion(id);
      for (const key of Object.keys(FRIEND_CELLS[id])) {
        const uv = cellUv(id, key);
        expect(uv.u0).toBeGreaterThanOrEqual(region.x0 / ATLAS_WIDTH);
        expect(uv.u1).toBeLessThanOrEqual(region.x1 / ATLAS_WIDTH);
        expect(uv.u0).toBeLessThan(uv.u1);
        expect(uv.vBottom).toBeGreaterThanOrEqual(0);
        expect(uv.vTop).toBeLessThanOrEqual(1);
        expect(uv.vBottom).toBeLessThan(uv.vTop);
      }
    }
    expect(() => cellUv('maya', 'nope')).toThrow();
  });
});

describe('atlas art', () => {
  it('is deterministic: two draws give identical pixels, and drawTexture draws the same', () => {
    const a = paint();
    const b = paint();
    expect(a.data.length).toBe(ATLAS_WIDTH * ATLAS_HEIGHT * 4);
    expect(a.data.every((v, i) => v === b.data[i])).toBe(true);
    const c = new PixelContext();
    drawTexture('friendAtlas', c as unknown as Ctx2D);
    expect(a.data.every((v, i) => v === c.data[i])).toBe(true);
  });

  it('paints every pixel of every cell (nothing is left as backdrop) and uses opaque fillRect only', () => {
    const ctx = paint();
    const backdrop = '#14101c';
    const unpainted: string[] = [];
    for (const id of FRIEND_IDS) {
      for (const [key, r] of Object.entries(FRIEND_CELLS[id])) {
        for (let yy = r.y; yy < r.y + r.h; yy++) {
          for (let xx = r.x; xx < r.x + r.w; xx++) if (pixel(ctx, xx, yy) === backdrop) unpainted.push(`${id} ${key} ${xx},${yy}`);
        }
      }
    }
    expect(unpainted).toEqual([]);
    // The unused strip right of the three columns stays untouched backdrop.
    expect(pixel(ctx, 250, 5)).toBe(backdrop);
  });

  it('draws the floor ring cell in each friend\'s signature colour and gives every friend a distinct look', () => {
    const ctx = paint();
    for (const id of FRIEND_IDS) {
      const r = FRIEND_CELLS[id].ring;
      expect(pixel(ctx, r.x, r.y)).toBe(FRIEND_COLOURS[id]);
      expect(pixel(ctx, r.x + r.w - 1, r.y + r.h - 1)).toBe(FRIEND_COLOURS[id]);
    }
    const frontFace = FRIEND_IDS.map((id) => {
      const r = FRIEND_CELLS[id]['head.front'];
      let s = '';
      for (let yy = r.y; yy < r.y + r.h; yy++) for (let xx = r.x; xx < r.x + r.w; xx++) s += pixel(ctx, xx, yy);
      return s;
    });
    expect(new Set(frontFace).size).toBe(3);
  });

  it('draws two dark eyes with a highlight on every face', () => {
    const ctx = paint();
    for (const id of FRIEND_IDS) {
      const r = FRIEND_CELLS[id]['head.front'];
      for (const ex of [4, 13]) {
        expect(pixel(ctx, r.x + ex, r.y + 14)).toBe('#ffffff');
        expect(pixel(ctx, r.x + ex + 1, r.y + 15)).toBe('#1a1420');
      }
    }
  });
});

describe('texture registration', () => {
  it('is the 33rd texture, registered in the table with a nearest filter', () => {
    expect(TEXTURE_IDS).toHaveLength(33);
    expect(TEXTURE_IDS).toContain('friendAtlas');
    expect(TEXTURE_SPECS.friendAtlas.filter).toBe('nearest');
  });

  it('creates one nearest-filtered sRGB texture without mipmaps, lazily and once, and disposes it with the others', () => {
    const before = liveTextureCount();
    setCanvasFactory(() => new PixelCanvas() as never);
    expect(liveTextureCount()).toBe(0);
    const tex = getSharedTexture('friendAtlas');
    expect(tex).not.toBeNull();
    expect(getSharedTexture('friendAtlas')).toBe(tex);
    expect(tex!.minFilter).toBe(NearestFilter);
    expect(tex!.magFilter).toBe(NearestFilter);
    expect(tex!.generateMipmaps).toBe(false);
    expect(tex!.colorSpace).toBe(SRGBColorSpace);
    expect(liveTextureCount()).toBe(1);
    setCanvasFactory(null);
    expect(liveTextureCount()).toBe(0);
    expect(before).toBe(0);
  });
});

class PixelCanvas {
  width = 0;
  height = 0;
  private readonly ctx = new PixelContext();
  getContext(): PixelContext {
    return this.ctx;
  }
}

describe('texture memory (limit 8 MiB = 8,388,608 bytes; RGBA8 = w x h x 4, x 1.33 when mipmapped, nearest and linear x 1)', () => {
  it('counts 256 x 128 x 4 = 131,072 bytes for the atlas and keeps the total under the limit with at least 0.15 MiB to spare', () => {
    expect(textureMemoryBytes(TEXTURE_SPECS.friendAtlas)).toBe(131072);
    const total = totalTextureMemoryBytes();
    expect(TEXTURE_MEMORY_BUDGET_BYTES).toBe(8 * 1024 * 1024);
    expect(total).toBeLessThanOrEqual(TEXTURE_MEMORY_BUDGET_BYTES);
    expect(TEXTURE_MEMORY_BUDGET_BYTES - total).toBeGreaterThanOrEqual(0.15 * 1048576);
    expect(total / 1048576).toBeCloseTo(7.828, 3);
  });
});
