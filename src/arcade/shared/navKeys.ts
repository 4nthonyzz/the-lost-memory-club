/**
 * Pure keyboard-event normalizer shared by the arcade games.
 *
 * Maps WASD and the Arrow Keys to one of four navigation directions.
 * `event.code` (physical key) is checked first. `event.key` (lower-cased) is
 * only consulted when `code` is not a navigation key, which covers layouts such
 * as AZERTY where the typed letter differs from the physical key.
 * Ctrl, Alt and Meta combinations always return `none`.
 */

export type NavDirection = 'up' | 'down' | 'left' | 'right' | 'none';

export interface NavKeyEventLike {
  readonly code: string;
  readonly key: string;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
}

type ActiveNavDirection = Exclude<NavDirection, 'none'>;

const CODE_TO_DIRECTION: Readonly<Record<string, ActiveNavDirection>> = Object.freeze({
  KeyW: 'up',
  ArrowUp: 'up',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyD: 'right',
  ArrowRight: 'right',
});

const KEY_TO_DIRECTION: Readonly<Record<string, ActiveNavDirection>> = Object.freeze({
  w: 'up',
  a: 'left',
  s: 'down',
  d: 'right',
});

function lookup(
  table: Readonly<Record<string, ActiveNavDirection>>,
  name: unknown,
): ActiveNavDirection | undefined {
  if (typeof name !== 'string') return undefined;
  return Object.prototype.hasOwnProperty.call(table, name) ? table[name] : undefined;
}

/** Returns the navigation direction for a keyboard event, or `none`. */
export function navDirectionFor(event: NavKeyEventLike): NavDirection {
  if (event === null || typeof event !== 'object') return 'none';
  if (event.ctrlKey === true || event.altKey === true || event.metaKey === true) return 'none';

  const fromCode = lookup(CODE_TO_DIRECTION, event.code);
  if (fromCode !== undefined) return fromCode;

  const key = typeof event.key === 'string' ? event.key.toLowerCase() : undefined;
  return lookup(KEY_TO_DIRECTION, key) ?? 'none';
}
