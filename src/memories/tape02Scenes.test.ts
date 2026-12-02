import { describe, expect, it } from 'vitest';
import type { Language } from './i18n';
import {
  createRecordingContext,
  fingerprint,
  isTextWithin,
  textCalls,
} from './sceneTestUtils';
import {
  drawTape02Anomaly,
  drawTape02Corridor,
  drawTape02Counter,
  type BeatContext,
} from './tape02Scenes';

type Draw = (c: BeatContext) => void;

const LANGUAGES: Language[] = ['en', 'es'];
const CLUE_TEXT: Record<Language, string> = { en: 'CLUE RECORDED', es: 'PISTA REGISTRADA' };

const BEATS: Array<{ name: string; draw: Draw; times: [number, number] }> = [
  { name: 'counter', draw: drawTape02Counter, times: [2, 11] },
  { name: 'corridor', draw: drawTape02Corridor, times: [22, 35] },
  // Both positions are outside the 41-44 s clue window so the badge does not affect identity.
  { name: 'anomaly', draw: drawTape02Anomaly, times: [45, 57] },
];

function record(draw: Draw, t: number, calm: boolean, language: Language = 'en') {
  const rec = createRecordingContext();
  draw({ ctx: rec.ctx, t, calm, language });
  return rec.calls;
}

describe('tape02Scenes', () => {
  describe.each([false, true])('required content (calm=%s)', (calm) => {
    it.each(LANGUAGES)('anomaly draws 23:41 and the clue badge in the clue window (%s)', (language) => {
      for (const t of [41.5, 42.5, 43.5]) {
        const texts = textCalls(record(drawTape02Anomaly, t, calm, language)).map((x) => x.text);
        expect(texts).toContain('23:41');
        expect(texts).toContain(CLUE_TEXT[language]);
      }
    });

    it('anomaly omits the clue badge outside the clue window', () => {
      for (const t of [41 - 1, 46, 55]) {
        const texts = textCalls(record(drawTape02Anomaly, t, calm)).map((x) => x.text);
        expect(texts).toContain('23:41');
        expect(texts).not.toContain('CLUE RECORDED');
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
          for (const t of [3, 25, 42.5, 50]) {
            for (const call of textCalls(record(draw, t, calm, language))) {
              expect(isTextWithin(call, 480, 360), `${call.text} @ t=${t}`).toBe(true);
            }
          }
        }
      }
    });
  });
});
