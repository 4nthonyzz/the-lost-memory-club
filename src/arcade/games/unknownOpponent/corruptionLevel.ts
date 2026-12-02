/**
 * Unknown Opponent Corruption_Level (pure). The level equals the enemy health lost:
 * `clampLevel(100 - enemyHealth)` (Req 12.3, design "Corruption_System" table).
 *
 * Monotonic: enemy health never increases inside a run (damage only subtracts, phase clamps only
 * raise a would-be lower value to a boundary that is still at or below the previous health, the
 * Enemy_Block and the Reveal_Event never heal), so the level never decreases (Req 12.5, 12.6).
 * A retry is a fresh `init`, whose enemy health is 100, so the level resets to 0 (Req 12.7).
 * The engine takes no corruption parameter, so the level cannot feed back into gameplay.
 *
 * Accepted sources: the enemy health as a number, or any state-like object with `enemy.health`.
 */

import { clampLevel } from '../../shared/corruption/corruption';
import { MAX_HEALTH } from './config';
import type { UnknownOpponentState } from './config';

export function unknownOpponentCorruptionLevel(
  source: { enemy: Pick<UnknownOpponentState['enemy'], 'health'> } | number,
): number {
  const health = typeof source === 'number' ? source : source.enemy.health;
  return clampLevel(MAX_HEALTH - health);
}
