/**
 * UNKNOWN OPPONENT enemy script: seeded, deterministic attack-pattern selection per Enemy_Phase.
 * Pure module: no React, DOM, clocks, storage, or Math.random. Randomness comes only from the
 * seeded RNG in `src/arcade/shared/rng.ts` (Req 23.1). No pathfinding, prediction, or learning (Req 23.2).
 *
 * Phase behavior (patterns live in the config, see `config.ts`):
 *   - The Stranger (Req 24.2): basic, predictable alternation. After the first pick the patterns
 *     are played in list order, cyclically, with no randomness.
 *   - The Anomaly (Req 24.3): more frequent or altered attacks. Seeded pick, never the same index
 *     twice in a row, from a list with a changed order and shorter pauses.
 *   - The Entity (Req 24.4): slower, clearly telegraphed heavy attacks (heavy Windup increased) and
 *     an increased reach. The Windup returned here is never below `effectiveAttack(...).windup`,
 *     so the Entity increase is applied even if a custom pattern list forgot it. The reach itself
 *     is read by the rule table through `effectiveAttack`.
 *   - The Reflection (Req 25.3): seeded pick from the reflection list, used after the Reveal_Event.
 *
 * Every returned Windup is at least `minWindupTicks`, so no attack is instant (Req 23.3, 23.15).
 *
 * Batch 08-A (task 4.17) and Batch 08-A.1 (task 4.22): `availableAttackIds` and `selectAttack` (bottom of this
 * file) add the attack category per phase, driven by `attackDistribution`, `maxStandardStreak`, and the engine
 * counters `selectionIndex` and `standardStreak`. `nextPattern` itself is unchanged (STANDARD kinds only).
 */

import { mixSeed, nextInt } from '../../shared/rng';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG, ENEMY_PHASES, effectiveAttack } from './config';
import type { AttackCategory, AttackPattern, EnemyAttackId, EnemyPhase, UnknownOpponentConfig } from './config';

/** Same shape as `UnknownOpponentState.scriptCursor`. */
export interface ScriptState {
  /** Index of the last selected pattern in the phase list, or -1 when nothing was selected yet. */
  patternIndex: number;
  /** Pause (Ticks) of the last selected pattern. Informational, the rule table reads it from the pattern. */
  pause: number;
}

export const INITIAL_SCRIPT_STATE: Readonly<ScriptState> = Object.freeze({ patternIndex: -1, pause: 0 });

export type EnemyScriptConfig = Pick<
  UnknownOpponentConfig,
  'patterns' | 'attacks' | 'entityRangeMultiplier' | 'entityWindupIncrease' | 'minWindupTicks'
>;

export interface NextPatternResult {
  /** The selected pattern with its Windup raised to the effective phase value and `minWindupTicks`. */
  pattern: AttackPattern;
  scriptState: ScriptState;
  /** Threaded RNG state. Equal to the input seed when no randomness was consumed. */
  seed: number;
}

function isValidIndex(index: unknown, length: number): index is number {
  return typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < length;
}

/**
 * Selects the next enemy attack pattern for `phase`.
 * Deterministic: the same (scriptState, phase, seed, config) always gives the same result.
 * `scriptState.patternIndex` outside the phase list (for example -1 or a leftover from the previous
 * phase list) counts as "no previous pick".
 */
export function nextPattern(
  scriptState: ScriptState,
  phase: EnemyPhase,
  seed: number,
  config: EnemyScriptConfig = DEFAULT_UNKNOWN_OPPONENT_CONFIG,
): NextPatternResult {
  const list = config.patterns[phase];
  const n = list.length;
  if (n < 1) {
    throw new RangeError(`Enemy script: patterns.${phase} must be a non-empty list.`);
  }
  const prev = isValidIndex(scriptState.patternIndex, n) ? scriptState.patternIndex : -1;

  let index: number;
  let nextSeed = seed;
  if (phase === 'stranger' && prev >= 0) {
    // Predictable alternation: no randomness after the first pick.
    index = (prev + 1) % n;
  } else {
    const mixed = mixSeed(seed, ENEMY_PHASES.indexOf(phase) + 1);
    if (prev >= 0 && n > 1) {
      // Pick among the other n - 1 patterns so the same pattern never repeats back to back.
      const r = nextInt(mixed, n - 1);
      index = r.value >= prev ? r.value + 1 : r.value;
      nextSeed = r.seed;
    } else {
      const r = nextInt(mixed, n);
      index = r.value;
      nextSeed = r.seed;
    }
  }

  const base = list[index];
  const effective = effectiveAttack(config, phase, base.kind);
  const windupTicks = Math.max(base.windupTicks, effective.windup, config.minWindupTicks);
  return {
    pattern: { kind: base.kind, windupTicks, pauseTicks: base.pauseTicks },
    scriptState: { patternIndex: index, pause: base.pauseTicks },
    seed: nextSeed,
  };
}

