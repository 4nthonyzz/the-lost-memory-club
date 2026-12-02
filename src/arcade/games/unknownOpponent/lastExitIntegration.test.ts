/**
 * LAST EXIT integration checks for the migrated UNKNOWN OPPONENT (08-B.3).
 *
 * Node environment, fakes only. These tests cover what the integration added or adapted: the auto start (no
 * second START screen), the finale-complete signal the host waits for, the EN/ES narrative and HUD texts, the
 * confirmed 08-B.3 balance values, the preserved visual sizing, and the absence of any external audio source in
 * the runtime path of the integrated game.
 */
import { describe, expect, it } from 'vitest';
import { createFakeClock } from '../../shared/clock';
import type { KeyTargetLike } from '../../shared/input';
import type { SubtitleLine } from '../../shared/subtitles';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG, ENEMY_PHASES, MAX_HEALTH, type UnknownOpponentState } from './config';
import { init, step } from './engine';
import { PHASE_LINES, phaseLineFor } from './narrative';
import { hudText, localizedPhaseName, phaseDisplayName } from './renderer';
import { createUnknownOpponentController, unknownOpponentStatusText } from './unknownOpponentController';
import { UO_CANVAS_HEIGHT, UO_CANVAS_WIDTH, uoBackingScale } from './UnknownOpponentView';
import { opponentLabelText, uoText } from './uoText';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';

