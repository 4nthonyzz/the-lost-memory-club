import { describe, expect, it } from 'vitest';
import {
  COMPLETION_TITLE,
  DEFAULT_FINALE_TUNING,
  DEFEAT_TITLE,
  defeatTimeline,
  stepAt,
  timelineLeadMs,
  victoryTimeline,
} from './finaleTimeline';

describe('Property 77: finale order', () => {
  it.each([true, false])('victory order (audio %s)', (audio) => {
    const tl = victoryTimeline(audio);
    expect(tl.map((s) => `${s.kind}:${s.id}`)).toEqual([
      'silence:silence',
      'voice:julian-final',
      'sfx:disconnect',
      'voice:final-whisper',
      'sfx:final-tone',
      'screen:completion',
    ]);
    expect(tl[0].durationMs).toBe(3000);
    expect(tl[1].durationMs).toBe(audio ? 8710 : DEFAULT_FINALE_TUNING.fallbackTextMs);
    expect(tl[3].noRadioFilter).toBe(true);
    expect(tl[1].noRadioFilter).toBeUndefined();
    expect(tl[5].durationMs).toBeNull();
  });

  it.each([true, false])('defeat order (audio %s)', (audio) => {
    const tl = defeatTimeline(audio);
    expect(tl.map((s) => `${s.kind}:${s.id}`)).toEqual([
      'voice:maya-defeat',
      'sfx:disconnect',
      'sfx:final-tone',
      'screen:defeat',
    ]);
    expect(tl[3].actions).toEqual(['retry', 'exit']);
  });

  it('start times are contiguous and strictly ordered', () => {
    for (const tl of [victoryTimeline(true), victoryTimeline(false), defeatTimeline(true)]) {
      for (let i = 1; i < tl.length; i++) {
        expect(tl[i].startMs).toBe(tl[i - 1].startMs + (tl[i - 1].durationMs ?? 0));
        expect(tl[i].startMs).toBeGreaterThanOrEqual(tl[i - 1].startMs);
      }
    }
  });

  it('without audio the voice steps carry subtitle text and a duration', () => {
    const tl = victoryTimeline(false, { lang: 'es' });
    for (const s of tl.filter((x) => x.kind === 'voice')) {
      expect(s.textFallback).toBe(true);
      expect(s.audible).toBe(false);
      expect(s.text?.length).toBeGreaterThan(0);
      expect(s.durationMs).toBeGreaterThan(0);
    }
    expect(tl[1].text).toBe('Julian... ahora te escucho claro. Ochenta y nueve punto cuatro. Quédate conmigo.');
    expect(tl[3].text).toBe('No debiste responder.');
    const withAudio = victoryTimeline(true).filter((x) => x.kind === 'voice');
    for (const s of withAudio) expect(s.textFallback).toBe(false);
  });

  it('uses English subtitles for English and measured durations when given', () => {
    const tl = victoryTimeline(true, { lang: 'en', durations: { julianFinalMs: 9000 } });
    expect(tl[1].text).toBe('Julian... I can hear you clearly now. Eighty-nine point four. Stay with me.');
    expect(tl[1].durationMs).toBe(9000);
  });

  it('stepAt is deterministic and clamps both ends', () => {
    const tl = victoryTimeline(true);
    expect(stepAt(tl, -5).index).toBe(0);
    expect(stepAt(tl, 0).step.kind).toBe('silence');
    expect(stepAt(tl, 2999).index).toBe(0);
    expect(stepAt(tl, 3000).step.id).toBe('julian-final');
    expect(stepAt(tl, 3000 + 8709).step.id).toBe('julian-final');
    expect(stepAt(tl, 3000 + 8710).step.id).toBe('disconnect');
    expect(stepAt(tl, 1e9).step.id).toBe('completion');
    expect(stepAt(tl, 5000)).toEqual(stepAt(tl, 5000));
    expect(stepAt(tl, 5000).offsetMs).toBe(2000);
    expect(stepAt(tl, timelineLeadMs(tl)).step.kind).toBe('screen');
    expect(stepAt(tl, Number.NaN).index).toBe(0);
  });

  it('never claims archive 09 is unlocked and never names the Archivist', () => {
    const texts = [
      COMPLETION_TITLE.es,
      COMPLETION_TITLE.en,
      DEFEAT_TITLE.es,
      DEFEAT_TITLE.en,
      JSON.stringify([victoryTimeline(false, { lang: 'es' }), victoryTimeline(false, { lang: 'en' }), defeatTimeline(false)]),
    ].join('\n');
    expect(texts).not.toMatch(/archivist|archivista/i);
    expect(texts).not.toMatch(/unlock|desbloque|disponible|available/i);
    expect(COMPLETION_TITLE.en).toBe('TRANSMISSION ENDED');
    expect(COMPLETION_TITLE.es).toBe('TRANSMISIÓN FINALIZADA');
  });
});
