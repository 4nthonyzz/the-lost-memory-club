/**
 * Scene director: pure mapping from playback position (seconds) to a scene beat ID
 * for tape-002, tape-003 and archive-09. Beats use half-open intervals; the final
 * beat of each tape is open-ended.
 */

export type Tape02Beat = 'tape02-counter' | 'tape02-corridor' | 'tape02-anomaly';
export type Tape03Beat = 'tape03-carrier' | 'tape03-bridge' | 'tape03-anomaly';
export type ArchiveBeat = 'archive-security' | 'archive-vcr' | 'archive-fire' | 'archive-perfect';
export type SceneBeat = Tape02Beat | Tape03Beat | ArchiveBeat;

/** Chronological beat order, index = order of appearance. */
export const TAPE02_BEAT_ORDER: readonly Tape02Beat[] = [
  'tape02-counter',
  'tape02-corridor',
  'tape02-anomaly',
];
export const TAPE03_BEAT_ORDER: readonly Tape03Beat[] = [
  'tape03-carrier',
  'tape03-bridge',
  'tape03-anomaly',
];
export const ARCHIVE_BEAT_ORDER: readonly ArchiveBeat[] = [
  'archive-security',
  'archive-vcr',
  'archive-fire',
  'archive-perfect',
];

/** Maps NaN, ±Infinity and negative values to 0; other values pass through. */
function safePosition(position: number): number {
  return Number.isFinite(position) && position > 0 ? position : 0;
}

export function tape02BeatAt(position: number): Tape02Beat {
  const p = safePosition(position);
  if (p < 19) return 'tape02-counter';
  if (p < 40) return 'tape02-corridor';
  return 'tape02-anomaly';
}

export function tape03BeatAt(position: number): Tape03Beat {
  const p = safePosition(position);
  if (p < 20) return 'tape03-carrier';
  if (p < 48) return 'tape03-bridge';
  return 'tape03-anomaly';
}

export function archiveBeatAt(position: number): ArchiveBeat {
  const p = safePosition(position);
  if (p < 13) return 'archive-security';
  if (p < 31) return 'archive-vcr';
  if (p < 49.5) return 'archive-fire';
  return 'archive-perfect';
}
