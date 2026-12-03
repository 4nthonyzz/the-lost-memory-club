import { describe, expect, it } from 'vitest';
import { DEAD_FREQUENCY_GAME_ID, SECOND_TAPE_ID, SNAKE_GAME_ID } from '../core/contracts';
import { ACT_LINKS } from '../core/progression';
import type { CabinetRescueState } from '../core/cabinetStatus';
import { arcadeAwakenedNotice, cabinetLabel, cabinetName, cabinetStatusLabel, formatSecretRequirement, friendForGame, friendForTape, getFlowStrings, tapeFriendLine } from './flowStrings';

describe('readable secret requirements', () => {
  it('names every missing item in both languages without raw ids', () => {
    const requirements = [
      { kind: 'tape', tapeId: SECOND_TAPE_ID },
      { kind: 'arcade', gameId: DEAD_FREQUENCY_GAME_ID },
      { kind: 'box' },
      { kind: 'polaroids', have: 1, need: 3 },
    ] as const;
    for (const language of ['en', 'es'] as const) {
      for (const requirement of requirements) {
        const text = formatSecretRequirement(requirement, language);
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toMatch(/tape-00\d|dead-frequency|julian-maya-box|snake-001/);
      }
    }
    expect(formatSecretRequirement({ kind: 'tape', tapeId: SECOND_TAPE_ID }, 'es')).toMatch(/^Cinta 02/);
    expect(formatSecretRequirement({ kind: 'polaroids', have: 1, need: 3 }, 'en')).toBe('3 anomalous Polaroids (1/3)');
    expect(formatSecretRequirement({ kind: 'box' }, 'en')).toBe('Julian and Maya\u2019s box');
  });
});

describe('cabinet names and copy', () => {
  it('shows the arcade names of the three cabinets', () => {
    expect(cabinetName(SNAKE_GAME_ID)).toBe('SNAKE.EXE');
    expect(cabinetName(DEAD_FREQUENCY_GAME_ID)).toBe('DEAD FREQUENCY');
    expect(cabinetName('unknown-game')).toBe('unknown-game');
  });

  it('keeps both languages complete for the member titles and the HUD', () => {
    const en = getFlowStrings('en');
    const es = getFlowStrings('es');
    expect(es.hud.reset).toBe('\u21bb Reiniciar');
    expect(en.hud.reset).toBe('\u21bb Reset');
    expect(es.operator.cover).toContain('JULIAN REYES');
    expect(es.operator.lastShift).toContain('30-09-1998');
    expect(es.endings.missingPrefix).toBe('Faltan: ');
    expect(en.endings.missingPrefix).toBe('Missing: ');
    expect(es.arcade.lore.shadow).toContain('LAST EXIT');
    expect(es.arcade.failureLines.snake).toHaveLength(3);
    expect(en.arcade.failureLines.dead[2]).toContain('other side');
  });

  it('builds the cabinet-specific atmospheric toast', () => {
    expect(arcadeAwakenedNotice('dead-frequency-001', 'es')).toContain('DEAD FREQUENCY');
    expect(arcadeAwakenedNotice('shadow-fight-001', 'en')).toBe('The LAST EXIT cabinet has just switched on by itself.');
    expect(arcadeAwakenedNotice('shadow-fight-001', 'es')).toBe('La cabina LAST EXIT acaba de encenderse sola.');
    expect(arcadeAwakenedNotice('shadow-fight-001', 'en')).not.toMatch(/SHADOW FIGHT/i);
  });

  it('builds the lock message from the tape number', () => {
    expect(getFlowStrings('en').arcade.lockedBy(3)).toBe('Cabinet locked \u2014 complete LAST EXIT and collect Tape 03 first.');
    expect(getFlowStrings('es').arcade.lockedBy(3)).toBe('Cabina bloqueada \u2014 completa LAST EXIT y recoge primero la Cinta 03.');
  });

  it('names the second cabinet LAST EXIT in both languages', () => {
    for (const language of ['en', 'es'] as const) {
      expect(cabinetLabel('shadow-fight-001', language)).toBe('LAST EXIT');
      expect(getFlowStrings(language).arcade.label.shadow).toBe('LAST EXIT');
    }
  });

  it('lists the real control keys in help and controls for all three cabinets (EN + ES)', () => {
    const tokens = {
      snake: ['WASD'],
      shadow: ['A/D', '\u2190/\u2192', 'W', '\u2191', 'J/Z/1', 'K/X/2', 'L/C/3'],
      dead: ['A/D', '\u2190/\u2192', 'Shift', 'W/S', '\u2191/\u2193', '0.1 MHz'],
    } as const;
    for (const language of ['en', 'es'] as const) {
      const arcade = getFlowStrings(language).arcade;
      for (const kind of ['snake', 'shadow', 'dead'] as const) {
        for (const text of [arcade.help[kind], getFlowStrings(language).cabinetMenu.controls[kind]]) {
          for (const token of tokens[kind]) expect(text).toContain(token);
        }
      }
      expect(arcade.help.snake).toMatch(language === 'es' ? /flechas/ : /Arrow keys/);
      expect(arcade.help.dead).toMatch(/Space|Espacio/);
    }
  });
});

