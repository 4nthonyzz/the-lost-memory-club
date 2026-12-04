import { describe, expect, it } from 'vitest';
import { MAX_DEVICE_PIXEL_RATIO, WORLD_DPR_RANGE } from './renderSettings';

/**
 * world-frame-pacing-polish task 1.2 (Requirements 1.1 to 1.4).
 * Source text is read with Vite's import.meta.glob ?raw (no Node typings).
 */
const sources = import.meta.glob(['../**/*.tsx', '!../**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const ENTRIES = Object.entries(sources);

describe('render settings', () => {
  it('caps the device pixel ratio at 1.5', () => {
    expect(MAX_DEVICE_PIXEL_RATIO).toBe(1.5);
    expect(WORLD_DPR_RANGE).toEqual([1, 1.5]);
  });

  it('scans the world sources', () => {
    expect(ENTRIES.length).toBeGreaterThan(0);
    expect(ENTRIES.some(([path]) => path.endsWith('/WorldCanvas.tsx'))).toBe(true);
  });

  it('has exactly one <Canvas> with a dpr prop, in WorldCanvas.tsx, using WORLD_DPR_RANGE', () => {
    const canvases = ENTRIES.flatMap(([path, text]) =>
      [...text.matchAll(/<Canvas\b[^>]*?(?:\/>|>)/gs)].map((m) => ({ path, tag: m[0] })),
    );
    expect(canvases).toHaveLength(1);
    const [canvas] = canvases;
    expect(canvas.path.endsWith('/WorldCanvas.tsx')).toBe(true);
    expect(canvas.tag.match(/\bdpr=/g)).toHaveLength(1);
    expect(canvas.tag).toContain('dpr={WORLD_DPR_RANGE}');
    expect(canvas.tag).toContain('shadows={false}');
  });
});