// Sources as raw text through Vite (the project has no Node typings). Stylesheets cannot be read raw under Vitest,
// so the CSS sizing rules are a manual check (see src/arcade/README.md).
const RAW = import.meta.glob(['./*.ts', './*.tsx', '../../adapters/*.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;
const read = (relative: string): string => {
  const text = RAW[`./${relative}`] ?? RAW[relative];
  if (text === undefined) throw new Error(`source not found: ${relative}`);
  return text;
};

const noKeys: KeyTargetLike = { addEventListener: () => undefined, removeEventListener: () => undefined };

function frames() {
  const pending = new Map<number, (t: number) => void>();
  let next = 1;
  return {
    request: (cb: (t: number) => void): number => {
      const id = next;
      next += 1;
      pending.set(id, cb);
      return id;
    },
    cancel: (id: number): void => {
      pending.delete(id);
    },
    run: (t: number): void => {
      const cbs = [...pending.values()];
      pending.clear();
      for (const cb of cbs) cb(t);
    },
    pending: (): number => pending.size,
  };
}

/** Ready state whose first tick is a knockout after a completed reveal (same construction as lifecycle.test.ts). */
function winningState(): UnknownOpponentState {
  const cfg = DEFAULT_UNKNOWN_OPPONENT_CONFIG;
  const base = init(3);
  const quick = (x: number, id: number, health: number) => ({
    x,
    facing: (x < 320 ? 1 : -1) as 1 | -1,
    health,
    mode: 'active' as const,
    modeTicks: 3,
    y: 0,
    vy: 0,
    airborne: false,
    landingTicksLeft: 0,
    attack: { id, kind: 'quick' as const, resolved: false },
  });
  return {
    ...base,
    player: quick(300, 1, cfg.attacks.quick.damage),
    enemy: quick(340, 2, cfg.damage.quick),
    enemyPhase: 'reflection',
    phasesEntered: [...ENEMY_PHASES],
    reveal: { started: true, remaining: 0, complete: true },
    label: 'YOU',
  };
}

function harness(options: { initialState?: UnknownOpponentState; autoStart?: boolean; language?: 'en' | 'es' } = {}) {
  const clock = createFakeClock(0);
  const f = frames();
  const order: string[] = [];
  const captions: SubtitleLine[] = [];
  const settings = { reducedMotion: false, reducedDistortion: false };
  const controller = createUnknownOpponentController({
    keyTarget: noKeys,
    clock,
    requestFrame: f.request,
    cancelFrame: f.cancel,
    seed: 1,
    ...(options.initialState !== undefined ? { initialState: options.initialState } : {}),
    autoStart: options.autoStart,
    getLanguage: () => options.language ?? 'en',
    getSettings: () => settings,
    draw: () => undefined,
    onStart: () => order.push('start'),
    onWin: (score) => order.push(`win:${score}`),
    onLost: () => order.push('lost'),
    onFinaleComplete: () => order.push('finale'),
    onCaption: (line) => captions.push(line),
  });
  const runFrames = (n: number, ms = 1000 / 60 + 0.001): void => {
    for (let i = 0; i < n; i += 1) {
      clock.advance(ms);
      f.run(clock.now());
    }
  };
  return { controller, clock, f, order, captions, step: runFrames, settings };
}

describe('auto start: no second START screen', () => {
  it('starts the run as soon as the controller starts, with one onStart', () => {
    const h = harness({ autoStart: true });
    h.controller.start();
    expect(h.controller.getState().session).toBe('playing');
    expect(h.order).toEqual(['start']);
    h.controller.dispose();
    expect(h.f.pending()).toBe(0);
  });

  it('keeps the original ready screen without autoStart (standalone use)', () => {
    const h = harness();
    h.controller.start();
    expect(h.controller.getState().session).toBe('ready');
    expect(h.order).toEqual([]);
    h.controller.dispose();
  });
});

describe('finale-complete signal for the host', () => {
  it('fires once, after the engine win and after the original victory finale has played', () => {
    const h = harness({ initialState: winningState(), autoStart: true });
    h.controller.start();
    h.step(2);
    expect(h.controller.getState().session).toBe('won');
    expect(h.order).toEqual(['start', 'win:100']);
    const v = UO_PRESENTATION_CONFIG.victory;
    // Not before the distortion, the photograph fade and the minimum hold have played.
    h.step(Math.floor(((v.distortMs + v.photoFadeMs) / 1000) * 60) - 5);
    expect(h.order).not.toContain('finale');
    h.step(Math.ceil(((v.minHoldMs + 400) / 1000) * 60));
    expect(h.order.filter((e) => e === 'finale')).toHaveLength(1);
    h.step(120);
    expect(h.order.filter((e) => e === 'finale')).toHaveLength(1);
    h.controller.dispose();
  });

  it('a skip (canvas click) completes the finale at once without changing the registered win', () => {
    const h = harness({ initialState: winningState(), autoStart: true });
    h.controller.start();
    h.step(2);
    h.controller.skipPresentation();
    h.step(1);
    expect(h.order).toEqual(['start', 'win:100', 'finale']);
    expect(h.controller.getState().score).toBe(100);
    h.controller.dispose();
  });

  it('never fires on a loss', () => {
    const base = init(3);
    const lost: UnknownOpponentState = {
      ...base,
      player: { ...base.player, x: 300, health: 5 },
      enemy: { ...winningState().enemy, health: 100 },
      enemyPhase: 'stranger',
      phasesEntered: ['stranger'],
      reveal: base.reveal,
      label: base.label,
    };
    const h = harness({ initialState: lost, autoStart: true });
    h.controller.start();
    h.step(400);
    expect(h.controller.getState().session).toBe('lost');
    expect(h.order).not.toContain('finale');
    expect(h.order.filter((e) => e === 'lost')).toHaveLength(1);
    h.controller.dispose();
  });
});

describe('preserved 08-B.3 balance (confirmed final configuration)', () => {
  const cfg = DEFAULT_UNKNOWN_OPPONENT_CONFIG;
  it('keeps the approved adaptive and block values', () => {
    expect(cfg.enemyReactionTicks).toBe(4);
    expect(cfg.enemyBlockCooldownTicks).toBe(45);
    expect(cfg.blockWindowTicks).toBe(60);
    expect(cfg.repetitionThreshold).toBe(3);
    expect(cfg.reflectionRepetitionThreshold).toBe(3);
  });

  it('keeps health, damage, counter damage, counter window, phase thresholds and the reveal pause', () => {
    expect(MAX_HEALTH).toBe(100);
    expect(cfg.damage).toEqual({ quick: 4, heavy: 10 });
    const counter = (d: number): number => Math.floor((d * cfg.counterMultiplierTenths) / 10);
    expect([counter(cfg.damage.quick), counter(cfg.damage.heavy)]).toEqual([6, 15]);
    expect(cfg.tickRate).toBe(60);
    expect(cfg.counterWindowTicks).toBe(60); // 1 second
    expect([...cfg.phaseThresholds]).toEqual([75, 40, 10]);
    expect(cfg.revealTicks).toBe(180); // mandatory 3 seconds
    expect(ENEMY_PHASES).toEqual(['stranger', 'anomaly', 'entity', 'reflection']);
  });
});

describe('LAST EXIT narrative (EN/ES)', () => {
  it('uses the adapted phase lines', () => {
    expect(phaseLineFor('anomaly', 'en')).toBe('One more night. That\u2019s what you promised.');
    expect(phaseLineFor('anomaly', 'es')).toBe('Una noche m\u00e1s. Eso fue lo que prometiste.');
    expect(phaseLineFor('entity', 'en')).toBe('The mirror remembers your movements.');
    expect(phaseLineFor('entity', 'es')).toBe('El espejo recuerda tus movimientos.');
    expect(phaseLineFor('reflection', 'en')).toBe('Why are you fighting yourself?');
    expect(phaseLineFor('reflection', 'es')).toBe('\u00bfPor qu\u00e9 est\u00e1s peleando contra ti mismo?');
    expect(phaseLineFor('stranger', 'en')).toBeNull();
  });

  it('shows the victory and defeat titles in both languages', () => {
    expect(uoText('en').victoryTitle).toBe('OPPONENT DEFEATED. MEMORY RECOVERED.');
    expect(uoText('es').victoryTitle).toBe('OPONENTE DERROTADO. RECUERDO RECUPERADO.');
    expect(uoText('en').defeatTitle).toBe('THE REFLECTION REMAINS.');
    expect(uoText('es').defeatTitle).toBe('EL REFLEJO PERMANECE.');
  });

  it('turns UNKNOWN into YOU (DESCONOCIDO into T\u00da) on the HUD', () => {
    const s = init(1);
    expect(hudText(s, 'en').opponent).toBe(`UNKNOWN ${s.enemy.health}`);
    expect(hudText(s, 'es').opponent).toBe(`DESCONOCIDO ${s.enemy.health}`);
    const you = { ...s, label: 'YOU' as const };
    expect(hudText(you, 'en').opponent).toBe(`YOU ${s.enemy.health}`);
    expect(hudText(you, 'es').opponent).toBe(`T\u00da ${s.enemy.health}`);
    expect(opponentLabelText('UNKNOWN', 'es')).toBe('DESCONOCIDO');
  });

  it('keeps the English phase names unchanged and localizes them in Spanish', () => {
    expect(phaseDisplayName('reflection')).toBe('The Reflection');
    expect(localizedPhaseName('reflection', 'es')).toBe('El Reflejo');
  });

  it('localizes the status line for screen readers', () => {
    const won = { ...init(1), session: 'won' as const, score: 100 };
    expect(unknownOpponentStatusText(won, false, null, 'en')).toBe('Opponent defeated. Memory recovered. Score 100 of 100.');
    expect(unknownOpponentStatusText(won, false, null, 'es')).toBe('Oponente derrotado. Recuerdo recuperado. Puntos 100 de 100.');
  });

  it('delivers the phase line as a Spanish caption when the host language is Spanish', () => {
    // Same construction as the original "speech default and captions" test: the Anomaly transition ends next tick.
    const base = step(init(1), { kind: 'start' });
    const entering: UnknownOpponentState = { ...base, enemy: { ...base.enemy, health: 75 }, transition: { remaining: 1 } };
    const h = harness({ initialState: entering, language: 'es' });
    h.controller.start();
    h.step(3);
    const voice = h.captions.filter((c) => c.kind === 'voice');
    expect(voice.map((c) => c.text)).toEqual(['Una noche m\u00e1s. Eso fue lo que prometiste.']);
    h.controller.dispose();
  });

  it('never names the Archivist, ARCHIVE-09, FOR J., Maya\u2019s forgiveness or a death in any game text', () => {
    const texts: string[] = [];
    for (const line of Object.values(PHASE_LINES)) if (line !== undefined) texts.push(line.en, line.es);
    for (const lang of ['en', 'es'] as const) {
      for (const value of Object.values(uoText(lang))) {
        if (typeof value === 'string') texts.push(value);
      }
    }
    for (const text of texts) {
      expect(text).not.toMatch(/archivist|archivista|archive-09|for j\.|forgive|perdon|died|muri[oó]|dead|muerto/i);
    }
  });
});

describe('preserved visual layout', () => {
  it('keeps the logical 600 x 360 (5:3) arena and integer backing-store scaling', () => {
    expect([UO_CANVAS_WIDTH, UO_CANVAS_HEIGHT]).toEqual([600, 360]);
    expect(UO_CANVAS_WIDTH / UO_CANVAS_HEIGHT).toBeCloseTo(5 / 3);
    for (const [css, dpr] of [
      [600, 1],
      [960, 1],
      [1100, 2],
      [3000, 3],
    ] as const) {
      const k = uoBackingScale(css, dpr);
      expect(Number.isInteger(k)).toBe(true);
      expect(k).toBeGreaterThanOrEqual(1);
      expect(k).toBeLessThanOrEqual(4);
    }
  });

  it('disables image smoothing in the renderer and draws through a uniform integer scale', () => {
    expect(read('renderer.ts')).toContain('ctx.imageSmoothingEnabled = false');
    const view = read('UnknownOpponentView.tsx');
    expect(view).toContain('setTransform(backingScale, 0, 0, backingScale, 0, 0)');
    expect(view).toContain('canvas.width = UO_CANVAS_WIDTH * next');
  });

  it('imports only its own scoped stylesheet, never the original shared one', () => {
    for (const file of ['UnknownOpponentView.tsx', 'ArcadeCabinet.tsx']) {
      const source = read(file);
      expect(source).not.toContain('shared/arcade.css');
      expect(source).toContain("import './unknownOpponent.css'");
    }
    expect(read('../../adapters/UnknownOpponentArcade.tsx')).toContain("import './unknownOpponentHost.css'");
  });

  it('keeps the measured free height and the stacked or wings layout of the approved cabinet', () => {
    const view = read('UnknownOpponentView.tsx');
    expect(view).toContain("container.style.setProperty('--uo-avail-px'");
    expect(view).toContain('container.dataset.layout = layout');
  });
});

describe('procedural audio only', () => {
  const runtime = [
    'UnknownOpponentView.tsx',
    'ArcadeCabinet.tsx',
    'ControlPanel.tsx',
    'renderer.ts',
    'narrativeDelivery.ts',
    'uoMusic.ts',
    'audioCues.ts',
    '../../adapters/UnknownOpponentArcade.tsx',
  ];

  it('the integrated runtime files never fetch audio, create audio elements or use speech synthesis', () => {
    for (const file of runtime) {
      const source = read(file);
      expect(source).not.toMatch(/\bfetch\(|new Audio\(|speechSynthesis|SpeechSynthesisUtterance|\.(wav|mp3|ogg)\b|https?:\/\//);
      expect(source).not.toContain('/arcade-audio-local/');
    }
  });

  it('the view never enables the development-only local samples or a voice player', () => {
    const view = read('UnknownOpponentView.tsx');
    expect(view).not.toContain('samples:');
    expect(view).not.toContain('devGate');
    expect(view).not.toMatch(/voice:/);
  });
});