describe('Friend lookup (rescue-status Property 1)', () => {
  /** Validates: Requirements 1.1 */
  it('maps acts 1, 2 and 3 to Maya, Leo and Sam for every ACT_LINKS entry', () => {
    const expected = { 1: 'Maya', 2: 'Leo', 3: 'Sam' } as const;
    expect(ACT_LINKS).toHaveLength(3);
    for (const link of ACT_LINKS) {
      expect(friendForGame(link.gameId)).toBe(expected[link.act as 1 | 2 | 3]);
      expect(friendForTape(link.tapeId)).toBe(expected[link.act as 1 | 2 | 3]);
    }
  });

  it('returns null for unknown ids', () => {
    expect(friendForGame('nope')).toBeNull();
    expect(friendForTape('nope')).toBeNull();
    expect(tapeFriendLine('nope', 'en')).toBe('');
  });
});

describe('Friend reference text (rescue-status Property 2)', () => {
  const ENGLISH_ONLY = ['the', 'and', 'trapped', 'memory', 'tape', 'rescued', 'in', 'is', 'of', 'her', 'his'];

  /** Validates: Requirements 1.4 */
  it('is non-empty in both languages and names the Friend and cabinet', () => {
    for (const link of ACT_LINKS) {
      for (const language of ['en', 'es'] as const) {
        const line = tapeFriendLine(link.tapeId, language);
        expect(line.trim().length).toBeGreaterThan(0);
        expect(line).toContain(friendForTape(link.tapeId)!);
        expect(line).toContain(getFlowStrings(language).arcade.label[['snake', 'shadow', 'dead'][link.act - 1] as 'snake']);
      }
    }
  });

  /** Validates: Requirements 1.4 */
  it('contains no English-only words in Spanish besides proper nouns', () => {
    for (const link of ACT_LINKS) {
      const words = tapeFriendLine(link.tapeId, 'es').toLowerCase().split(/[^a-z\u00e1\u00e9\u00ed\u00f3\u00fa\u00f1]+/).filter(Boolean);
      for (const word of ENGLISH_ONLY) expect(words).not.toContain(word);
    }
  });
});
describe('cabinet status labels (rescue-status Property 8)', () => {
  const ENGLISH_ONLY = ['the', 'and', 'not', 'yet', 'rescued', 'memory', 'recovered', 'locked', 'cabinet', 'complete', 'collect', 'first', 'watch', 'capture', 'tape', 'polaroid'];
  const REASONS = ['missing-tape', 'missing-clue', 'missing-polaroid', 'previous-cabinet'] as const;
  const states: CabinetRescueState[] = ACT_LINKS.flatMap((link) => {
    const base = { gameId: link.gameId, act: link.act, tapeId: link.tapeId };
    return [
      ...REASONS.map((lockReason) => ({ ...base, status: 'locked' as const, lockReason })),
      { ...base, status: 'ready' as const },
      { ...base, status: 'rescued' as const },
    ];
  });

  /** Validates: Requirements 2.7 */
  it('is non-empty for every gameId, status and lock reason in both languages', () => {
    for (const rescue of states) {
      for (const language of ['en', 'es'] as const) {
        expect(cabinetStatusLabel(rescue, language).trim().length).toBeGreaterThan(0);
      }
    }
  });

  /** Validates: Requirements 2.7 (Polaroid, Tape-free proper nouns excluded from the word list) */
  it('contains no English-only words in Spanish', () => {
    for (const rescue of states) {
      const words = cabinetStatusLabel(rescue, 'es').toLowerCase().split(/[^a-z\u00e1\u00e9\u00ed\u00f3\u00fa\u00f1]+/).filter(Boolean);
      for (const word of ENGLISH_ONLY.filter((w) => w !== 'polaroid')) expect(words).not.toContain(word);
    }
  });

  /** Validates: Requirements 2.1, 2.2, 2.3, 2.4 */
  it('produces the exact strings for all three Friends in both languages', () => {
    const at = (act: 1 | 2 | 3, status: CabinetRescueState['status'], lockReason?: CabinetRescueState['lockReason']) =>
      states.find((s) => s.act === act && s.status === status && s.lockReason === lockReason)!;
    expect(cabinetStatusLabel(at(1, 'locked', 'missing-tape'), 'en')).toBe('Maya \u2014 Locked: find Tape 01');
    expect(cabinetStatusLabel(at(1, 'locked', 'missing-tape'), 'es')).toBe('Maya \u2014 Bloqueada: encuentra la Cinta 01');
    expect(cabinetStatusLabel(at(2, 'locked', 'previous-cabinet'), 'en')).toBe('Leo \u2014 Locked: win SNAKE.EXE first');
    expect(cabinetStatusLabel(at(2, 'locked', 'previous-cabinet'), 'es')).toBe('Leo \u2014 Bloqueado: gana primero SNAKE.EXE');
    expect(cabinetStatusLabel(at(3, 'locked', 'previous-cabinet'), 'en')).toBe('Sam \u2014 Locked: win LAST EXIT first');
    expect(cabinetStatusLabel(at(3, 'locked', 'previous-cabinet'), 'es')).toBe('Sam \u2014 Bloqueado: gana primero LAST EXIT');
    expect(cabinetStatusLabel(at(3, 'locked', 'missing-clue'), 'es')).toBe('Sam \u2014 Bloqueado: mira la cinta para hallar la pista');
    expect(cabinetStatusLabel(at(2, 'locked', 'missing-polaroid'), 'en')).toBe('Leo \u2014 Locked: capture the Polaroid');
    expect(cabinetStatusLabel(at(2, 'locked', 'missing-polaroid'), 'es')).toBe('Leo \u2014 Bloqueado: captura la Polaroid');
    expect(cabinetStatusLabel(at(1, 'ready'), 'en')).toBe('Maya \u2014 Not yet rescued');
    expect(cabinetStatusLabel(at(1, 'ready'), 'es')).toBe('Maya \u2014 A\u00fan sin rescatar');
    expect(cabinetStatusLabel(at(3, 'ready'), 'es')).toBe('Sam \u2014 A\u00fan sin rescatar');
    expect(cabinetStatusLabel(at(1, 'rescued'), 'en')).toBe('Memory recovered \u2014 Maya rescued');
    expect(cabinetStatusLabel(at(1, 'rescued'), 'es')).toBe('Recuerdo recuperado \u2014 Maya rescatada');
    expect(cabinetStatusLabel(at(2, 'rescued'), 'es')).toBe('Recuerdo recuperado \u2014 Leo rescatado');
    expect(cabinetStatusLabel(at(3, 'rescued'), 'es')).toBe('Recuerdo recuperado \u2014 Sam rescatado');
  });

  /** Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5 (Property 3) */
  it('names the Friend, the state text, the reason and the right Spanish gender for every combination', () => {
    const expected = { 1: 'Maya', 2: 'Leo', 3: 'Sam' } as const;
    const reasonText = (rescue: CabinetRescueState, language: 'en' | 'es'): string => {
      const previous = ACT_LINKS.find((l) => l.act === rescue.act - 1);
      const previousLabel = previous ? cabinetLabel(previous.gameId, language) : '';
      switch (rescue.lockReason) {
        case 'missing-tape': return language === 'es' ? `encuentra la Cinta 0${rescue.act}` : `find Tape 0${rescue.act}`;
        case 'missing-clue': return language === 'es' ? 'mira la cinta para hallar la pista' : 'watch the tape for the clue';
        case 'missing-polaroid': return language === 'es' ? 'captura la Polaroid' : 'capture the Polaroid';
        default: return language === 'es' ? `gana primero ${previousLabel}` : `win ${previousLabel} first`;
      }
    };
    for (const rescue of states) {
      const friend = expected[rescue.act];
      const feminine = friend === 'Maya';
      for (const language of ['en', 'es'] as const) {
        const label = cabinetStatusLabel(rescue, language);
        expect(label).toContain(friend);
        if (rescue.status === 'locked') {
          // Act 1 has no previous cabinet, so its reason falls back to lockedBy.
          if (rescue.lockReason === 'previous-cabinet' && rescue.act === 1) continue;
          expect(label.startsWith(friend)).toBe(true);
          const marker = language === 'es' ? (feminine ? 'Bloqueada:' : 'Bloqueado:') : 'Locked:';
          expect(label).toContain(marker);
          if (language === 'es') expect(label).not.toContain(feminine ? 'Bloqueado' : 'Bloqueada');
          expect(label.endsWith(reasonText(rescue, language))).toBe(true);
        } else if (rescue.status === 'ready') {
          expect(label.startsWith(friend)).toBe(true);
          expect(label.endsWith(language === 'es' ? 'A\u00fan sin rescatar' : 'Not yet rescued')).toBe(true);
        } else {
          const tail = language === 'es' ? (feminine ? 'rescatada' : 'rescatado') : 'rescued';
          expect(label.endsWith(`${friend} ${tail}`)).toBe(true);
        }
      }
    }
  });

  it('falls back to the lockedBy text after the Friend prefix when lockReason is absent', () => {
    const rescue: CabinetRescueState = { gameId: ACT_LINKS[1]!.gameId, act: 2, tapeId: ACT_LINKS[1]!.tapeId, status: 'locked' };
    expect(cabinetStatusLabel(rescue, 'en')).toBe(`Leo \u2014 Locked: ${getFlowStrings('en').arcade.lockedBy(2)}`);
    expect(cabinetStatusLabel(rescue, 'es')).toBe(`Leo \u2014 Bloqueado: ${getFlowStrings('es').arcade.lockedBy(2)}`);
  });
});

describe('tape pickup feedback (rescue-status Property 11)', () => {
  const ACTION = { en: '[E] / [F] Use TV & VCR', es: '[E] / [F] Usar TV y VCR' } as const;
  /** Validates: Requirements 6.7 */
  it('names the exact TV/VCR action string for every tape in both languages', () => {
    for (const link of ACT_LINKS) {
      for (const language of ['en', 'es'] as const) {
        expect(getFlowStrings(language).world.tapePickup[link.tapeId]).toContain(ACTION[language]);
      }
    }
  });
  it('describes the Leo token on the CRT monitor stack, not the reception desk', () => {
    expect(getFlowStrings('en').world.searchFeedback['token-filing-b']).toContain('CRT monitors');
    expect(getFlowStrings('es').world.searchFeedback['token-filing-b']).toContain('monitores CRT');
    for (const language of ['en', 'es'] as const) {
      expect(getFlowStrings(language).world.searchFeedback['token-filing-b']).not.toMatch(/reception desk|recepci\u00f3n/);
    }
  });
});
