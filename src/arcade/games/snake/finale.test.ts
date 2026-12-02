import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { DEFAULT_SNAKE_CONFIG, type SnakeState } from './config';
import {
  FINALE_BLACKOUT_MS,
  FINALE_TEXT,
  advanceFinale,
  buildSnakeFinale,
  finaleTextFor,
  finaleView,
  narrativeRevealText,
  revealAnnouncement,
  revealText,
  skipFinale,
  startSnakeFinale,
  type SnakeFinaleRun,
} from './finale';

const total = (stages: { durationMs: number }[]): number =>
  stages.reduce((sum, s) => sum + s.durationMs, 0);

function wonState(): SnakeState {
  return {
    session: 'won',
    rngSeed: 7,
    body: [
      { x: 5, y: 5 },
      { x: 4, y: 5 },
    ],
    dir: 'right',
    queue: [],
    fragment: null,
    fragments: 10,
    score: 100,
    history: [{ x: 5, y: 5 }],
    ghost: { kind: 'frozen' },
    ghostStatus: 'frozen',
    ghostCells: [{ x: 1, y: 1 }],
    frozenGhostCells: [{ x: 1, y: 1 }],
    ghostBody: null,
    ghostDir: null,
    pursuitTick: 0,
    placementTier: 'full',
    phase: 4,
    lastEvents: [{ kind: 'message', fragment: 10 }],
  };
}

function runToEnd(run: SnakeFinaleRun): SnakeFinaleRun {
  let r = run;
  for (let i = 0; i < 1000 && !r.timeline.done; i += 1) r = advanceFinale(r, 16);
  return r;
}

describe('buildSnakeFinale', () => {
  it('normal sequence has the four stages within finaleMaxMs and one brief blackout limit', () => {
    const stages = buildSnakeFinale({ reduced: false });
    expect(stages.map((s) => s.id)).toEqual(['attack', 'corruption', 'collapse', 'reveal']);
    expect(total(stages)).toBeLessThanOrEqual(DEFAULT_SNAKE_CONFIG.finaleMaxMs);
    expect(FINALE_BLACKOUT_MS).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxShutdownMs);
  });

  it('reduced sequence is static text within reducedFinaleMs, with no shutdown stage', () => {
    const stages = buildSnakeFinale({ reduced: true });
    expect(stages.map((s) => s.id)).toEqual(['failure', 'recovering', 'reveal']);
    expect(total(stages)).toBeLessThanOrEqual(DEFAULT_SNAKE_CONFIG.reducedFinaleMs);
  });

  it('fits shorter configured maximums', () => {
    const cfg = { finaleMaxMs: 2000, reducedFinaleMs: 800 };
    expect(total(buildSnakeFinale({ reduced: false, config: cfg }))).toBeLessThanOrEqual(2000);
    expect(total(buildSnakeFinale({ reduced: true, config: cfg }))).toBeLessThanOrEqual(800);
  });
});

describe('revealText', () => {
  it('shows a supplied production code as given', () => {
    expect(revealText({ hiddenCode: 'ABC-123', standalone: false })).toBe('ABC-123');
  });
  it('labels the placeholder in standalone mode', () => {
    expect(revealText({ hiddenCode: 'PLACEHOLDER-CODE', standalone: true })).toBe(
      'PLACEHOLDER-CODE (development placeholder)',
    );
  });
  // Integration change: the original asserted "Hidden file recovered. Code unavailable." here. The integrated
  // game never shows a missing-code message; without a code the reveal is atmospheric narrative only.
  it('shows the atmospheric narrative when none is supplied and never invents a code', () => {
    for (const standalone of [false, true]) {
      expect(revealText({ standalone })).toBe(narrativeRevealText('en'));
      expect(revealText({ hiddenCode: '  ', standalone })).toBe(narrativeRevealText('en'));
    }
    expect(narrativeRevealText('en')).toBe('31-09-98\nNO ONE LEAVES CLEAN');
    expect(narrativeRevealText()).toBe(narrativeRevealText('en'));
    expect(narrativeRevealText('es')).toBe('31-09-98\nNADIE SALE SIN MANCHAS');
    expect(narrativeRevealText('en')).not.toMatch(/code unavailable/i);
    expect(narrativeRevealText('es')).not.toMatch(/c[oó]digo no disponible/i);
  });
  it('localizes the reveal and the live-region announcement', () => {
    expect(revealText({ language: 'es' })).toBe(narrativeRevealText('es'));
    expect(revealAnnouncement(narrativeRevealText('en'), 'en')).toBe('Hidden file recovered. 31-09-98. NO ONE LEAVES CLEAN.');
    expect(revealAnnouncement(narrativeRevealText('es'), 'es')).toBe('Archivo oculto recuperado. 31-09-98. NADIE SALE SIN MANCHAS.');
    expect(revealAnnouncement('ABC-123', 'en')).toBe('Hidden file recovered. Code: ABC-123.');
  });
  it('localizes the stage titles and keeps the date identical in both languages', () => {
    expect(finaleTextFor('en').breach).toBe('SYSTEM BREACH');
    expect(finaleTextFor('es').breach).toBe('FALLO DEL SISTEMA');
    expect(finaleTextFor('en').revealTitle).toBe('HIDDEN FILE RECOVERED');
    expect(finaleTextFor('es').revealTitle).toBe('ARCHIVO OCULTO RECUPERADO');
    expect(finaleTextFor('en').revealDate).toBe(finaleTextFor('es').revealDate);
    expect(FINALE_TEXT).toEqual(finaleTextFor('en'));
  });
});

describe('finale run', () => {
  it('blacks out only briefly in normal mode and never in reduced mode', () => {
    let run = startSnakeFinale({ reduced: false });
    let blackoutMs = 0;
    while (!run.timeline.done) {
      if (finaleView(run).blackout) blackoutMs += 10;
      run = advanceFinale(run, 10);
    }
    expect(blackoutMs).toBeGreaterThan(0);
    expect(blackoutMs).toBeLessThanOrEqual(DEFAULT_SHARED_LIMITS.maxShutdownMs);

    let reduced = startSnakeFinale({ reduced: true });
    while (!reduced.timeline.done) {
      expect(finaleView(reduced).blackout).toBe(false);
      reduced = advanceFinale(reduced, 10);
    }
  });

  it('ends on the reveal view after completion and after skip', () => {
    const done = finaleView(runToEnd(startSnakeFinale({ reduced: false, hiddenCode: 'X1' })));
    const skipped = finaleView(skipFinale(startSnakeFinale({ reduced: false, hiddenCode: 'X1' })));
    for (const view of [done, skipped]) {
      expect(view.stage).toBe('reveal');
      expect(view.done).toBe(true);
      expect(view.revealText).toBe('X1');
    }
  });

  it('leaves the engine state deep-equal after completing and after skipping', () => {
    const state = wonState();
    const snapshot = structuredClone(state);
    runToEnd(startSnakeFinale({ reduced: false, hiddenCode: 'C', standalone: false }));
    expect(state).toEqual(snapshot);
    skipFinale(advanceFinale(startSnakeFinale({ reduced: true }), 300));
    expect(state).toEqual(snapshot);
    expect(Object.isFrozen(state)).toBe(false);
  });
});
