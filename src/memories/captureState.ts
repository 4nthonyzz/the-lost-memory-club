import { MEMORY_ID } from '../core/contracts';
import { TRANSPORT_FPS, type TapeDefinition, type TransportMode } from './restoration/types';

/** Seconds before a clue window in which the Polaroid can already be taken. */
export const CAPTURE_LEAD = 1.5;
/** Seconds after a clue window in which the Polaroid can still be taken. */
export const CAPTURE_TAIL = 3.5;

/** True while the anomaly window for the tape's Polaroid is open and the photo is not yet captured. */
export function isCaptureWindowOpen(tape: TapeDefinition, position: number, photoTaken: boolean): boolean {
  if (photoTaken) return false;
  return tape.clueWindows.some(
    (w) => position >= w.startFrame / TRANSPORT_FPS - CAPTURE_LEAD && position <= w.endFrame / TRANSPORT_FPS + CAPTURE_TAIL,
  );
}

/**
 * True when a finished playback should show the missed-anomaly message: the tape offers a Polaroid
 * (it has clue windows and is not the Archive tape, whose window is reserved for perfect tracking),
 * playback has stopped at the end, and the photo was never captured.
 */
export function shouldShowMissedMessage(tape: TapeDefinition, mode: TransportMode, position: number, photoTaken: boolean): boolean {
  if (photoTaken || tape.clueWindows.length === 0 || tape.id === MEMORY_ID) return false;
  return mode === 'stopped' && position >= tape.duration;
}
