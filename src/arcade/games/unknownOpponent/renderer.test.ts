import { describe, expect, it } from 'vitest';

import { DEFAULT_UNKNOWN_OPPONENT_CONFIG as CFG, ENEMY_PHASES, effectiveAttack, enemyAttackSpec } from './config';
import type { AttackKind, EnemyAttackId, EnemyPhase, UnknownOpponentState } from './config';
import { spectatorRectPx, environmentModel } from './environment';
import { REVEAL_MESSAGE, init } from './engine';
import { rectsIntersect } from './horrorEffects';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';
import {
  CATEGORY_LABELS,
  CONTROLS_HINT,
  DEFEAT_HINT,
  DODGE_LABEL,
  FLOOR_FRACTION,
  HUD_BAND_PX,
  REACH_COLOR,
  RETURN_HINT,
  bandRectPx,
  fighterCoreRectPx,
  heightToPx,
  hudText,
  phaseDisplayName,
  reachPx,
  renderUnknownOpponent,
  MONOSPACE_ADVANCE_EM,
  wrapHint,
  worldToPx,
} from './renderer';
import { uoText } from './uoText';
import type { Canvas2DLike, UoRenderView } from './renderer';
import { enemyAppearance, playerSpritePalette } from './sprites';
import { DEV_PLACEHOLDER_LABEL, PHOTOGRAPH_UNAVAILABLE_CAPTION, PROVISIONAL_CLUE_SUFFIX, victoryTimeline } from './victoryPresentation';

// LAST EXIT narrative adaptation (Block 07): the expected texts below follow the team canon (phase lines,
// victory and defeat titles). Only the strings changed; every rule, timing and structure assertion is original.
interface Op {
  op: string;
  text?: string;
  ys: number[];
  pts?: [number, number][];
  style?: unknown;
  rect?: [number, number, number, number];
  /** globalAlpha at the time of a fillRect. */
  alpha?: number;
}

function fakeCtx(): { ctx: Canvas2DLike; ops: Op[] } {
  const ops: Op[] = [];
  let path: [number, number][] = [];
  const ctx: Canvas2DLike = {
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    fillRect: (x, y, w, h) => ops.push({ op: 'fillRect', ys: [y], rect: [x, y, w, h], style: ctx.fillStyle, alpha: ctx.globalAlpha }),
    strokeRect: (_x, y) => ops.push({ op: 'strokeRect', ys: [y] }),
    fillText: (t, _x, y) => ops.push({ op: 'fillText', text: t, ys: [y] }),
    setLineDash: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    beginPath: () => {
      path = [];
    },
    moveTo: (x, y) => {
      path.push([x, y]);
      ops.push({ op: 'moveTo', ys: [y] });
    },
    lineTo: (x, y) => {
      path.push([x, y]);
      ops.push({ op: 'lineTo', ys: [y] });
    },
    arc: (x, y) => {
      path.push([x, y]);
      ops.push({ op: 'arc', ys: [y] });
    },
    closePath: () => undefined,
    stroke: () => ops.push({ op: 'stroke', ys: [], pts: [...path], style: ctx.strokeStyle }),
    fill: () => undefined,
  };
  return { ctx, ops };
}

const W = 640;
const H = 400;

function view(over: Partial<UoRenderView> = {}): UoRenderView {
  return {
    widthPx: W,
    heightPx: H,
    timeMs: 0,
    settings: { reducedMotion: false, reducedDistortion: false },
    corruptionLevel: 30,
    ...over,
  };
}

function playing(over: Partial<UnknownOpponentState> = {}): UnknownOpponentState {
  return { ...init(1), session: 'playing', ...over };
}

function frame(state: UnknownOpponentState, v: UoRenderView = view()): Op[] {
  const { ctx, ops } = fakeCtx();
  renderUnknownOpponent(ctx, state, v);
  return ops;
}

function texts(ops: Op[]): string[] {
  return ops.filter((o) => o.op === 'fillText').map((o) => o.text ?? '');
}

describe('pure helpers', () => {
  it('maps world units to px linearly', () => {
    expect(worldToPx(0, CFG, W)).toBe(0);
    expect(worldToPx(CFG.arenaWidth, CFG, W)).toBe(W);
    expect(worldToPx(CFG.arenaWidth / 2, CFG, W)).toBe(W / 2);
  });

  it('reachPx equals the effective range scaled, including the Entity reach', () => {
    for (const phase of ENEMY_PHASES) {
      for (const kind of ['quick', 'heavy'] as AttackKind[]) {
        const range = effectiveAttack(CFG, phase, kind).range;
        expect(reachPx(CFG, phase, kind, W)).toBeCloseTo((range / CFG.arenaWidth) * W, 9);
      }
    }
    expect(reachPx(CFG, 'entity', 'heavy', W)).toBeGreaterThan(reachPx(CFG, 'stranger', 'heavy', W));
    expect(reachPx(CFG, 'entity', 'heavy', W, 'player')).toBeCloseTo((CFG.attacks.heavy.range / CFG.arenaWidth) * W, 9);
  });

  it('names phases and builds HUD text', () => {
    const names: EnemyPhase[] = ['stranger', 'anomaly', 'entity', 'reflection'];
    expect(names.map(phaseDisplayName)).toEqual(['The Stranger', 'The Anomaly', 'The Entity', 'The Reflection']);
    expect(hudText({ ...playing(), score: 25 })).toEqual({
      player: 'PLAYER 100',
      opponent: 'UNKNOWN 100',
      score: '25 / 100',
      phase: 'The Stranger',
    });
  });
});

