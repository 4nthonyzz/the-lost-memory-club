import { describe, expect, it } from 'vitest';
import { PROCEDURAL_DEFAULT_MS, proceduralHorrorLevel, proceduralHorrorRecipe, recipePeak } from './horrorRecipes';
import { DF_PRESENTATION_CONFIG, DF_SFX_IDS, type DfHorrorId } from './presentationConfig';

const IDS: readonly DfHorrorId[] = [...DF_SFX_IDS, 'ambient-whisper'];
const SCOPE_MAX = 0.3;

describe('procedural horror recipes (Block 08-B)', () => {
  it('gives every horror, scene and finale id a non-empty, bounded recipe', () => {
    for (const id of IDS) {
      const recipe = proceduralHorrorRecipe(id);
      expect(recipe, id).not.toBeNull();
      expect(recipe!.layers.length).toBeGreaterThan(0);
      expect(recipe!.durationMs).toBeGreaterThanOrEqual(PROCEDURAL_DEFAULT_MS[id]);
      for (const layer of recipe!.layers) {
        expect(layer.peak).toBeGreaterThan(0);
        expect(layer.peak).toBeLessThanOrEqual(1);
        expect(layer.startMs).toBeLessThan(recipe!.durationMs);
      }
    }
  });

  it('follows the requested scene segment length (the original scene timing)', () => {
    for (const round of [2, 3, 4, 5] as const) {
      for (const step of DF_PRESENTATION_CONFIG.narrative.scenes[round]) {
        if (step.durationMs <= 0) continue;
        const recipe = proceduralHorrorRecipe(step.id, step.durationMs)!;
        expect(recipe.durationMs).toBeGreaterThanOrEqual(step.durationMs);
        expect(recipe.durationMs).toBeLessThan(step.durationMs + 400);
      }
    }
  });

  it('is deterministic', () => {
    for (const id of IDS) expect(proceduralHorrorRecipe(id, 2500)).toEqual(proceduralHorrorRecipe(id, 2500));
  });

  it('keeps the original level progression: louder sample gains give louder levels, ducked events are quieter, 0 is silent', () => {
    const recipe = proceduralHorrorRecipe('breathing')!;
    const full = proceduralHorrorLevel('breathing', recipe, 0.11, SCOPE_MAX);
    const ducked = proceduralHorrorLevel('breathing', recipe, 0.11 * DF_PRESENTATION_CONFIG.horror.narrativeDuckGain, SCOPE_MAX);
    expect(full).toBeGreaterThan(0);
    expect(ducked).toBeLessThan(full);
    expect(proceduralHorrorLevel('breathing', recipe, 0, SCOPE_MAX)).toBe(0);
    expect(proceduralHorrorLevel('breathing', recipe, 10, SCOPE_MAX)).toBe(1);
    expect(recipePeak(recipe)).toBeGreaterThan(0);
  });

  it('is clearly audible at the configured gains (not a near-silent level)', () => {
    for (const id of IDS) {
      const recipe = proceduralHorrorRecipe(id)!;
      const level = proceduralHorrorLevel(id, recipe, DF_PRESENTATION_CONFIG.audio.gains[id], SCOPE_MAX);
      expect(level, id).toBeGreaterThan(0.3);
    }
  });
});
