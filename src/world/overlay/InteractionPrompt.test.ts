// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { COLLIDERS, INTERACTABLE_DEFS, STATION_DEFS } from '../layout/roomLayout';
import { INTERACTION_CONE_DEG } from '../logic/constants';
import { selectInteractionStation, selectInteractionTargetAll } from '../logic/targeting';
import type { Aabb } from '../worldTypes';
import { InteractionPrompt, PROMPT_TEXT } from './InteractionPrompt';

afterEach(cleanup);

const EN = '[E] / [F] Use TV & VCR';
const ES = '[E] / [F] Usar TV y VCR';

describe('unified VHS prompt (Property 15)', () => {
  it('shows the same text for the CRT and VCR in every language and collection state', () => {
    expect(PROMPT_TEXT.vhs).toBe(EN);
    const station = STATION_DEFS.find((s) => s.id === 'vhs')!;
    const targets = [station.id, { type: 'station' as const, station }];
    const lamps = [
      { 'desk-lamp-left': true, 'desk-lamp-right': true },
      { 'desk-lamp-left': false, 'desk-lamp-right': false },
    ];
    const tracks = [null, 0, 2];
    const violations: string[] = [];
    for (const [language, expected] of [['en', EN], ['es', ES]] as const) {
      for (const target of targets) {
        for (const lampOn of lamps) {
          for (const playingTrack of tracks) {
            const { container, unmount } = render(
              createElement(InteractionPrompt, { target, lampOn, playingTrack, language }),
            );
            const text = container.querySelector('.world-prompt')?.textContent;
            if (text !== expected) violations.push(`${language}/${typeof target}/${playingTrack}: ${text}`);
            unmount();
          }
        }
      }
    }
    expect(violations).toEqual([]);
  }, 30000);
});

describe('CRT and VCR resolve to the same station (Property 14)', () => {
  it('every eligible pose aimed at the CRT or the VCR targets the VHS station', () => {
    const vhs = STATION_DEFS.find((s) => s.id === 'vhs')!;
    const c = vhs.collider;
    const cx = (c.minX + c.maxX) / 2;
    const vcrX = cx - 0.405; // VCR deck centre in the left bay of the console (modelDetail.vcrDeckParts)
    const crtX = cx; // television on the console top
    const faceZ = c.maxZ;
    const inside = (x: number, z: number, b: Aabb) => x >= b.minX - 0.28 && x <= b.maxX + 0.28 && z >= b.minZ - 0.28 && z <= b.maxZ + 0.28;
    const cone = (INTERACTION_CONE_DEG * Math.PI) / 180;
    const violations: string[] = [];
    let eligible = 0;
    for (let x = -1.6; x <= 1.6 + 1e-9; x += 0.2) {
      for (let z = faceZ + 0.4; z <= faceZ + 1.9 + 1e-9; z += 0.15) {
        if (COLLIDERS.some((b) => inside(x, z, b))) continue;
        const pos = { x, z };
        const aimAt = (tx: number) => Math.atan2(-(tx - x), -(faceZ - z));
        const crtYaw = aimAt(crtX);
        const vcrYaw = aimAt(vcrX);
        // Eligible: the station anchor is in range and within the cone for both aim points, so both views are valid.
        const stationOnly = (yaw: number) => selectInteractionStation(pos, yaw, STATION_DEFS, COLLIDERS)?.id ?? null;
        if (stationOnly(crtYaw) !== 'vhs' || stationOnly(vcrYaw) !== 'vhs') continue;
        const crt = selectInteractionTargetAll(pos, crtYaw, STATION_DEFS, INTERACTABLE_DEFS, COLLIDERS);
        const vcr = selectInteractionTargetAll(pos, vcrYaw, STATION_DEFS, INTERACTABLE_DEFS, COLLIDERS);
        // A collectible prop aimed at from this pose keeps priority (Requirement 5.13), so the pose is not eligible.
        if (crt?.type === 'prop' || vcr?.type === 'prop') continue;
        eligible++;
        const crtId = crt ? crt.station.id : 'none';
        const vcrId = vcr ? vcr.station.id : 'none';
        if (crtId !== 'vhs' || vcrId !== 'vhs') violations.push(`(${x.toFixed(2)}, ${z.toFixed(2)}) crt=${crtId} vcr=${vcrId}`);
      }
    }
    expect(cone).toBeGreaterThan(0);
    expect(eligible).toBeGreaterThan(20);
    expect(violations).toEqual([]);
  }, 30000);
});
