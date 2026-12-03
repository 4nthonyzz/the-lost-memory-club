/**
 * Dead Frequency pixel-art textures (task 3.25). Pure and deterministic: a seeded generator paints a
 * small paletted image, `encodePng` turns it into an indexed PNG (stored deflate, no compression, no
 * canvas, works in Node and in the browser) and `getTexture` returns it as a data URL. Every texture
 * is generated ONCE and cached at module level, never per frame or per render.
 *
 * All colors derive from `presentationConfig.palette` and `buttons.colors`; all sizes and counts come
 * from `presentationConfig.textures`. The reference image is never used.
 */

import type { DfPresentationConfig } from './presentationConfig';

// ---------------------------------------------------------------- colors

export type Rgb = readonly [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const v = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (v === null) return [0, 0, 0];
  const n = parseInt(v[1] as string, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(rgb: Rgb): string {
  return `#${rgb.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/** Linear mix: 0 gives `a`, 1 gives `b`. */
export function mixHex(a: string, b: string, t: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(3))})`;
}

// ---------------------------------------------------------------- image + random

/** A paletted image. `pixels` holds one palette index per pixel, row by row. */
export interface PixelImage {
  readonly width: number;
  readonly height: number;
  /** '#RRGGBB' colors. */
  readonly palette: readonly string[];
  readonly pixels: Uint8Array;
  /** Palette index that is fully transparent, or null. */
  readonly transparentIndex: number | null;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer hash of a lattice point, 0..1. */
function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) >>> 0) % 65536) / 65536;
}

const BAYER4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function makeImage(width: number, height: number, palette: readonly string[], fill: number, transparentIndex: number | null = null) {
  const pixels = new Uint8Array(width * height).fill(fill);
  const set = (x: number, y: number, idx: number): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    pixels[y * width + x] = idx;
  };
  const setWrap = (x: number, y: number, idx: number): void => {
    pixels[((((y % height) + height) % height) * width) + (((x % width) + width) % width)] = idx;
  };
  const get = (x: number, y: number): number => pixels[y * width + x] as number;
  return { image: { width, height, palette, pixels, transparentIndex } as PixelImage, set, setWrap, get };
}

// ---------------------------------------------------------------- generators

/**
 * Wood: a repeatable plank tile. Six browns from the palette, irregular grain (rows of noise bent by two
 * periodic waves), 4x4 ordered dithering, pixel scratches, localized wear, a bevelled plank edge.
 */
export function generateWood(cfg: DfPresentationConfig): PixelImage {
  const { width: W, height: H, scratches, wearPatches } = cfg.textures.wood;
  const p = cfg.palette;
  const pal = [
    mixHex(p.woodDark, '#000000', 0.4),
    p.woodDark,
    mixHex(p.woodDark, p.wood, 0.5),
    p.wood,
    mixHex(p.wood, p.woodLight, 0.5),
    p.woodLight,
  ];
  const rnd = mulberry32(cfg.textures.seed ^ 0x5700d);
  const { image, setWrap, get } = makeImage(W, H, pal, 3);

  const raw = Array.from({ length: H }, () => rnd());
  const row = raw.map((_v, y) => ((raw[(y + H - 1) % H] as number) + 2 * (raw[y] as number) + (raw[(y + 1) % H] as number)) / 4);
  const ph1 = rnd() * Math.PI * 2;
  const ph2 = rnd() * Math.PI * 2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const bend = Math.sin((2 * Math.PI * 2 * x) / W + ph1) * 1.6 + Math.sin((2 * Math.PI * 5 * x) / W + ph2) * 0.7;
      const base = row[(((y + Math.round(bend)) % H) + H) % H] as number;
      const knot = hash2(x >> 3, y >> 2, cfg.textures.seed) < 0.1 ? 0.12 : 0;
      const v = base * 0.8 + 0.1 + knot;
      const dither = ((BAYER4[y & 3] as readonly number[])[x & 3] as number) / 16 - 0.5;
      setWrap(x, y, clamp(Math.floor(v * 5 + 0.5 + dither * 0.7), 1, 4));
    }
  }

  // Pixel scratches: short, slightly broken, sometimes stepping one row.
  for (let i = 0; i < scratches; i++) {
    const x0 = Math.floor(rnd() * W);
    let y = 2 + Math.floor(rnd() * (H - 5));
    const len = 5 + Math.floor(rnd() * 16);
    const idx = rnd() < 0.5 ? 0 : 5;
    for (let j = 0; j < len; j++) {
      if (j === Math.floor(len / 2) && rnd() < 0.5) y += 1;
      if (rnd() > 0.15) setWrap(x0 + j, y, idx);
    }
  }

  // Localized wear: elliptical patches where tones drift and light/dark specks appear.
  for (let i = 0; i < wearPatches; i++) {
    const cx = Math.floor(rnd() * W);
    const cy = 4 + Math.floor(rnd() * (H - 8));
    const rx = 8 + Math.floor(rnd() * 11);
    const ry = 3 + Math.floor(rnd() * 4);
    for (let dy = -ry; dy <= ry; dy++) {
      for (let dx = -rx; dx <= rx; dx++) {
        if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) > 1) continue;
        const r = rnd();
        const x = cx + dx;
        const y = cy + dy;
        const cur = get((((x % W) + W) % W), (((y % H) + H) % H));
        if (r < 0.35) setWrap(x, y, clamp(cur + 1, 1, 5));
        else if (r < 0.5) setWrap(x, y, clamp(cur - 1, 0, 4));
      }
    }
  }

  // Bevelled plank edge with a stepped shadow.
  for (let x = 0; x < W; x++) {
    setWrap(x, 0, 0);
    setWrap(x, 1, 5);
    setWrap(x, H - 2, 1);
    setWrap(x, H - 1, 0);
  }
  return image;
}

