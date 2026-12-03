/**
 * Dead Frequency final transmission controller (pure presentation, Req 33, Property 42).
 *
 * Runs after the engine registered round 5 (`won`, Score 100) and the permitted win event was
 * requested once by the view. It never receives, reads or changes engine state, so a victory
 * can never become a loss. Time comes in only through `advance(dtMs)`; nothing here reads a
 * clock, timer, randomness, the browser or storage, and nothing depends on audio: the controller
 * has no audio flag, so muted, blocked and unavailable audio share one timing.
 *
 * Stages: roundFiveDialogue (the "The Last Signal" fragment) -> silence (about 3000 ms) ->
 * powerDown (the radio powers down, controls stay visible) -> line1 -> line2 -> line3 ->
 * complete. In `complete` the view shows `completionDisplay()` and the exit control.
 *
 * Timing:
 * - roundFiveDialogue lasts `dialogueMs`; `next()` may leave it after `dialogueMinMs`.
 * - A line lasts `lineMs`. It never ends earlier than `lineMinMs`. `onVoiceEnded()` is only a
 *   hint: it ends the line at once when `lineMinMs` has passed, otherwise the line ends at
 *   `lineMinMs`. `next()` (Enter) behaves the same way.
 * - `skip()` jumps to `complete` from any stage.
 * - Reduced mode keeps the same text and timing but asks for a static presentation.
 *
 * It never claims that a tape or archive is unlocked. That belongs to the host integration.
 */
import { DEFAULT_LANGUAGE, dialogueFor, finalLinesFor, isLanguage, type Language } from './dialogue';

export type TransmissionStage =
  | 'roundFiveDialogue'
  | 'silence'
  | 'powerDown'
  | 'line1'
  | 'line2'
  | 'line3'
  | 'complete';

export const TRANSMISSION_STAGES: readonly TransmissionStage[] = Object.freeze([
  'roundFiveDialogue',
  'silence',
  'powerDown',
  'line1',
  'line2',
  'line3',
  'complete',
] as TransmissionStage[]);

export interface TransmissionConfig {
  /** Pre-transmission silence (Req 31.8, about 3000 ms). */
  silenceMs: number;
  /** Minimum time a final line stays on screen (provisional). */
  lineMinMs: number;
  /** Natural time of a final line when no voice-ended hint shortens it (provisional). */
  lineMs: number;
  /** Radio power-down animation (provisional). */
  powerDownMs: number;
  /** Natural time of the round 5 dialogue (provisional). */
  dialogueMs: number;
  /** Minimum readable interval of the dialogue before `next()` is accepted (Req 30.16, provisional). */
  dialogueMinMs: number;
}

export const DEFAULT_TRANSMISSION_CONFIG: Readonly<TransmissionConfig> = Object.freeze({
  silenceMs: 3000,
  lineMinMs: 4000,
  lineMs: 6000,
  powerDownMs: 2000,
  dialogueMs: 5000,
  dialogueMinMs: 2500,
});

/** Completion display, in order (Req 33.13). No unlock claim. */
export const COMPLETION_DISPLAY: readonly string[] = Object.freeze([
  'TRANSMISSION COMPLETE',
  'SIGNAL RECOVERED — 89.4 MHz',
  '100 / 100',
  'RETURN TO THE CRT',
]);

export function completionDisplay(): readonly string[] {
  return COMPLETION_DISPLAY;
}

export interface TransmissionOptions {
  lang?: Language;
  /** Reduced motion or reduced distortion: static presentation, same text and timing. */
  reduced?: boolean;
  config?: Partial<TransmissionConfig>;
  /**
   * Integration lines (Arcade_Integration_Config). Used for English only, when exactly three
   * non-empty strings are given. Spanish always comes from the catalog.
   */
  lines?: readonly string[];
}

export interface Transmission {
  readonly stage: TransmissionStage;
  /** Time spent in the current stage. */
  readonly stageElapsedMs: number;
  readonly complete: boolean;
  readonly reduced: boolean;
  readonly lang: Language;
  /** The resolved configuration (a frozen copy). */
  readonly config: Readonly<TransmissionConfig>;
  /** Moves time forward. Invalid, zero and negative values are ignored. Leftover time carries over. */
  advance(dtMs: number): void;
  /** Jumps to `complete` from any stage. */
  skip(): void;
  /** Leaves the dialogue or a line once its minimum has passed (Enter). True when it moved on. */
  next(): boolean;
  /** Hint that the line's voice ended. Never required, never starts a transition on its own. */
  onVoiceEnded(): void;
  /** Subtitle text of the current stage, or null in silence, power-down and complete. */
  currentText(): string | null;
  /** 0..1 inside the power-down stage; 0 before it, 1 after it. Static (0 or 1) in reduced mode. */
  powerDownProgress(): number;
  completionDisplay(): readonly string[];
}

