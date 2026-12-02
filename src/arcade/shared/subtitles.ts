/**
 * Subtitle queue (pure). Voice lines are mandatory narrative subtitles and are always visible.
 * Ambient captions describe gameplay-relevant sounds and follow the `ambientCaptions` toggle.
 *
 * Time is injected: the owner calls `advance(dtMs)` with elapsed milliseconds. Nothing here reads
 * a clock, a timer, the browser or storage. Ambient lines keep ageing while hidden, so switching
 * the toggle on never shows a stale caption.
 *
 * Rules:
 * - A line stays for at least `minDurationMs` (invalid values fall back to the default).
 * - Dedupe by id while the line is still in the queue: a second enqueue with the same id does
 *   not add a line, it only extends the remaining time to the new duration when that is longer.
 * - At most `MAX_SUBTITLE_LINES` lines are kept; the oldest is dropped first.
 */

export type SubtitleKind = 'voice' | 'ambient';

/** Language tag of a subtitle line (Dead Frequency dialogue is the only bilingual content). */
export type SubtitleLanguage = 'en' | 'es';

/**
 * Minimum readable duration for a narrative voice line, in Injected_Clock milliseconds
 * (provisional default, Req 33.5). Used by `voiceSubtitle`; `enqueue` itself never raises a
 * line's duration.
 */
export const MIN_VOICE_SUBTITLE_MS = 4000;

export interface SubtitleLine {
  id: string;
  text: string;
  kind: SubtitleKind;
  minDurationMs: number;
  /** Optional label of who speaks (for example a dialogue title). Passed through unchanged. */
  speaker?: string;
  /** Optional language of the text. Passed through unchanged. */
  lang?: SubtitleLanguage;
}

/** What a renderer needs to show one line. */
export interface VisibleSubtitle {
  readonly id: string;
  readonly text: string;
  readonly kind: SubtitleKind;
  /** Present only when the line was enqueued with a speaker. */
  readonly speaker?: string;
  /** Present only when the line was enqueued with a language. */
  readonly lang?: SubtitleLanguage;
}

export interface VoiceSubtitleOptions {
  speaker?: string;
  lang?: SubtitleLanguage;
  /** Requested duration. The line never stays for less than MIN_VOICE_SUBTITLE_MS. */
  minDurationMs?: number;
}

/**
 * Builds a narrative voice line whose duration is at least MIN_VOICE_SUBTITLE_MS, so a voice
 * that is muted, blocked or absent still leaves the text readable.
 */
export function voiceSubtitle(id: string, text: string, options: VoiceSubtitleOptions = {}): SubtitleLine {
  const requested =
    typeof options.minDurationMs === 'number' && Number.isFinite(options.minDurationMs)
      ? options.minDurationMs
      : 0;
  const line: SubtitleLine = {
    id,
    text,
    kind: 'voice',
    minDurationMs: Math.max(MIN_VOICE_SUBTITLE_MS, requested),
  };
  if (options.speaker !== undefined) line.speaker = options.speaker;
  if (options.lang !== undefined) line.lang = options.lang;
  return line;
}

/** Only the captions toggle is read. */
export interface SubtitleVisibilitySettings {
  readonly ambientCaptions: boolean;
}

export const DEFAULT_SUBTITLE_DURATION_MS = 2000;
export const MAX_SUBTITLE_LINES = 3;

export interface SubtitleQueue {
  enqueue(line: SubtitleLine): void;
  /** Ages every line by `dtMs` and removes expired ones. Invalid or negative values are ignored. */
  advance(dtMs: number): void;
  /** Lines to show now, oldest first. Voice always; ambient only when the toggle is on. */
  visible(settings: SubtitleVisibilitySettings): readonly VisibleSubtitle[];
  /** Number of queued lines regardless of visibility (including hidden ambient lines). */
  size(): number;
  clear(): void;
  /** Removes the line with this id (for example when the player skips). True when one was removed. */
  dismiss(id: string): boolean;
  /** Removes every voice line (skip or exit). Returns how many were removed. Ambient lines stay. */
  dismissVoice(): number;
}

interface Entry {
  id: string;
  text: string;
  kind: SubtitleKind;
  remainingMs: number;
  speaker?: string;
  lang?: SubtitleLanguage;
}

function validDuration(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : DEFAULT_SUBTITLE_DURATION_MS;
}

export function createSubtitleQueue(): SubtitleQueue {
  let entries: Entry[] = [];

  return {
    enqueue(line: SubtitleLine): void {
      if (line === null || typeof line !== 'object') return;
      if (typeof line.id !== 'string' || typeof line.text !== 'string' || line.text === '') return;
      if (line.kind !== 'voice' && line.kind !== 'ambient') return;
      const duration = validDuration(line.minDurationMs);
      const existing = entries.find((e) => e.id === line.id);
      if (existing !== undefined) {
        if (duration > existing.remainingMs) existing.remainingMs = duration;
        return;
      }
      const entry: Entry = { id: line.id, text: line.text, kind: line.kind, remainingMs: duration };
      if (typeof line.speaker === 'string' && line.speaker !== '') entry.speaker = line.speaker;
      if (line.lang === 'en' || line.lang === 'es') entry.lang = line.lang;
      entries.push(entry);
      if (entries.length > MAX_SUBTITLE_LINES) {
        entries = entries.slice(entries.length - MAX_SUBTITLE_LINES);
      }
    },

    advance(dtMs: number): void {
      if (typeof dtMs !== 'number' || !Number.isFinite(dtMs) || dtMs <= 0) return;
      for (const e of entries) e.remainingMs -= dtMs;
      entries = entries.filter((e) => e.remainingMs > 0);
    },

    visible(settings: SubtitleVisibilitySettings): readonly VisibleSubtitle[] {
      const showAmbient = settings.ambientCaptions === true;
      return entries
        .filter((e) => e.kind === 'voice' || showAmbient)
        .map((e) => {
          const out: { id: string; text: string; kind: SubtitleKind; speaker?: string; lang?: SubtitleLanguage } = {
            id: e.id,
            text: e.text,
            kind: e.kind,
          };
          if (e.speaker !== undefined) out.speaker = e.speaker;
          if (e.lang !== undefined) out.lang = e.lang;
          return out;
        });
    },

    size(): number {
      return entries.length;
    },

    clear(): void {
      entries = [];
    },

    dismiss(id: string): boolean {
      const before = entries.length;
      entries = entries.filter((e) => e.id !== id);
      return entries.length !== before;
    },

    dismissVoice(): number {
      const before = entries.length;
      entries = entries.filter((e) => e.kind !== 'voice');
      return before - entries.length;
    },
  };
}
