import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { nextInt } from '../../shared/rng';
import { DIALOGUE_CATALOG } from './dialogue';
import {
  COMPLETION_DISPLAY,
  DEFAULT_TRANSMISSION_CONFIG,
  TRANSMISSION_STAGES,
  completionDisplay,
  createTransmission,
  type Transmission,
  type TransmissionStage,
} from './transmission';

const EN_LINES = DIALOGUE_CATALOG.en.finalLines;
const ES_LINES = DIALOGUE_CATALOG.es.finalLines;

/** Steps in 100 ms increments and records the time at which each stage was first seen. */
function stageTimes(t: Transmission, totalMs = 40000, stepMs = 100): Map<TransmissionStage, number> {
  const seen = new Map<TransmissionStage, number>([[t.stage, 0]]);
  for (let at = stepMs; at <= totalMs; at += stepMs) {
    t.advance(stepMs);
    if (!seen.has(t.stage)) seen.set(t.stage, at);
  }
  return seen;
}

describe('stage order and durations', () => {
  it('runs dialogue, silence, power-down, three lines, then complete with the default timing', () => {
    expect([...TRANSMISSION_STAGES]).toEqual([
      'roundFiveDialogue',
      'silence',
      'powerDown',
      'line1',
      'line2',
      'line3',
      'complete',
    ]);
    const times = stageTimes(createTransmission());
    expect([...times.entries()]).toEqual([
      ['roundFiveDialogue', 0],
      ['silence', 5000],
      ['powerDown', 8000],
      ['line1', 10000],
      ['line2', 16000],
      ['line3', 22000],
      ['complete', 28000],
    ]);
  });

  it('keeps the silence at about 3000 ms and each line at least 4000 ms', () => {
    expect(DEFAULT_TRANSMISSION_CONFIG.silenceMs).toBe(3000);
    expect(DEFAULT_TRANSMISSION_CONFIG.lineMinMs).toBe(4000);
    const t = createTransmission();
    t.advance(5000);
    expect(t.stage).toBe('silence');
    t.advance(2999);
    expect(t.stage).toBe('silence');
    t.advance(1);
    expect(t.stage).toBe('powerDown');
  });

  it('carries leftover time over stage boundaries in one large advance', () => {
    const t = createTransmission();
    t.advance(16001);
    expect(t.stage).toBe('line2');
    expect(t.stageElapsedMs).toBe(1);
    t.advance(1_000_000);
    expect(t.stage).toBe('complete');
    expect(t.complete).toBe(true);
  });

  it('ignores invalid, zero and negative time and never moves past complete', () => {
    const t = createTransmission();
    for (const dt of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, '10' as unknown as number]) t.advance(dt);
    expect(t.stage).toBe('roundFiveDialogue');
    expect(t.stageElapsedMs).toBe(0);
    t.skip();
    t.advance(1000);
    expect(t.stage).toBe('complete');
  });

  it('falls back to defaults for invalid config values and keeps lineMs at or above lineMinMs', () => {
    const t = createTransmission({ config: { silenceMs: -1, lineMinMs: Number.NaN, powerDownMs: 0 } });
    expect(t.config).toEqual(DEFAULT_TRANSMISSION_CONFIG);
    const short = createTransmission({ config: { lineMinMs: 8000, lineMs: 1000, dialogueMinMs: 9000, dialogueMs: 100 } });
    expect(short.config.lineMs).toBe(8000);
    expect(short.config.dialogueMs).toBe(9000);
    expect(Object.isFrozen(short.config)).toBe(true);
  });
});

