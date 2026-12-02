import { describe, expect, it } from 'vitest';
import type { Language } from './i18n';
import {
  createRecordingContext,
  fingerprint,
  isTextWithin,
  textCalls,
} from './sceneTestUtils';
import type { BeatContext } from './tape02Scenes';
import { drawTape03Anomaly, drawTape03Bridge, drawTape03Carrier } from './tape03Scenes';

type Draw = (c: BeatContext) => void;

const LANGUAGES: Language[] = ['en', 'es'];
const CLUE_TEXT: Record<Language, string> = { en: 'CLUE RECORDED', es: 'PISTA REGISTRADA' };
const NO_STATION_TEXT: Record<Language, string> = { en: 'NO STATION', es: 'SIN SE\u00d1AL' };

const BEATS: Array<{ name: string; draw: Draw; times: [number, number] }> = [
  { name: 'carrier', draw: drawTape03Carrier, times: [2, 11] },
  { name: 'bridge', draw: drawTape03Bridge, times: [22, 35] },
  // Both positions are outside the 50-54 s clue window so the badge (which reads the real t) does not affect identity.
  { name: 'anomaly', draw: drawTape03Anomaly, times: [48.5, 58] },
];

function record(draw: Draw, t: number, calm: boolean, language: Language = 'en') {
  const rec = createRecordingContext();
  draw({ ctx: rec.ctx, t, calm, language });
  return rec.calls;
}

function texts(draw: Draw, t: number, calm: boolean, language: Language = 'en'): string[] {
  return textCalls(record(draw, t, calm, language)).map((x) => x.text);
}

describe('tape03Scenes', () => {
  describe.each([false, true])('required content (calm=%s)', (calm) => {
    it.each(LANGUAGES)('carrier draws 89.4 and MHz once locked (%s)', (language) => {
      // t = 16 is after the lock at 15 s; the calm keyframe (18 s) is locked too.
      const found = texts(drawTape03Carrier, 16, calm, language);
      expect(found).toContain('89.4');
      expect(found).toContain('MHz');
    });

    it.each(LANGUAGES)('carrier draws the NO STATION badge (%s)', (language) => {
      // t = 1 falls on the visible half of the blink cycle in motion mode.
      expect(texts(drawTape03Carrier, 1, calm, language)).toContain(NO_STATION_TEXT[language]);
    });

    it.each(LANGUAGES)('anomaly draws 89.4 MHz and 23:50 (%s)', (language) => {
      const found = texts(drawTape03Anomaly, 52, calm, language);
      expect(found).toContain('89.4 MHz');
      expect(found).toContain('23:50');
    });

    it.each(LANGUAGES)('anomaly draws the clue badge in the clue window (%s)', (language) => {
      for (const t of [50.5, 52, 53.5]) {
        const found = texts(drawTape03Anomaly, t, calm, language);
        expect(found).toContain('23:50');
        expect(found).toContain(CLUE_TEXT[language]);
      }
    });

    it('anomaly omits the clue badge outside the clue window', () => {
      for (const t of [48.5, 56, 58]) {
        const found = texts(drawTape03Anomaly, t, calm);
        expect(found).toContain('23:50');
        expect(found).not.toContain(CLUE_TEXT.en);
      }
    });

    it.each(BEATS)('$name draws without throwing and issues draw calls', ({ draw, times }) => {
      expect(record(draw, times[0], calm).length).toBeGreaterThan(20);
    });
  });

  describe('calm mode', () => {
    it.each(BEATS)('$name: two positions in the beat give identical fingerprints', ({ draw, times }) => {
      expect(fingerprint(record(draw, times[0], true))).toBe(fingerprint(record(draw, times[1], true)));
    });
  });

  describe('motion mode', () => {
    it.each(BEATS)('$name: frames differ over time', ({ draw, times }) => {
      expect(fingerprint(record(draw, times[0], false))).not.toBe(fingerprint(record(draw, times[1], false)));
    });
  });

  describe('text bounds', () => {
    it.each(LANGUAGES)('all strings stay inside 480x360 (%s)', (language) => {
      for (const calm of [false, true]) {
        for (const { draw } of BEATS) {
          for (const t of [1, 3, 16, 25, 50, 52.5]) {
            for (const call of textCalls(record(draw, t, calm, language))) {
              expect(isTextWithin(call, 480, 360), `${call.text} @ t=${t}`).toBe(true);
            }
          }
        }
      }
    });
  });
});
