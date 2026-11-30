import { describe, expect, it } from 'vitest';
import { DEAD_FREQUENCY_GAME_ID, SECOND_TAPE_ID, SNAKE_GAME_ID } from '../core/contracts';
import { ACT_LINKS } from '../core/progression';
import type { CabinetRescueState } from '../core/cabinetStatus';
import { arcadeAwakenedNotice, cabinetName, cabinetStatusLabel, formatSecretRequirement, friendForGame, friendForTape, getFlowStrings, tapeFriendLine } from './flowStrings';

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
    expect(arcadeAwakenedNotice('shadow-fight-001', 'en')).toContain('LAST EXIT / SHADOW FIGHT');
  });

  it('builds the lock message from the tape number', () => {
    expect(getFlowStrings('en').arcade.lockedBy(3)).toBe('Cabinet locked — complete SHADOW FIGHT and collect Tape 03 first.');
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

  /** Validates: Requirements 2.7 */
  it('contains no English-only words in Spanish', () => {
    for (const rescue of states.filter((s) => s.status !== 'locked')) {
      const words = cabinetStatusLabel(rescue, 'es').toLowerCase().split(/[^a-z\u00e1\u00e9\u00ed\u00f3\u00fa\u00f1]+/).filter(Boolean);
      for (const word of ENGLISH_ONLY) expect(words).not.toContain(word);
    }
  });

  /** Validates: Requirements 2.7 */
  it('names the right Friend when rescued, and reuses lockedBy when locked', () => {
    const expected = { 1: 'Maya', 2: 'Leo', 3: 'Sam' } as const;
    for (const rescue of states) {
      for (const language of ['en', 'es'] as const) {
        const label = cabinetStatusLabel(rescue, language);
        if (rescue.status === 'rescued') expect(label).toContain(expected[rescue.act]);
        if (rescue.status === 'locked') expect(label).toBe(getFlowStrings(language).arcade.lockedBy(rescue.act));
      }
    }
    const maya = states.find((s) => s.status === 'rescued' && s.act === 1)!;
    expect(cabinetStatusLabel(maya, 'en')).toBe('Memory recovered \u2014 Maya rescued');
    expect(cabinetStatusLabel(maya, 'es')).toBe('Recuerdo recuperado \u2014 Maya rescatada');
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
