import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_LANGUAGE,
  DIALOGUE_CATALOG,
  LANGUAGES,
  dialogueFor,
  failureDialogueFor,
  finalLinesFor,
  getLanguage,
  resetLanguage,
  setLanguage,
  subscribe,
  DEFAULT_LOST_SIGNAL_LANGUAGE,
  LOST_SIGNAL_LINES,
  lineTextFor,
  lostSignalLine,
  recordingFor,
  roundLineId,
  type Language,
  type LostSignalLineId,
} from './dialogue';

afterEach(() => {
  resetLanguage();
});

const EN_ROUNDS = [
  ['First Contact', 'Is anyone there? Julian, can you hear me?'],
  ['The Counter', "The counter line went dead. Don't lose the signal."],
  ['The Generator', 'Something is wrong with the generator.'],
  ['Smoke', 'Get out! The smoke is already inside!'],
  ['The Last Signal', "Julian... hold the signal. Don't lose it."],
] as const;

const ES_ROUNDS = [
  '¿Hay alguien ahí? Julian, ¿puedes escucharme?',
  'La línea del mostrador se cortó. No pierdas la señal.',
  'Hay algo mal con el generador.',
  '¡Sal de ahí! El humo ya está dentro.',
  'Julian... mantén la señal. No la pierdas.',
] as const;

describe('catalog texts (verbatim)', () => {
  it('has the five English round fragments with titles', () => {
    EN_ROUNDS.forEach(([title, text], i) => {
      expect(dialogueFor(i + 1, 'en')).toEqual({ round: i + 1, title, text });
    });
  });

  it('has the five Spanish round fragments', () => {
    ES_ROUNDS.forEach((text, i) => {
      const d = dialogueFor(i + 1, 'es');
      expect(d?.text).toBe(text);
      expect(d?.title).toBe(EN_ROUNDS[i][0]);
    });
  });

  it('has the three failure lines in both languages', () => {
    expect([1, 2, 3].map((n) => failureDialogueFor(n, 'en'))).toEqual([
      "Julian? I can't hear you anymore.",
      'Julian, the signal is breaking up! Hurry!',
      'Julian... the signal is gone...',
    ]);
    expect([1, 2, 3].map((n) => failureDialogueFor(n, 'es'))).toEqual([
      '¿Julian? Ya no te escucho.',
      '¡Julian, la señal se corta! ¡Date prisa!',
      'Julian... la señal se ha ido...',
    ]);
  });

  // Block 08: the legacy final transmission lines follow the canon and reveal nothing about later tapes.
  it('has the three final transmission lines in both languages', () => {
    expect(finalLinesFor('en')).toEqual([
      'Midnight Rentals... eighty-nine point four.',
      'Julian, I can hear you now.',
      "Stay on the signal. I'm still here.",
    ]);
    expect(finalLinesFor('es')).toEqual([
      'Midnight Rentals... ochenta y nueve punto cuatro.',
      'Julian, ahora sí te escucho.',
      'No pierdas la señal. Sigo aquí.',
    ]);
  });

  it('has the same shape in en and es, and is deeply frozen', () => {
    const en = DIALOGUE_CATALOG.en;
    const es = DIALOGUE_CATALOG.es;
    expect(Object.keys(en)).toEqual(Object.keys(es));
    expect(en.roundDialogue).toHaveLength(es.roundDialogue.length);
    expect(en.failure).toHaveLength(es.failure.length);
    expect(en.finalLines).toHaveLength(es.finalLines.length);
    for (const lang of LANGUAGES) {
      const t = DIALOGUE_CATALOG[lang];
      expect(Object.isFrozen(t)).toBe(true);
      expect(Object.isFrozen(t.roundDialogue)).toBe(true);
      expect(Object.isFrozen(t.roundDialogue[0])).toBe(true);
      expect(Object.isFrozen(t.failure)).toBe(true);
      expect(Object.isFrozen(t.finalLines)).toBe(true);
    }
    expect(Object.isFrozen(DIALOGUE_CATALOG)).toBe(true);
    expect(Object.isFrozen(LANGUAGES)).toBe(true);
  });
});

describe('helpers', () => {
  it('returns undefined outside the defined rounds and error numbers', () => {
    for (const r of [0, 6, -1, 1.5, Number.NaN]) expect(dialogueFor(r, 'en')).toBeUndefined();
    for (const e of [0, 4, -1, 2.5, Number.NaN]) expect(failureDialogueFor(e, 'es')).toBeUndefined();
  });

  it('falls back to English for an unknown language', () => {
    expect(dialogueFor(1, 'fr' as Language)?.text).toBe(EN_ROUNDS[0][1]);
    expect(finalLinesFor('xx' as Language)).toBe(DIALOGUE_CATALOG.en.finalLines);
  });

  it('lists en and es with English as the legacy default and Spanish as the Lost Signal default', () => {
    expect([...LANGUAGES]).toEqual(['en', 'es']);
    expect(DEFAULT_LANGUAGE).toBe('en');
    expect(DEFAULT_LOST_SIGNAL_LANGUAGE).toBe('es');
  });
});

