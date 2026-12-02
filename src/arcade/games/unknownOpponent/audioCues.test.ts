import { describe, expect, it } from 'vitest';

import { envelopePoints } from '../../shared/audio/cues';
import {
  UO_CUE_IDS,
  UO_CUE_VISUALS,
  UO_RECIPES,
  applySpeakerProfile,
  cueEventsBetween,
  recipeFor,
  speakerBandGain,
  unknownOpponentCuesFor,
} from './audioCues';
import type { UoCueId, UoRecipeId } from './audioCues';
import type { UnknownOpponentState } from './config';
import { init } from './engine';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';

function playing(over: Partial<UnknownOpponentState> = {}): UnknownOpponentState {
  return { ...init(1), session: 'playing', ...over };
}

function after(prev: UnknownOpponentState, over: Partial<UnknownOpponentState>): UnknownOpponentState {
  return { ...prev, tick: prev.tick + 1, ...over };
}

const ids = (prev: UnknownOpponentState, next: UnknownOpponentState): UoCueId[] =>
  cueEventsBetween(prev, next).map((e) => e.id);

describe('unknownOpponentCuesFor', () => {
  it('gives no plan for an identical state or a state with no new tick', () => {
    const s = playing();
    expect(unknownOpponentCuesFor(s, s)).toEqual({ cues: [], captions: [] });
    expect(unknownOpponentCuesFor(s, { ...s })).toEqual({ cues: [], captions: [] });
  });

  it('maps player swings by kind', () => {
    const prev = playing();
    const q = after(prev, { player: { ...prev.player, mode: 'windup', attack: { id: 1, kind: 'quick', resolved: false } } });
    const h = after(prev, { player: { ...prev.player, mode: 'windup', attack: { id: 1, kind: 'heavy', resolved: false } } });
    expect(unknownOpponentCuesFor(prev, q).cues).toEqual(['swingQuick']);
    expect(unknownOpponentCuesFor(prev, h).cues).toEqual(['swingHeavy']);
    // The same attack instance on the next tick does not repeat the sound.
    expect(unknownOpponentCuesFor(q, after(q, {})).cues).toEqual([]);
  });

  it('maps an enemy windup to a distinct telegraph per kind', () => {
    const prev = playing();
    const q = after(prev, { enemy: { ...prev.enemy, mode: 'windup', attack: { id: 2, kind: 'quick', resolved: false } } });
    const h = after(prev, { enemy: { ...prev.enemy, mode: 'windup', attack: { id: 2, kind: 'heavy', resolved: false } } });
    expect(unknownOpponentCuesFor(prev, q).cues).toEqual(['telegraphQuick']);
    expect(unknownOpponentCuesFor(prev, h).cues).toEqual(['telegraphHeavy']);
  });

  it('maps hits: impact with caption, block with caption, and chip', () => {
    const prev = playing();
    const hit = after(prev, { lastHitEvents: [{ target: 'player', kind: 'quick', blocked: false }, { target: 'enemy', kind: 'quick', blocked: false }] });
    const plan = unknownOpponentCuesFor(prev, hit);
    expect(plan.cues).toEqual(['impact']);
    expect(plan.captions).toEqual([{ id: 'impact', text: '[impact]' }]);
    const blocked = after(prev, { lastHitEvents: [{ target: 'enemy', kind: 'quick', blocked: true }] });
    expect(unknownOpponentCuesFor(prev, blocked)).toEqual({ cues: ['blocked'], captions: [{ id: 'block', text: '[block]' }] });
    const chip = after(prev, { lastHitEvents: [{ target: 'enemy', kind: 'heavy', blocked: true }] });
    expect(unknownOpponentCuesFor(prev, chip).cues).toEqual(['chip']);
  });

  it('maps the transition sting, the reveal drone with [whispers], victory and defeat', () => {
    const prev = playing();
    expect(unknownOpponentCuesFor(prev, after(prev, { transition: { remaining: 60 } })).cues).toEqual(['phaseSting']);
    const reveal = unknownOpponentCuesFor(prev, after(prev, { reveal: { started: true, remaining: 180, complete: false } }));
    expect(reveal.cues).toEqual(['revealDrone']);
    expect(reveal.captions).toEqual([
      { id: 'transform', text: '[transformation]' },
      { id: 'whispers', text: '[whispers]' },
    ]);
    expect(unknownOpponentCuesFor(prev, after(prev, { session: 'won' })).cues).toContain('victory');
    expect(unknownOpponentCuesFor(prev, after(prev, { session: 'lost' })).cues).toContain('defeat');
  });
});

