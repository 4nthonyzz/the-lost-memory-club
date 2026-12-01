/**
 * Which interactables and world tokens exist right now. Pure data in, pure data out: no React, three.js or persistence.
 * The collected-token ids come from the App (which reads them from the reducer); a collected token is neither
 * rendered nor targetable.
 */
import type { InteractableDef, TokenId } from '../worldTypes';

export const WORLD_TOKEN_IDS: readonly TokenId[] = ['token-filing-a', 'token-filing-b', 'token-couch'];

/** Token ids that are still in the world (not collected), in declaration order. */
export function visibleWorldTokenIds(collected: readonly string[] = []): TokenId[] {
  return WORLD_TOKEN_IDS.filter((id) => !collected.includes(id));
}

/**
 * The interactables the targeting pass may select: tapes only while available, the FOR J. box only once available,
 * and tokens only until collected.
 */
export function filterVisibleInteractables(
  defs: readonly InteractableDef[],
  opts: { availableTapes?: readonly string[]; boxAvailable?: boolean; collectedTokens?: readonly string[] },
): InteractableDef[] {
  const tapes = new Set(opts.availableTapes ?? []);
  const collected = new Set(opts.collectedTokens ?? []);
  return defs.filter((def) => {
    if (def.kind === 'tape') return tapes.has(def.id);
    if (def.kind === 'box') return opts.boxAvailable === true;
    if (def.kind === 'token') return !collected.has(def.id);
    return true;
  });
}
