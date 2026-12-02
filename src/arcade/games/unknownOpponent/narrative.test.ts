import { describe, expect, it } from 'vitest';

import { mixSeed, nextInt } from '../../shared/rng';
import { ENEMY_PHASES } from './config';
import type { EnemyPhase, UnknownOpponentState } from './config';
import { init } from './engine';
import {
  PHASE_LINES,
  createPhaseDialogueTracker,
  PHOTO_PLACEHOLDER_TEXT,
  PHOTO_UNAVAILABLE_TEXT,
  VICTORY_TITLE,
  phaseLineFor,
  rewardPresentation,
} from './narrative';

// LAST EXIT narrative adaptation (Block 07): the expected texts below follow the team canon (phase lines,
// victory and defeat titles). Only the strings changed; every rule, timing and structure assertion is original.
describe('narrative catalog', () => {
  it('has the exact EN and ES lines', () => {
    expect(phaseLineFor('anomaly', 'en')).toBe('One more night. That\u2019s what you promised.');
    expect(phaseLineFor('anomaly', 'es')).toBe('Una noche más. Eso fue lo que prometiste.');
    expect(phaseLineFor('entity', 'en')).toBe('The mirror remembers your movements.');
    expect(phaseLineFor('entity', 'es')).toBe('El espejo recuerda tus movimientos.');
    expect(phaseLineFor('reflection', 'en')).toBe('Why are you fighting yourself?');
    expect(phaseLineFor('reflection', 'es')).toBe('¿Por qué estás peleando contra ti mismo?');
  });

  it('has no line for The Stranger', () => {
    expect(phaseLineFor('stranger', 'en')).toBeNull();
    expect(phaseLineFor('stranger', 'es')).toBeNull();
  });

  it('never mentions The Archivist and is frozen', () => {
    for (const phase of ENEMY_PHASES) {
      for (const lang of ['en', 'es'] as const) {
        expect(phaseLineFor(phase, lang) ?? '').not.toMatch(/archivist|archivista/i);
      }
    }
    expect(Object.isFrozen(PHASE_LINES)).toBe(true);
    expect(VICTORY_TITLE).toBe('MEMORY RECOVERED');
  });
});

describe('rewardPresentation', () => {
  it('uses a supplied photograph', () => {
    const r = rewardPresentation({ photograph: { src: '/p.png', alt: 'Four friends' }, standalone: true });
    expect(r).toEqual({ kind: 'photograph', text: 'Four friends', src: '/p.png' });
    expect(Object.isFrozen(r)).toBe(true);
  });

  it('shows the placeholder only in standalone', () => {
    const r = rewardPresentation({ standalone: true });
    expect(r.kind).toBe('placeholder');
    expect(r.text).toBe(PHOTO_PLACEHOLDER_TEXT);
    expect(r.text).toBe(
      'PLACEHOLDER PHOTOGRAPH: Leo, Maya, Sam and Julian at Midnight Rentals (development only)',
    );
  });

  it('reports unavailable otherwise', () => {
    const r = rewardPresentation({ standalone: false });
    expect(r).toEqual({ kind: 'unavailable', text: PHOTO_UNAVAILABLE_TEXT });
    expect(r.text).toBe('Photograph unavailable.');
  });

  it('never mentions The Archivist', () => {
    for (const standalone of [true, false]) {
      expect(rewardPresentation({ standalone }).text).not.toMatch(/archivist/i);
    }
  });
});

describe('phaseLineFor language selection', () => {
  it('returns Spanish for es and English for en or an unknown language', () => {
    expect(phaseLineFor('anomaly', 'es')).toBe('Una noche más. Eso fue lo que prometiste.');
    expect(phaseLineFor('anomaly', 'en')).toBe('One more night. That\u2019s what you promised.');
    expect(phaseLineFor('entity', 'fr' as never)).toBe('The mirror remembers your movements.');
  });
});

