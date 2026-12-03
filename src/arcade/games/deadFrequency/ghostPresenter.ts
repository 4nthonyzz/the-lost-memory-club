/**
 * DEAD FREQUENCY ghost-button presenter (Batch 06; Req 32.1, 32.2, 32.7, 32.9, 32.10).
 * A small presentation state holder with no DOM, window, audio, or clock access: time enters
 * through `update(dtMs)` and the ghost sound is an injected player. It never produces engine
 * input and never reads or changes the sequence, buffer, errors, or score.
 */

import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import type { SoundButton } from './config';
import type { GhostEvent } from './ghostButtons';

/** Caption shown while a ghost is active (Req 32.2). */
export const GHOST_CAPTION = '[ghost signal]';

export interface GhostSoundHandle {
  stop(rampMs: number): void;
}

export interface GhostHighlight {
  button: SoundButton;
  style: 'ghost';
}

export interface GhostPresenterOptions {
  playGhostSound?: ((button: SoundButton) => GhostSoundHandle | null) | null;
}

export interface GhostPresenter {
  /** Shows the event now, or queues it behind the active ghost (ghosts never overlap). */
  show(event: GhostEvent): void;
  update(dtMs: number): void;
  /** A Sound_Button press: clears pending and active ghosts and fades the ghost sound out. */
  onPlayerPress(): void;
  active(): Readonly<GhostHighlight> | null;
  /** `[ghost signal]` while a ghost is active, otherwise null. */
  caption(): string | null;
  pendingCount(): number;
  dispose(): void;
}

export function createGhostPresenter(options: GhostPresenterOptions = {}): GhostPresenter {
  const rampMs = DEFAULT_SHARED_LIMITS.minRampMs;
  const play = options.playGhostSound ?? null;
  let pending: GhostEvent[] = [];
  let current: { event: GhostEvent; remainingMs: number; sound: GhostSoundHandle | null } | null = null;
  let disposed = false;

  const stopCurrent = (): void => {
    if (current !== null) {
      const sound = current.sound;
      current = null;
      try {
        sound?.stop(rampMs);
      } catch {
        // Audio failures never reach the game.
      }
    }
  };

  const startNext = (): void => {
    const event = pending.shift();
    if (event === undefined) return;
    let sound: GhostSoundHandle | null = null;
    try {
      sound = play === null ? null : play(event.button);
    } catch {
      sound = null;
    }
    current = { event, remainingMs: event.durationMs, sound };
  };

  return {
    show(event) {
      if (disposed) return;
      if (current === null) {
        pending.push(event);
        startNext();
      } else {
        pending.push(event);
      }
    },
    update(dtMs) {
      if (disposed || !(dtMs > 0)) return;
      let budget = dtMs;
      while (current !== null && budget > 0) {
        if (current.remainingMs > budget) {
          current.remainingMs -= budget;
          budget = 0;
        } else {
          budget -= current.remainingMs;
          stopCurrent();
          startNext();
        }
      }
    },
    onPlayerPress() {
      pending = [];
      stopCurrent();
    },
    active() {
      return current === null ? null : { button: current.event.button, style: 'ghost' };
    },
    caption() {
      return current === null ? null : GHOST_CAPTION;
    },
    pendingCount() {
      return pending.length;
    },
    dispose() {
      disposed = true;
      pending = [];
      stopCurrent();
    },
  };
}
