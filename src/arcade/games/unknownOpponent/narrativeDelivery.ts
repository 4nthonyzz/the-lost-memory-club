/**
 * UNKNOWN OPPONENT narrative delivery (Batch 08-B, task 4.29).
 *
 * Shows a phase line as a Subtitle immediately and can pass it to an optional voice (see `voiceTypes.ts`). The
 * Subtitle is always enqueued first and never depends on the voice, so a missing, muted, blocked, or failing voice
 * leaves the text readable. The integrated LAST EXIT supplies no voice: every phase line is a caption.
 *
 * Rules:
 * - `deliver` is synchronous, never throws, never awaits, and owns no timer. Combat ticks and input never wait
 *   for the voice or for the Subtitle timing (requirement 25.15).
 * - `cancel` stops speech in progress (pause, retry, exit) and can also remove the voice Subtitle.
 * - `dispose` cancels and makes every later call inert.
 * - The language is read from `language()` at delivery time, so a language change applies to the next line.
 * - No line names or hints at The Archivist; the catalog in `narrative.ts` owns the text.
 */

import type { VoiceHandle, VoiceMode, VoicePlayer } from './voiceTypes';
import { voiceSubtitle } from '../../shared/subtitles';
import type { SubtitleLine } from '../../shared/subtitles';
import type { UoLanguage } from './languagePreference';
import type { PhaseDialogue } from './narrative';

/** The part of the shared subtitle queue that is used. */
export interface SubtitleSink {
  enqueue(line: SubtitleLine): void;
  dismissVoice(): number;
}

export interface NarrativeDeliveryOptions {
  /**
   * Optional voice. Without it, or when it fails, the line stays a Subtitle only. The integrated LAST EXIT never
   * supplies one (procedural audio only, no speech synthesis).
   */
  voice?: VoicePlayer | null;
  subtitles: SubtitleSink;
  /** Current narrative language (read at every delivery). */
  language: () => UoLanguage;
  /** Voice on or off (default on). The Subtitle is shown either way. */
  voiceEnabled?: () => boolean;
}

export interface DeliveryResult {
  readonly id: string;
  readonly text: string;
  readonly lang: UoLanguage;
  /** 'subtitles' means no sound was started. */
  readonly mode: VoiceMode;
}

export interface CancelOptions {
  /** Also remove the narrative Subtitle (retry and exit). Default false (pause keeps the text). */
  dismissSubtitle?: boolean;
}

export interface NarrativeDelivery {
  /** Shows the Subtitle now and starts the voice when possible. Null only after dispose or for invalid input. */
  deliver(dialogue: PhaseDialogue): DeliveryResult | null;
  /** Cancels any speech in progress. Safe at any time, repeatedly. */
  cancel(options?: CancelOptions): void;
  /** Cancels and makes later calls inert. */
  dispose(): void;
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export function createNarrativeDelivery(options: NarrativeDeliveryOptions): NarrativeDelivery {
  let disposed = false;
  let current: VoiceHandle | null = null;

  function cancelVoice(): void {
    const handle = current;
    current = null;
    if (handle !== null) safe(() => handle.cancel(), undefined);
    const player = options.voice;
    if (player !== undefined && player !== null) safe(() => player.cancel(), undefined);
  }

  return {
    deliver(dialogue) {
      if (disposed || dialogue === null || typeof dialogue !== 'object' || dialogue.line === undefined) return null;
      const lang: UoLanguage = safe(() => options.language(), 'en') === 'es' ? 'es' : 'en';
      const text = lang === 'es' ? dialogue.line.es : dialogue.line.en;
      if (typeof text !== 'string' || text === '') return null;

      // The Subtitle comes first and never depends on the voice.
      safe(() => options.subtitles.enqueue(voiceSubtitle(dialogue.id, text, { lang })), undefined);

      let mode: VoiceMode = 'subtitles';
      const player = options.voice;
      const voiceOn = options.voiceEnabled === undefined ? true : safe(() => options.voiceEnabled?.() === true, false);
      if (player !== undefined && player !== null && voiceOn) {
        const handle = safe(() => player.speak({ id: dialogue.id, text, lang }), null);
        if (handle !== null) {
          current = handle;
          mode = safe(() => handle.mode, 'subtitles' as VoiceMode);
        }
      }
      return Object.freeze({ id: dialogue.id, text, lang, mode });
    },

    cancel(cancelOptions) {
      if (disposed) return;
      cancelVoice();
      if (cancelOptions?.dismissSubtitle === true) safe(() => options.subtitles.dismissVoice(), 0);
    },

    dispose() {
      if (disposed) return;
      cancelVoice();
      disposed = true;
    },
  };
}