describe('cueEventsBetween', () => {
  it('maps quick and heavy attack commits by new attack instance id', () => {
    const prev = playing();
    const q = after(prev, { player: { ...prev.player, mode: 'windup', attack: { id: 1, kind: 'quick', resolved: false } } });
    const h = after(prev, { player: { ...prev.player, mode: 'windup', attack: { id: 1, kind: 'heavy', resolved: false } } });
    expect(ids(prev, q)).toEqual(['quick']);
    expect(ids(prev, h)).toEqual(['heavy']);
    expect(ids(q, after(q, {}))).toEqual([]);
  });

  it('maps hit, blocked, and counterHit (a counter replaces the plain impact)', () => {
    const prev = playing();
    expect(ids(prev, after(prev, { lastHitEvents: [{ target: 'player', kind: 'quick', blocked: false }] }))).toEqual(['hit']);
    expect(ids(prev, after(prev, { lastHitEvents: [{ target: 'player', kind: 'quick', blocked: true }] }))).toEqual(['blocked']);
    const counter = after(prev, {
      lastHitEvents: [{ target: 'enemy', kind: 'quick', blocked: false }],
      stats: { ...prev.stats, counterHits: 1 },
    });
    expect(ids(prev, counter)).toEqual(['counterHit']);
  });

  it('maps jump and land from the airborne flag', () => {
    const prev = playing();
    const up = after(prev, { player: { ...prev.player, airborne: true, y: 90 } });
    expect(ids(prev, up)).toEqual(['jump']);
    expect(ids(up, after(up, {}))).toEqual([]);
    expect(ids(up, after(up, { player: { ...up.player, airborne: false, y: 0 } }))).toEqual(['land']);
  });

  it('maps a LOW dodge and a counter window opening', () => {
    const prev = playing();
    expect(ids(prev, after(prev, { stats: { ...prev.stats, lowDodges: 1 } }))).toEqual(['lowDodge']);
    const ready = after(prev, { counterTicksLeft: 60 });
    expect(ids(prev, ready)).toEqual(['counterReady']);
    // A window that was already open does not repeat the cue.
    expect(ids(ready, after(ready, { counterTicksLeft: 59 }))).toEqual([]);
  });

  it('maps an enemy telegraph with its category and caption', () => {
    const prev = playing();
    const attack = { id: 3, kind: 'heavy' as const, resolved: false };
    const low = after(prev, {
      enemy: { ...prev.enemy, mode: 'windup', attack: { ...attack, spec: { category: 'low', kind: 'heavy', damage: 8, range: 90, bandMin: 0, bandMax: 24, windup: 28, active: 6, recovery: 36, hitStun: 18 } } },
    });
    const ev = cueEventsBetween(prev, low);
    expect(ev).toHaveLength(1);
    expect(ev[0].id).toBe('telegraph');
    expect(ev[0].category).toBe('low');
    expect(ev[0].recipe).toBe('telegraphLow');
    expect(ev[0].caption?.text).toBe('[enemy attack: LOW]');
    // Without a resolved spec the category falls back to the config (heavy is STANDARD).
    const std = after(prev, { enemy: { ...prev.enemy, mode: 'windup', attack } });
    expect(cueEventsBetween(prev, std)[0].category).toBe('standard');
  });

  it('maps transform for a transition and for the reveal, and victory and defeat on status change', () => {
    const prev = playing();
    expect(ids(prev, after(prev, { transition: { remaining: 90 } }))).toEqual(['transform']);
    expect(ids(prev, after(prev, { reveal: { started: true, remaining: 180, complete: false } }))).toEqual(['transform']);
    expect(ids(prev, after(prev, { session: 'won' }))).toEqual(['victory']);
    expect(ids(prev, after(prev, { session: 'lost' }))).toEqual(['defeat']);
    const won = after(prev, { session: 'won' });
    expect(ids(won, after(won, {}))).toEqual([]);
  });

  it('never mutates its inputs', () => {
    const prev = playing();
    const next = after(prev, { lastHitEvents: [{ target: 'player', kind: 'heavy', blocked: false }], counterTicksLeft: 10 });
    const a = JSON.stringify(prev);
    const b = JSON.stringify(next);
    cueEventsBetween(prev, next);
    expect(JSON.stringify(prev)).toBe(a);
    expect(JSON.stringify(next)).toBe(b);
  });

  it('gives every cue id a visual equivalent and every event a caption or a visual', () => {
    for (const id of UO_CUE_IDS) expect(UO_CUE_VISUALS[id].length).toBeGreaterThan(0);
    expect(Object.keys(UO_CUE_VISUALS).sort()).toEqual([...UO_CUE_IDS].sort());
  });
});

