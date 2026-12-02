import { describe, expect, it } from 'vitest';

import { DEFAULT_UNKNOWN_OPPONENT_CONFIG as CFG, effectiveAttack, enemyAttackSpec, playerAttackSpec } from './config';
import type { AttackSpec, EnemyAttackId, EnemyPhase, Fighter, FighterMode, UnknownOpponentState } from './config';
import { init } from './engine';
import {
  FIGHTER_POSES,
  attackReachPx,
  drawFighterSprite,
  enemyAppearance,
  entityLimbScale,
  fighterPose,
  REVEAL_COLLAPSE_END,
  REVEAL_RESTORE_END,
  isImpactPose,
  playerAppearance,
  playerSpritePalette,
  revealStage,
  spriteGeometry,
  spriteMetrics,
} from './sprites';
import type { EnemyAppearance, FighterPose, PoseVariant, SpriteCanvasLike, SpriteGeometry, SpriteMetrics } from './sprites';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';
import { worldToPx } from './renderer';

const MODES: FighterMode[] = ['idle', 'moving', 'blocking', 'windup', 'active', 'recovery', 'hitstun', 'landing'];
const WIDTH = 800;
const SCALE = WIDTH / CFG.arenaWidth;
const METRICS: SpriteMetrics = spriteMetrics(CFG, WIDTH);

function fighter(mode: FighterMode, spec?: AttackSpec, airborne = false): Fighter {
  const f: Fighter = {
    x: 300,
    facing: 1,
    health: 100,
    mode,
    modeTicks: 5,
    y: airborne ? 200 : 0,
    vy: 0,
    airborne,
    landingTicksLeft: 0,
  };
  if (spec !== undefined) f.attack = { id: 1, kind: spec.kind, resolved: false, spec };
  return f;
}

function enemySpec(phase: EnemyPhase, id: EnemyAttackId): AttackSpec {
  return enemyAttackSpec(CFG, phase, id);
}

function stateFor(phase: EnemyPhase, health: number, overrides: Partial<UnknownOpponentState> = {}): UnknownOpponentState {
  const base = init(3);
  return { ...base, enemyPhase: phase, enemy: { ...base.enemy, health }, ...overrides };
}