describe('ready-screen controls hint fits the 600 px canvas', () => {
  const CANVAS_W = 600;
  const FONT_PX = 14;
  const estimatePx = (s: string): number => s.length * FONT_PX * MONOSPACE_ADVANCE_EM;

  it('overflows on one line (estimate) and is wrapped into lines that each fit', () => {
    for (const lang of ['en', 'es'] as const) {
      const hint = uoText(lang).controlsHint;
      expect(estimatePx(hint), lang).toBeGreaterThan(CANVAS_W - 24);
      const lines = wrapHint(hint, CANVAS_W - 24, FONT_PX);
      expect(lines.length, lang).toBeGreaterThan(1);
      expect(lines.join(' \u00b7 '), lang).toBe(hint);
      for (const line of lines) expect(estimatePx(line), `${lang}: ${line}`).toBeLessThanOrEqual(CANVAS_W - 24);
    }
  });

  it('keeps a short hint on one line and never cuts a segment', () => {
    expect(wrapHint('A \u00b7 B', 600, 14)).toEqual(['A \u00b7 B']);
    expect(wrapHint('', 600, 14)).toEqual([]);
    expect(wrapHint('AAAAAAAAAAAA \u00b7 BB', 20, 14)).toEqual(['AAAAAAAAAAAA', 'BB']);
  });

  it('draws every wrapped line on the ready screen in both languages, none wider than the canvas estimate', () => {
    for (const lang of ['en', 'es'] as const) {
      const { ctx, ops } = fakeCtx();
      renderUnknownOpponent(ctx, init(1), view({ widthPx: CANVAS_W, heightPx: 360, language: lang }));
      const drawn = texts(ops);
      const lines = wrapHint(uoText(lang).controlsHint, CANVAS_W - 24, FONT_PX);
      expect(drawn, lang).toEqual(expect.arrayContaining(lines));
      expect(drawn, lang).not.toContain(uoText(lang).controlsHint);
    }
  });
});

describe('ready-screen title and layout (LAST EXIT)', () => {
  const CANVAS_W = 600;

  function readyOps(lang: 'en' | 'es'): Op[] {
    const { ctx, ops } = fakeCtx();
    renderUnknownOpponent(ctx, init(1), view({ widthPx: CANVAS_W, heightPx: 360, language: lang }));
    return ops;
  }

  it('draws LAST EXIT as a fillText op in English and Spanish', () => {
    for (const lang of ['en', 'es'] as const) {
      expect(uoText(lang).title).toBe('LAST EXIT');
      expect(texts(readyOps(lang)), lang).toContain('LAST EXIT');
    }
  });

  it('wraps the controls hint at the production width into lines that fit', () => {
    for (const lang of ['en', 'es'] as const) {
      const lines = wrapHint(uoText(lang).controlsHint, CANVAS_W - 24, 14);
      expect(lines.length, lang).toBeGreaterThan(0);
      for (const line of lines) expect(line.length * 14 * MONOSPACE_ADVANCE_EM, `${lang}: ${line}`).toBeLessThanOrEqual(CANVAS_W - 24);
    }
  });

  it('draws title, hint lines and the Enter line at distinct, increasing y', () => {
    for (const lang of ['en', 'es'] as const) {
      const tx = uoText(lang);
      const lines = wrapHint(tx.controlsHint, CANVAS_W - 24, 14);
      const ops = readyOps(lang).filter((o) => o.op === 'fillText');
      const yOf = (t: string): number => {
        const op = ops.find((o) => o.text === t);
        if (op === undefined) throw new Error(`missing text: ${t}`);
        return op.ys[0];
      };
      const ys = [yOf(tx.title), ...lines.map(yOf), yOf(tx.pressEnter)];
      for (let i = 1; i < ys.length; i++) expect(ys[i], `${lang} #${i}`).toBeGreaterThan(ys[i - 1]);
      expect(new Set(ys).size, lang).toBe(ys.length);
    }
  });
});

