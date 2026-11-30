// @vitest-environment node
/**
 * Premerge-polish task 7.4: the renderer places every pickup from PICKUP_PLACEMENT, flush on its surface.
 * Props.tsx needs WebGL, so the pure helpers it calls are checked here and its source is checked for the old tables.
 */
import { describe, expect, it } from 'vitest';
import { PICKUP_PLACEMENT, TAPE_RENDER_HEIGHT, TOKEN_RENDER_HEIGHT, type PickupId } from '../layout/roomLayout';
import { pickupRenderPosition, tapeRenderScale } from './pickupRender';
import propsSource from './Props.tsx?raw';

const IDS = Object.keys(PICKUP_PLACEMENT) as PickupId[];
const TAPES = IDS.filter((id) => id.startsWith('tape-'));

describe('pickup render placement', () => {
  it('centres each pickup on its footprint with the bottom face on the surface top', () => {
    for (const id of IDS) {
      const pl = PICKUP_PLACEMENT[id];
      const h = id.startsWith('tape-') ? TAPE_RENDER_HEIGHT : TOKEN_RENDER_HEIGHT;
      const [x, y, z] = pickupRenderPosition(id);
      expect(x).toBeCloseTo((pl.box.minX + pl.box.maxX) / 2, 9);
      expect(z).toBeCloseTo((pl.box.minZ + pl.box.maxZ) / 2, 9);
      expect(y - h / 2).toBeCloseTo(pl.bottomY, 9);
      expect(y + h / 2).toBeCloseTo(pl.topY, 9);
    }
  });

  it('scales each tape to its table footprint and thickness', () => {
    for (const id of TAPES as PickupId[]) {
      const b = PICKUP_PLACEMENT[id].box;
      const [sx, sz, t] = tapeRenderScale(id);
      expect(sx).toBeCloseTo(b.maxX - b.minX, 9);
      expect(sz).toBeCloseTo(b.maxZ - b.minZ, 9);
      expect(t).toBe(TAPE_RENDER_HEIGHT);
    }
  });

  it('keeps the old hard-coded position tables out of Props.tsx', () => {
    expect(propsSource).not.toMatch(/TOKEN_POSITIONS|TAPE_POSITIONS/);
    expect(propsSource).toContain('pickupRenderPosition(');
  });
});
