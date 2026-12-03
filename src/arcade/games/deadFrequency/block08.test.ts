/**
 * Block 08: DEAD FREQUENCY V3 integration checks that are not covered by the original V3 tests.
 * - The approved round messages (EN/ES) and the canon speakers.
 * - No narrative or UI string reveals later story (ARCHIVE-09, FOR J., forgiveness, annual return) or keeps the
 *   obsolete protagonist name or frequency.
 * - The original V3 gameplay values are unchanged (verified against the committed original 341474b).
 * - The Spanish interface text covers every engine message, instruction and sound caption.
 * Zone rules, horror only while tuning and pattern playback are covered by the original engine and lifecycle tests.
 */
import { describe, expect, it } from 'vitest';
import { CAPTION_BREATHING, CAPTION_CONNECTION_LOST, CAPTION_DIRECT_COMMUNICATION, CAPTION_DRIFT, CAPTION_GHOST_SIGNAL, CAPTION_LOCKED, CAPTION_MISMATCH, CAPTION_RECOVERED, CAPTION_SHIFTED, CAPTION_SIGNAL_LOST, CAPTION_STATIC, CAPTION_STORM, CAPTION_UNKNOWN_PRESENCE, CAPTION_WHISPERS, SIGNAL_CAPTIONS } from './audioCues';
import { DF_VOICE_MANIFEST, DF_VOICE_SLOTS } from './audioManifest';
import { DEFAULT_DEAD_FREQUENCY_CONFIG as CFG, INCOMPLETE_HINT } from './config';
import { DF_UI_TEXT, captionText, esPhrase, finaleStatusTextEs, statusTextEs } from './dfText';
import { DIALOGUE_CATALOG, LOST_SIGNAL_LINES, lineTextFor, lostSignalLine, roundLineId } from './dialogue';
import { init } from './engine';
import { COMPLETION_TITLE, DEFEAT_TITLE } from './finaleTimeline';
import { DF_PRESENTATION_CONFIG, DF_SFX_IDS, DF_VOICE_IDS } from './presentationConfig';

/** Every horror sound id the scheduler or scenes can play (sfx plus the supernatural whisper). */
const DF_HORROR_IDS_FOR_TEST: readonly string[] = [...DF_SFX_IDS, 'ambient-whisper'];
import {
  INSTRUCTION_FIND,
  INSTRUCTION_HOLD,
  INSTRUCTION_LISTEN,
  INSTRUCTION_RECOVERED,
  INSTRUCTION_REPEAT,
  INSTRUCTION_UNSTABLE,
  INSTRUCTION_WARNING,
} from './radioModel';
import { displayMHz, formatMHz } from './signal';

const ROUNDS: ReadonlyArray<readonly [string, string, 'sam' | 'maya']> = [
  ['Is anyone there? Julian, can you hear me?', '¿Hay alguien ahí? Julian, ¿puedes escucharme?', 'sam'],
  ["The counter line went dead. Don't lose the signal.", 'La línea del mostrador se cortó. No pierdas la señal.', 'sam'],
  ['Something is wrong with the generator.', 'Hay algo mal con el generador.', 'sam'],
  ['Get out! The smoke is already inside!', '¡Sal de ahí! El humo ya está dentro.', 'maya'],
  ["Julian... hold the signal. Don't lose it.", 'Julian... mantén la señal. No la pierdas.', 'sam'],
];

describe('approved round messages and canon speakers', () => {
  it('uses the five approved EN/ES round lines with Sam on rounds 1, 2, 3, 5 and Maya on round 4', () => {
    ROUNDS.forEach(([en, es, speaker], index) => {
      const id = roundLineId(index + 1)!;
      expect(lineTextFor(id, 'en')).toBe(en);
      expect(lineTextFor(id, 'es')).toBe(es);
      expect(lostSignalLine(id).speaker).toBe(speaker);
      expect(DIALOGUE_CATALOG.en.roundDialogue[index]!.text).toBe(en);
      expect(DIALOGUE_CATALOG.es.roundDialogue[index]!.text).toBe(es);
    });
  });

  it('documents the character of every voice slot consistently with the dialogue', () => {
    for (const id of DF_VOICE_IDS) {
      const line = LOST_SIGNAL_LINES.find((entry) => entry.recordingId === id)!;
      const expected = line.anonymous ? 'Entity' : line.speaker === 'maya' ? 'Maya' : 'Sam';
      expect(DF_VOICE_SLOTS[id].character).toBe(expected);
      expect(DF_VOICE_MANIFEST.en[id].file).toContain(`_en.wav`);
      expect(DF_VOICE_MANIFEST.es[id].file).toContain(`_es.wav`);
    }
  });
});