describe('renderUnknownOpponent', () => {
  it('draws the reach indicator for a windup exactly from the center to center +/- range', () => {
    const base = playing({ enemyPhase: 'entity' });
    const state = {
      ...base,
      enemy: { ...base.enemy, mode: 'windup' as const, modeTicks: 20, attack: { id: 5, kind: 'heavy' as const, resolved: false } },
    };
    const reach = frame(state).filter((o) => o.op === 'stroke' && o.style === REACH_COLOR);
    expect(reach).toHaveLength(1);
    const [a, b] = reach[0].pts as [number, number][];
    const expectedEnd = worldToPx(state.enemy.x, CFG, W) + state.enemy.facing * reachPx(CFG, 'entity', 'heavy', W);
    expect(a[0]).toBeCloseTo(worldToPx(state.enemy.x, CFG, W), 9);
    expect(b[0]).toBeCloseTo(expectedEnd, 9);
    expect((Math.abs(b[0] - a[0]) / W) * CFG.arenaWidth).toBeCloseTo(effectiveAttack(CFG, 'entity', 'heavy').range, 9);
    // A legacy instance without a committed spec is telegraphed as STANDARD.
    expect(texts(frame(state))).toContain('STANDARD');
  });

  it('never draws arena layers above the HUD band, and draws the HUD last', () => {
    const base = playing();
    const states: UnknownOpponentState[] = [
      init(1),
      base,
      { ...base, session: 'won', score: 100 },
      { ...base, session: 'lost' },
      { ...base, enemy: { ...base.enemy, mode: 'windup', modeTicks: 9, attack: { id: 3, kind: 'quick', resolved: false } }, transition: { remaining: 30 } },
    ];
    for (const s of states) {
      for (const v of [view(), view({ paused: true, narrativeLine: 'Test line.' })]) {
        const ops = frame(s, v);
        const hudIdx = ops.findIndex((o) => o.op === 'fillRect' && o.rect?.[0] === 0 && o.rect?.[1] === 0 && o.rect?.[3] === HUD_BAND_PX);
        expect(hudIdx).toBeGreaterThan(0);
        for (const o of ops.slice(0, hudIdx)) for (const y of o.ys) expect(y).toBeGreaterThanOrEqual(HUD_BAND_PX);
      }
    }
  });

  it('shows label YOU, the reveal message, and the Reflection name during the reveal', () => {
    const base = playing({ enemyPhase: 'reflection' });
    const state = { ...base, label: 'YOU' as const, reveal: { started: true, remaining: 90, complete: false } };
    const t = texts(frame(state));
    expect(t).toContain(REVEAL_MESSAGE);
    expect(t).toContain('YOU 100');
    expect(t).toContain('The Reflection');
    expect(texts(frame(playing()))).not.toContain(REVEAL_MESSAGE);
  });

  it('shows the enemy BLOCK marker and the transition phase name', () => {
    const base = playing();
    const blocking = { ...base, enemy: { ...base.enemy, mode: 'blocking' as const } };
    expect(texts(frame(blocking))).toContain('BLOCK');
    expect(texts(frame({ ...base, transition: { remaining: 30 } }))).toContain('The Anomaly');
  });

  it('draws the ready, paused, won, and lost texts', () => {
    const ready = texts(frame(init(1)));
    expect(ready).toEqual(expect.arrayContaining(['LAST EXIT', 'Press Enter to start']));
    // CHANGED: the long hint is wrapped on the ready screen, so it is drawn as consecutive lines.
    const hintLines = wrapHint(CONTROLS_HINT, W - 24, 14);
    expect(hintLines.length).toBeGreaterThan(1);
    expect(ready).toEqual(expect.arrayContaining(hintLines));
    expect(hintLines.join(' · ')).toBe(CONTROLS_HINT);
    expect(CONTROLS_HINT).toBe('A/D or ←/→ move · W or ↑ jump · J/Z/1 quick · K/X/2 heavy · L/C/3 block · Esc exit');
    expect(texts(frame(playing(), view({ paused: true })))).toContain('Paused');
    const won = texts(
      frame(
        { ...playing(), session: 'won', score: 100 },
        view({ reward: { kind: 'unavailable', text: 'Photograph unavailable.' } }),
      ),
    );
    expect(won).toEqual(expect.arrayContaining(['OPPONENT DEFEATED. MEMORY RECOVERED.', 'Score: 100 / 100', 'Photograph unavailable.']));
    const lost = texts(frame({ ...playing(), session: 'lost', score: 40 }, view({ reward: { kind: 'unavailable', text: 'Photograph unavailable.' } })));
    // CHANGED in task 4.28: the defeat title is now 'THE REFLECTION REMAINS.' with 'GAME OVER' (Req 25.23), not 'YOU LOST THE MEMORY'.
    expect(lost).toEqual(expect.arrayContaining(['THE REFLECTION REMAINS.', 'GAME OVER', 'Score: 40 / 100', DEFEAT_HINT]));
    expect(lost).not.toContain('Photograph unavailable.');
  });

  it('reduced-motion frames are identical across timeMs, normal frames animate', () => {
    const base = playing({ enemyPhase: 'entity' });
    const still = view({ settings: { reducedMotion: true, reducedDistortion: true } });
    expect(frame(base, { ...still, timeMs: 0 })).toEqual(frame(base, { ...still, timeMs: 7300 }));
    const motionOnly = view({ settings: { reducedMotion: true, reducedDistortion: false } });
    expect(frame(base, { ...motionOnly, timeMs: 0 })).toEqual(frame(base, { ...motionOnly, timeMs: 7300 }));
    expect(frame(base, view({ timeMs: 0 }))).not.toEqual(frame(base, view({ timeMs: 1000 })));
  });
});

