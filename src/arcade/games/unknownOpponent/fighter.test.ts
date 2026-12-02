import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UNKNOWN_OPPONENT_CONFIG as CONFIG,
  simulateJump,
  type Fighter,
  type HeldKeys,
  type UnknownOpponentConfig,
} from './config';
import {
  canAct,
  clampPositions,
  newFighter,
  releasedKeys,
  resolvePlayerIntent,
  stepFighter,
  type FighterIntent,
} from './fighter';

const cfg = CONFIG as UnknownOpponentConfig;
const SEEDS = 100;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fighter(x: number, facing: 1 | -1 = 1): Fighter {
  return newFighter(x, facing);
}

function keys(p: Partial<HeldKeys> = {}): HeldKeys {
  return { ...releasedKeys(), ...p };
}

interface Sim {
  f: Fighter;
  seq: number;
  pq: boolean;
  ph: boolean;
  pj: boolean;
  started: number[];
}

function newSim(x = 300): Sim {
  return { f: fighter(x), seq: 1, pq: false, ph: false, pj: false, started: [] };
}

function tick(s: Sim, held: HeldKeys): Sim {
  const intent = resolvePlayerIntent(held, s.pq, s.ph, s.f, s.pj);
  const r = stepFighter(s.f, intent, cfg, s.seq);
  const started = r.attackIdSeq !== s.seq ? [...s.started, s.seq] : s.started;
  return { f: r.fighter, seq: r.attackIdSeq, pq: intent.prevQuick, ph: intent.prevHeavy, pj: intent.prevJump, started };
}

function run(s: Sim, held: HeldKeys, n: number): Sim {
  let cur = s;
  for (let i = 0; i < n; i += 1) cur = tick(cur, held);
  return cur;
}

const QUICK_TOTAL =
  cfg.playerAttacks.quick.windup + cfg.playerAttacks.quick.active + cfg.playerAttacks.quick.recovery;