function positive(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function resolveConfig(partial: Partial<TransmissionConfig> | undefined): Readonly<TransmissionConfig> {
  const d = DEFAULT_TRANSMISSION_CONFIG;
  const p = partial ?? {};
  const lineMinMs = positive(p.lineMinMs, d.lineMinMs);
  const dialogueMinMs = positive(p.dialogueMinMs, d.dialogueMinMs);
  return Object.freeze({
    silenceMs: positive(p.silenceMs, d.silenceMs),
    lineMinMs,
    lineMs: Math.max(lineMinMs, positive(p.lineMs, d.lineMs)),
    powerDownMs: positive(p.powerDownMs, d.powerDownMs),
    dialogueMs: Math.max(dialogueMinMs, positive(p.dialogueMs, d.dialogueMs)),
    dialogueMinMs,
  });
}

function resolveLines(lang: Language, supplied: readonly string[] | undefined): readonly [string, string, string] {
  if (
    lang === 'en' &&
    Array.isArray(supplied) &&
    supplied.length === 3 &&
    supplied.every((l) => typeof l === 'string' && l !== '')
  ) {
    return Object.freeze([supplied[0], supplied[1], supplied[2]]) as readonly [string, string, string];
  }
  return finalLinesFor(lang);
}

const LINE_STAGES: readonly TransmissionStage[] = ['line1', 'line2', 'line3'];

export function createTransmission(options: TransmissionOptions = {}): Transmission {
  const lang: Language = isLanguage(options.lang) ? options.lang : DEFAULT_LANGUAGE;
  const reduced = options.reduced === true;
  const config = resolveConfig(options.config);
  const lines = resolveLines(lang, options.lines);
  const dialogueText = dialogueFor(5, lang)?.text ?? '';

  let index = 0; // Position in TRANSMISSION_STAGES.
  let elapsed = 0; // Time inside the current stage.
  let voiceEnded = false; // Hint for the current line only.

  const stage = (): TransmissionStage => TRANSMISSION_STAGES[index];
  const isLine = (s: TransmissionStage): boolean => LINE_STAGES.includes(s);

  function enter(nextIndex: number): void {
    index = Math.min(nextIndex, TRANSMISSION_STAGES.length - 1);
    elapsed = 0;
    voiceEnded = false;
  }

  /** Time at which the current stage ends. Infinity for `complete`. */
  function endsAt(s: TransmissionStage): number {
    switch (s) {
      case 'roundFiveDialogue':
        return config.dialogueMs;
      case 'silence':
        return config.silenceMs;
      case 'powerDown':
        return config.powerDownMs;
      case 'line1':
      case 'line2':
      case 'line3':
        return voiceEnded ? config.lineMinMs : config.lineMs;
      default:
        return Number.POSITIVE_INFINITY;
    }
  }

  function textFor(s: TransmissionStage): string | null {
    if (s === 'roundFiveDialogue') return dialogueText;
    if (s === 'line1') return lines[0];
    if (s === 'line2') return lines[1];
    if (s === 'line3') return lines[2];
    return null;
  }

  return {
    get stage(): TransmissionStage {
      return stage();
    },
    get stageElapsedMs(): number {
      return elapsed;
    },
    get complete(): boolean {
      return stage() === 'complete';
    },
    reduced,
    lang,
    config,

    advance(dtMs: number): void {
      if (typeof dtMs !== 'number' || !Number.isFinite(dtMs) || dtMs <= 0) return;
      let remaining = dtMs;
      while (remaining > 0 && stage() !== 'complete') {
        const left = endsAt(stage()) - elapsed;
        if (remaining >= left) {
          remaining -= Math.max(0, left);
          enter(index + 1);
        } else {
          elapsed += remaining;
          remaining = 0;
        }
      }
    },

    skip(): void {
      enter(TRANSMISSION_STAGES.length - 1);
    },

    next(): boolean {
      const s = stage();
      if (s === 'roundFiveDialogue' && elapsed >= config.dialogueMinMs) {
        enter(index + 1);
        return true;
      }
      if (isLine(s) && elapsed >= config.lineMinMs) {
        enter(index + 1);
        return true;
      }
      return false;
    },

    onVoiceEnded(): void {
      const s = stage();
      if (!isLine(s)) return;
      if (elapsed >= config.lineMinMs) enter(index + 1);
      else voiceEnded = true;
    },

    currentText(): string | null {
      return textFor(stage());
    },

    powerDownProgress(): number {
      const before = TRANSMISSION_STAGES.indexOf('powerDown');
      if (index < before) return 0;
      if (index > before) return 1;
      if (reduced) return 1; // Static presentation: shown as already powered down.
      return Math.min(1, elapsed / config.powerDownMs);
    },

    completionDisplay,
  };
}