describe('fighterPose', () => {
  const quick = enemySpec('stranger', 'quick');
  const heavy = enemySpec('stranger', 'heavy');
  const low = enemySpec('anomaly', 'low');
  const high = enemySpec('entity', 'high');

  it('maps every mode, attack and airborne combination to a known pose', () => {
    for (const mode of MODES) {
      for (const spec of [undefined, quick, heavy, low, high]) {
        for (const air of [false, true]) {
          for (const side of ['player', 'enemy'] as const) {
            const r = fighterPose(fighter(mode, spec, air), side, 'playing');
            expect(FIGHTER_POSES).toContain(r.pose);
          }
        }
      }
    }
  });

  it('follows the expected table for non-attack modes', () => {
    expect(fighterPose(fighter('idle'), 'player', 'playing').pose).toBe('idle');
    expect(fighterPose(fighter('moving'), 'player', 'playing').pose).toBe('move');
    expect(fighterPose(fighter('idle', undefined, true), 'player', 'playing').pose).toBe('jump');
    expect(fighterPose(fighter('moving', undefined, true), 'player', 'playing').pose).toBe('jump');
    expect(fighterPose(fighter('blocking'), 'enemy', 'playing').pose).toBe('block');
    expect(fighterPose(fighter('hitstun'), 'player', 'playing').pose).toBe('hit');
    expect(fighterPose(fighter('recovery', quick), 'enemy', 'playing').pose).toBe('recovery');
    expect(fighterPose(fighter('landing'), 'player', 'playing').pose).toBe('land');
  });

  it('maps windup and active of each attack kind', () => {
    expect(fighterPose(fighter('windup', quick), 'enemy', 'playing').pose).toBe('quickWindup');
    expect(fighterPose(fighter('active', quick), 'enemy', 'playing').pose).toBe('quickImpact');
    expect(fighterPose(fighter('windup', heavy), 'enemy', 'playing').pose).toBe('heavyWindup');
    expect(fighterPose(fighter('active', heavy), 'enemy', 'playing').pose).toBe('heavyImpact');
    const pq = playerAttackSpec(CFG, 'quick');
    expect(fighterPose(fighter('active', pq), 'player', 'playing').pose).toBe('quickImpact');
  });

  it('never returns an impact pose outside the active mode', () => {
    for (const mode of MODES) {
      for (const spec of [undefined, quick, heavy, low, high]) {
        for (const air of [false, true]) {
          const r = fighterPose(fighter(mode, spec, air), 'enemy', 'playing');
          if (mode !== 'active') expect(isImpactPose(r.pose)).toBe(false);
        }
      }
    }
  });

  it('returns the variant of the committed spec category', () => {
    expect(fighterPose(fighter('windup', quick), 'enemy', 'playing')).toEqual({ pose: 'quickWindup', variant: 'standard' });
    expect(fighterPose(fighter('windup', low), 'enemy', 'playing')).toEqual({ pose: 'heavyWindup', variant: 'low' });
    expect(fighterPose(fighter('active', low), 'enemy', 'playing')).toEqual({ pose: 'heavyImpact', variant: 'low' });
    expect(fighterPose(fighter('windup', high), 'enemy', 'playing')).toEqual({ pose: 'heavyWindup', variant: 'high' });
    expect(fighterPose(fighter('active', high), 'enemy', 'playing')).toEqual({ pose: 'heavyImpact', variant: 'high' });
  });

  it('uses victory and defeat for terminal states', () => {
    expect(fighterPose(fighter('active', quick), 'player', 'won').pose).toBe('victory');
    expect(fighterPose(fighter('idle'), 'enemy', 'won').pose).toBe('defeat');
    expect(fighterPose(fighter('active', quick), 'player', 'lost').pose).toBe('defeat');
    expect(fighterPose(fighter('idle'), 'enemy', 'lost').pose).toBe('victory');
  });

  it('does not mutate the fighter', () => {
    const f = fighter('active', low, true);
    const copy = JSON.parse(JSON.stringify(f));
    fighterPose(f, 'enemy', 'playing');
    expect(f).toEqual(copy);
  });
});