describe('input rules', () => {
  it('releasedKeys is all false', () => {
    expect(releasedKeys()).toEqual({ left: false, right: false, jump: false, quick: false, heavy: false, block: false });
  });

  it('left and right together cancel movement', () => {
    const s = tick(newSim(), keys({ left: true, right: true }));
    expect(s.f.x).toBe(300);
    expect(s.f.mode).toBe('idle');
  });

  it('moves continuously while a direction is held', () => {
    const s = run(newSim(), keys({ right: true }), 5);
    expect(s.f.x).toBe(300 + 5 * cfg.moveSpeed);
    expect(s.f.mode).toBe('moving');
    const l = run(newSim(), keys({ left: true }), 5);
    expect(l.f.x).toBe(300 - 5 * cfg.moveSpeed);
  });

  it('block stops movement and is continuous', () => {
    const s = run(newSim(), keys({ right: true, block: true }), 10);
    expect(s.f.x).toBe(300);
    expect(s.f.mode).toBe('blocking');
    expect(tick(s, keys()).f.mode).toBe('idle');
  });

  it('J starts a quick attack on the press edge only', () => {
    const s = tick(newSim(), keys({ quick: true }));
    expect(s.f.mode).toBe('windup');
    expect(s.f.attack).toMatchObject({ id: 1, kind: 'quick', resolved: false });
    expect(s.f.attack?.spec).toMatchObject({
      category: 'standard',
      damage: CONFIG.damage.quick,
      range: 60,
      bandMin: 0,
      bandMax: 100,
    });
  });

  it('J and K on the same tick start only the heavy attack', () => {
    const s = tick(newSim(), keys({ quick: true, heavy: true }));
    expect(s.f.attack?.kind).toBe('heavy');
    expect(s.started).toEqual([1]);
    expect(s.f.modeTicks).toBe(cfg.playerAttacks.heavy.windup);
  });

  it('heavy still wins when quick is pressed while heavy is already down', () => {
    let s = tick(newSim(), keys({ heavy: true }));
    s = run(s, keys({ heavy: true }), 200);
    expect(s.started).toEqual([1]);
    const intent = resolvePlayerIntent(keys({ quick: true, heavy: true }), false, true, fighter(300));
    expect(intent.attack).toBe('heavy');
  });

  it('holding J for many ticks starts exactly one attack', () => {
    const s = run(newSim(), keys({ quick: true }), QUICK_TOTAL * 5);
    expect(s.started).toEqual([1]);
    expect(s.f.mode).toBe('idle');
  });

  it('no attack starts when recovery ends while the key is still held', () => {
    // One start tick plus windup, active, and recovery steps.
    let s = run(newSim(), keys({ quick: true }), QUICK_TOTAL + 1);
    expect(s.f.mode).toBe('idle');
    s = tick(s, keys({ quick: true }));
    expect(s.f.mode).toBe('idle');
    expect(s.started).toEqual([1]);
  });

  it('release and press again starts a second attack only when the fighter can act', () => {
    let s = tick(newSim(), keys({ quick: true }));
    // Release and press during windup: ignored, not queued.
    s = tick(s, keys());
    s = tick(s, keys({ quick: true }));
    expect(s.started).toEqual([1]);
    s = run(s, keys(), QUICK_TOTAL + 2);
    expect(s.f.mode).toBe('idle');
    expect(s.started).toEqual([1]);
    s = tick(s, keys({ quick: true }));
    expect(s.started).toEqual([1, 2]);
    expect(s.f.attack?.id).toBe(2);
  });

  it('presses during windup, active, recovery, and hit-stun are ignored and not queued', () => {
    const modes = new Set<string>();
    let s = tick(newSim(), keys({ quick: true }));
    for (let i = 0; i < QUICK_TOTAL - 1; i += 1) {
      modes.add(s.f.mode);
      // Alternate release/press every tick so each tick is a fresh press edge.
      s = tick(s, keys({ quick: i % 2 === 1, heavy: i % 2 === 1 }));
      expect(s.started).toEqual([1]);
    }
    expect(modes).toEqual(new Set(['windup', 'active', 'recovery']));

    const stunned: Fighter = { ...fighter(300), mode: 'hitstun', modeTicks: cfg.quickHitStunTicks };
    let h: Sim = { ...newSim(), f: stunned };
    for (let i = 0; i < cfg.quickHitStunTicks; i += 1) {
      h = tick(h, keys({ quick: i % 2 === 0, left: true, block: true }));
    }
    expect(h.f.mode).toBe('idle');
    expect(h.f.x).toBe(300);
    expect(h.started).toEqual([]);
    expect(h.pq).toBe(cfg.quickHitStunTicks % 2 === 1);
    // A key held through hit-stun does not fire on return.
    let g: Sim = { ...newSim(), f: stunned };
    g = run(g, keys({ quick: true }), cfg.quickHitStunTicks + 3);
    expect(g.started).toEqual([]);
  });

  it('ignores movement and block while attacking', () => {
    let s = tick(newSim(), keys({ quick: true }));
    s = tick(s, keys({ quick: true, right: true, block: true }));
    expect(s.f.x).toBe(300);
    expect(s.f.mode).toBe('windup');
  });

  it('prev flags follow held keys on every tick', () => {
    const r = resolvePlayerIntent(keys({ quick: true }), false, true, { mode: 'recovery' });
    expect(r).toEqual({
      move: 0,
      block: false,
      attack: null,
      jump: false,
      prevQuick: true,
      prevHeavy: false,
      prevJump: false,
    });
  });

  it('can start an attack while blocking or moving', () => {
    const b = tick(run(newSim(), keys({ block: true }), 3), keys({ block: true, quick: true }));
    expect(b.f.mode).toBe('windup');
    const m = tick(run(newSim(), keys({ right: true }), 3), keys({ right: true, heavy: true }));
    expect(m.f.attack?.kind).toBe('heavy');
  });
});