/** Metal: aged brass and bronze with brushed rows, hard seams, sparse highlights and worn specks. Tileable. */
export function generateMetal(cfg: DfPresentationConfig): PixelImage {
  const S = cfg.textures.metal.size;
  const m = cfg.palette.metal;
  const pal = [
    mixHex(m, '#000000', 0.6),
    mixHex(m, cfg.palette.woodDark, 0.5),
    mixHex(m, cfg.palette.wood, 0.3),
    m,
    mixHex(m, '#FFFFFF', 0.35),
  ];
  const seed = cfg.textures.seed ^ 0x3e7a1;
  const { image, setWrap } = makeImage(S, S, pal, 3);
  for (let y = 0; y < S; y++) {
    const rowTone = hash2(0, y, seed);
    for (let x = 0; x < S; x++) {
      let idx = rowTone < 0.25 ? 2 : 3;
      const dither = ((BAYER4[y & 3] as readonly number[])[x & 3] as number) / 16;
      if (rowTone > 0.7 && dither < 0.25) idx = 2;
      const r = hash2(x, y, seed + 1);
      if (r < 0.03) idx = 4; // pixel highlight
      else if (r > 0.95) idx = 1; // wear
      else if (r > 0.92 && rowTone < 0.5) idx = 2;
      setWrap(x, y, idx);
    }
  }
  for (let x = 0; x < S; x++) {
    setWrap(x, S - 1, 0); // hard shadow
    setWrap(x, 0, 4); // lit edge
  }
  return image;
}

/** Plastic: aged golden beige with subtle blotches, stepped diagonal highlights and darker dither at the rim. Tileable. */
export function generatePlastic(cfg: DfPresentationConfig): PixelImage {
  const S = cfg.textures.plastic.size;
  const c = cfg.buttons.colors;
  const pal = [c.normalBorder, c.shadow, mixHex(c.normalBackground, c.shadow, 0.3), c.normalBackground, mixHex(c.normalBackground, c.highlight, 0.5), c.highlight];
  const seed = cfg.textures.seed ^ 0x91a57;
  const { image, setWrap } = makeImage(S, S, pal, 3);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const cell = hash2((x >> 2) % (S >> 2), (y >> 2) % (S >> 2), seed);
      let idx = 3;
      if (cell < 0.18) idx = 2;
      else if (cell > 0.86) idx = 4;
      const dither = ((BAYER4[y & 3] as readonly number[])[x & 3] as number) / 16;
      if (idx === 2 && dither > 0.5) idx = 3;
      if ((x + 2 * y) % S === 0 || (x + 2 * y) % S === 1) idx = 5; // stepped highlight
      if (hash2(x, y, seed + 7) > 0.985) idx = 1; // aged speck
      setWrap(x, y, idx);
    }
  }
  return image;
}

/**
 * Speaker grille overlay (transparent where the wood shows): horizontal slots with an inner shadow and a lit
 * lower edge, a bevelled frame, corner screws, pixel dust, scratches and irregular wear blobs.
 */
