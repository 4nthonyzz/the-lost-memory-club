/**
 * DEAD FREQUENCY tone sequences. Pure and seeded: no Math.random, no clocks.
 * Req 28.3 to 28.5.
 */

import { mixSeed, nextInt } from '../../shared/rng';
import { SIGNAL_IDS } from './config';
import type { DeadFrequencyConfig, SignalId } from './config';

/**
 * Generates one sequence per round. Round N (1-based) draws exactly `roundLengths[N - 1]`
 * signals from its own stream, seeded with `mixSeed(seed, N)`. Rounds are never slices or
 * extensions of each other, and each depends only on the run seed, N, and its own length.
 */
export function generateSequences(
  seed: number,
  config: Pick<DeadFrequencyConfig, 'roundLengths'>,
): SignalId[][] {
  return config.roundLengths.map((length, index) => {
    let roundSeed = mixSeed(seed, index + 1);
    const sequence: SignalId[] = [];
    for (let i = 0; i < length; i += 1) {
      const draw = nextInt(roundSeed, SIGNAL_IDS.length);
      roundSeed = draw.seed;
      sequence.push(SIGNAL_IDS[draw.value]);
    }
    return sequence;
  });
}