describe('enemyAppearance', () => {
  it('shows the full face in The Stranger', () => {
    expect(enemyAppearance(stateFor('stranger', 100)).faceVisibility).toBe(1);
  });

  it('fades the Anomaly face monotonically with health and reaches 0 at 41', () => {
    let prev = -1;
    for (let h = 41; h <= 75; h++) {
      const v = enemyAppearance(stateFor('anomaly', h)).faceVisibility;
      expect(v).toBeGreaterThanOrEqual(prev);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      prev = v;
    }
    expect(enemyAppearance(stateFor('anomaly', 41)).faceVisibility).toBe(0);
    expect(enemyAppearance(stateFor('anomaly', 75)).faceVisibility).toBe(1);
  });

  it('has no face in The Entity and before the Reflection morph', () => {
    expect(enemyAppearance(stateFor('entity', 30)).faceVisibility).toBe(0);
    const start = stateFor('reflection', 10, { reveal: { started: true, remaining: CFG.revealTicks, complete: false } });
    expect(enemyAppearance(start).faceVisibility).toBe(0);
  });

  it('scales the Entity limbs by the effective reach ratio and leaves other phases at 1', () => {
    const ratio = effectiveAttack(CFG, 'entity', 'quick').range / CFG.attacks.quick.range;
    expect(enemyAppearance(stateFor('entity', 30)).limbScale).toBe(ratio);
    expect(entityLimbScale()).toBe(ratio);
    expect(ratio).toBeGreaterThan(1);
    expect(enemyAppearance(stateFor('stranger', 100)).limbScale).toBe(1);
    expect(enemyAppearance(stateFor('anomaly', 60)).limbScale).toBe(1);
  });

  it('morphs toward the player with the reveal progress and stays at 1 afterwards', () => {
    let prev = -1;
    for (let remaining = CFG.revealTicks; remaining >= 1; remaining -= 10) {
      const s = stateFor('reflection', 1, { reveal: { started: true, remaining, complete: false } });
      const m = enemyAppearance(s).morphToPlayer;
      expect(m).toBeCloseTo(1 - remaining / CFG.revealTicks, 10);
      expect(m).toBeGreaterThanOrEqual(prev);
      prev = m;
    }
    const done = stateFor('reflection', 1, { reveal: { started: true, remaining: 0, complete: true } });
    expect(enemyAppearance(done).morphToPlayer).toBe(1);
    const fighting = stateFor('reflection', 0, { reveal: { started: true, remaining: 0, complete: true } });
    expect(enemyAppearance(fighting).morphToPlayer).toBe(1);
  });

  it('uses the exact player palette and appearance at morph 1', () => {
    const done = stateFor('reflection', 1, { reveal: { started: true, remaining: 0, complete: true } });
    const a = enemyAppearance(done);
    const p = playerAppearance();
    expect(a.palette).toEqual(playerSpritePalette());
    expect(a.faceVisibility).toBe(p.faceVisibility);
    expect(a.limbScale).toBe(p.limbScale);
    expect(a.postureTwist).toBe(p.postureTwist);
  });

  it('gives each phase a distinct palette', () => {
    const jackets = (['stranger', 'anomaly', 'entity'] as EnemyPhase[]).map((p) => enemyAppearance(stateFor(p, 50)).palette.jacket);
    expect(new Set(jackets).size).toBe(3);
  });

  it('twists the posture only in the Anomaly and never in reduced motion', () => {
    const anomaly = stateFor('anomaly', 60);
    let nonZero = 0;
    for (let t = 0; t < 5000; t += 37) {
      const a = enemyAppearance(anomaly, { timeMs: t });
      expect(a.postureTwist).toBeGreaterThanOrEqual(-1);
      expect(a.postureTwist).toBeLessThanOrEqual(1);
      if (a.postureTwist !== 0) nonZero++;
      expect(enemyAppearance(anomaly, { timeMs: t, reducedMotion: true }).postureTwist).toBe(0);
      expect(enemyAppearance(stateFor('stranger', 100), { timeMs: t }).postureTwist).toBe(0);
      expect(enemyAppearance(stateFor('entity', 30), { timeMs: t }).postureTwist).toBe(0);
    }
    expect(nonZero).toBeGreaterThan(0);
  });

  it('is deterministic and does not mutate the state', () => {
    const s = stateFor('anomaly', 55);
    const copy = JSON.parse(JSON.stringify(s));
    const a = enemyAppearance(s, { timeMs: 1234 });
    const b = enemyAppearance(s, { timeMs: 1234 });
    expect(a).toEqual(b);
    expect(s).toEqual(copy);
  });
});

