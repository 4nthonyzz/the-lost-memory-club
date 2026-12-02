import { describe, expect, it } from 'vitest';

import type { SnakeEvent } from './config';
import { SNAKE_MESSAGES, snakeMessageFor, snakeMessageFromEvents } from './messages';
import { MESSAGE_FRAGMENTS } from './snakeText';

// Integration change: the original asserted the provisional English messages ("TRACKING LOST. SOMETHING ELSE WAS
// RECORDED." and so on). The integrated project replaced them with its narrative messages in English and Spanish.
// The triggers (fragments 3, 5, 7, 9 and 10) and the lookup behavior are unchanged and keep their tests.

const EXPECTED = {
  en: {
    3: 'THIS MEMORY HAS BEEN EDITED.',
    5: 'SOMETHING ELSE WAS RECORDED.',
    7: 'YOU CANNOT KEEP ME ON A TAPE.',
    9: 'JULIAN... STOP REWINDING.',
    10: 'SYSTEM FAILURE. WELCOME BACK.',
  },
  es: {
    3: 'ESTE RECUERDO FUE EDITADO.',
    5: 'ALGO MÁS FUE GRABADO.',
    7: 'NO PUEDES GUARDARME EN UNA CINTA.',
    9: 'JULIAN... DEJA DE REBOBINAR.',
    10: 'FALLO DEL SISTEMA. BIENVENIDO DE NUEVO.',
  },
} as const;

describe('snakeMessageFor', () => {
  it('returns the narrative text for fragments 3, 5, 7, 9 and 10 in English (the default)', () => {
    for (const fragment of MESSAGE_FRAGMENTS) {
      expect(snakeMessageFor(fragment)).toBe(EXPECTED.en[fragment as 3 | 5 | 7 | 9 | 10]);
      expect(snakeMessageFor(fragment, 'en')).toBe(EXPECTED.en[fragment as 3 | 5 | 7 | 9 | 10]);
    }
    expect(new Set(Object.values(SNAKE_MESSAGES)).size).toBe(5);
    expect([...MESSAGE_FRAGMENTS]).toEqual([3, 5, 7, 9, 10]);
  });

  it('returns the narrative text for fragments 3, 5, 7, 9 and 10 in Spanish', () => {
    for (const fragment of MESSAGE_FRAGMENTS) {
      expect(snakeMessageFor(fragment, 'es')).toBe(EXPECTED.es[fragment as 3 | 5 | 7 | 9 | 10]);
    }
  });

  it('returns nothing for every other fragment count, in both languages', () => {
    for (const language of ['en', 'es'] as const) {
      for (const n of [-1, 0, 1, 2, 4, 6, 8, 11, 100, 3.5, Number.NaN]) {
        expect(snakeMessageFor(n, language)).toBeUndefined();
      }
      expect(snakeMessageFor('toString' as unknown as number, language)).toBeUndefined();
    }
  });

  it('says nothing that the story keeps for later (no FOR J., ARCHIVE, forgiveness, death or Archivist)', () => {
    const forbidden = /FOR J|ARCHIVE|ARCHIVO|FORGIV|PERD[OÓ]N|MUERT|DEAD|DIED|ARCHIVIST|ARCHIVISTA|ARCHIVE-10/i;
    for (const language of ['en', 'es'] as const) {
      for (const fragment of MESSAGE_FRAGMENTS) {
        expect(snakeMessageFor(fragment, language)).not.toMatch(forbidden);
      }
    }
  });
});

describe('snakeMessageFromEvents', () => {
  it('ignores victory-adjacent and ghost events', () => {
    const events: SnakeEvent[] = [
      { kind: 'warning' },
      { kind: 'ghostFrozen' },
      { kind: 'heartbeatStart' },
      { kind: 'ghostDematerialized' },
    ];
    expect(snakeMessageFromEvents(events)).toBeUndefined();
    expect(snakeMessageFromEvents([])).toBeUndefined();
  });

  it('picks the message event even when ghost events share the tick', () => {
    const events: SnakeEvent[] = [
      { kind: 'message', fragment: 7 },
      { kind: 'warning' },
    ];
    expect(snakeMessageFromEvents(events)).toEqual({
      fragment: 7,
      text: 'YOU CANNOT KEEP ME ON A TAPE.',
    });
    expect(snakeMessageFromEvents(events, 'es')).toEqual({
      fragment: 7,
      text: 'NO PUEDES GUARDARME EN UNA CINTA.',
    });
  });

  it('ignores a message event with an unknown fragment', () => {
    expect(snakeMessageFromEvents([{ kind: 'message', fragment: 4 }])).toBeUndefined();
  });
});
