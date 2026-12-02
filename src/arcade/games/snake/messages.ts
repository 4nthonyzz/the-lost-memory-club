/**
 * Snake HUD system messages (pure lookup).
 *
 * The engine emits an ordinary `message` event at fragments 3, 5, 7, 9 and 10 (Req 20.7). The texts
 * come from the bilingual table in `snakeText.ts` (English and Spanish, target-project narrative).
 * A `message` event is distinct from the victory, the finale trigger and the ghost events: this
 * module reads `message` events only and ignores every other kind.
 *
 * Integration note: the original provisional English messages were replaced by the narrative
 * messages of the integrated project. Triggers, timing and delivery are unchanged.
 */

import type { SnakeEvent } from './config';
import { SNAKE_TEXT, snakeTextFor, type SnakeLanguage } from './snakeText';

/** English messages by fragment count (derived from the bilingual table). */
export const SNAKE_MESSAGES: Readonly<Record<number, string>> = SNAKE_TEXT.en.messages;

/** Message text for a fragment count in a language (default English), or undefined when none belongs to it. */
export function snakeMessageFor(fragment: number, language?: SnakeLanguage): string | undefined {
  const table = snakeTextFor(language).messages;
  return Object.prototype.hasOwnProperty.call(table, fragment) ? table[fragment] : undefined;
}

/**
 * The latest message among a tick's events (events are ordered, so the last one wins), or
 * undefined when the events hold no `message` event with a known fragment.
 */
export function snakeMessageFromEvents(
  events: readonly SnakeEvent[],
  language?: SnakeLanguage,
): { fragment: number; text: string } | undefined {
  let found: { fragment: number; text: string } | undefined;
  for (const event of events) {
    if (event.kind !== 'message') continue;
    const text = snakeMessageFor(event.fragment, language);
    if (text !== undefined) found = { fragment: event.fragment, text };
  }
  return found;
}