describe('timers', () => {
  it('progress exactly per config for quick and heavy', () => {
    for (const kind of ['quick', 'heavy'] as const) {
      const t = cfg.playerAttacks[kind];
      const press = keys(kind === 'quick' ? { quick: true } : { heavy: true });
      let s = tick(newSim(), press);
      expect(s.f).toMatchObject({ mode: 'windup', modeTicks: t.windup });
      s = run(s, press, t.windup - 1);
      expect(s.f).toMatchObject({ mode: 'windup', modeTicks: 1 });
      s = tick(s, press);
      expect(s.f).toMatchObject({ mode: 'active', modeTicks: t.active });
      s = run(s, press, t.active);
      expect(s.f).toMatchObject({ mode: 'recovery', modeTicks: t.recovery });
      s = run(s, press, t.recovery - 1);
      expect(s.f.mode).toBe('recovery');
      s = tick(s, press);
      expect(s.f.mode).toBe('idle');
      expect(s.f.attack).toBeUndefined();
    }
  });

  it('hit-stun counts down and ends idle', () => {
    let s: Sim = { ...newSim(), f: { ...fighter(300), mode: 'hitstun', modeTicks: 3 } };
    s = run(s, keys(), 2);
    expect(s.f).toMatchObject({ mode: 'hitstun', modeTicks: 1 });
    s = tick(s, keys());
    expect(s.f.mode).toBe('idle');
    expect(canAct(s.f)).toBe(true);
  });

  it('custom timings and speed apply (enemy use)', () => {
    const intent: FighterIntent = { move: 1, block: false, attack: null };
    expect(stepFighter(fighter(300), intent, cfg, 1, { speed: cfg.enemyMoveSpeed }).fighter.x).toBe(
      300 + cfg.enemyMoveSpeed,
    );
    const atk: FighterIntent = { move: 0, block: false, attack: 'heavy' };
    const timings = { ...cfg.playerAttacks, heavy: { windup: 36, active: 6, recovery: 40 } };
    const r = stepFighter(fighter(300), atk, cfg, 7, { timings });
    expect(r.fighter.modeTicks).toBe(36);
    expect(r.attackIdSeq).toBe(8);
  });
});

describe('arena', () => {
  const half = cfg.fighterWidth / 2;

  it('stays inside the bounds', () => {
    const left = run(newSim(half + 1), keys({ left: true }), 10);
    expect(left.f.x).toBe(half);
    const right = run(newSim(cfg.arenaWidth - half - 1), keys({ right: true }), 10);
    expect(right.f.x).toBe(cfg.arenaWidth - half);
  });

  it('keeps a minimum centre separation below retreatBelow so the enemy retreat band is reachable', () => {
    expect(cfg.fighterWidth).toBe(30);
    expect(cfg.fighterWidth).toBeLessThan(cfg.retreatBelow);
    const r = clampPositions(fighter(300), fighter(300, -1), cfg);
    expect(Math.abs(r.enemy.x - r.player.x)).toBe(cfg.fighterWidth);
  });

  it('clampPositions separates overlapping fighters and keeps the player on the left', () => {
    const r = clampPositions(fighter(300), fighter(310, -1), cfg);
    expect(r.enemy.x - r.player.x).toBeGreaterThanOrEqual(cfg.fighterWidth);
    expect(r.player.x).toBe(310 - cfg.fighterWidth);
    const wall = clampPositions(fighter(half), fighter(half + 5, -1), cfg);
    expect(wall.player.x).toBe(half);
    expect(wall.enemy.x).toBe(half + cfg.fighterWidth);
    const crossed = clampPositions(fighter(350), fighter(300, -1), cfg);
    expect(crossed.player.x).toBeLessThan(crossed.enemy.x);
  });

  it('never crosses or overlaps under random inputs for both fighters', () => {
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const r = rng(seed);
      let p = fighter(cfg.playerStartX);
      let e = fighter(cfg.enemyStartX, -1);
      let pSeq = 1;
      let pq = false;
      let ph = false;
      for (let t = 0; t < 400; t += 1) {
        const held = keys({
          left: r() < 0.5,
          right: r() < 0.5,
          quick: r() < 0.3,
          heavy: r() < 0.15,
          block: r() < 0.2,
        });
        const pi = resolvePlayerIntent(held, pq, ph, p);
        const pr = stepFighter(p, pi, cfg, pSeq);
        pq = pi.prevQuick;
        ph = pi.prevHeavy;
        pSeq = pr.attackIdSeq;
        const ei: FighterIntent = {
          move: (Math.floor(r() * 3) - 1) as -1 | 0 | 1,
          block: false,
          attack: null,
        };
        const er = stepFighter(e, ei, cfg, 1000, { speed: cfg.enemyMoveSpeed });
        const c = clampPositions(pr.fighter, er.fighter, cfg);
        p = c.player;
        e = c.enemy;
        expect(p.x).toBeGreaterThanOrEqual(half);
        expect(e.x).toBeLessThanOrEqual(cfg.arenaWidth - half);
        expect(e.x - p.x).toBeGreaterThanOrEqual(cfg.fighterWidth);
      }
    }
  });
});