describe('spriteGeometry', () => {
  const app = playerAppearance();
  const H = CFG.fighterHeight * SCALE;
  const edgeTop = (r: { y: number }): number => -r.y;
  const edgeBottom = (r: { y: number; h: number }): number => -(r.y + r.h);

  it('produces rects for every pose and variant on the 4 px grid sizes', () => {
    for (const pose of FIGHTER_POSES) {
      for (const variant of ['standard', 'low', 'high'] as PoseVariant[]) {
        const g = spriteGeometry(pose, variant, app, 1, { ...METRICS, spec: enemySpec('entity', 'heavy') });
        expect(g.rects.length).toBeGreaterThan(5);
        for (const r of g.rects) {
          expect(r.w).toBeGreaterThan(0);
          expect(r.h).toBeGreaterThan(0);
        }
      }
    }
  });

  it('reach px equals spec.range times scale for each category and matches the renderer scale', () => {
    const specs: [PoseVariant, AttackSpec][] = [
      ['standard', enemySpec('stranger', 'quick')],
      ['standard', enemySpec('entity', 'heavy')],
      ['low', enemySpec('anomaly', 'low')],
      ['high', enemySpec('entity', 'high')],
    ];
    for (const [variant, spec] of specs) {
      expect(attackReachPx(spec, SCALE)).toBe(spec.range * SCALE);
      expect(attackReachPx(spec, SCALE)).toBeCloseTo(worldToPx(spec.range, CFG, WIDTH), 9);
      for (const facing of [1, -1] as const) {
        const pose: FighterPose = spec.kind === 'heavy' ? 'heavyImpact' : 'quickImpact';
        const g = spriteGeometry(pose, variant, app, facing, { ...METRICS, spec });
        const attack = g.rects.filter((r) => r.part === 'attack');
        expect(attack.length).toBeGreaterThan(0);
        const tip = facing === 1 ? Math.max(...attack.map((r) => r.x + r.w)) : Math.min(...attack.map((r) => r.x));
        expect(tip).toBeCloseTo(facing * spec.range * SCALE, 9);
        expect(g.attackTipPx).toBeCloseTo(facing * spec.range * SCALE, 9);
      }
    }
  });

  it('places LOW pixels in the low band and HIGH pixels above the fighter height', () => {
    const low = enemySpec('anomaly', 'low');
    const gl = spriteGeometry('heavyImpact', 'low', app, 1, { ...METRICS, spec: low });
    for (const r of gl.rects.filter((x) => x.part === 'attack')) {
      expect(edgeBottom(r)).toBeGreaterThanOrEqual(low.bandMin * SCALE - 1e-9);
      expect(edgeTop(r)).toBeLessThanOrEqual(low.bandMax * SCALE + 1e-9);
    }
    const high = enemySpec('entity', 'high');
    const gh = spriteGeometry('heavyImpact', 'high', app, 1, { ...METRICS, spec: high });
    for (const r of gh.rects.filter((x) => x.part === 'attack')) {
      expect(edgeBottom(r)).toBeGreaterThanOrEqual(H);
      expect(edgeBottom(r)).toBeGreaterThanOrEqual(high.bandMin * SCALE - 1e-9);
      expect(edgeTop(r)).toBeLessThanOrEqual(high.bandMax * SCALE + 1e-9);
    }
  });

  it('places the STANDARD attack at torso height inside the standard band', () => {
    const spec = enemySpec('stranger', 'quick');
    const g = spriteGeometry('quickImpact', 'standard', app, 1, { ...METRICS, spec });
    for (const r of g.rects.filter((x) => x.part === 'attack')) {
      expect(edgeBottom(r)).toBeGreaterThanOrEqual(0.3 * H);
      expect(edgeTop(r)).toBeLessThanOrEqual(spec.bandMax * SCALE);
    }
  });

  it('has no attack limb in non-impact poses', () => {
    for (const pose of FIGHTER_POSES.filter((p) => !isImpactPose(p))) {
      const g = spriteGeometry(pose, 'standard', app, 1, { ...METRICS, spec: enemySpec('entity', 'heavy') });
      expect(g.rects.some((r) => r.part === 'attack')).toBe(false);
      expect(g.attackTipPx).toBeNull();
    }
  });

  it('keeps the standing figure within the fighter height', () => {
    const g = spriteGeometry('idle', 'standard', app, 1, METRICS);
    expect(Math.max(...g.rects.map(edgeTop))).toBeLessThanOrEqual(H);
  });

  // CHANGED in task 4.33: at morph 1 the Reflection has black eyes and a broken grin (face rects) and pixel-break
  // specks, so only the BODY rects (everything except the face and speck parts) must equal Leo's, mirrored.
  it('draws the reflection at morph 1 with the exact player body geometry, mirrored', () => {
    const done = stateFor('reflection', 1, { reveal: { started: true, remaining: 0, complete: true } });
    const refl = enemyAppearance(done);
    const body = (rs: readonly { part: string }[]) => rs.filter((r) => r.part !== 'face' && r.part !== 'speck');
    for (const pose of FIGHTER_POSES) {
      const spec = enemySpec('reflection', 'heavy');
      const m = { ...METRICS, spec };
      const player = spriteGeometry(pose, 'standard', playerAppearance(), 1, m);
      const enemy = spriteGeometry(pose, 'standard', refl, -1, m);
      const mirrored = player.rects.map((r) => ({ ...r, x: -(r.x + r.w) }));
      expect(body(enemy.rects)).toEqual(body(mirrored));
    }
    expect(refl.palette).toEqual(playerSpritePalette());
  });

  it('shows face features only with face visibility and fades them', () => {
    const faceless = spriteGeometry('idle', 'standard', { ...app, faceVisibility: 0 }, 1, METRICS);
    expect(faceless.rects.some((r) => r.part === 'face')).toBe(false);
    const half = spriteGeometry('idle', 'standard', { ...app, faceVisibility: 0.5 }, 1, METRICS);
    const faces = half.rects.filter((r) => r.part === 'face');
    expect(faces.length).toBeGreaterThan(0);
    expect(faces.every((r) => r.alpha === 0.5)).toBe(true);
  });

  it('lengthens the arms with limbScale and moves the head with the posture twist', () => {
    const normal = spriteGeometry('idle', 'standard', app, 1, METRICS);
    const long = spriteGeometry('idle', 'standard', { ...app, limbScale: 1.3 }, 1, METRICS);
    const bottom = (g: { rects: readonly { y: number; h: number }[] }): number => Math.max(...g.rects.map((r) => r.y + r.h));
    const armDepth = (g: typeof normal): number => Math.max(...g.rects.filter((r) => r.role === 'jacket' && r.part === 'limb').map((r) => r.h));
    expect(armDepth(long)).toBeGreaterThan(armDepth(normal));
    expect(bottom(long)).toBe(bottom(normal));
    const twisted = spriteGeometry('idle', 'standard', { ...app, postureTwist: 1 }, 1, METRICS);
    const headX = (g: typeof normal): number => g.rects.find((r) => r.role === 'skin')?.x ?? 0;
    expect(headX(twisted)).not.toBe(headX(normal));
  });

  it('is deterministic and does not mutate its inputs', () => {
    const appearance: EnemyAppearance = Object.freeze({ ...playerAppearance() });
    const metrics: SpriteMetrics = Object.freeze({ ...METRICS, spec: Object.freeze(enemySpec('entity', 'low')) });
    const a = spriteGeometry('heavyImpact', 'low', appearance, -1, metrics);
    const b = spriteGeometry('heavyImpact', 'low', appearance, -1, metrics);
    expect(a).toEqual(b);
    expect(appearance).toEqual(playerAppearance());
  });
});

