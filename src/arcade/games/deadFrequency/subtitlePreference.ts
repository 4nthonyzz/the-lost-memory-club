/**
 * DF Lost Signal narrative subtitles preference (task 3.19).
 *
 * In-memory session holder, like the language holder in `dialogue.ts`: it survives a retry inside
 * the arcade session, is never persisted, and nothing here reads the browser. The default comes
 * from `DF_PRESENTATION_CONFIG.narrative.subtitlesDefault` (off). When audio is muted, blocked or
 * unavailable the text is shown anyway (see the controller); this toggle only governs the case
 * where the recording is audible.
 */
import { DF_PRESENTATION_CONFIG } from './presentationConfig';

let enabled: boolean = DF_PRESENTATION_CONFIG.narrative.subtitlesDefault;

export function getSubtitlesEnabled(): boolean {
  return enabled;
}

/** Invalid (non-boolean) values are ignored. */
export function setSubtitlesEnabled(value: boolean): void {
  if (typeof value !== 'boolean') return;
  enabled = value;
}

/** Back to the configured default (explicit use and test isolation). */
export function resetSubtitles(): void {
  enabled = DF_PRESENTATION_CONFIG.narrative.subtitlesDefault;
}
