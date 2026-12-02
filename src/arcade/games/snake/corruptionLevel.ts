/**
 * Snake Corruption_Level (pure). Level = fragments collected * 10, clamped to
 * 0..100. Fragments never decrease within a run, so the level never
 * decreases; a fresh `init` (retry) has 0 fragments and gives level 0.
 *
 * The engine takes no corruption parameter, so the level cannot feed back
 * into gameplay.
 */

import { clampLevel } from '../../shared/corruption/corruption';
import type { SnakeState } from './config';

export const CORRUPTION_PER_FRAGMENT = 10;

export function snakeCorruptionLevel(source: Pick<SnakeState, 'fragments'> | number): number {
  const fragments = typeof source === 'number' ? source : source.fragments;
  return clampLevel(fragments * CORRUPTION_PER_FRAGMENT);
}