describe('no spoilers, no obsolete canon', () => {
  const texts = (): string[] => {
    const out: string[] = [];
    for (const line of LOST_SIGNAL_LINES) out.push(line.text.en, line.text.es);
    for (const lang of ['en', 'es'] as const) {
      const catalog = DIALOGUE_CATALOG[lang];
      out.push(...catalog.roundDialogue.map((round) => `${round.title} ${round.text}`), ...catalog.failure, ...catalog.finalLines);
      out.push(COMPLETION_TITLE[lang], DEFEAT_TITLE[lang]);
      for (const value of Object.values(DF_UI_TEXT[lang])) out.push(typeof value === 'function' ? value('89.4') : value);
    }
    return out;
  };

  it('never mentions ARCHIVE-09, FOR J., forgiveness, an annual return, Leo as protagonist or 104.9', () => {
    const forbidden = /archive|archivo|for j\.|forgiv|perd[oó]n|every year|each year|cada año|anniversary|aniversario|\bleo\b|104[.,]9|zero nine|cero nueve/i;
    expect(texts().filter((text) => forbidden.test(text))).toEqual([]);
  });
});

describe('original V3 gameplay values (unchanged)', () => {
  it('five rounds of 1, 2, 3, 5 and 6 tones, scoring 10/15/20/25/30 for a maximum of 100, three combined errors', () => {
    expect([...CFG.roundLengths]).toEqual([1, 2, 3, 5, 6]);
    expect([...CFG.roundPoints]).toEqual([10, 15, 20, 25, 30]);
    expect(CFG.roundPoints.reduce((sum, points) => sum + points, 0)).toBe(100);
    expect(CFG.maxErrors).toBe(3);
  });

  it('keeps the low 15-30, center 40-60 and high 70-85 tuning zones, the minimum distance and the normalized target', () => {
    expect(CFG.targetZones).toEqual({ low: { min: 15, max: 30 }, center: { min: 40, max: 60 }, high: { min: 70, max: 85 } });
    expect(CFG.minInitialDistance).toBe(12);
    expect(CFG.defaultTuningTarget).toBe(62);
    expect(init(1).baseTarget).toBe(62);
  });

  it('labels the narrative frequency 89.4 MHz without changing the 0.1 MHz per unit tuning scale', () => {
    expect(CFG.display).toEqual({ narrativeMHz: 89.4, baseTarget: 62, mhzPerUnit: 0.1 });
    expect(formatMHz(62, CFG)).toBe('89.4');
    expect(Math.round((displayMHz(63, CFG) - displayMHz(62, CFG)) * 10)).toBe(1);
  });

  it('keeps patterns above dialogue, feedback and horror in the original audio priorities', () => {
    const p = DF_PRESENTATION_CONFIG.audio.priorities;
    expect(p.patterns).toBeLessThan(p.dialogue);
    expect(p.dialogue).toBeLessThan(p.feedback);
    expect(p.feedback).toBeLessThan(p.horror);
    expect(DF_HORROR_IDS_FOR_TEST.length).toBeGreaterThan(0);
  });
});

describe('Spanish interface text', () => {
  it('translates every engine message, hint and instruction', () => {
    const english = [
      ...Object.values(CFG.messages),
      INCOMPLETE_HINT,
      INSTRUCTION_WARNING,
      INSTRUCTION_UNSTABLE,
      INSTRUCTION_HOLD,
      INSTRUCTION_FIND,
      INSTRUCTION_LISTEN,
      INSTRUCTION_REPEAT,
      INSTRUCTION_RECOVERED,
    ];
    for (const text of english) expect(esPhrase(text), text).not.toBe(text);
  });

  it('translates every sound caption the controller can emit', () => {
    const captions = [
      ...Object.values(SIGNAL_CAPTIONS),
      CAPTION_STATIC, CAPTION_LOCKED, CAPTION_MISMATCH, CAPTION_DRIFT, CAPTION_SHIFTED, CAPTION_CONNECTION_LOST,
      CAPTION_SIGNAL_LOST, CAPTION_RECOVERED, CAPTION_BREATHING, CAPTION_WHISPERS, CAPTION_STORM,
      CAPTION_UNKNOWN_PRESENCE, CAPTION_DIRECT_COMMUNICATION, CAPTION_GHOST_SIGNAL, '[manifestation]',
      ...DF_HORROR_IDS_FOR_TEST.map((id) => `[${id.replace(/-/g, ' ')}]`),
    ];
    for (const caption of captions) {
      expect(captionText(caption, 'es'), caption).not.toBe(caption);
      expect(captionText(caption, 'en')).toBe(caption);
    }
  });

  it('describes the ready, playing and finale states in Spanish', () => {
    expect(statusTextEs(init(1), false)).toBe('Listo. Pulsa Intro para empezar.');
    expect(statusTextEs({ ...init(1), session: 'won', score: 100 }, false)).toBe('Señal estabilizada. Puntos 100.');
    expect(finaleStatusTextEs({ kind: 'victory', complete: true, stepId: 'completion' }, 100)).toContain('100 de 100');
    expect(finaleStatusTextEs({ kind: 'defeat', complete: true, stepId: 'defeat' }, 25)).toBe('Señal perdida. Puntos 25.');
    expect(DF_UI_TEXT.es.knobLabel).toBe('SINTONÍA');
    expect(DF_UI_TEXT.en.clear).toBe('CLEAR');
  });
});