export function generateGrille(cfg: DfPresentationConfig, width: number, height: number): PixelImage {
  const W = Math.max(16, Math.floor(width));
  const H = Math.max(16, Math.floor(height));
  const g = cfg.textures.grille;
  const p = cfg.palette;
  // 0 transparent, 1 slot deep, 2 slot body, 3 lit edge, 4 dark wood, 5 light wood, 6 metal, 7 dust light, 8 dust dark, 9 screw dark
  const pal = [
    '#000000',
    mixHex(p.background, '#000000', 0.5),
    p.background,
    p.woodLight,
    p.woodDark,
    mixHex(p.woodLight, '#FFFFFF', 0.12),
    p.metal,
    mixHex(p.woodLight, '#FFFFFF', 0.3),
    mixHex(p.woodDark, '#000000', 0.45),
    mixHex(p.metal, '#000000', 0.6),
  ];
  const rnd = mulberry32(cfg.textures.seed ^ 0x6a111e);
  const { image, set, get } = makeImage(W, H, pal, 0, 0);

  // Slots.
  const x0 = g.margin;
  const x1 = W - g.margin;
  for (let top = g.margin; top + g.slotHeight + 1 < H - g.margin; top += g.slotPitch) {
    for (let r = 0; r < g.slotHeight; r++) {
      const idx = r === 0 || r === g.slotHeight - 1 ? 1 : 2;
      for (let x = x0; x < x1; x++) {
        // Round off the slot ends by one pixel.
        if ((r === 0 || r === g.slotHeight - 1) && (x === x0 || x === x1 - 1)) continue;
        set(x, top + r, idx);
      }
    }
    for (let x = x0 + 1; x < x1 - 1; x++) set(x, top + g.slotHeight, 3); // lit lower edge
  }

  // Irregular wear: ragged blobs that erode slots and frame, with a dark body and a lighter rim.
  for (let b = 0; b < g.wearBlobs; b++) {
    const cx = Math.floor(rnd() * W);
    const cy = Math.floor((0.2 + rnd() * 0.65) * H);
    const radius = 5 + rnd() * 7;
    const lobes = Array.from({ length: 12 }, () => 0.55 + rnd() * 0.9);
    const inside = (x: number, y: number): boolean => {
      const dx = x - cx;
      const dy = y - cy;
      const a = Math.atan2(dy, dx) + Math.PI;
      const lobe = lobes[Math.floor((a / (2 * Math.PI)) * 12) % 12] as number;
      return Math.hypot(dx, dy * 1.3) <= radius * lobe;
    };
    for (let y = Math.max(0, cy - 16); y < Math.min(H, cy + 16); y++) {
      for (let x = Math.max(0, cx - 16); x < Math.min(W, cx + 16); x++) {
        if (!inside(x, y)) continue;
        const edge = !inside(x + 1, y) || !inside(x - 1, y) || !inside(x, y + 1) || !inside(x, y - 1);
        set(x, y, edge ? 5 : rnd() < 0.82 ? 4 : 8);
      }
    }
  }

  // Bevelled frame: lit top/left, dark bottom/right, one inner shadow line.
  for (let x = 0; x < W; x++) {
    set(x, 0, 5);
    set(x, 1, 8);
    set(x, H - 1, 4);
    set(x, H - 2, 8);
  }
  for (let y = 0; y < H; y++) {
    set(0, y, 5);
    set(1, y, 8);
    set(W - 1, y, 4);
    set(W - 2, y, 8);
  }
  set(W - 1, 0, 4);
  set(0, H - 1, 5);

  // Visible screws at the four corners: a metal head with a dark outline, a slot and a highlight.
  const screw = (cx: number, cy: number): void => {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) === 2 && Math.abs(dy) === 2) continue;
        const rim = Math.abs(dx) === 2 || Math.abs(dy) === 2;
        set(cx + dx, cy + dy, rim ? 9 : 6);
      }
    }
    for (let dx = -1; dx <= 1; dx++) set(cx + dx, cy, 9); // slot
    set(cx - 1, cy - 1, 7); // highlight
  };
  const inset = 5;
  screw(inset, inset);
  screw(W - 1 - inset, inset);
  screw(inset, H - 1 - inset);
  screw(W - 1 - inset, H - 1 - inset);

  // Scratches: short light diagonal or horizontal lines.
  for (let i = 0; i < g.scratches; i++) {
    let x = 3 + Math.floor(rnd() * (W - 12));
    let y = 3 + Math.floor(rnd() * (H - 8));
    const len = 4 + Math.floor(rnd() * 8);
    const diagonal = rnd() < 0.5;
    for (let j = 0; j < len; j++) {
      if (rnd() > 0.2) set(x, y, 7);
      x += 1;
      if (diagonal && j % 2 === 1) y += 1;
    }
  }

  // Dust: single light and dark specks on filled pixels.
  for (let i = 0; i < g.dust; i++) {
    const x = 2 + Math.floor(rnd() * (W - 4));
    const y = 2 + Math.floor(rnd() * (H - 4));
    const cur = get(x, y);
    set(x, y, cur === 0 ? (rnd() < 0.5 ? 7 : 8) : rnd() < 0.6 ? 7 : 8);
  }
  return image;
}