describe('recipes', () => {
  const recipeIds = Object.keys(UO_RECIPES) as UoRecipeId[];

  it('are distinct', () => {
    expect(new Set(recipeIds.map((i) => UO_RECIPES[i].id)).size).toBe(recipeIds.length);
    const sig = (i: UoRecipeId) => JSON.stringify(UO_RECIPES[i].layers);
    expect(new Set(recipeIds.map(sig)).size).toBe(recipeIds.length);
    expect(sig('telegraphQuick')).not.toBe(sig('telegraphHeavy'));
    expect(sig('telegraphLow')).not.toBe(sig('telegraphHigh'));
  });

  it('have envelopes from 0 to 0, peak within the cue ceiling, and layers inside the cue', () => {
    for (const id of recipeIds) {
      const r = UO_RECIPES[id];
      for (const layer of r.layers) {
        const pts = envelopePoints(layer);
        expect(pts[0].value).toBe(0);
        expect(pts[pts.length - 1].value).toBe(0);
        expect(Math.max(...pts.map((p) => p.value))).toBeLessThanOrEqual(0.5);
        expect(layer.startMs + layer.durationMs).toBeLessThanOrEqual(r.durationMs);
      }
    }
  });

  it('cover every cue id with a recipe', () => {
    for (const id of ['jump', 'land', 'lowDodge', 'counterReady', 'counterHit', 'telegraphLow', 'telegraphHigh'] as UoRecipeId[]) {
      expect(UO_RECIPES[id]).toBeDefined();
    }
  });

  it('drop detuned voices with reduced distortion', () => {
    const full = recipeFor('phaseSting', { reducedDistortion: false });
    const reduced = recipeFor('phaseSting', { reducedDistortion: true });
    expect(reduced.layers.length).toBeLessThan(full.layers.length);
    expect(recipeFor('counterHit', { reducedDistortion: true }).layers.length).toBeLessThan(UO_RECIPES.counterHit.layers.length);
  });
});

describe('arcade speaker profile (task 4.34)', () => {
  const bands = UO_PRESENTATION_CONFIG.audioSamples.speaker.phases;

  it('clamps cue tones and noise into the band and keeps the recipe id and levels', () => {
    const band = bands.entity;
    for (const id of Object.keys(UO_RECIPES) as UoRecipeId[]) {
      const base = UO_RECIPES[id];
      const shaped = applySpeakerProfile(base, band, 'cue');
      expect(shaped.id).toBe(base.id);
      expect(shaped.layers).toHaveLength(base.layers.length);
      shaped.layers.forEach((layer, i) => {
        expect(layer.peak).toBe(base.layers[i].peak);
        if (layer.kind === 'tone') {
          for (const hz of [layer.startHz, layer.endHz]) {
            expect(hz).toBeGreaterThanOrEqual(band.highpassHz);
            expect(hz).toBeLessThanOrEqual(band.lowpassHz);
          }
        } else {
          expect(layer.filterHz).toBeGreaterThanOrEqual(band.highpassHz);
          expect(layer.filterHz).toBeLessThanOrEqual(band.lowpassHz);
        }
      });
    }
  });

  it('thins out low music layers without changing pitch, and never raises a level', () => {
    const band = bands.entity;
    const deep = { id: 'deep', durationMs: 1000, layers: [{ kind: 'tone' as const, wave: 'sine' as const, startHz: 55, endHz: 55, startMs: 0, durationMs: 1000, peak: 0.4, attackMs: 100, releaseMs: 100 }] };
    const shaped = applySpeakerProfile(deep, band, 'music');
    const layer = shaped.layers[0];
    expect(layer.kind === 'tone' && layer.startHz).toBe(55);
    expect(layer.peak).toBeLessThan(0.4 * 0.1);
    expect(speakerBandGain(1000, band)).toBeGreaterThan(0.9);
    expect(speakerBandGain(1000, band)).toBeLessThanOrEqual(1);
  });

  it('narrows the band phase by phase', () => {
    expect(bands.stranger.highpassHz).toBeLessThan(bands.reflection.highpassHz);
    expect(bands.stranger.lowpassHz).toBeGreaterThan(bands.reflection.lowpassHz);
  });
});