describe('attack ids and purity', () => {
  it('attack instance ids are unique and increasing', () => {
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const r = rng(seed);
      let s = newSim();
      for (let t = 0; t < 600; t += 1) {
        s = tick(s, keys({ quick: r() < 0.5, heavy: r() < 0.2, left: r() < 0.3, right: r() < 0.3 }));
      }
      const ids = s.started;
      expect(ids.length).toBeGreaterThan(0);
      expect(new Set(ids).size).toBe(ids.length);
      expect([...ids].sort((a, b) => a - b)).toEqual(ids);
      expect(s.seq).toBe(ids[ids.length - 1] + 1);
    }
  });

  it('is deterministic for the same inputs', () => {
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const play = (): Sim => {
        const r = rng(seed);
        let s = newSim();
        for (let t = 0; t < 200; t += 1) {
          s = tick(s, keys({ quick: r() < 0.4, heavy: r() < 0.2, left: r() < 0.4, right: r() < 0.4, block: r() < 0.2 }));
        }
        return s;
      };
      expect(play()).toEqual(play());
    }
  });

  it('does not mutate its inputs', () => {
    const f: Fighter = { ...fighter(300), mode: 'windup', modeTicks: 3, attack: { id: 1, kind: 'quick', resolved: false } };
    const snap = JSON.parse(JSON.stringify(f));
    const intent: FighterIntent = { move: 1, block: true, attack: 'heavy' };
    const intentSnap = { ...intent };
    stepFighter(f, intent, cfg, 5);
    expect(f).toEqual(snap);
    expect(intent).toEqual(intentSnap);

    const p = fighter(300);
    const e = fighter(310, -1);
    clampPositions(p, e, cfg);
    expect(p.x).toBe(300);
    expect(e.x).toBe(310);

    const held = keys({ quick: true });
    const heldSnap = { ...held };
    resolvePlayerIntent(held, false, false, f);
    expect(held).toEqual(heldSnap);
  });
});