describe('Batch 08-A gameplay presentation', () => {
  const calm = view({ settings: { reducedMotion: true, reducedDistortion: true } });
  const arenaH = H - HUD_BAND_PX;
  const floorY = HUD_BAND_PX + arenaH * FLOOR_FRACTION;

  function enemyWindup(id: EnemyAttackId, over: Partial<UnknownOpponentState> = {}): UnknownOpponentState {
    const base = playing(over);
    const spec = enemyAttackSpec(CFG, base.enemyPhase, id);
    return {
      ...base,
      enemy: {
        ...base.enemy,
        mode: 'windup',
        modeTicks: 10,
        attack: { id: 9, kind: spec.kind, resolved: false, spec },
      },
    };
  }

  it('draws an airborne fighter higher by y / physicsScale arena units', () => {
    const base = playing();
    const jumping = { ...base, player: { ...base.player, y: 850, vy: 20, airborne: true } };
    // CHANGED in task 4.28: the fighters are sprites (fillRect), so there is no head `arc` any more. Both states use
    // the same pose (airborne with y 0 and y 850 both select 'jump'), and the top of the player's jacket rects is compared.
    const airborne = { ...base, player: { ...base.player, y: 0, airborne: true } };
    const jacketTop = (s: UnknownOpponentState): number =>
      Math.min(
        ...frame(s, calm)
          .filter((o) => o.op === 'fillRect' && o.style === playerSpritePalette().jacket)
          .map((o) => o.rect?.[1] ?? Infinity),
      );
    const expected = worldToPx(85, CFG, W);
    expect(heightToPx(850, CFG, W)).toBeCloseTo(expected, 9);
    expect(jacketTop(airborne) - jacketTop(jumping)).toBeCloseTo(expected, 9);
    expect(heightToPx(0, CFG, W)).toBe(0);
  });

  it('shows the STANDARD, LOW, and HIGH telegraph label for each attack category', () => {
    const cases: Array<[EnemyAttackId, string]> = [
      ['quick', 'STANDARD'],
      ['heavy', 'STANDARD'],
      ['low', 'LOW'],
      ['high', 'HIGH'],
    ];
    for (const [id, label] of cases) {
      const t = texts(frame(enemyWindup(id), calm));
      expect(t).toContain(label);
      for (const other of Object.values(CATEGORY_LABELS)) if (other !== label) expect(t).not.toContain(other);
    }
    expect(texts(frame(playing(), calm))).not.toContain('STANDARD');
  });

  it('shades the attack band above the floor over the reach, from the committed spec', () => {
    const s = enemyWindup('high');
    const spec = s.enemy.attack?.spec;
    if (spec === undefined) throw new Error('missing spec');
    const cx = worldToPx(s.enemy.x, CFG, W);
    const rect = bandRectPx(spec, CFG, W, floorY, cx, s.enemy.facing);
    // HIGH band 130 to 200 arena units, reach 70 units, drawn on the facing side of the enemy.
    const reachW = worldToPx(70, CFG, W);
    expect(rect.w).toBeCloseTo(reachW, 9);
    expect(rect.y).toBeCloseTo(floorY - worldToPx(200, CFG, W), 9);
    expect(rect.h).toBeCloseTo(worldToPx(70, CFG, W), 9);
    expect(rect.x).toBeCloseTo(s.enemy.facing === 1 ? cx : cx - reachW, 9);
    const drawn = frame(s, calm).filter(
      (o) => o.op === 'fillRect' && o.rect !== undefined && o.rect.every((v, i) => Math.abs(v - [rect.x, rect.y, rect.w, rect.h][i]) < 1e-9),
    );
    expect(drawn).toHaveLength(1);
    // The band never starts above the HUD band and a LOW band touches the floor.
    const low = enemyWindup('low').enemy.attack?.spec;
    if (low === undefined) throw new Error('missing spec');
    const lowRect = bandRectPx(low, CFG, W, floorY, cx, -1);
    expect(lowRect.y + lowRect.h).toBeCloseTo(floorY, 9);
    expect(lowRect.y).toBeGreaterThanOrEqual(HUD_BAND_PX);
  });

  it('draws the reach line from the committed spec range (center distance of damage.ts)', () => {
    const s = enemyWindup('low');
    const reach = frame(s, calm).filter((o) => o.op === 'stroke' && o.style === REACH_COLOR);
    expect(reach).toHaveLength(1);
    const [a, b] = reach[0].pts as [number, number][];
    expect(((Math.abs(b[0] - a[0]) / W) * CFG.arenaWidth)).toBeCloseTo(CFG.attacks.low.range, 9);
  });

  it('shows RECOVERY only on the enemy in recovery', () => {
    const base = playing();
    const rec = { ...base, enemy: { ...base.enemy, mode: 'recovery' as const, modeTicks: 12 } };
    expect(texts(frame(rec, calm))).toContain('RECOVERY');
    const playerRec = { ...base, player: { ...base.player, mode: 'recovery' as const, modeTicks: 12 } };
    expect(texts(frame(playerRec, calm))).not.toContain('RECOVERY');
    expect(texts(frame(base, calm))).not.toContain('RECOVERY');
  });

  it('shows COUNTER with a bar of counterTicksLeft / counterWindowTicks only while the window is open', () => {
    const open = playing({ counterTicksLeft: CFG.counterWindowTicks / 2 });
    const bar = frame(open, calm).filter((o) => o.op === 'fillRect' && o.rect?.[0] === 12 && o.rect[1] === 60);
    expect(texts(frame(open, calm))).toContain('COUNTER');
    // Track first, then the filled half.
    expect(bar.map((o) => o.rect?.[2])).toEqual([80, 40]);
    expect(texts(frame(playing({ counterTicksLeft: 0 }), calm))).not.toContain('COUNTER');
  });

  it('shows the DODGE! label only while a Dodge_Reward is pending, with constant output (reduced distortion safe)', () => {
    const reduced = view({ settings: { reducedMotion: false, reducedDistortion: true } });
    const pending = playing({ pendingDodgeReward: true });
    expect(texts(frame(pending, reduced))).toContain(DODGE_LABEL);
    expect(texts(frame(pending, view()))).toContain(DODGE_LABEL);
    expect(texts(frame(playing({ pendingDodgeReward: false }), reduced))).not.toContain(DODGE_LABEL);
    // Once the window is open the COUNTER indicator replaces it.
    const open = playing({ pendingDodgeReward: false, counterTicksLeft: CFG.counterWindowTicks, counterSource: 'dodge' });
    expect(texts(frame(open, reduced))).toContain('COUNTER');
    expect(texts(frame(open, reduced))).not.toContain(DODGE_LABEL);
    // No time dependence (no flash). The idle bob still follows `timeMs` unless reduced motion is on, so both flags are set.
    expect(frame(pending, { ...calm, timeMs: 0 })).toEqual(frame(pending, { ...calm, timeMs: 4321 }));
    // Not drawn on the terminal screens.
    expect(texts(frame(playing({ pendingDodgeReward: true, session: 'lost' }), reduced))).not.toContain(DODGE_LABEL);
  });

  it('shows the transition banner with its progress and no banner otherwise', () => {
    const s = playing({ transition: { remaining: CFG.transitionTicks.anomaly / 2 } });
    const ops = frame(s, calm);
    expect(texts(ops)).toContain('The Anomaly');
    const bw = Math.round(W * 0.4);
    const by = HUD_BAND_PX + arenaH * 0.14 + 18;
    const fill = ops.filter((o) => o.op === 'fillRect' && o.rect?.[1] === by);
    expect(fill.map((o) => o.rect?.[2])).toEqual([bw, bw / 2]);
    expect(texts(frame(playing(), calm))).not.toContain('The Anomaly');
  });

  it('shows the phase name in the HUD, no plain controls hint during play unless requested, and the landing pose', () => {
    const base = playing();
    expect(texts(frame(base, calm))).toContain('The Stranger');
    // CHANGED in task 4.28: the cabinet control panel shows the controls, so the canvas no longer draws the plain hint
    // during play by default. A host without a panel opts in with `showControlsHint`. The ready screen keeps the hint.
    expect(texts(frame(base, calm))).not.toContain(CONTROLS_HINT);
    expect(texts(frame(base, { ...calm, showControlsHint: true }))).toContain(CONTROLS_HINT);
    const landing = { ...base, player: { ...base.player, mode: 'landing' as const, modeTicks: 4, landingTicksLeft: 4 } };
    // CHANGED in task 4.28: the landing sprite is drawn with fillRect (no `arc` head).
    expect(frame(landing, calm).some((o) => o.op === 'fillRect' && o.style === playerSpritePalette().jacket)).toBe(true);
  });

  it('reduced distortion adds no flash or shake: frames are identical across timeMs', () => {
    const s = enemyWindup('high', { counterTicksLeft: 10, enemyPhase: 'entity' });
    expect(frame(s, { ...calm, timeMs: 0 })).toEqual(frame(s, { ...calm, timeMs: 5000 }));
  });
});