describe('drawFighterSprite', () => {
  it('uses only fillStyle, globalAlpha and fillRect and offsets rects by the origin', () => {
    const calls: { x: number; y: number; w: number; h: number; style: unknown; alpha: number | undefined }[] = [];
    let style: string | object = '';
    let alpha: number | undefined;
    const ctx: SpriteCanvasLike = {
      get fillStyle() {
        return style;
      },
      set fillStyle(v) {
        style = v;
      },
      get globalAlpha() {
        return alpha;
      },
      set globalAlpha(v) {
        alpha = v;
      },
      fillRect(x, y, w, h) {
        calls.push({ x, y, w, h, style, alpha });
      },
    };
    const g = spriteGeometry('idle', 'standard', { ...playerAppearance(), faceVisibility: 0.5 }, 1, METRICS);
    const palette = playerSpritePalette();
    drawFighterSprite(ctx, 100, 400, g, palette);
    expect(calls).toHaveLength(g.rects.length);
    g.rects.forEach((r, i) => {
      expect(calls[i]).toMatchObject({ x: 100 + r.x, y: 400 + r.y, w: r.w, h: r.h, style: palette[r.role] });
    });
    expect(calls.some((c) => c.alpha === 0.5)).toBe(true);
    expect(alpha).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Task 4.33: character anatomy and reveal polish
// ---------------------------------------------------------------------------

describe('anatomy (task 4.33)', () => {
  const A = UO_PRESENTATION_CONFIG.anatomy;
  const H = CFG.fighterHeight * SCALE;
  const REFLECTION_DONE = stateFor('reflection', 1, { reveal: { started: true, remaining: 0, complete: true } });
  const APPEARANCES: [string, EnemyAppearance][] = [
    ['stranger', enemyAppearance(stateFor('stranger', 100))],
    ['anomaly', enemyAppearance(stateFor('anomaly', 75))],
    ['entity', enemyAppearance(stateFor('entity', 30))],
    ['reflection', enemyAppearance(REFLECTION_DONE)],
  ];
  const idle = (a: EnemyAppearance): SpriteGeometry => spriteGeometry('idle', 'standard', a, 1, METRICS);
  const top = (g: SpriteGeometry): number => Math.max(...g.rects.filter((r) => r.part !== 'speck').map((r) => -r.y));
  const bbox = (g: SpriteGeometry): { w: number; h: number } => {
    const rs = g.rects.filter((r) => r.part !== 'speck');
    const w = Math.max(...rs.map((r) => r.x + r.w)) - Math.min(...rs.map((r) => r.x));
    return { w, h: top(g) - Math.min(...rs.map((r) => -(r.y + r.h))) };
  };
  const revealState = (remaining: number) =>
    stateFor('reflection', 1, { reveal: { started: true, remaining, complete: false } });

  it('orders the anatomy parameters by phase', () => {
    const { stranger, anomaly, entity } = A.phases;
    expect(stranger.hunch).toBe(0);
    expect(entity.hunch).toBeGreaterThan(anomaly.hunch);
    expect(anomaly.hunch).toBeGreaterThan(stranger.hunch);
    expect(entity.armLengthScale).toBeGreaterThan(anomaly.armLengthScale);
    expect(anomaly.armLengthScale).toBeGreaterThan(stranger.armLengthScale);
    expect(entity.headDrop).toBeGreaterThan(anomaly.headDrop);
    expect(entity.torsoWidthScale).toBeLessThan(stranger.torsoWidthScale);
    expect(entity.armLengthScale).toBeLessThanOrEqual(A.limits.maxArmLengthScale);
    expect(stranger.leanScale).toBeLessThan(A.player.leanScale);
  });

  it('gives each phase a different silhouette (head height and aspect ratio)', () => {
    const [s, a, e] = ['stranger', 'anomaly', 'entity'].map((k) => idle(APPEARANCES.find(([n]) => n === k)![1]));
    expect(top(e!)).toBeLessThan(top(a!));
    expect(top(a!)).toBeLessThan(top(s!));
    const ratio = (g: SpriteGeometry): number => bbox(g).h / bbox(g).w;
    expect(ratio(e!)).toBeLessThan(ratio(s!));
    expect(ratio(a!)).not.toBe(ratio(s!));
  });

  it('lets the Entity arms hang near the floor while Leo keeps a guard', () => {
    const lowestLimb = (g: SpriteGeometry): number => Math.min(...g.rects.filter((r) => r.part === 'limb').map((r) => -(r.y + r.h)));
    const entity = idle(APPEARANCES[2]![1]);
    const leo = idle(playerAppearance());
    expect(lowestLimb(entity)).toBeLessThan(0.1 * H);
    expect(lowestLimb(leo)).toBeGreaterThan(0.3 * H);
  });

  it('keeps the idle limbs inside the fighter core footprint in every phase', () => {
    for (const [, appearance] of APPEARANCES) {
      for (const r of idle(appearance).rects.filter((x) => x.part === 'limb')) {
        expect(r.x).toBeGreaterThanOrEqual(-(0.15 * H + 4) - 1e-9);
        expect(r.x + r.w).toBeLessThanOrEqual(0.15 * H + 4 + 1e-9);
      }
    }
  });

  it('keeps the attack limb, tip and reach identical in every phase and category', () => {
    const specs: [PoseVariant, AttackSpec][] = [
      ['standard', enemySpec('stranger', 'quick')],
      ['standard', enemySpec('entity', 'heavy')],
      ['low', enemySpec('anomaly', 'low')],
      ['high', enemySpec('entity', 'high')],
    ];
    for (const [variant, spec] of specs) {
      const pose: FighterPose = spec.kind === 'heavy' ? 'heavyImpact' : 'quickImpact';
      const reference = spriteGeometry(pose, variant, playerAppearance(), 1, { ...METRICS, spec });
      // The horizontal extent and thickness of the attack limb never depend on the anatomy. Its vertical position
      // follows the body height but always stays inside the committed band.
      const horizontal = (g: SpriteGeometry) => g.rects.filter((r) => r.part === 'attack').map((r) => ({ x: r.x, w: r.w, h: r.h }));
      for (const [, appearance] of APPEARANCES) {
        for (const facing of [1, -1] as const) {
          const g = spriteGeometry(pose, variant, appearance, facing, { ...METRICS, spec });
          expect(g.attackTipPx).toBeCloseTo(facing * attackReachPx(spec, SCALE), 9);
          if (facing === 1) {
            expect(horizontal(g)).toEqual(horizontal(reference));
            for (const r of g.rects.filter((x) => x.part === 'attack')) {
              expect(-(r.y + r.h)).toBeGreaterThanOrEqual(spec.bandMin * SCALE - 1e-9);
              expect(-r.y).toBeLessThanOrEqual(spec.bandMax * SCALE + 1e-9);
            }
            // Decorative parts never pass the committed reach.
            for (const r of g.rects.filter((x) => x.part !== 'speck')) {
              expect(r.x + r.w).toBeLessThanOrEqual(attackReachPx(spec, SCALE) + 1e-9);
            }
          }
        }
      }
    }
  });

  it('draws the face modes: smirk for the Stranger, hollow sockets for the Anomaly, void eyes and grin for the Reflection', () => {
    const faceRoles = (g: SpriteGeometry): string[] => g.rects.filter((r) => r.part === 'face').map((r) => r.role);
    expect(faceRoles(idle(APPEARANCES[0]![1]))).not.toContain('void');
    expect(faceRoles(idle(APPEARANCES[1]![1]))).toContain('void');
    expect(faceRoles(idle(APPEARANCES[3]![1])).filter((r) => r === 'void').length).toBeGreaterThan(
      faceRoles(idle(APPEARANCES[1]![1])).filter((r) => r === 'void').length - 1,
    );
    expect(faceRoles(idle(playerAppearance()))).not.toContain('void');
    // The Entity has no face features but a dark hollow plate and hanging strands.
    const entity = idle(APPEARANCES[2]![1]);
    expect(entity.rects.some((r) => r.part === 'face')).toBe(false);
    expect(entity.rects.some((r) => r.role === 'void' && r.part === 'body')).toBe(true);
  });

  it('interpolates the anatomy monotonically across the transitions', () => {
    const ticks = (target: 'anomaly' | 'entity'): number => (target === 'anomaly' ? 90 : 120);
    const sweep = (phase: EnemyPhase, target: 'anomaly' | 'entity', field: 'hunch' | 'armLengthScale' | 'headDrop') => {
      let prev = -Infinity;
      for (let remaining = ticks(target); remaining >= 0; remaining -= 6) {
        const a = enemyAppearance(stateFor(phase, 50, { transition: { remaining } }));
        expect(a.anatomy[field]).toBeGreaterThanOrEqual(prev);
        prev = a.anatomy[field];
      }
      return prev;
    };
    for (const field of ['hunch', 'armLengthScale', 'headDrop'] as const) {
      expect(sweep('stranger', 'anomaly', field)).toBeLessThanOrEqual(A.phases.anomaly[field]);
      expect(sweep('anomaly', 'entity', field)).toBeLessThanOrEqual(A.phases.entity[field]);
    }
    expect(enemyAppearance(stateFor('stranger', 100, { transition: { remaining: 90 } })).anatomy).toEqual(A.phases.stranger);
  });

  it('collapses toward Leo during the reveal and reaches his numbers at 2/3', () => {
    let prev = Infinity;
    for (let remaining = CFG.revealTicks; remaining >= 1; remaining -= 10) {
      const a = enemyAppearance(revealState(remaining));
      expect(a.anatomy.hunch).toBeLessThanOrEqual(prev);
      prev = a.anatomy.hunch;
    }
    const recognized = enemyAppearance(revealState(50)).anatomy;
    expect({ ...recognized, faceMode: 'normal' }).toEqual(A.player);
    expect(enemyAppearance(revealState(CFG.revealTicks)).anatomy).toEqual(A.phases.entity);
  });
});

describe('revealStage (task 4.33)', () => {
  it('returns the stage for the progress bands with inclusive lower bounds', () => {
    expect(revealStage(0)).toBe('collapse');
    expect(revealStage(REVEAL_COLLAPSE_END - 1e-9)).toBe('collapse');
    expect(revealStage(REVEAL_COLLAPSE_END)).toBe('restore');
    expect(revealStage(REVEAL_RESTORE_END - 1e-9)).toBe('restore');
    expect(revealStage(REVEAL_RESTORE_END)).toBe('recognize');
    expect(revealStage(1)).toBe('recognize');
  });

  it('treats out of range and non-finite progress safely', () => {
    expect(revealStage(-1)).toBe('collapse');
    expect(revealStage(Number.NaN)).toBe('collapse');
    expect(revealStage(5)).toBe('recognize');
  });

  it('maps the 180 reveal ticks to 1000 ms, 2000 ms and 3000 ms bands', () => {
    const stageAt = (remaining: number) => revealStage(1 - remaining / CFG.revealTicks);
    expect(stageAt(121)).toBe('collapse');
    expect(stageAt(119)).toBe('restore');
    expect(stageAt(61)).toBe('restore');
    expect(stageAt(59)).toBe('recognize');
    expect(stageAt(0)).toBe('recognize');
  });

  const reveal = (remaining: number, options = {}) =>
    enemyAppearance(
      stateFor('reflection', 1, { reveal: { started: true, remaining, complete: false } }),
      { timeMs: 900, ...options },
    );

  it('drives the face mode: hollow, normal, black eyes, then the broken smile', () => {
    expect(reveal(150).anatomy.faceMode).toBe('hollow');
    expect(reveal(100).anatomy.faceMode).toBe('normal');
    expect(reveal(50).anatomy.faceMode).toBe('void');
    expect(reveal(20).anatomy.faceMode).toBe('brokenSmile');
    const done = stateFor('reflection', 1, { reveal: { started: true, remaining: 0, complete: true } });
    expect(enemyAppearance(done).anatomy.faceMode).toBe('brokenSmile');
  });

  it('shows pixel-break specks only in the recognise stage and never in reduced distortion', () => {
    expect(reveal(150).specks).toBe(0);
    expect(reveal(100).specks).toBe(0);
    expect(reveal(50).specks).toBeGreaterThan(0);
    expect(reveal(50, { reducedDistortion: true }).specks).toBe(0);
    const geo = (a: EnemyAppearance) => spriteGeometry('idle', 'standard', a, 1, METRICS);
    expect(geo(reveal(50)).rects.some((r) => r.part === 'speck')).toBe(true);
    expect(geo(reveal(50, { reducedDistortion: true })).rects.some((r) => r.part === 'speck')).toBe(false);
  });

  it('is time independent in reduced motion and deterministic otherwise', () => {
    const calm = (t: number) => reveal(50, { timeMs: t, reducedMotion: true });
    expect(calm(0)).toEqual(calm(777));
    expect(reveal(50, { timeMs: 1234 })).toEqual(reveal(50, { timeMs: 1234 }));
    const anomaly = stateFor('anomaly', 60);
    const geo = (t: number) => spriteGeometry('idle', 'standard', enemyAppearance(anomaly, { timeMs: t, reducedMotion: true }), 1, METRICS);
    expect(geo(0)).toEqual(geo(4321));
  });
});