describe('createPhaseDialogueTracker', () => {
  const playing = (over: Partial<UnknownOpponentState> = {}): UnknownOpponentState => ({
    ...init(1),
    session: 'playing',
    ...over,
  });
  const inPhase = (enemyPhase: EnemyPhase) => playing({ enemyPhase });
  const revealStarted = () =>
    playing({ enemyPhase: 'reflection', reveal: { started: true, remaining: 180, complete: false } });

  it('never accepts The Stranger', () => {
    const t = createPhaseDialogueTracker();
    expect(t.next(inPhase('stranger'))).toBeNull();
    expect(t.accept('stranger')).toBeNull();
    expect(t.hasDelivered('stranger')).toBe(false);
  });

  it('delivers the Anomaly, Entity, and Reflection reveal lines once each, with both languages', () => {
    const t = createPhaseDialogueTracker();
    const a = t.next(inPhase('anomaly'));
    expect(a?.phase).toBe('anomaly');
    expect(a?.line.es).toBe('Una noche más. Eso fue lo que prometiste.');
    expect(a?.line.en).toBe('One more night. That\u2019s what you promised.');
    expect(t.next(inPhase('anomaly'))).toBeNull();
    expect(t.next(inPhase('anomaly'))).toBeNull();
    expect(t.next(inPhase('entity'))?.phase).toBe('entity');
    expect(t.next(inPhase('entity'))).toBeNull();
    expect(t.next(revealStarted())?.phase).toBe('reflection');
    expect(t.next(revealStarted())).toBeNull();
    expect(t.next(playing({ enemyPhase: 'reflection' }))).toBeNull();
  });

  it('does not deliver outside a playing run', () => {
    const t = createPhaseDialogueTracker();
    expect(t.next({ ...inPhase('anomaly'), session: 'ready' })).toBeNull();
    expect(t.next({ ...inPhase('anomaly'), session: 'lost' })).toBeNull();
    expect(t.hasDelivered('anomaly')).toBe(false);
  });

  it('delivers again after reset (Retry)', () => {
    const t = createPhaseDialogueTracker();
    expect(t.next(inPhase('anomaly'))).not.toBeNull();
    t.reset();
    expect(t.hasDelivered('anomaly')).toBe(false);
    expect(t.next(inPhase('anomaly'))).not.toBeNull();
    expect(createPhaseDialogueTracker().next(inPhase('anomaly'))).not.toBeNull();
  });

  it('delivered lines never mention The Archivist', () => {
    const t = createPhaseDialogueTracker();
    for (const phase of ENEMY_PHASES) {
      const d = t.accept(phase);
      if (d !== null) expect(`${d.line.en} ${d.line.es}`).not.toMatch(/archivist|archivista/i);
    }
  });

  // Property 70: each phase with a line is accepted at most once per run, The Stranger never, and a reset
  // lets every phase be accepted again. Seeded, deterministic sequences of notifications.
  it('Property 70: at most once per phase per run over seeded notification sequences', () => {
    // **Validates: Requirements 25.12, 25.14, 25.15, 25.24, 26.36**
    for (let iteration = 0; iteration < 100; iteration += 1) {
      let seed = mixSeed(70, iteration);
      const t = createPhaseDialogueTracker();
      let accepted = new Map<EnemyPhase, number>();
      const length = 1 + (iteration % 24);
      for (let i = 0; i < length; i += 1) {
        const roll = nextInt(seed, 9);
        seed = roll.seed;
        if (roll.value === 8) {
          t.reset();
          accepted = new Map();
          continue;
        }
        const phase = ENEMY_PHASES[roll.value % ENEMY_PHASES.length];
        const result = roll.value < 4 ? t.accept(phase) : t.next(roll.value % 2 === 0 ? inPhase(phase) : playing({ enemyPhase: phase }));
        if (result !== null) {
          expect(result.phase).not.toBe('stranger');
          accepted.set(result.phase, (accepted.get(result.phase) ?? 0) + 1);
        }
      }
      for (const [, count] of accepted) expect(count).toBe(1);
    }
  });
});