// ---------------------------------------------------------------- PNG encoding

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = (CRC_TABLE[(c ^ (bytes[i] as number)) & 255] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + (bytes[i] as number)) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function u32(n: number): number[] {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = Array.from(type, (ch) => ch.charCodeAt(0));
  const body = new Uint8Array(4 + data.length);
  body.set(typeBytes, 0);
  body.set(data, 4);
  const out = new Uint8Array(12 + data.length);
  out.set(u32(data.length), 0);
  out.set(body, 4);
  out.set(u32(crc32(body)), 8 + data.length);
  return out;
}

/** Indexed (8-bit palette) PNG using stored deflate blocks. Deterministic. */
export function encodePng(image: PixelImage): Uint8Array {
  const { width, height, palette, pixels, transparentIndex } = image;
  const raw = new Uint8Array(height * (width + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0; // filter: none
    raw.set(pixels.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  }
  const blocks: number[] = [0x78, 0x01];
  for (let off = 0; off < raw.length || off === 0; off += 65535) {
    const len = Math.min(65535, raw.length - off);
    const final = off + len >= raw.length ? 1 : 0;
    blocks.push(final, len & 255, len >> 8, ~len & 255, (~len >> 8) & 255);
    for (let i = 0; i < len; i++) blocks.push(raw[off + i] as number);
    if (final === 1) break;
  }
  blocks.push(...u32(adler32(raw)));

  const plte = new Uint8Array(palette.length * 3);
  palette.forEach((hex, i) => plte.set(hexToRgb(hex), i * 3));
  const parts: Uint8Array[] = [
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', Uint8Array.from([...u32(width), ...u32(height), 8, 3, 0, 0, 0])),
    chunk('PLTE', plte),
  ];
  if (transparentIndex !== null) {
    const trns = new Uint8Array(transparentIndex + 1).fill(255);
    trns[transparentIndex] = 0;
    parts.push(chunk('tRNS', trns));
  }
  parts.push(chunk('IDAT', Uint8Array.from(blocks)), chunk('IEND', new Uint8Array(0)));
  const total = parts.reduce((n, part) => n + part.length, 0);
  const png = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    png.set(part, at);
    at += part.length;
  }
  return png;
}

function toDataUrl(png: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < png.length; i += 0x2000) binary += String.fromCharCode(...png.subarray(i, i + 0x2000));
  return `data:image/png;base64,${btoa(binary)}`;
}

// ---------------------------------------------------------------- cache

export type TextureKind = 'wood' | 'metal' | 'plastic' | 'grille';

export interface Texture {
  readonly kind: TextureKind;
  /** Size in art pixels. */
  readonly width: number;
  readonly height: number;
  readonly url: string;
}

const cache = new Map<string, Texture>();
const byConfig = new WeakMap<object, Map<string, Texture>>();
let generated = 0;

/** How many textures were actually generated since the module loaded (cache hits do not count). */
export function textureGenerationCount(): number {
  return generated;
}

function cacheKey(kind: TextureKind, cfg: DfPresentationConfig, size?: { width: number; height: number }): string {
  const p = cfg.palette;
  const c = cfg.buttons.colors;
  return JSON.stringify([kind, cfg.textures, size ?? null, p.background, p.wood, p.woodDark, p.woodLight, p.metal, c.normalBackground, c.normalBorder, c.highlight, c.shadow]);
}

/**
 * The texture of `kind`, generated on the first call and returned from the cache afterwards. `size` (art
 * pixels) is required for `grille`, whose size follows the layout.
 */
export function getTexture(kind: TextureKind, cfg: DfPresentationConfig, size?: { width: number; height: number }): Texture {
  const sizeKey = size === undefined ? '' : `${size.width}x${size.height}`;
  let local = byConfig.get(cfg);
  if (local === undefined) {
    local = new Map();
    byConfig.set(cfg, local);
  }
  const fast = local.get(`${kind}:${sizeKey}`);
  if (fast !== undefined) return fast;

  const key = cacheKey(kind, cfg, size);
  let tex = cache.get(key);
  if (tex === undefined) {
    let image: PixelImage;
    switch (kind) {
      case 'wood':
        image = generateWood(cfg);
        break;
      case 'metal':
        image = generateMetal(cfg);
        break;
      case 'plastic':
        image = generatePlastic(cfg);
        break;
      case 'grille':
        image = generateGrille(cfg, size?.width ?? 48, size?.height ?? 96);
        break;
    }
    tex = { kind, width: image.width, height: image.height, url: toDataUrl(encodePng(image)) };
    cache.set(key, tex);
    generated += 1;
  }
  local.set(`${kind}:${sizeKey}`, tex);
  return tex;
}
