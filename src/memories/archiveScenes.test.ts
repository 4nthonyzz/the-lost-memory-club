import { describe, expect, it } from 'vitest';
import {
  drawArchiveFire,
  drawArchivePerfect,
  drawArchiveSecurity,
  drawArchiveVcr,
} from './archiveScenes';
import type { Language } from './i18n';
import {
  createRecordingContext,
  fingerprint,
  isTextWithin,
  textCalls,
  type RecordedCall,
} from './sceneTestUtils';
import type { BeatContext } from './tape02Scenes';

type Draw = (c: BeatContext) => void;

const LANGUAGES: Language[] = ['en', 'es'];
const CLUE_TEXT: Record<Language, string> = { en: 'CLUE RECORDED', es: 'PISTA REGISTRADA' };
const PERFECT_TEXT: Record<Language, string> = {
  en: '100% TRACKING // PERFECT SIGNAL',
  es: '100% TRACKING // SE\u00d1AL PERFECTA',
};
const PERFECT_TIMECODE = '23:56 - 23:58';

// Perfect positions are outside the 50-55 s clue window so the badge (which reads the real t) does not affect identity.
const BEATS: Array<{ name: string; draw: Draw; times: [number, number] }> = [
  { name: 'security', draw: drawArchiveSecurity, times: [2, 10] },
  { name: 'vcr', draw: drawArchiveVcr, times: [15, 28] },
  { name: 'fire', draw: drawArchiveFire, times: [33, 47] },
  { name: 'perfect', draw: drawArchivePerfect, times: [45, 58] },
];

function record(draw: Draw, t: number, calm: boolean, language: Language = 'en'): RecordedCall[] {
  const rec = createRecordingContext();
  draw({ ctx: rec.ctx, t, calm, language });
  return rec.calls;
}

function texts(draw: Draw, t: number, calm: boolean, language: Language = 'en'): string[] {
  return textCalls(record(draw, t, calm, language)).map((x) => x.text);
}

/** Calls up to and including the timecode label; everything after it in the Perfect beat is optional dust or the badge. */
function perfectCore(calls: RecordedCall[]): RecordedCall[] {
  const idx = calls.findIndex((c) => c.name === 'fillText' && c.args[0] === PERFECT_TIMECODE);
  expect(idx).toBeGreaterThan(-1);
  return calls.slice(0, idx + 1);
}

describe('archiveScenes', () => {
  describe.each([false, true])('required content (calm=%s)', (calm) => {
    it.each(LANGUAGES)('security draws the three screens and the live HUD (%s)', (language) => {
      const found = texts(drawArchiveSecurity, 5, calm, language);
      expect(found).toContain('SNAKE.EXE');
      expect(found).toContain('LAST EXIT');
      expect(found).toContain('DEAD FREQUENCY');
      expect(found).toContain('ARCHIVE-09 REC LIVE');
    });

    it.each(LANGUAGES)('perfect draws the tracking readout and FOR J. (%s)', (language) => {
      const found = texts(drawArchivePerfect, 47, calm, language);
      expect(found).toContain(PERFECT_TEXT[language]);
      expect(found).toContain('FOR J.');
    });

    it.each(LANGUAGES)('perfect draws the clue badge in the clue window (%s)', (language) => {
      for (const t of [50.5, 52, 54.5]) {
        expect(texts(drawArchivePerfect, t, calm, language)).toContain(CLUE_TEXT[language]);
      }
    });

    it('perfect omits the clue badge outside the clue window', () => {
      for (const t of [45, 49, 58]) {
        expect(texts(drawArchivePerfect, t, calm)).not.toContain(CLUE_TEXT.en);
      }
    });

    it.each(BEATS)('$name draws without throwing and issues draw calls', ({ draw, times }) => {
      expect(record(draw, times[0], calm).length).toBeGreaterThan(20);
    });
  });

  describe('perfect signal has no noise or scanline flicker', () => {
    it('is identical across positions outside the clue window apart from optional dust specks', () => {
      const a = fingerprint(perfectCore(record(drawArchivePerfect, 45, false)));
      const b = fingerprint(perfectCore(record(drawArchivePerfect, 58, false)));
      const calmCore = fingerprint(perfectCore(record(drawArchivePerfect, 45, true)));
      expect(a).toBe(b);
      expect(a).toBe(calmCore);
    });

    it.each([true, false])('draws no band-style rectangles after the static scene (calm=%s)', (calm) => {
      for (const t of [45, 52, 58]) {
        const calls = record(drawArchivePerfect, t, calm);
        // Anything after the timecode is dust (2x2 specks) or the badge; no full-width bands.
        const tail = calls.slice(perfectCore(calls).length).filter((c) => c.name === 'fillRect');
        for (const c of tail) {
          const [, , w, h] = c.args as number[];
          const isDust = w === 2 && h === 2;
          const isBadge = w === 240 && h === 30 || w === 4 && h === 30;
          expect(isDust || isBadge, `unexpected fillRect ${JSON.stringify(c.args)} @ t=${t}`).toBe(true);
        }
        // No translucent grey-blue scanline fills from other beats.
        expect(calls.some((c) => c.name === 'set:fillStyle' && String(c.args[0]).startsWith('rgba(180, 200, 220'))).toBe(false);
      }
    });

    it('draws no more than a handful of dust specks in motion mode and none when calm', () => {
      const dust = (calm: boolean) =>
        record(drawArchivePerfect, 45, calm).filter(
          (c) => c.name === 'fillRect' && (c.args as number[])[2] === 2 && (c.args as number[])[3] === 2,
        ).length;
      expect(dust(true)).toBe(0);
      expect(dust(false)).toBeLessThanOrEqual(8);
    });
  });

  describe('calm mode', () => {
    it.each(BEATS)('$name: two positions in the beat give identical fingerprints', ({ draw, times }) => {
      expect(fingerprint(record(draw, times[0], true))).toBe(fingerprint(record(draw, times[1], true)));
    });
  });

  describe('motion mode', () => {
    it.each(BEATS.filter((b) => b.name !== 'perfect'))('$name: frames differ over time', ({ draw, times }) => {
      expect(fingerprint(record(draw, times[0], false))).not.toBe(fingerprint(record(draw, times[1], false)));
    });
  });

  describe('text bounds', () => {
    it.each(LANGUAGES)('all strings stay inside 480x360 (%s)', (language) => {
      for (const calm of [false, true]) {
        for (const { draw } of BEATS) {
          for (const t of [1, 6, 22, 40, 47, 52.5, 58]) {
            for (const call of textCalls(record(draw, t, calm, language))) {
              expect(isTextWithin(call, 480, 360), `${call.text} @ t=${t}`).toBe(true);
            }
          }
        }
      }
    });
  });
});