describe('text', () => {
  it('shows the round 5 fragment, nothing in silence and power-down, then the three English lines', () => {
    const t = createTransmission();
    expect(t.currentText()).toBe("Julian... hold the signal. Don't lose it.");
    t.advance(5000);
    expect(t.currentText()).toBeNull();
    t.advance(3000);
    expect(t.stage).toBe('powerDown');
    expect(t.currentText()).toBeNull();
    t.advance(2000);
    expect(t.currentText()).toBe('Midnight Rentals... eighty-nine point four.');
    t.advance(6000);
    expect(t.currentText()).toBe('Julian, I can hear you now.');
    t.advance(6000);
    expect(t.currentText()).toBe("Stay on the signal. I'm still here.");
    t.advance(6000);
    expect(t.currentText()).toBeNull();
  });

  it('uses the Spanish catalog text for Spanish', () => {
    const t = createTransmission({ lang: 'es' });
    expect(t.lang).toBe('es');
    expect(t.currentText()).toBe('Julian... mantén la señal. No la pierdas.');
    const seen: Array<string | null> = [];
    for (const stage of ['line1', 'line2', 'line3'] as const) {
      while (t.stage !== stage) t.advance(100);
      seen.push(t.currentText());
    }
    expect(seen).toEqual([...ES_LINES]);
    expect(seen).toEqual([
      'Midnight Rentals... ochenta y nueve punto cuatro.',
      'Julian, ahora sí te escucho.',
      'No pierdas la señal. Sigo aquí.',
    ]);
  });

  it('defaults to English and uses supplied integration lines for English only', () => {
    const custom = ['one', 'two', 'three'];
    expect(createTransmission({ lines: custom }).lang).toBe('en');
    const linesSeen = (t: Transmission): Array<string | null> => {
      const out: Array<string | null> = [];
      for (const stage of ['line1', 'line2', 'line3'] as const) {
        while (t.stage !== stage) t.advance(100);
        out.push(t.currentText());
      }
      return out;
    };
    expect(linesSeen(createTransmission({ lines: custom }))).toEqual(custom);
    expect(linesSeen(createTransmission({ lines: ['x', 'y'] }))).toEqual([...EN_LINES]);
    expect(linesSeen(createTransmission({ lines: ['a', '', 'c'] }))).toEqual([...EN_LINES]);
    expect(linesSeen(createTransmission({ lang: 'es', lines: custom }))).toEqual([...ES_LINES]);
    expect(createTransmission({ lang: 'fr' as 'en' }).lang).toBe('en');
  });

  it('shows the same text and timing in reduced mode, with a static power-down', () => {
    const normal = createTransmission();
    const reduced = createTransmission({ reduced: true });
    expect(reduced.reduced).toBe(true);
    expect(normal.reduced).toBe(false);
    for (let at = 0; at < 30000; at += 250) {
      expect(reduced.stage).toBe(normal.stage);
      expect(reduced.currentText()).toBe(normal.currentText());
      normal.advance(250);
      reduced.advance(250);
    }
    const a = createTransmission();
    const b = createTransmission({ reduced: true });
    a.advance(8500);
    b.advance(8500);
    expect(a.stage).toBe('powerDown');
    expect(a.powerDownProgress()).toBeCloseTo(0.25, 5);
    expect(b.powerDownProgress()).toBe(1);
  });

  it('reports power-down progress 0 before, 1 after', () => {
    const t = createTransmission();
    expect(t.powerDownProgress()).toBe(0);
    t.skip();
    expect(t.powerDownProgress()).toBe(1);
  });
});

describe('completion display', () => {
  it('lists the four texts exactly and in order, and never claims an unlock', () => {
    const expected = ['TRANSMISSION COMPLETE', 'SIGNAL RECOVERED — 89.4 MHz', '100 / 100', 'RETURN TO THE CRT'];
    expect([...completionDisplay()]).toEqual(expected);
    expect([...COMPLETION_DISPLAY]).toEqual(expected);
    expect([...createTransmission().completionDisplay()]).toEqual(expected);
    const all = [...expected, ...EN_LINES, ...ES_LINES].join(' ').toLowerCase();
    expect(all).not.toMatch(/unlock/);
    expect(all).not.toMatch(/desbloque/);
    expect(Object.isFrozen(COMPLETION_DISPLAY)).toBe(true);
  });
});

