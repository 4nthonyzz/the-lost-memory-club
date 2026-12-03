/**
 * DF Lost Signal pattern button states (task 3.19, pure).
 *
 * Maps the controller snapshot to the four visual states of `PatternButtons`, in button order
 * (heartbeat, bell, beep, melody). A button is `lit` while its procedural sound plays: during the
 * engine playback or for `litMs` after the player's own press. There is no false activation any more (task 3.24):
 * a button lights only for a valid pattern sound or an accepted press.
 */
import { SIGNAL_IDS, type SignalId } from './config';
import type { DfButtonState } from './presentationConfig';
import { buttonStateFor } from './radioModel';

export interface PatternStateInput {
  /** True while the session is running (a finished run lights nothing). */
  readonly playing: boolean;
  /** The cue the engine playback is lighting, or null. */
  readonly lit: SignalId | null;
  /** The player's own press, lit for a short time, or null. */
  readonly flash: SignalId | null;
  /** True while the buttons accept input (the engine is in `answering`). */
  readonly answeringOn: boolean;
}

export function patternStatesFor(input: PatternStateInput): DfButtonState[] {
  return SIGNAL_IDS.map((id, index) => {
    const isLit = input.playing && (input.lit === id || input.flash === id);
    return buttonStateFor(index, {
      lit: isLit,
      disabled: !input.answeringOn,
    });
  });
}
