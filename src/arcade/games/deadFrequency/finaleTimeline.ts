/**
 * DF Lost Signal finale timelines (pure, Req 33.17, 33.18).
 *
 * Victory: silence, the full `julian-final` line, the disconnect cue, the supernatural
 * `final-whisper` (no radio filter), the final tone, then the completion screen.
 * Defeat: `maya-defeat`, the disconnect cue, the final tone, then the defeat screen (retry or exit).
 *
 * Without audio, voice steps become timed subtitle text. The completion text never claims that
 * archive 09 (or any tape) is unlocked: that belongs to the host integration.
 */
import { DEFAULT_LOST_SIGNAL_LANGUAGE as DEFAULT_LANGUAGE, isLanguage, lineTextFor, type Language, type LostSignalLineId } from './dialogue';

export type FinaleStepKind = 'silence' | 'voice' | 'sfx' | 'screen';

export interface FinaleStep {
  readonly kind: FinaleStepKind;
  /** Step id: a recording id for voices, a cue id for sfx, `completion` or `defeat` for screens. */
  readonly id: string;
  readonly startMs: number;
  /** Duration in ms. Null for the final screen, which stays until the player acts. */
  readonly durationMs: number | null;
  /** Subtitle text for voice steps (always present, shown when subtitles are on or audio is missing). */
  readonly text?: string;
  /** Line id of voice steps. */
  readonly lineId?: LostSignalLineId;
  /** True when the step plays an audio asset. False for text fallback or when audio is unavailable. */
  readonly audible: boolean;
  /** True when a voice step is shown as timed text because audio is unavailable. */
  readonly textFallback: boolean;
  /** True when the voice must not pass through the radio filter (supernatural). */
  readonly noRadioFilter?: boolean;
  /** Screen steps only. */
  readonly title?: string;
  readonly actions?: readonly ('retry' | 'exit' | 'continue')[];
}

export interface FinaleTuning {
  readonly silenceMs: number;
  readonly julianFinalMs: number;
  readonly finalWhisperMs: number;
  readonly mayaDefeatMs: number;
  readonly disconnectMs: number;
  readonly finalToneMs: number;
  /** Duration of a voice subtitle shown without audio. */
  readonly fallbackTextMs: number;
}

export const DEFAULT_FINALE_TUNING: FinaleTuning = Object.freeze({
  silenceMs: 3000,
  julianFinalMs: 8710,
  finalWhisperMs: 2500,
  mayaDefeatMs: 2000,
  disconnectMs: 1200,
  finalToneMs: 2500,
  fallbackTextMs: 5000,
});

export const COMPLETION_TITLE: Readonly<Record<Language, string>> = Object.freeze({
  es: 'TRANSMISIÓN FINALIZADA',
  en: 'TRANSMISSION ENDED',
});

export const DEFEAT_TITLE: Readonly<Record<Language, string>> = Object.freeze({
  es: 'SEÑAL PERDIDA',
  en: 'SIGNAL LOST',
});

export type FinaleTimeline = readonly FinaleStep[];

export interface FinaleOptions {
  readonly lang?: Language;
  /** Measured clip durations override the tuning defaults (ms). */
  readonly durations?: Partial<Pick<FinaleTuning, 'julianFinalMs' | 'finalWhisperMs' | 'mayaDefeatMs' | 'disconnectMs' | 'finalToneMs'>>;
  readonly tuning?: FinaleTuning;
}

type StepDraft = Omit<FinaleStep, 'startMs'>;

function sequence(drafts: readonly StepDraft[]): FinaleTimeline {
  let t = 0;
  return Object.freeze(
    drafts.map((d) => {
      const step: FinaleStep = Object.freeze({ ...d, startMs: t });
      t += d.durationMs ?? 0;
      return step;
    }),
  );
}

function voiceStep(
  lineId: LostSignalLineId,
  id: string,
  lang: Language,
  audioAvailable: boolean,
  clipMs: number,
  fallbackMs: number,
  noRadioFilter: boolean,
): StepDraft {
  return {
    kind: 'voice',
    id,
    lineId,
    text: lineTextFor(lineId, lang),
    durationMs: audioAvailable ? clipMs : fallbackMs,
    audible: audioAvailable,
    textFallback: !audioAvailable,
    ...(noRadioFilter ? { noRadioFilter: true } : {}),
  };
}

function sfxStep(id: string, audioAvailable: boolean, ms: number): StepDraft {
  return { kind: 'sfx', id, durationMs: ms, audible: audioAvailable, textFallback: false };
}

function resolve(options: FinaleOptions | undefined) {
  const tuning = options?.tuning ?? DEFAULT_FINALE_TUNING;
  const lang = options?.lang !== undefined && isLanguage(options.lang) ? options.lang : DEFAULT_LANGUAGE;
  return { tuning, lang, d: { ...tuning, ...(options?.durations ?? {}) } };
}

export function victoryTimeline(audioAvailable: boolean, options?: FinaleOptions): FinaleTimeline {
  const { tuning, lang, d } = resolve(options);
  return sequence([
    { kind: 'silence', id: 'silence', durationMs: tuning.silenceMs, audible: false, textFallback: false },
    voiceStep('victory', 'julian-final', lang, audioAvailable, d.julianFinalMs, tuning.fallbackTextMs, false),
    sfxStep('disconnect', audioAvailable, d.disconnectMs),
    voiceStep('finalWhisper', 'final-whisper', lang, audioAvailable, d.finalWhisperMs, tuning.fallbackTextMs, true),
    sfxStep('final-tone', audioAvailable, d.finalToneMs),
    {
      kind: 'screen',
      id: 'completion',
      durationMs: null,
      audible: false,
      textFallback: false,
      title: COMPLETION_TITLE[lang],
      actions: ['continue'],
    },
  ]);
}

export function defeatTimeline(audioAvailable: boolean, options?: FinaleOptions): FinaleTimeline {
  const { lang, d, tuning } = resolve(options);
  return sequence([
    voiceStep('defeat', 'maya-defeat', lang, audioAvailable, d.mayaDefeatMs, tuning.fallbackTextMs, false),
    sfxStep('disconnect', audioAvailable, d.disconnectMs),
    sfxStep('final-tone', audioAvailable, d.finalToneMs),
    {
      kind: 'screen',
      id: 'defeat',
      durationMs: null,
      audible: false,
      textFallback: false,
      title: DEFEAT_TITLE[lang],
      actions: ['retry', 'exit'],
    },
  ]);
}

export interface FinaleCursor {
  readonly index: number;
  readonly step: FinaleStep;
  /** Time elapsed inside the step. */
  readonly offsetMs: number;
}

/** The step active at `elapsedMs`. Before the start it is the first step, after the end the last. */
export function stepAt(timeline: FinaleTimeline, elapsedMs: number): FinaleCursor {
  const t = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  let index = 0;
  for (let i = 0; i < timeline.length; i++) {
    if (timeline[i].startMs <= t) index = i;
    else break;
  }
  const step = timeline[index];
  return { index, step, offsetMs: t - step.startMs };
}

/** Total time before the final screen appears. */
export function timelineLeadMs(timeline: FinaleTimeline): number {
  const last = timeline[timeline.length - 1];
  return last ? last.startMs : 0;
}