// ---------------------------------------------------------------------------
// Batch 08-A (task 4.17): attack category availability and selection per phase
// ---------------------------------------------------------------------------

const STANDARD_IDS: readonly EnemyAttackId[] = Object.freeze(['quick', 'heavy'] as EnemyAttackId[]);
const WITH_LOW_IDS: readonly EnemyAttackId[] = Object.freeze(['quick', 'heavy', 'low'] as EnemyAttackId[]);
const ALL_IDS: readonly EnemyAttackId[] = Object.freeze(['quick', 'heavy', 'low', 'high'] as EnemyAttackId[]);

/**
 * Attack ids the enemy may use in `phase` (Batch 08-A.1, supersedes the Batch 08-A rule): The Stranger uses
 * STANDARD only (quick, heavy), The Anomaly adds LOW, The Entity and The Reflection add HIGH as well.
 */
export function availableAttackIds(phase: EnemyPhase): readonly EnemyAttackId[] {
  if (phase === 'stranger') return STANDARD_IDS;
  if (phase === 'anomaly') return WITH_LOW_IDS;
  return ALL_IDS;
}

/** Config fields read by `selectAttack`. */
export type AttackSelectionConfig = Pick<
  UnknownOpponentConfig,
  | 'attackDistribution'
  | 'maxStandardStreak'
  | 'attacks'
  | 'entityRangeMultiplier'
  | 'entityWindupIncrease'
  | 'minWindupTicks'
>;

export interface AttackSelection {
  /** The chosen enemy attack id (quick or heavy for STANDARD, `low`, or `high`). */
  attackId: EnemyAttackId;
  /** Windup before the decision rules raise it to the effective phase value and `minWindupTicks`. */
  windupTicks: number;
  /** The `selectionIndex` to store when this selection is committed as an ordinary attack. */
  nextSelectionIndex: number;
  /** The `standardStreak` to store when this selection is committed as an ordinary attack. */
  nextStandardStreak: number;
}

/**
 * Chooses the attack id of the NEXT ordinary enemy attack (Batch 08-A.1). Pure: the caller stores the returned
 * counters only when the enemy really commits this selection with the decision reason `script`.
 *
 * RULE (deterministic, consumes no RNG state):
 *   1. roll = `nextInt(mixSeed(seed, selectionIndex), 100)`, an integer 0..99 that depends only on the seed and
 *      the per-run `selectionIndex`, so an unchanged seed with an advancing index does not repeat forever.
 *   2. The roll maps to a category through the cumulative `attackDistribution[phase]`: `standard` first, then
 *      `low`, then `high`. A category that `availableAttackIds(phase)` does not offer falls back to STANDARD.
 *   3. STANDARD resolves to the kind of the scripted `pattern` (quick or heavy) and keeps its Windup. LOW and HIGH
 *      use the effective Windup of that attack id (never below `minWindupTicks`).
 *   4. Bounded variety: when `standardStreak >= maxStandardStreak` and the phase has `low > 0`, LOW is forced,
 *      whatever the roll. Because HIGH counts as non-LOW, at most `maxStandardStreak` consecutive ordinary
 *      selections are non-LOW in such a phase.
 *   5. `nextSelectionIndex = selectionIndex + 1`. `nextStandardStreak` is 0 after LOW and `standardStreak + 1`
 *      after STANDARD or HIGH.
 * Adaptive overrides (punish, anti-jump, passive block, block reactions) bypass this function and never advance
 * the counters. Resetting the streak on a phase change is the caller's job.
 */
export function selectAttack(
  pattern: AttackPattern,
  phase: EnemyPhase,
  seed: number,
  selectionIndex: number,
  standardStreak: number,
  config: AttackSelectionConfig = DEFAULT_UNKNOWN_OPPONENT_CONFIG,
): AttackSelection {
  const row = config.attackDistribution[phase];
  const available = availableAttackIds(phase);
  const roll = nextInt(mixSeed(seed, selectionIndex), 100).value;

  let category: AttackCategory = 'standard';
  if (row.low > 0 && standardStreak >= config.maxStandardStreak) {
    category = 'low';
  } else if (roll >= row.standard && roll < row.standard + row.low) {
    category = 'low';
  } else if (roll >= row.standard + row.low) {
    category = 'high';
  }
  // A category the phase does not offer (only possible with an unvalidated config) falls back to STANDARD.
  if (category === 'low' && !available.includes('low')) category = 'standard';
  if (category === 'high' && !available.includes('high')) category = 'standard';

  const attackId: EnemyAttackId = category === 'standard' ? pattern.kind : category;
  const windupTicks =
    category === 'standard'
      ? pattern.windupTicks
      : Math.max(effectiveAttack(config, phase, attackId).windup, config.minWindupTicks);
  return {
    attackId,
    windupTicks,
    nextSelectionIndex: selectionIndex + 1,
    nextStandardStreak: category === 'low' ? 0 : standardStreak + 1,
  };
}
