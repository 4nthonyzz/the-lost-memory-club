/**
 * Dead Frequency Corruption_Level (pure). The level is a function of the number of completed
 * rounds only: 0, 10, 25, 45, 70, 100 for 0 to 5 completed rounds (Req 12.4), read from
 * `DeadFrequencyConfig.corruptionByCompletedRounds` and clamped to 0..100.
 *
 * A round is completed once its points are awarded, and awards are never revoked within a run,
 * so the level never decreases. A fresh `init` (retry) has no awarded rounds and gives level 0.
 * The engine takes no corruption parameter, so the level cannot feed back into gameplay.
 *
 * Accepted sources:
 *   - a number: the completed round count (floored, clamped to 0..5, NaN counts as 0);
 *   - a state-like object with `pointsAwarded` (DeadFrequencyState.pointsAwarded, index = round - 1):
 *     the completed count is the number of `true` entries.
 */

import { clampLevel } from '../../shared/corruption/corruption';
import { DEFAULT_DEAD_FREQUENCY_CONFIG } from './config';
import type { DeadFrequencyConfig, DeadFrequencyState } from './config';

export const MAX_COMPLETED_ROUNDS = 5;

/** Number of completed rounds (0..5) for a count or a state-like object. */
export function completedRounds(
  source: Pick<DeadFrequencyState, 'pointsAwarded'> | number,
): number {
  const raw =
    typeof source === 'number'
      ? source
      : source.pointsAwarded.reduce((count, awarded) => (awarded ? count + 1 : count), 0);
  if (!Number.isFinite(raw)) {
    return raw === Number.POSITIVE_INFINITY ? MAX_COMPLETED_ROUNDS : 0;
  }
  return Math.min(MAX_COMPLETED_ROUNDS, Math.max(0, Math.floor(raw)));
}

export function deadFrequencyCorruptionLevel(
  source: Pick<DeadFrequencyState, 'pointsAwarded'> | number,
  config: Pick<DeadFrequencyConfig, 'corruptionByCompletedRounds'> = DEFAULT_DEAD_FREQUENCY_CONFIG,
): number {
  return clampLevel(config.corruptionByCompletedRounds[completedRounds(source)]);
}
