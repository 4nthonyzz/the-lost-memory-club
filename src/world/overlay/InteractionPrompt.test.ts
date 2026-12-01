// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { DEAD_FREQUENCY_GAME_ID, SHADOW_FIGHT_GAME_ID, SNAKE_GAME_ID } from '../../core/contracts';
import { COLLIDERS, INTERACTABLE_DEFS, STATION_DEFS } from '../layout/roomLayout';
import { INTERACTION_CONE_DEG, PLAYER_RADIUS } from '../logic/constants';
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

describe('cabinet rescue-status line (rescue-status 2.10)', () => {
  const arcade = STATION_DEFS.filter((s) => s.id === 'arcade');
  const lines = {
    [SNAKE_GAME_ID]: 'Memory recovered \u2014 Maya rescued',
    [SHADOW_FIGHT_GAME_ID]: 'Leo \u2014 Not yet rescued',
    [DEAD_FREQUENCY_GAME_ID]: 'Sam \u2014 Locked: win LAST EXIT / SHADOW FIGHT first',
  };
  const expectedFor = { snake: lines[SNAKE_GAME_ID], maze: lines[SHADOW_FIGHT_GAME_ID], frequency: lines[DEAD_FREQUENCY_GAME_ID] } as const;
  const esLines = {
    [SNAKE_GAME_ID]: 'Recuerdo recuperado \u2014 Maya rescatada',
    [SHADOW_FIGHT_GAME_ID]: 'Leo \u2014 A\u00fan sin rescatar',
    [DEAD_FREQUENCY_GAME_ID]: 'Sam \u2014 Bloqueado: gana primero LAST EXIT / SHADOW FIGHT',
  };

  it('has three arcade cabinets with a game theme', () => {
    expect(arcade.map((s) => s.arcadeGame).sort()).toEqual(['frequency', 'maze', 'snake']);
  });

  it('renders the line for each cabinet target under the prompt, in the supplied language', () => {
    for (const station of arcade) {
      const kind = station.arcadeGame!;
      const target = { type: 'station' as const, station };
      const en = render(createElement(InteractionPrompt, { target, language: 'en', cabinetStatusLines: lines }));
      expect(en.container.querySelector('.world-prompt')?.textContent).toBe(PROMPT_TEXT.arcade);
      expect(en.container.querySelector('.world-prompt-status')?.textContent).toBe(expectedFor[kind]);
      en.unmount();
      const es = render(createElement(InteractionPrompt, { target, language: 'es', cabinetStatusLines: esLines }));
      const key = kind === 'snake' ? SNAKE_GAME_ID : kind === 'maze' ? SHADOW_FIGHT_GAME_ID : DEAD_FREQUENCY_GAME_ID;
      expect(es.container.querySelector('.world-prompt-status')?.textContent).toBe(esLines[key]);
      es.unmount();
    }
  });

  it('renders no status line when the prop is absent or the target is not a cabinet', () => {
    const station = arcade[0]!;
    const target = { type: 'station' as const, station };
    const absent = render(createElement(InteractionPrompt, { target }));
    expect(absent.container.querySelector('.world-prompt-status')).toBeNull();
    expect(absent.container.querySelector('.world-prompt')?.textContent).toBe(PROMPT_TEXT.arcade);
    absent.unmount();
    const vhs = STATION_DEFS.find((s) => s.id === 'vhs')!;
    const other = render(createElement(InteractionPrompt, { target: { type: 'station' as const, station: vhs }, cabinetStatusLines: lines }));
    expect(other.container.querySelector('.world-prompt-status')).toBeNull();
    other.unmount();
    const none = render(createElement(InteractionPrompt, { target: null, cabinetStatusLines: lines }));
    expect(none.container.querySelector('.world-prompt-status')).toBeNull();
  });
});

describe('CRT and VCR resolve to the same station (Property 14)', () => {
  it('every eligible pose aimed at the CRT or the VCR targets the VHS station', () => {
    const vhs = STATION_DEFS.find((s) => s.id === 'vhs')!;
    const c = vhs.collider;
    const cx = (c.minX + c.maxX) / 2;
    const vcrX = cx - 0.405; // VCR deck centre in the left bay of the console (modelDetail.vcrDeckParts)
    const crtX = cx; // television on the console top
    const faceZ = c.maxZ;
    const r = PLAYER_RADIUS;
    const inside = (x: number, z: number, b: Aabb) => x >= b.minX - r && x <= b.maxX + r && z >= b.minZ - r && z <= b.maxZ + r;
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