describe('Batch 08-B composition (task 4.28)', () => {
  const calm = view({ settings: { reducedMotion: true, reducedDistortion: true } });
  const arenaH = H - HUD_BAND_PX;
  const floorY = HUD_BAND_PX + arenaH * FLOOR_FRACTION;
  const figH = worldToPx(CFG.fighterHeight, CFG, W);
  const playerJacket = playerSpritePalette().jacket;
  const STAMP = '#ff9a3c';

  function windupOf(id: EnemyAttackId, mode: 'windup' | 'active', over: Partial<UnknownOpponentState> = {}): UnknownOpponentState {
    const base = playing(over);
    const spec = enemyAttackSpec(CFG, base.enemyPhase, id);
    return {
      ...base,
      enemy: { ...base.enemy, mode, modeTicks: 10, attack: { id: 9, kind: spec.kind, resolved: false, spec } },
    };
  }

  function fills(ops: Op[], color: string): Op[] {
    return ops.filter((o) => o.op === 'fillRect' && o.style === color);
  }

  function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
    }
    return value;
  }

  it('draws in the documented order: environment, fighters, indicators, effects, HUD last', () => {
    const state = windupOf('low', 'windup', { enemyPhase: 'anomaly' });
    const ops = frame(state, view({ corruptionLevel: 40 }));
    const iEnv = ops.findIndex((o) => o.op === 'fillRect' && o.style === UO_PRESENTATION_CONFIG.palette.anomaly.background);
    const iSprite = ops.findIndex((o) => o.op === 'fillRect' && o.style === playerJacket);
    const iLabel = ops.findIndex((o) => o.op === 'fillText' && o.text === 'LOW');
    const scan = ops
      .map((o, i) => ({ o, i }))
      .filter(({ o }) => o.op === 'fillRect' && o.style === '#000000' && (o.rect?.[3] ?? 9) <= 1 && Math.abs((o.alpha ?? 0) - 0.048) < 1e-9);
    const iHud = ops.findIndex((o) => o.op === 'fillText' && o.text === 'PLAYER 100');
    expect(scan.length).toBeGreaterThan(0);
    expect(iEnv).toBeGreaterThanOrEqual(0);
    expect(iEnv).toBeLessThan(iSprite);
    expect(iSprite).toBeLessThan(iLabel);
    expect(iLabel).toBeLessThan(scan[0].i);
    expect(scan[scan.length - 1].i).toBeLessThan(iHud);
    // Every HUD text is drawn after the last effect pixel.
    const lastEffect = ops.reduce((m, o, i) => (o.op === 'fillRect' && o.style === '#000000' && (o.rect?.[3] ?? 9) <= 1 ? i : m), -1);
    for (const t of ['PLAYER 100', 'UNKNOWN 100', '0 / 100', 'The Anomaly']) {
      expect(ops.findIndex((o) => o.op === 'fillText' && o.text === t)).toBeGreaterThan(lastEffect);
    }
  });

  it('keeps every indicator and HUD element for each category, phase, and reduced mode', () => {
    const modes = [view(), calm, view({ settings: { reducedMotion: false, reducedDistortion: true } })];
    const cases: Array<[EnemyAttackId, string]> = [
      ['quick', 'STANDARD'],
      ['heavy', 'STANDARD'],
      ['low', 'LOW'],
      ['high', 'HIGH'],
    ];
    for (const phase of ENEMY_PHASES) {
      for (const v of modes) {
        for (const [id, label] of cases) {
          const t = texts(frame(windupOf(id, 'windup', { enemyPhase: phase, counterTicksLeft: 20 }), { ...v, corruptionLevel: 90 }));
          expect(t).toEqual(
            expect.arrayContaining([label, 'COUNTER', 'PLAYER 100', 'UNKNOWN 100', '0 / 100', phaseDisplayName(phase)]),
          );
        }
        const s = playing({ enemyPhase: phase, pendingDodgeReward: true });
        expect(texts(frame({ ...s, enemy: { ...s.enemy, mode: 'recovery', modeTicks: 5 } }, v))).toEqual(
          expect.arrayContaining(['RECOVERY', DODGE_LABEL]),
        );
      }
    }
  });

  it('aligns the sprite attack tip with the reach line end for every attack id', () => {
    const noFx = { ...calm, corruptionLevel: 0 };
    const ids: EnemyAttackId[] = ['quick', 'heavy', 'low', 'high'];
    for (const id of ids) {
      const wind = windupOf(id, 'windup');
      const line = frame(wind, noFx).filter((o) => o.op === 'stroke' && o.style === REACH_COLOR);
      expect(line).toHaveLength(1);
      const lineEnd = (line[0].pts as [number, number][])[1][0];

      const active = windupOf(id, 'active');
      const accent = enemyAppearance(active, { config: CFG }).palette.accent;
      const tips = fills(frame(active, noFx), accent).filter((o) => o.rect?.[2] === 4 && o.alpha === 1);
      expect(tips.length).toBeGreaterThan(0);
      const facing = active.enemy.facing;
      const edge = facing === 1 ? Math.max(...tips.map((o) => (o.rect?.[0] ?? 0) + 4)) : Math.min(...tips.map((o) => o.rect?.[0] ?? 0));
      expect(edge).toBeCloseTo(lineEnd, 6);
    }
  });

  it('shows different phase colors for each phase', () => {
    const seen = new Set<string>();
    for (const phase of ['stranger', 'anomaly', 'entity'] as const) {
      const pal = UO_PRESENTATION_CONFIG.palette[phase];
      const ops = frame(playing({ enemyPhase: phase }), calm);
      expect(fills(ops, pal.background).length).toBeGreaterThan(0);
      expect(fills(ops, pal.enemyBody).length).toBeGreaterThan(0);
      seen.add(pal.enemyBody);
      for (const other of ['stranger', 'anomaly', 'entity'] as const) {
        if (other !== phase) expect(fills(ops, UO_PRESENTATION_CONFIG.palette[other].enemyBody)).toHaveLength(0);
      }
    }
    expect(seen.size).toBe(3);
  });

  it('draws the Reflection with the exact player palette once the reveal is complete', () => {
    const idle = playing({ enemyPhase: 'stranger' });
    const reflected = playing({ enemyPhase: 'reflection', label: 'YOU', reveal: { started: true, remaining: 0, complete: true } });
    const skin = playerSpritePalette().skin;
    for (const color of [playerJacket, skin]) {
      const one = fills(frame(idle, calm), color).length;
      expect(one).toBeGreaterThan(0);
      expect(fills(frame(reflected, calm), color)).toHaveLength(2 * one);
    }
    // Before the reveal starts the reflection still looks like the Entity (no player jacket on the enemy).
    const early = playing({ enemyPhase: 'reflection', label: 'YOU' });
    expect(fills(frame(early, calm), playerJacket).length).toBe(fills(frame(idle, calm), playerJacket).length);
  });

  it('keeps spectators and every environment layer out of the HUD band', () => {
    for (const phase of ENEMY_PHASES) {
      const model = environmentModel(phase, 80, 1234, { reducedMotion: false, reducedDistortion: false }, 0);
      expect(model.spectators.length).toBeGreaterThan(0);
      for (const s of model.spectators) expect(spectatorRectPx(s, { widthPx: W, heightPx: H }).y).toBeGreaterThanOrEqual(HUD_BAND_PX);
      const ops = frame(playing({ enemyPhase: phase }), view({ corruptionLevel: 80 }));
      const hudIdx = ops.findIndex((o) => o.op === 'fillRect' && o.rect?.[0] === 0 && o.rect?.[1] === 0 && o.rect?.[3] === HUD_BAND_PX);
      expect(hudIdx).toBeGreaterThan(0);
      for (const o of ops.slice(0, hudIdx)) for (const y of o.ys) expect(y).toBeGreaterThanOrEqual(HUD_BAND_PX);
    }
  });

  it('never lets effect pixels cover the fighters, the band, or the HUD band', () => {
    const state = windupOf('high', 'windup', { enemyPhase: 'entity' });
    const ops = frame(state, view({ corruptionLevel: 100, settings: { reducedMotion: false, reducedDistortion: false } }));
    const scan = ops.filter(
      (o) => o.op === 'fillRect' && o.style === '#000000' && (o.rect?.[3] ?? 9) <= 1 && Math.abs((o.alpha ?? 0) - 0.12) < 1e-9,
    );
    expect(scan.length).toBeGreaterThan(0);
    const spec = state.enemy.attack?.spec;
    if (spec === undefined) throw new Error('missing spec');
    const guarded = [
      { x: 0, y: 0, w: W, h: HUD_BAND_PX },
      fighterCoreRectPx(worldToPx(state.player.x, CFG, W), floorY, figH),
      fighterCoreRectPx(worldToPx(state.enemy.x, CFG, W), floorY, figH),
      bandRectPx(spec, CFG, W, floorY, worldToPx(state.enemy.x, CFG, W), state.enemy.facing),
    ];
    for (const o of scan) {
      const [x, y, w, h] = o.rect as [number, number, number, number];
      for (const g of guarded) expect(rectsIntersect({ x, y, w, h }, g)).toBe(false);
    }
  });

  it('shows the victory timeline: distortion, then the fading photograph, then the hold, and skip shows the photograph', () => {
    const won = { ...playing(), session: 'won' as const, score: 100 };
    const rewardInput = { standalone: true, devMode: false, configuredPhotographSrc: null };
    const flags = { skipped: false, reducedMotion: false, reducedDistortion: false };
    const at = (elapsed: number | undefined, skipped = false, v: UoRenderView = view()): Op[] =>
      frame(won, { ...v, presentation: { victoryElapsedMs: elapsed, skipped, rewardInput } });
    const stampAlpha = (ops: Op[]): number => Math.max(0, ...fills(ops, STAMP).map((o) => o.alpha ?? 0));
    const vc = UO_PRESENTATION_CONFIG.victory;

    // Distortion stage: no title, no photograph, bounded tear strips.
    const distort = at(100);
    expect(victoryTimeline(100, flags).stage).toBe('distort');
    expect(texts(distort)).not.toContain('OPPONENT DEFEATED. MEMORY RECOVERED.');
    expect(fills(distort, STAMP)).toHaveLength(0);
    expect(distort.filter((o) => o.op === 'fillRect' && o.rect?.[2] === W && o.rect[3] === 4 && o.alpha === 0.3).length).toBeGreaterThan(0);

    // Photograph stage: alpha follows the timeline and never decreases.
    let previous = 0;
    for (const t of [vc.distortMs, vc.distortMs + 100, vc.distortMs + vc.photoFadeMs / 2, vc.distortMs + vc.photoFadeMs, 5000]) {
      const alpha = stampAlpha(at(t));
      expect(alpha).toBeCloseTo(victoryTimeline(t, flags).photoAlpha, 9);
      expect(alpha).toBeGreaterThanOrEqual(previous);
      previous = alpha;
    }
    expect(texts(at(vc.distortMs + 100))).toContain('OPPONENT DEFEATED. MEMORY RECOVERED.');

    // Hold: title, score, caption, development label, provisional clue, return hint.
    const hold = texts(at(5000));
    expect(hold).toEqual(
      expect.arrayContaining([
        'OPPONENT DEFEATED. MEMORY RECOVERED.',
        'Score: 100 / 100',
        UO_PRESENTATION_CONFIG.provisionalReward.caption,
        DEV_PLACEHOLDER_LABEL,
        `${UO_PRESENTATION_CONFIG.provisionalReward.clue.text}${PROVISIONAL_CLUE_SUFFIX}`,
        RETURN_HINT,
      ]),
    );
    expect(stampAlpha(at(5000))).toBe(1);

    // Skip (or a missing elapsed time) jumps to the final hold with the photograph.
    expect(stampAlpha(at(100, true))).toBe(1);
    expect(texts(at(100, true))).toContain('OPPONENT DEFEATED. MEMORY RECOVERED.');
    expect(stampAlpha(at(undefined))).toBe(1);
  });

  it('shows no development label, clue, or photograph in production, and draws a configured image only when supported', () => {
    const won = { ...playing(), session: 'won' as const, score: 100 };
    const production = frame(won, {
      ...view(),
      presentation: { victoryElapsedMs: 5000, rewardInput: { standalone: false, devMode: false, configuredPhotographSrc: null } },
    });
    expect(texts(production)).toContain(PHOTOGRAPH_UNAVAILABLE_CAPTION);
    expect(texts(production)).not.toContain(DEV_PLACEHOLDER_LABEL);
    expect(texts(production).some((t) => t.includes('104.9'))).toBe(false);
    expect(fills(production, STAMP)).toHaveLength(0);

    // A configured photograph with a supplied image is drawn with drawImage, never with the procedural placeholder.
    const calls: unknown[] = [];
    const { ctx, ops } = fakeCtx();
    ctx.drawImage = (image) => {
      calls.push(image);
    };
    const image = { tag: 'photo' };
    renderUnknownOpponent(ctx, won, {
      ...view(),
      presentation: {
        victoryElapsedMs: 5000,
        photographImage: image,
        rewardInput: { standalone: false, devMode: false, configuredPhotographSrc: '/photo.png' },
      },
    });
    expect(calls).toEqual([image]);
    expect(fills(ops, STAMP)).toHaveLength(0);

    // Without drawImage support the image is skipped and production draws no procedural stand-in.
    const noDraw = frame(won, {
      ...view(),
      presentation: {
        victoryElapsedMs: 5000,
        photographImage: image,
        rewardInput: { standalone: false, devMode: false, configuredPhotographSrc: '/photo.png' },
      },
    });
    expect(fills(noDraw, STAMP)).toHaveLength(0);
  });

  it('shows the defeat overlay with bounded corruption that is skipped or dropped in reduced distortion', () => {
    const lost = { ...playing(), session: 'lost' as const, score: 40 };
    const at = (elapsed: number | undefined, v: UoRenderView = view(), skipped = false): Op[] =>
      frame(lost, { ...v, presentation: { defeatElapsedMs: elapsed, skipped } });
    const bars = (ops: Op[]): number =>
      ops.filter((o) => o.op === 'fillRect' && o.rect?.[2] === W && o.rect[3] === 4 && o.alpha === 0.3).length;
    expect(texts(at(100))).toEqual(expect.arrayContaining(['THE REFLECTION REMAINS.', 'GAME OVER', 'Score: 40 / 100', DEFEAT_HINT]));
    expect(bars(at(100))).toBeGreaterThan(0);
    expect(bars(at(100))).toBeLessThanOrEqual(6);
    expect(bars(at(UO_PRESENTATION_CONFIG.defeat.corruptionMs + 1))).toBe(0);
    expect(bars(at(100, view(), true))).toBe(0);
    expect(bars(at(100, view({ settings: { reducedMotion: false, reducedDistortion: true } })))).toBe(0);
    expect(bars(at(undefined))).toBe(0);
  });

  it('produces time-independent frames in reduced modes, including the victory and defeat screens', () => {
    const rewardInput = { standalone: true, devMode: false, configuredPhotographSrc: null };
    const won = { ...playing({ enemyPhase: 'entity' }), session: 'won' as const, score: 100 };
    const lost = { ...playing({ enemyPhase: 'entity' }), session: 'lost' as const, score: 10 };
    const both = view({ settings: { reducedMotion: true, reducedDistortion: true }, corruptionLevel: 100 });
    expect(frame(won, { ...both, timeMs: 0, presentation: { victoryElapsedMs: 500, rewardInput } })).toEqual(
      frame(won, { ...both, timeMs: 9000, presentation: { victoryElapsedMs: 9000, rewardInput } }),
    );
    expect(frame(lost, { ...both, timeMs: 0, presentation: { defeatElapsedMs: 100 } })).toEqual(
      frame(lost, { ...both, timeMs: 9000, presentation: { defeatElapsedMs: 5000 } }),
    );
    const live = playing({ enemyPhase: 'anomaly' });
    expect(frame(live, { ...both, timeMs: 0, heavyImpactAtMs: 0 })).toEqual(frame(live, { ...both, timeMs: 300, heavyImpactAtMs: 0 }));
  });

  it('does not mutate its inputs and is deterministic for the same input', () => {
    const state = deepFreeze(
      windupOf('high', 'windup', { enemyPhase: 'entity', pendingDodgeReward: true, counterTicksLeft: 12, transition: { remaining: 10 } }),
    );
    const input = deepFreeze(
      view({
        corruptionLevel: 75,
        narrativeLine: 'Test line.',
        heavyImpactAtMs: 0,
        timeMs: 120,
        presentation: { victoryElapsedMs: 800, rewardInput: { standalone: true, devMode: true, configuredPhotographSrc: null } },
      }),
    );
    const before = JSON.stringify([state, input]);
    const a = frame(state, input);
    const b = frame(state, input);
    expect(a).toEqual(b);
    expect(JSON.stringify([state, input])).toBe(before);
    const won = deepFreeze({ ...playing(), session: 'won' as const, score: 100 });
    expect(() => frame(won, input)).not.toThrow();
    expect(frame(won, input)).toEqual(frame(won, input));
  });
});