describe('jump and vertical physics (Batch 08-A)', () => {
  const W = keys({ jump: true });
  const half = cfg.fighterWidth / 2;

  /** y after each tick of a jump started on tick 1, ending with the first y <= 0 (same recurrence as simulateJump). */
  function trajectory(): number[] {
    const out: number[] = [];
    let y = 0;
    let vy = cfg.jumpVelocity;
    do {
      y += vy;
      vy -= cfg.gravity;
      out.push(y);
    } while (y > 0);
    return out;
  }

  /** A fighter in the middle of a jump, with the trajectory index it has reached. */
  function airborneAfter(ticks: number, x = 300): Sim {
    let s = tick(newSim(x), W);
    for (let i = 1; i < ticks; i += 1) s = tick(s, W);
    return s;
  }

  it('newFighter has every vertical field grounded', () => {
    expect(newFighter(10, 1)).toMatchObject({ y: 0, vy: 0, airborne: false, landingTicksLeft: 0, mode: 'idle' });
  });

  it('follows the exact integer trajectory of simulateJump and lands on the ground', () => {
    const expected = trajectory();
    const sim = simulateJump(cfg);
    expect(expected.length).toBe(sim.ticks);
    expect(Math.max(...expected)).toBe(sim.apexSubUnits);
    // Bounded: the discrete apex stays within maxJumpHeight (arena units).
    expect(sim.apexSubUnits).toBeLessThanOrEqual(cfg.maxJumpHeight * cfg.physicsScale);

    let s = tick(newSim(), W);
    for (let i = 0; i < expected.length - 1; i += 1) {
      expect(s.f.y).toBe(expected[i]);
      expect(Number.isInteger(s.f.y)).toBe(true);
      expect(s.f.airborne).toBe(true);
      expect(s.f.mode).toBe('idle');
      s = tick(s, W);
    }
    // The tick that touches the ground: y = 0, vy = 0, landing recovery starts.
    expect(s.f).toMatchObject({
      y: 0,
      vy: 0,
      airborne: false,
      mode: 'landing',
      modeTicks: cfg.landingRecoveryTicks,
      landingTicksLeft: cfg.landingRecoveryTicks,
    });
  });

  it('the first jump tick is already airborne with vy reduced by one gravity step', () => {
    const s = tick(newSim(), W);
    expect(s.f).toMatchObject({ y: cfg.jumpVelocity, vy: cfg.jumpVelocity - cfg.gravity, airborne: true });
  });

  it('landing recovery lasts exactly landingRecoveryTicks and ignores all input', () => {
    let s = airborneAfter(trajectory().length);
    expect(s.f.mode).toBe('landing');
    const x = s.f.x;
    const all = keys({ right: true, quick: true, heavy: true, block: true });
    for (let i = 1; i < cfg.landingRecoveryTicks; i += 1) {
      s = tick(s, all);
      expect(s.f).toMatchObject({ mode: 'landing', modeTicks: cfg.landingRecoveryTicks - i, x });
      expect(s.f.landingTicksLeft).toBe(cfg.landingRecoveryTicks - i);
      expect(s.started).toEqual([]);
    }
    s = tick(s, keys());
    expect(s.f).toMatchObject({ mode: 'idle', modeTicks: 0, landingTicksLeft: 0, y: 0 });
    expect(canAct(s.f)).toBe(true);
  });

  it('holding W never re-jumps across landing', () => {
    let s = newSim();
    let takeoffs = 0;
    for (let i = 0; i < 300; i += 1) {
      const wasAirborne = s.f.airborne;
      s = tick(s, W);
      if (!wasAirborne && s.f.airborne) takeoffs += 1;
    }
    expect(takeoffs).toBe(1);
    expect(s.f).toMatchObject({ mode: 'idle', y: 0, airborne: false });
    // Release and press again: a new jump.
    s = tick(tick(s, keys()), W);
    expect(s.f.airborne).toBe(true);
  });

  it('has no double jump: a W release and press in mid-air is ignored and not queued', () => {
    const expected = trajectory();
    let s = airborneAfter(3);
    s = tick(s, keys());
    s = tick(s, W);
    // Trajectory is unchanged by the mid-air press.
    expect(s.f.y).toBe(expected[4]);
    let jumps = 0;
    for (let i = 0; i < expected.length + cfg.landingRecoveryTicks + 5; i += 1) {
      const wasAirborne = s.f.airborne;
      s = tick(s, keys());
      if (!wasAirborne && s.f.airborne) jumps += 1;
    }
    expect(jumps).toBe(0);
    expect(s.f.mode).toBe('idle');
  });

  it('a W press is ignored and not queued in windup, active, recovery, hit-stun, blocking, and landing', () => {
    const atk = { id: 1, kind: 'quick' as const, resolved: false };
    const cases: Fighter[] = [
      { ...fighter(300), mode: 'windup', modeTicks: 3, attack: atk },
      { ...fighter(300), mode: 'active', modeTicks: 3, attack: atk },
      { ...fighter(300), mode: 'recovery', modeTicks: 3, attack: atk },
      { ...fighter(300), mode: 'hitstun', modeTicks: 3 },
      { ...fighter(300), mode: 'blocking' },
      { ...fighter(300), mode: 'landing', modeTicks: 3, landingTicksLeft: 3 },
    ];
    for (const f of cases) {
      const intent = resolvePlayerIntent(W, false, false, f, false);
      expect(intent.jump).toBe(false);
      expect(intent.prevJump).toBe(true);
      // Held through the restriction: no jump once the fighter can act again.
      let s: Sim = { ...newSim(), f };
      let jumped = false;
      for (let i = 0; i < 40; i += 1) {
        s = tick(s, W);
        if (s.f.airborne) jumped = true;
      }
      expect(jumped).toBe(false);
      expect(s.f.y).toBe(0);
    }
  });

  it('W together with an attack press or with L does not jump', () => {
    expect(resolvePlayerIntent(keys({ jump: true, quick: true }), false, false, fighter(300)).jump).toBe(false);
    expect(resolvePlayerIntent(keys({ jump: true, block: true }), false, false, fighter(300)).jump).toBe(false);
    expect(tick(newSim(), keys({ jump: true, quick: true })).f).toMatchObject({ mode: 'windup', airborne: false });
  });

  it('can jump from moving and keeps moving at moveSpeed on the take-off tick', () => {
    let s = run(newSim(), keys({ right: true }), 3);
    expect(s.f.mode).toBe('moving');
    s = tick(s, keys({ right: true, jump: true }));
    expect(s.f.airborne).toBe(true);
    expect(s.f.x).toBe(300 + 4 * cfg.moveSpeed);
  });

  it('moves horizontally in the air within the arena bounds', () => {
    let s = airborneAfter(1, 300);
    const x0 = s.f.x;
    s = tick(s, keys({ right: true }));
    expect(s.f.x).toBe(x0 + cfg.moveSpeed);
    // Left bound.
    let l = airborneAfter(1, half + 1);
    l = run(l, keys({ left: true }), 5);
    expect(l.f.x).toBe(half);
    // Right bound.
    let r = airborneAfter(1, cfg.arenaWidth - half - 1);
    r = run(r, keys({ right: true }), 5);
    expect(r.f.x).toBe(cfg.arenaWidth - half);
  });

  it('keeps separation and side order while airborne next to the enemy', () => {
    let p = fighter(300);
    const e = fighter(300 + cfg.fighterWidth + 4, -1);
    let pj = false;
    let sawAir = false;
    for (let t = 0; t < 40; t += 1) {
      const intent = resolvePlayerIntent(keys({ jump: t < 30, right: true }), false, false, p, pj);
      pj = intent.prevJump;
      const placed = clampPositions(stepFighter(p, intent, cfg, 1).fighter, e, cfg);
      p = placed.player;
      if (p.airborne) sawAir = true;
      expect(placed.enemy.x - p.x).toBeGreaterThanOrEqual(cfg.fighterWidth);
      expect(p.x).toBeLessThan(placed.enemy.x);
    }
    expect(sawAir).toBe(true);
  });

  it('ignores J, K, and L while airborne and does not queue them after landing', () => {
    const air = trajectory().length - 1;
    let s = tick(newSim(), W);
    for (let i = 1; i < air; i += 1) {
      // Pulse every key on alternate ticks so every other tick is a fresh press edge.
      const on = i % 2 === 1;
      s = tick(s, keys({ jump: true, quick: on, heavy: on, block: on }));
      expect(s.f.airborne).toBe(true);
      expect(s.f.mode).toBe('idle');
      expect(s.f.attack).toBeUndefined();
      expect(s.started).toEqual([]);
    }
    // Landing tick with a press held: still nothing queued.
    s = tick(s, keys({ jump: true, quick: true }));
    expect(s.f.mode).toBe('landing');
    s = run(s, keys({ quick: true }), cfg.landingRecoveryTicks + 5);
    expect(s.f.mode).toBe('idle');
    expect(s.started).toEqual([]);
  });

  it('a block held in the air does not block until grounded and out of landing recovery', () => {
    const L = keys({ block: true, jump: true });
    let s = tick(newSim(), keys({ jump: true }));
    let sawLanding = false;
    for (let i = 0; i < 60; i += 1) {
      s = tick(s, L);
      if (s.f.airborne || s.f.mode === 'landing') {
        expect(s.f.mode).not.toBe('blocking');
        if (s.f.mode === 'landing') sawLanding = true;
      }
    }
    expect(sawLanding).toBe(true);
    expect(s.f.mode).toBe('blocking');
  });

  it('keeps falling during hit-stun and lands without landing recovery', () => {
    const expected = trajectory();
    let s = airborneAfter(2);
    s = { ...s, f: { ...s.f, mode: 'hitstun', modeTicks: 100 } };
    const x = s.f.x;
    for (let i = 2; i < expected.length; i += 1) {
      s = tick(s, keys({ right: true, jump: true }));
      expect(s.f.x).toBe(x);
      if (i < expected.length - 1) {
        expect(s.f.y).toBe(expected[i]);
        expect(s.f.mode).toBe('hitstun');
      }
    }
    expect(s.f).toMatchObject({ y: 0, vy: 0, airborne: false, mode: 'hitstun', landingTicksLeft: 0 });
    expect(s.f.modeTicks).toBeGreaterThan(0);
  });

  it('a hit-stun that ends in the air leaves an idle airborne fighter that gets landing recovery', () => {
    let s = airborneAfter(2);
    s = { ...s, f: { ...s.f, mode: 'hitstun', modeTicks: 2 } };
    s = run(s, keys(), 2);
    expect(s.f).toMatchObject({ mode: 'idle', airborne: true });
    s = run(s, keys(), trajectory().length + cfg.landingRecoveryTicks);
    expect(s.f).toMatchObject({ y: 0, airborne: false, mode: 'idle' });
    // Landing recovery was applied at some point after the hit-stun ended.
    let t = airborneAfter(2);
    t = { ...t, f: { ...t.f, mode: 'hitstun', modeTicks: 2 } };
    const modes = new Set<string>();
    for (let i = 0; i < trajectory().length + cfg.landingRecoveryTicks; i += 1) {
      t = tick(t, keys());
      modes.add(t.f.mode);
    }
    expect(modes.has('landing')).toBe(true);
  });

  it('the enemy never jumps: an enemy intent without jump keeps y at 0', () => {
    let e = fighter(420, -1);
    for (let i = 0; i < 50; i += 1) {
      e = stepFighter(e, { move: i % 2 === 0 ? -1 : 1, block: false, attack: null }, cfg, 1, { speed: cfg.enemyMoveSpeed }).fighter;
      expect(e).toMatchObject({ y: 0, vy: 0, airborne: false });
    }
  });

  it('does not mutate its input while jumping', () => {
    const f = fighter(300);
    const snap = JSON.parse(JSON.stringify(f));
    stepFighter(f, { move: 1, block: false, attack: null, jump: true }, cfg, 1);
    expect(f).toEqual(snap);
  });

  it('keeps vertical invariants under random inputs for 100 seeds', () => {
    const apex = simulateJump(cfg).apexSubUnits;
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const r = rng(seed);
      let p = fighter(cfg.playerStartX);
      let e = fighter(cfg.enemyStartX, -1);
      let seq = 1;
      let pq = false;
      let ph = false;
      let pj = false;
      for (let t = 0; t < 300; t += 1) {
        const held = keys({
          left: r() < 0.4,
          right: r() < 0.4,
          jump: r() < 0.3,
          quick: r() < 0.3,
          heavy: r() < 0.15,
          block: r() < 0.2,
        });
        const wasAirborne = p.airborne;
        const intent = resolvePlayerIntent(held, pq, ph, p, pj);
        const res = stepFighter(p, intent, cfg, seq);
        if (wasAirborne) expect(res.attackIdSeq).toBe(seq);
        seq = res.attackIdSeq;
        pq = intent.prevQuick;
        ph = intent.prevHeavy;
        pj = intent.prevJump;
        const placed = clampPositions(res.fighter, e, cfg);
        p = placed.player;
        e = placed.enemy;
        expect(Number.isInteger(p.y)).toBe(true);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(apex);
        expect(p.airborne).toBe(p.y > 0);
        if (p.airborne) expect(['idle', 'moving']).toContain(p.mode);
        else expect(p.vy).toBe(0);
        if (p.mode === 'landing') {
          expect(p.airborne).toBe(false);
          expect(p.landingTicksLeft).toBe(p.modeTicks);
          expect(p.modeTicks).toBeGreaterThan(0);
        } else {
          expect(p.landingTicksLeft).toBe(0);
        }
        expect(p.x).toBeGreaterThanOrEqual(half);
        expect(e.x - p.x).toBeGreaterThanOrEqual(cfg.fighterWidth);
        expect(e.y).toBe(0);
      }
    }
  });
});