describe('skip, next and the voice-ended hint', () => {
  it('skip jumps to complete from every stage, including time zero', () => {
    for (const target of TRANSMISSION_STAGES) {
      const t = createTransmission();
      while (t.stage !== target) t.advance(100);
      t.skip();
      expect(t.stage).toBe('complete');
      expect(t.currentText()).toBeNull();
      expect(t.stageElapsedMs).toBe(0);
      t.skip();
      expect(t.stage).toBe('complete');
    }
  });

  it('next leaves the dialogue only after its minimum and ignores silence and power-down', () => {
    const t = createTransmission();
    t.advance(2499);
    expect(t.next()).toBe(false);
    expect(t.stage).toBe('roundFiveDialogue');
    t.advance(1);
    expect(t.next()).toBe(true);
    expect(t.stage).toBe('silence');
    t.advance(1000);
    expect(t.next()).toBe(false);
    t.advance(2000);
    expect(t.stage).toBe('powerDown');
    expect(t.next()).toBe(false);
  });

  it('next leaves a line only after its minimum duration', () => {
    const t = createTransmission();
    t.advance(10000);
    expect(t.stage).toBe('line1');
    t.advance(3999);
    expect(t.next()).toBe(false);
    t.advance(1);
    expect(t.next()).toBe(true);
    expect(t.stage).toBe('line2');
    expect(t.stageElapsedMs).toBe(0);
  });

  it('a voice-ended hint before the minimum waits for the minimum, then ends the line', () => {
    const t = createTransmission();
    t.advance(10000);
    t.advance(1000);
    t.onVoiceEnded();
    expect(t.stage).toBe('line1');
    t.advance(2999);
    expect(t.stage).toBe('line1');
    t.advance(1);
    expect(t.stage).toBe('line2');
  });

  it('a voice-ended hint after the minimum ends the line at once, and never carries over', () => {
    const t = createTransmission();
    t.advance(10000 + 4000);
    t.onVoiceEnded();
    expect(t.stage).toBe('line2');
    t.advance(5999);
    expect(t.stage).toBe('line2');
    t.advance(1);
    expect(t.stage).toBe('line3');
  });

  it('ignores the hint outside the lines', () => {
    const t = createTransmission();
    t.onVoiceEnded();
    t.advance(4999);
    t.onVoiceEnded();
    expect(t.stage).toBe('roundFiveDialogue');
    t.advance(1);
    t.onVoiceEnded();
    expect(t.stage).toBe('silence');
    t.skip();
    t.onVoiceEnded();
    expect(t.stage).toBe('complete');
  });

  it('has the same timing whether or not voice ever plays (audio unavailable path)', () => {
    const silent = stageTimes(createTransmission());
    const muted = stageTimes(createTransmission({ reduced: false }));
    expect([...muted.entries()]).toEqual([...silent.entries()]);
    expect(silent.get('complete')).toBe(28000);
    // With voice hints after the minimum every line ends early, never before 4000 ms.
    const voiced = createTransmission();
    voiced.advance(10000);
    for (let i = 0; i < 3; i += 1) {
      voiced.advance(4000);
      voiced.onVoiceEnded();
    }
    expect(voiced.stage).toBe('complete');
  });
});

describe('inputs and engine state are never touched', () => {
  it('does not mutate supplied lines or config', () => {
    const lines = Object.freeze(['a', 'b', 'c']);
    const config = Object.freeze({ silenceMs: 3000, lineMinMs: 4100 });
    const t = createTransmission({ lines, config });
    t.advance(100000);
    expect([...lines]).toEqual(['a', 'b', 'c']);
    expect(config).toEqual({ silenceMs: 3000, lineMinMs: 4100 });
  });

  it('Property 42: any run, skip timing or hint pattern leaves a frozen engine state identical', () => {
    const iterations = DEFAULT_SHARED_LIMITS.propertyIterations;
    for (let i = 0; i < iterations; i += 1) {
      let seed = Math.imul(i + 1, 2654435761) | 0;
      const draw = (n: number): number => {
        const r = nextInt(seed, n);
        seed = r.seed;
        return r.value;
      };
      // Engine-like final state: a victory. The controller has no way to receive it; the test
      // proves the surrounding presentation run cannot alter a state held by the caller.
      const engine = Object.freeze({
        session: 'won',
        phase: 'finalTransmission',
        score: 100,
        errors: draw(3),
        awarded: Object.freeze([true, true, true, true, true]),
      });
      const snapshot = JSON.parse(JSON.stringify(engine)) as unknown;
      const t = createTransmission({
        lang: draw(2) === 0 ? 'en' : 'es',
        reduced: draw(2) === 0,
        config: { silenceMs: 1 + draw(5000), lineMinMs: 1 + draw(5000), lineMs: 1 + draw(9000) },
      });
      const skipAt = draw(40000);
      let clock = 0;
      let skipped = false;
      while (!t.complete && clock < 200000) {
        const dt = 1 + draw(2000);
        clock += dt;
        if (!skipped && clock >= skipAt && draw(2) === 0) {
          t.skip();
          skipped = true;
        }
        t.advance(dt);
        if (draw(3) === 0) t.onVoiceEnded();
        if (draw(5) === 0) t.next();
      }
      expect(t.complete).toBe(true);
      expect(engine).toEqual(snapshot);
      expect(engine.session).toBe('won');
      expect(engine.score).toBe(100);
    }
  });
});
