import { describe, expect, it } from 'vitest';
import {
  encodePng,
  generateGrille,
  generateMetal,
  generatePlastic,
  generateWood,
  getTexture,
  hexToRgb,
  mixHex,
  textureGenerationCount,
  type PixelImage,
} from './pixelTextures';
import { DF_PRESENTATION_CONFIG as CFG, type DfPresentationConfig } from './presentationConfig';

const same = (a: PixelImage, b: PixelImage): boolean =>
  a.width === b.width && a.height === b.height && a.palette.join() === b.palette.join() && a.pixels.join() === b.pixels.join();

const used = (img: PixelImage): number => new Set(img.pixels).size;

describe('pixel textures', () => {
  it('generates deterministic images: the same config gives the same pixels twice', () => {
    expect(same(generateWood(CFG), generateWood(CFG))).toBe(true);
    expect(same(generateMetal(CFG), generateMetal(CFG))).toBe(true);
    expect(same(generatePlastic(CFG), generatePlastic(CFG))).toBe(true);
    expect(same(generateGrille(CFG, 57, 139), generateGrille(CFG, 57, 139))).toBe(true);
    const reseeded = { ...CFG, textures: { ...CFG.textures, seed: CFG.textures.seed + 1 } } as DfPresentationConfig;
    expect(same(generateWood(CFG), generateWood(reseeded))).toBe(false);
  });

  it('wood is a 128 x 64 tile of 4 to 6 browns derived from the palette', () => {
    const wood = generateWood(CFG);
    expect([wood.width, wood.height]).toEqual([128, 64]);
    expect(wood.palette.length).toBeGreaterThanOrEqual(4);
    expect(wood.palette.length).toBeLessThanOrEqual(6);
    expect(wood.palette).toContain(CFG.palette.wood);
    expect(wood.palette).toContain(CFG.palette.woodDark);
    expect(wood.palette).toContain(CFG.palette.woodLight);
    // Every browns is brownish: red >= green >= blue.
    for (const hex of wood.palette) {
      const [r, g, b] = hexToRgb(hex);
      expect(r >= g && g >= b, hex).toBe(true);
    }
    expect(used(wood)).toBeGreaterThanOrEqual(4);
    // Irregular grain: rows are not all identical.
    const rows = new Set<string>();
    for (let y = 0; y < wood.height; y++) rows.add(wood.pixels.slice(y * wood.width, (y + 1) * wood.width).join());
    expect(rows.size).toBeGreaterThan(wood.height / 2);
    // Bevelled plank edge: the top row is the darkest tone and the next row the lightest.
    expect(new Set(wood.pixels.slice(0, wood.width))).toEqual(new Set([0]));
    expect(new Set(wood.pixels.slice(wood.width, 2 * wood.width))).toEqual(new Set([5]));
  });

  it('metal and plastic use their own tones and stay small tiles', () => {
    const metal = generateMetal(CFG);
    const plastic = generatePlastic(CFG);
    expect([metal.width, metal.height]).toEqual([32, 32]);
    expect([plastic.width, plastic.height]).toEqual([32, 32]);
    expect(metal.palette).toContain(CFG.palette.metal);
    expect(plastic.palette).toContain(CFG.buttons.colors.normalBackground);
    expect(plastic.palette).toContain(CFG.buttons.colors.highlight);
    expect(used(metal)).toBeGreaterThanOrEqual(3);
    expect(used(plastic)).toBeGreaterThanOrEqual(3);
  });

  it('the grille has transparent wood gaps, dark slots and lit edges', () => {
    const g = generateGrille(CFG, 57, 139);
    expect([g.width, g.height]).toEqual([57, 139]);
    expect(g.transparentIndex).toBe(0);
    expect(g.pixels.includes(0)).toBe(true);
    expect(g.pixels.includes(1)).toBe(true); // slot shadow
    expect(g.pixels.includes(3)).toBe(true); // lit edge
    expect(g.pixels.includes(6)).toBe(true); // screw metal
  });

  it('encodes a valid indexed PNG (signature, IHDR size, IEND)', () => {
    const png = encodePng(generateMetal(CFG));
    expect(Array.from(png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(String.fromCharCode(...png.slice(12, 16))).toBe('IHDR');
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([32, 32]);
    expect(png[24]).toBe(8); // bit depth
    expect(png[25]).toBe(3); // indexed color
    expect(String.fromCharCode(...png.slice(png.length - 8, png.length - 4))).toBe('IEND');
    expect(Array.from(encodePng(generateMetal(CFG)))).toEqual(Array.from(png));
  });

  it('generates each texture once and serves it from the cache afterwards', () => {
    // A unique palette makes sure these textures are not cached by an earlier test.
    const cfg = { ...CFG, palette: { ...CFG.palette, wood: '#654323' } } as DfPresentationConfig;
    const before = textureGenerationCount();
    const a = getTexture('wood', cfg);
    expect(textureGenerationCount()).toBe(before + 1);
    const b = getTexture('wood', cfg);
    expect(b).toBe(a);
    expect(a.url).toMatch(/^data:image\/png;base64,/);
    expect(textureGenerationCount()).toBe(before + 1);
    // A structurally equal copy of the config also hits the cache.
    const copy = { ...cfg } as DfPresentationConfig;
    expect(getTexture('wood', copy).url).toBe(a.url);
    expect(textureGenerationCount()).toBe(before + 1);
    // Another kind or another grille size is a new texture, but only once.
    getTexture('metal', cfg);
    getTexture('metal', cfg);
    getTexture('grille', cfg, { width: 40, height: 80 });
    getTexture('grille', cfg, { width: 40, height: 80 });
    expect(textureGenerationCount()).toBe(before + 3);
  });

  it('mixes colors linearly', () => {
    expect(mixHex('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mixHex('#102030', '#102030', 0.7)).toBe('#102030');
  });
});