describe('session language holder', () => {
  // CHANGED (task 3.19): the holder defaults to Spanish (Req 33.19). Before: 'en'.
  it('defaults to Spanish and keeps the selection across a simulated retry', () => {
    expect(getLanguage()).toBe('es');
    setLanguage('en');
    // A retry rebuilds all run state; the holder is not part of it.
    const afterRetry = getLanguage();
    expect(afterRetry).toBe('en');
    expect(dialogueFor(1, getLanguage())?.text).toBe(EN_ROUNDS[0][1]);
  });

  it('ignores invalid values, notifies only on change, and unsubscribes', () => {
    let calls = 0;
    const off = subscribe(() => {
      calls += 1;
    });
    // CHANGED (task 3.19): the default is 'es', so the no-change and change languages swap.
    setLanguage('fr' as Language);
    expect(getLanguage()).toBe('es');
    setLanguage('es');
    expect(calls).toBe(0);
    setLanguage('en');
    expect(calls).toBe(1);
    off();
    setLanguage('es');
    expect(calls).toBe(1);
  });

  it('resets to the default language', () => {
    setLanguage('en');
    resetLanguage();
    expect(getLanguage()).toBe('es');
  });
});

describe('Lost Signal catalog (Req 33.19, 33.20, Property 76)', () => {
  // Block 08 canon (approved round messages; secondary lines adapted). The voice slot ids are the original V3 ids.
  const EXPECTED: Array<[LostSignalLineId, string, string, string]> = [
    ['round1', 'maya-round-01', '¿Hay alguien ahí? Julian, ¿puedes escucharme?', 'Is anyone there? Julian, can you hear me?'],
    ['round2', 'maya-round-02', 'La línea del mostrador se cortó. No pierdas la señal.', "The counter line went dead. Don't lose the signal."],
    ['round3', 'julian-round-03', 'Hay algo mal con el generador.', 'Something is wrong with the generator.'],
    ['round4', 'sam-round-04', '¡Sal de ahí! El humo ya está dentro.', 'Get out! The smoke is already inside!'],
    ['round5', 'maya-round-05', 'Julian... mantén la señal. No la pierdas.', "Julian... hold the signal. Don't lose it."],
    ['correct', 'maya-response-ok', '¡Funcionó! Te escucho.', 'It worked! I can hear you.'],
    ['error1', 'maya-error-01', '¿Julian? Ya no te escucho.', "Julian? I can't hear you anymore."],
    ['error2', 'sam-error-02', '¡Julian, la señal se corta! ¡Date prisa!', 'Julian, the signal is breaking up! Hurry!'],
    ['defeat', 'maya-defeat', 'Julian... la señal se ha ido...', 'Julian... the signal is gone...'],
    ['victory', 'julian-final', 'Julian... ahora te escucho claro. Ochenta y nueve punto cuatro. Quédate conmigo.', 'Julian... I can hear you clearly now. Eighty-nine point four. Stay with me.'],
    ['ambient', 'ambient-whisper', 'Julian...', 'Julian...'],
    ['finalWhisper', 'final-whisper', 'No debiste responder.', "You shouldn't have answered."],
  ];

  it('has all 12 exact Spanish texts and English equivalents', () => {
    expect(LOST_SIGNAL_LINES).toHaveLength(12);
    for (const [id, , es, en] of EXPECTED) {
      expect(lineTextFor(id, 'es')).toBe(es);
      expect(lineTextFor(id, 'en')).toBe(en);
    }
  });

  it('returns the recording id only for Spanish', () => {
    for (const [id, rec] of EXPECTED) {
      expect(recordingFor(id, 'es')).toBe(rec);
      expect(recordingFor(id, 'en')).toBeNull();
      expect(recordingFor(id, 'fr' as Language)).toBeNull();
    }
  });

  it('uses the expected speakers and hides names for the whispers', () => {
    // Block 08 canon: Sam speaks rounds 1, 2, 3 and 5; Maya gives the round 4 emergency warning.
    expect([1, 2, 3, 4, 5].map((r) => lostSignalLine(roundLineId(r)!).speaker)).toEqual(['sam', 'sam', 'sam', 'maya', 'sam']);
    expect(lostSignalLine('ambient').anonymous).toBe(true);
    expect(lostSignalLine('finalWhisper').anonymous).toBe(true);
    expect(lostSignalLine('round1').anonymous).toBe(false);
  });

  it('maps rounds to line ids and never names the Archivist', () => {
    expect([1, 2, 3, 4, 5].map(roundLineId)).toEqual(['round1', 'round2', 'round3', 'round4', 'round5']);
    expect(roundLineId(6)).toBeUndefined();
    expect(JSON.stringify(LOST_SIGNAL_LINES)).not.toMatch(/archivist|archivista/i);
  });
});
