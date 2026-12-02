/**
 * Snake engine core tests (task 2.3, revised in 2.17). Seeded, node environment, no fakes.
 *
 * Property mapping (design "Correctness Properties"):
 *   1  Legal transitions and terminal stability  -> checkStep (session, identity), terminal tests
 *   2  Score bounded and non-decreasing          -> checkStep (score range, monotonic)
 *   3  Determinism and no input mutation         -> determinism and deep-freeze tests
 *   12 Never reverses into itself                -> checkStep (dir, head vs body[1]), queue tests
 *   13 Tail-follow never self-collides           -> checkStep (tail target), loop test
 *   14 Score and growth invariants               -> checkStep (score = 10 * fragments, length)
 *   16 Fragment present on every playing tick    -> checkStep, repair and board-full tests
 *   21 Loss isolation                            -> checkStep (lost has no win marker)
 *   17, 19, 20, 43, 46 (ghost, tasks 2.5 and 2.17) -> see "Ghost wiring" below (checkGhost)
 *   44 (pursuit determinism, tie-break) is covered in ghost.test.ts (pure `pursuitMove`) and by
 *      the trajectory determinism test here.
 *
 * Ghost model under test (task 2.17): the player moves first against the STORED snapshot of the
 * previous tick end (`ghostCells`, `ghostStatus`); only then the ghost moves (replay, or
 * pursuit once lethal) and the next snapshot is stored. Every snapshot cell is lethal when the
 * stored status is 'lethal' (no head or straight-ahead immunity).
 *
 * Natural-run coverage (2.17): the "natural runs" section plays from `init(seed)` with scripted
 * autopilots through fragments 7 to 10 with the real ghost active. Constructed states are still
 * used for exact collision geometry.
 *
 * Message events (3, 5, 7, 9, 10) are ordinary HUD messages. They are not the victory (session
 * 'won' at fragment 10, same tick) and not a finale trigger. Ghost events are `warning`,
 * `ghostFrozen`, `heartbeatStart`, and `ghostDematerialized`.
 */
import { describe, expect, it } from 'vitest';
import { nextInt } from '../../shared/rng';
import { DEFAULT_SHARED_LIMITS } from '../../shared/limits';
import { canTransition, isTerminal } from '../../shared/session';
import {
  DEFAULT_SNAKE_CONFIG,
  type Cell,
  type Dir,
  type GhostState,
  type GhostStatus,
  type SnakeConfig,
  type SnakeInput,
  type SnakeState,
} from './config';
import { evaluateMoves } from './avoidability';
import {
  enqueueTurn,
  init,
  moveCell,
  oppositeDir,
  phaseOf,
  refreshGhostSnapshot,
  step,
  visibleGhostCells,
} from './engine';
import {
  evaluateGhostThreat,
  ghostCellsFromHistory,
  isGhostEffectivelyLethal,
  pursuitMovesOnTick,
  reactionCorridor,
  snapshotLethalCells,
} from './ghost';
import { cellKey } from './spawn';

const CFG = DEFAULT_SNAKE_CONFIG;
const ITERATIONS = DEFAULT_SHARED_LIMITS.propertyIterations;
const DIRS: readonly Dir[] = ['up', 'down', 'left', 'right'];
const TICK: SnakeInput = { kind: 'tick' };
const START: SnakeInput = { kind: 'start' };

function seedFor(i: number): number {
  return Math.imul(i + 1, 2654435761) | 0;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function playing(seed = 1): SnakeState {
  return step(init(seed), START);
}

/** A playing state with some fields replaced (constructed states). */
function constructed(over: Partial<SnakeState>, seed = 1): SnakeState {
  return { ...playing(seed), ...over };
}

function inGrid(c: Cell, gridSize = CFG.gridSize): boolean {
  return c.x >= 0 && c.y >= 0 && c.x < gridSize && c.y < gridSize;
}

function same(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}

// ---------------------------------------------------------------------------
// Random input generation and per-step invariants
// ---------------------------------------------------------------------------

function randomInputs(seed: number, count: number): SnakeInput[] {
  const out: SnakeInput[] = [];
  let s = seed;
  for (let i = 0; i < count; i += 1) {
    const kind = nextInt(s, 10);
    s = kind.seed;
    if (kind.value === 0) {
      out.push(START);
    } else if (kind.value <= 4) {
      const d = nextInt(s, 4);
      s = d.seed;
      out.push({ kind: 'turn', dir: DIRS[d.value] });
    } else {
      out.push(TICK);
    }
  }
  return out;
}

/** Checks every invariant of Properties 1, 2, 12, 13, 14, 16, 21 for one transition. */
function checkStep(prev: SnakeState, next: SnakeState, input: SnakeInput): void {
  // Property 1: legal transitions, terminal identity.
  expect(next.session === prev.session || canTransition(prev.session, next.session)).toBe(true);
  if (isTerminal(prev.session)) expect(next).toBe(prev);
  if (prev.session === 'ready' && input.kind !== 'start') expect(next).toBe(prev);

  // Property 2 and 14: score and growth.
  expect(Number.isInteger(next.score)).toBe(true);
  expect(next.score).toBeGreaterThanOrEqual(0);
  expect(next.score).toBeLessThanOrEqual(100);
  expect(next.score).toBeGreaterThanOrEqual(prev.score);
  expect(next.score).toBe(next.fragments * CFG.pointsPerFragment);
  expect(next.body.length).toBe(CFG.startLength + next.fragments);

  // Fragments never on the body; Property 16: present while ready or playing.
  if (next.fragment !== null) {
    expect(next.body.some((c) => same(c, next.fragment as Cell))).toBe(false);
    expect(inGrid(next.fragment)).toBe(true);
  }
  if (next.session === 'ready' || next.session === 'playing') {
    expect(next.fragment).not.toBeNull();
  }

  // Property 12: no reverse, queue bounds, one consumption per tick.
  expect(next.dir).not.toBe(oppositeDir(prev.dir));
  expect(next.queue.length).toBeLessThanOrEqual(CFG.queueLength);
  if (next.queue.length > 0) {
    expect(next.queue[0]).not.toBe(next.dir);
    expect(next.queue[0]).not.toBe(oppositeDir(next.dir));
  }
  for (let i = 1; i < next.queue.length; i += 1) {
    expect(next.queue[i]).not.toBe(next.queue[i - 1]);
    expect(next.queue[i]).not.toBe(oppositeDir(next.queue[i - 1]));
  }
  if (input.kind === 'tick') expect(prev.queue.length - next.queue.length).toBeLessThanOrEqual(1);
  if (input.kind === 'turn') expect(next.queue.length - prev.queue.length).toBeLessThanOrEqual(1);
  if (prev.session === 'playing' && input.kind === 'tick' && next.session !== 'lost') {
    expect(same(next.body[0], prev.body[1])).toBe(false);
  }

  // Property 13: a move into the vacated tail never loses by self collision.
  if (prev.session === 'playing' && input.kind === 'tick') {
    const dir = prev.queue.length > 0 ? prev.queue[0] : prev.dir;
    const target = moveCell(prev.body[0], dir);
    const tail = prev.body[prev.body.length - 1];
    const growth = prev.fragment !== null && same(prev.fragment, target);
    if (same(target, tail) && !growth && next.session === 'lost') {
      // Only a lethal ghost may end such a move (a legitimate ghost loss).
      expect(next.lossReason).toBe('ghost');
    }
  }

  // Property 21: loss isolation.
  if (next.session === 'lost') {
    expect(next.lossReason).toBeDefined();
    expect(next.fragments).toBeLessThan(CFG.fragmentsToWin);
    expect(next.score).toBeLessThan(100);
  } else {
    expect(next.lossReason).toBeUndefined();
  }
  expect(next.score === 100).toBe(next.session === 'won');
}

function simulate(seed: number, inputs: SnakeInput[], freeze: boolean): SnakeState[] {
  const states: SnakeState[] = [];
  let state = init(seed);
  if (freeze) deepFreeze(state);
  states.push(state);
  for (const input of inputs) {
    const next = step(state, input);
    checkStep(state, next, input);
    if (freeze) deepFreeze(next);
    states.push(next);
    state = next;
  }
  return states;
}

/** Greedy steering toward the fragment; returns a turn only when the queue is empty. */
function steer(state: SnakeState): Dir | null {
  if (state.queue.length > 0 || state.fragment === null) return null;
  const frag = state.fragment;
  const blocked = new Set(state.body.slice(0, -1).map(cellKey));
  const sideways: Dir[] = state.dir === 'left' || state.dir === 'right' ? ['up', 'down'] : ['left', 'right'];
  let best: Dir | null = null;
  let bestDist = Infinity;
  for (const d of [state.dir, ...sideways]) {
    const t = moveCell(state.body[0], d);
    if (!inGrid(t) || blocked.has(cellKey(t))) continue;
    const dist = Math.abs(t.x - frag.x) + Math.abs(t.y - frag.y);
    if (dist < bestDist) {
      best = d;
      bestDist = dist;
    }
  }
  return best !== null && best !== state.dir ? best : null;
}

/** Straight snake heading right with its head at (12, 10) and the fragment directly ahead. */
function collectAhead(state: SnakeState): SnakeState {
  const length = CFG.startLength + state.fragments;
  const body: Cell[] = Array.from({ length }, (_, i) => ({ x: 12 - i, y: 10 }));
  const prepared: SnakeState = {
    ...state,
    body,
    dir: 'right',
    queue: [],
    fragment: { x: 13, y: 10 },
  };
  return step(prepared, TICK);
}

// ---------------------------------------------------------------------------
// init, start, phases
// ---------------------------------------------------------------------------

describe('init', () => {
  it('creates a ready state with the approved defaults', () => {
    const s = init(7);
    expect(s.session).toBe('ready');
    expect(s.body).toEqual([
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 8, y: 10 },
    ]);
    expect(s.dir).toBe('right');
    expect(s.queue).toEqual([]);
    expect(s.score).toBe(0);
    expect(s.fragments).toBe(0);
    expect(s.phase).toBe(1);
    expect(s.ghost).toEqual({ kind: 'harmless' });
    expect(s.ghostStatus).toBe('hidden');
    expect(s.ghostCells).toEqual([]);
    expect(s.frozenGhostCells).toBeNull();
    expect(s.ghostBody).toBeNull();
    expect(s.ghostDir).toBeNull();
    expect(s.pursuitTick).toBe(0);
    expect(s.lastEvents).toEqual([]);
    expect(s.history).toEqual([{ x: 10, y: 10 }]);
    expect(s.placementTier).toBe('full');
    expect(s.rngSeed).not.toBe(7);
    expect(s.fragment).not.toBeNull();
    expect(s.body.some((c) => same(c, s.fragment as Cell))).toBe(false);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  it('honours another start direction and is deterministic per seed', () => {
    const cfg: SnakeConfig = { ...CFG, startDir: 'up' };
    const s = init(3, cfg);
    expect(s.body[1]).toEqual({ x: 10, y: 11 });
    expect(init(3, cfg)).toEqual(s);
  });
});

describe('phaseOf', () => {
  it('maps fragment counts to the four phases', () => {
    const expected = [1, 1, 1, 2, 2, 3, 3, 4, 4, 4, 4];
    for (let f = 0; f <= 10; f += 1) expect(phaseOf(f)).toBe(expected[f]);
  });
});

describe('start and session gating', () => {
  it('start moves ready to playing and is ignored otherwise', () => {
    const ready = init(1);
    const started = step(ready, START);
    expect(started.session).toBe('playing');
    expect(step(started, START)).toBe(started);
  });

  it('tick and turn are ignored while ready (identical state)', () => {
    const ready = init(1);
    expect(step(ready, TICK)).toBe(ready);
    expect(step(ready, { kind: 'turn', dir: 'up' })).toBe(ready);
  });

  it('terminal states return the identical state for every input', () => {
    const lost = step(constructed({ body: [{ x: 19, y: 10 }, { x: 18, y: 10 }, { x: 17, y: 10 }] }), TICK);
    expect(lost.session).toBe('lost');
    let won = playing(2);
    for (let i = 0; i < CFG.fragmentsToWin; i += 1) won = collectAhead(won);
    expect(won.session).toBe('won');
    for (const terminal of [lost, won]) {
      expect(step(terminal, START)).toBe(terminal);
      expect(step(terminal, TICK)).toBe(terminal);
      for (const dir of DIRS) expect(step(terminal, { kind: 'turn', dir })).toBe(terminal);
    }
  });
});

// ---------------------------------------------------------------------------
// Direction queue
// ---------------------------------------------------------------------------

describe('direction queue', () => {
  it('rejects same-direction, reverse, and overflow requests with the identical state', () => {
    const s = playing();
    expect(step(s, { kind: 'turn', dir: 'right' })).toBe(s);
    expect(step(s, { kind: 'turn', dir: 'left' })).toBe(s);
    const one = step(s, { kind: 'turn', dir: 'up' });
    expect(one.queue).toEqual(['up']);
    expect(step(one, { kind: 'turn', dir: 'up' })).toBe(one);
    expect(step(one, { kind: 'turn', dir: 'down' })).toBe(one);
    const two = step(one, { kind: 'turn', dir: 'left' });
    expect(two.queue).toEqual(['up', 'left']);
    expect(step(two, { kind: 'turn', dir: 'down' })).toBe(two);
    expect(enqueueTurn(two, 'up')).toBe(two);
  });

  it('an accepted turn clears lastEvents after a tick that emitted a message', () => {
    let s = playing(11);
    for (let k = 1; k <= 3; k += 1) s = collectAhead(s);
    expect(s.lastEvents).toContainEqual({ kind: 'message', fragment: 3 });
    const turned = step(s, { kind: 'turn', dir: 'up' });
    expect(turned).not.toBe(s);
    expect(turned.queue).toEqual(['up']);
    expect(turned.lastEvents).toEqual([]);
  });

  it('an accepted turn clears ghostDematerialized and leaves the snapshot unchanged', () => {
    const ticked = step(dematerializingRun(), TICK);
    expect(ticked.ghostStatus).toBe('dematerialized');
    expect(ticked.lastEvents).toEqual([{ kind: 'ghostDematerialized' }]);
    const turned = step(ticked, { kind: 'turn', dir: 'left' });
    expect(turned).not.toBe(ticked);
    expect(turned.queue).toEqual(['left']);
    expect(turned.lastEvents).toEqual([]);
    expect(turned.ghostStatus).toBe('dematerialized');
    expectGhostUntouched(ticked, turned);
  });

  it('a rejected turn returns the identical state and keeps its lastEvents', () => {
    const ticked = step(dematerializingRun(), TICK);
    expect(ticked.dir).toBe('up');
    const events = [{ kind: 'ghostDematerialized' }] as const;
    expect(ticked.lastEvents).toEqual(events);
    expect(step(ticked, { kind: 'turn', dir: 'up' })).toBe(ticked);
    expect(step(ticked, { kind: 'turn', dir: 'down' })).toBe(ticked);
    const full: SnakeState = { ...ticked, queue: ['left', 'up'] };
    const rejected = step(full, { kind: 'turn', dir: 'left' });
    expect(rejected).toBe(full);
    expect(rejected.lastEvents).toEqual(events);
  });

  it('consumes at most one queued direction per tick', () => {
    let s = playing();
    s = step(s, { kind: 'turn', dir: 'up' });
    s = step(s, { kind: 'turn', dir: 'left' });
    s = step(s, TICK);
    expect(s.dir).toBe('up');
    expect(s.queue).toEqual(['left']);
    s = step(s, TICK);
    expect(s.dir).toBe('left');
    expect(s.queue).toEqual([]);
  });

  // Bounded workload: 100 seeds x 120 random inputs with per-step invariant checks; local timeout only.
  it('never reverses for random rapid inputs (Property 12)', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      simulate(seedFor(i), randomInputs(seedFor(i) ^ 0x5bd1e995, 120), false);
    }
  }, 30000);
});

// ---------------------------------------------------------------------------
// Collisions, tail rule, constructed states
// ---------------------------------------------------------------------------

describe('collisions', () => {
  it('wall collision loses with reason wall and keeps the body', () => {
    const body = [{ x: 19, y: 10 }, { x: 18, y: 10 }, { x: 17, y: 10 }];
    const s = step(constructed({ body, dir: 'right' }), TICK);
    expect(s.session).toBe('lost');
    expect(s.lossReason).toBe('wall');
    expect(s.body).toEqual(body);
    expect(s.score).toBe(0);
    expect(s.lastEvents).toEqual([]);
  });

  it('self collision loses with reason self', () => {
    const body = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 4, y: 6 }, { x: 4, y: 5 }, { x: 4, y: 4 }];
    const s = step(constructed({ body, dir: 'left', fragment: { x: 15, y: 15 } }), TICK);
    expect(s.session).toBe('lost');
    expect(s.lossReason).toBe('self');
  });

  it('moving into the vacated tail is allowed on a non-growth tick (Req 16.10)', () => {
    // 2x2 loop of length 4: head (6,6), tail (5,6); the head moves left into the tail cell.
    const body = [{ x: 6, y: 6 }, { x: 6, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 6 }];
    const s = step(constructed({ body, dir: 'left', fragment: { x: 15, y: 15 } }), TICK);
    expect(s.session).toBe('playing');
    expect(s.body[0]).toEqual({ x: 5, y: 6 });
    expect(s.body.length).toBe(4);
  });

  it('defensive: a fragment on the tail cell resolves as self collision (Req 16.16)', () => {
    const body = [{ x: 6, y: 6 }, { x: 6, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 6 }];
    const before = constructed({ body, dir: 'left', fragment: { x: 5, y: 6 } });
    const s = step(before, TICK);
    expect(s.session).toBe('lost');
    expect(s.lossReason).toBe('self');
    expect(s.fragments).toBe(before.fragments);
    expect(s.score).toBe(before.score);
  });

  it('a snake circling a 2x2 loop never dies on non-growth ticks (Property 13)', () => {
    const body = [{ x: 6, y: 6 }, { x: 6, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 6 }];
    // fragments 1 keeps the growth invariant (length = start length + fragments) for checkStep.
    let s = constructed({ body, dir: 'down', fragment: { x: 15, y: 15 }, fragments: 1, score: 10 });
    const cycle: Dir[] = ['left', 'up', 'right', 'down'];
    for (let t = 0; t < 40; t += 1) {
      const turned = step(s, { kind: 'turn', dir: cycle[t % 4] });
      const next = step(turned, TICK);
      checkStep(turned, next, TICK);
      expect(next.session).toBe('playing');
      expect(next.body.length).toBe(4);
      s = next;
    }
  });
});

// ---------------------------------------------------------------------------
// Collection, score, growth, victory
// ---------------------------------------------------------------------------

describe('fragment collection and victory', () => {
  it('collects ten fragments and wins on the tenth with score 100 and no new fragment', () => {
    let s = playing(11);
    for (let k = 1; k <= CFG.fragmentsToWin; k += 1) {
      const prev = s;
      s = collectAhead(prev);
      expect(s.fragments).toBe(k);
      expect(s.score).toBe(k * 10);
      expect(s.body.length).toBe(CFG.startLength + k);
      expect(s.phase).toBe(phaseOf(k));
      if (k < CFG.fragmentsToWin) {
        expect(s.session).toBe('playing');
        expect(s.fragment).not.toBeNull();
        expect(s.body.some((c) => same(c, s.fragment as Cell))).toBe(false);
        expect(s.placementTier).toBe('full');
      }
    }
    expect(s.session).toBe('won');
    expect(s.score).toBe(100);
    expect(s.fragment).toBeNull();
    expect(s.lossReason).toBeUndefined();
    expect(s.lastEvents).toContainEqual({ kind: 'message', fragment: 10 });
    expect(step(s, TICK)).toBe(s);
  });

  it('emits message events at fragments 3, 5, 7, 9 only and clears them on the next tick', () => {
    let s = playing(5);
    const messages: number[] = [];
    for (let k = 1; k <= 9; k += 1) {
      s = collectAhead(s);
      for (const e of s.lastEvents) if (e.kind === 'message') messages.push(e.fragment);
      if (![3, 5, 7, 9].includes(k)) expect(s.lastEvents).toEqual([]);
    }
    expect(messages).toEqual([3, 5, 7, 9]);
    const after = step({ ...s, body: [{ x: 12, y: 10 }, { x: 11, y: 10 }, { x: 10, y: 10 }], fragment: { x: 0, y: 0 } }, TICK);
    expect(after.lastEvents).toEqual([]);
  });

  it('records the head in history once per tick', () => {
    let s = playing(4);
    const start = s.history.length;
    for (let t = 1; t <= 5; t += 1) {
      s = step(s, TICK);
      if (s.session !== 'playing') break;
      expect(s.history.length).toBe(start + t);
      expect(s.history[s.history.length - 1]).toEqual(s.body[0]);
    }
  });
});

// ---------------------------------------------------------------------------
// Missing fragment repair and board full
// ---------------------------------------------------------------------------

describe('per-tick placement re-attempt and board full', () => {
  it('places a missing fragment on the next tick (Req 17.19)', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const s = constructed({ fragment: null, fragments: 2, score: 20 }, seedFor(i));
      const next = step(s, TICK);
      expect(next.session).toBe('playing');
      expect(next.fragment).not.toBeNull();
      expect(next.body.some((c) => same(c, next.fragment as Cell))).toBe(false);
      expect(next.rngSeed).not.toBe(s.rngSeed);
    }
  });

  // Hamiltonian cycle of a 4 x 4 grid.
  const cycle: Cell[] = [
    { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 },
    { x: 3, y: 1 }, { x: 2, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 2 },
    { x: 2, y: 2 }, { x: 3, y: 2 }, { x: 3, y: 3 }, { x: 2, y: 3 },
    { x: 1, y: 3 }, { x: 0, y: 3 }, { x: 0, y: 2 }, { x: 0, y: 1 },
  ];
  const small: SnakeConfig = { ...CFG, gridSize: 4 };

  it('board full at the repair step loses with reason boardFull and no win marker', () => {
    const s: SnakeState = {
      ...playing(),
      body: cycle,
      dir: 'down',
      queue: [],
      fragment: null,
      fragments: 0,
      score: 0,
    };
    const next = step(s, TICK, small);
    expect(next.session).toBe('lost');
    expect(next.lossReason).toBe('boardFull');
    expect(next.score).toBeLessThan(100);
  });

  it('board full right after a collection loses with reason boardFull', () => {
    const s: SnakeState = {
      ...playing(),
      body: cycle.slice(0, 15),
      dir: 'down',
      queue: [],
      fragment: cycle[15],
      fragments: 0,
      score: 0,
    };
    const next = step(s, TICK, small);
    expect(next.session).toBe('lost');
    expect(next.lossReason).toBe('boardFull');
    expect(next.fragments).toBe(1);
    expect(next.score).toBe(10);
    expect(next.fragment).toBeNull();
    expect(next.session).not.toBe('won');
  });
});

// ---------------------------------------------------------------------------
// Properties over seeded random runs
// ---------------------------------------------------------------------------

describe('seeded properties', () => {
  // Bounded workload: 100 seeds x 300 random inputs with per-step invariant checks and deep freezing; local timeout only.
  it('Properties 1, 2, 12, 13, 14, 16, 21 hold for random input sequences', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      simulate(seedFor(i), randomInputs(seedFor(i) ^ 0x1234567, 300), true);
    }
  }, 30000);

  // Bounded workload: 100 seeds x up to 600 steered ticks with per-step invariant checks; local timeout only.
  it('the same properties hold for steered runs, which do collect fragments', () => {
    let collected = 0;
    for (let i = 0; i < ITERATIONS; i += 1) {
      let s = init(seedFor(i));
      s = step(s, START);
      for (let t = 0; t < 600 && s.session === 'playing'; t += 1) {
        const dir = steer(s);
        if (dir !== null) {
          const turned = step(s, { kind: 'turn', dir });
          checkStep(s, turned, { kind: 'turn', dir });
          s = turned;
        }
        const next = step(s, TICK);
        checkStep(s, next, TICK);
        s = next;
      }
      collected += s.fragments;
      if (isTerminal(s.session)) expect(step(s, TICK)).toBe(s);
    }
    expect(collected).toBeGreaterThan(0);
  }, 30000);

  // Bounded workload: 100 seeds x 2 runs x 150 inputs with per-step invariant checks and a deep comparison of all states; local timeout only.
  it('Property 3: same seed and same inputs give identical states at every step', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const inputs = randomInputs(seedFor(i) ^ 0x7777, 150);
      const a = simulate(seedFor(i), inputs, false);
      const b = simulate(seedFor(i), inputs, false);
      expect(b).toEqual(a);
    }
  }, 30000);

  it('Property 3: step leaves a frozen input state untouched', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const s = deepFreeze(constructed({ queue: ['up'], fragment: null }, seedFor(i)));
      const snapshot = JSON.stringify(s);
      for (const input of [TICK, START, { kind: 'turn', dir: 'left' } as SnakeInput]) {
        expect(() => step(s, input)).not.toThrow();
        expect(JSON.stringify(s)).toBe(snapshot);
      }
    }
  });

  // Bounded workload: 100 seeds x 200 random inputs with per-step invariant checks; local timeout only.
  it('Property 21: a lost run never becomes won, and a won run never becomes lost', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const states = simulate(seedFor(i), randomInputs(seedFor(i) ^ 0x2468, 200), false);
      let terminal: SnakeState | null = null;
      for (const s of states) {
        if (terminal !== null) expect(s).toBe(terminal);
        else if (isTerminal(s.session)) terminal = s;
      }
    }
  }, 30000);
});

// ---------------------------------------------------------------------------
// Ghost wiring (tasks 2.5 and 2.17)
//
// Property numbering follows design.md "Correctness Properties":
//   17 pursuit never enters head / corridor / fragment, and a lethal cell ahead was visible
//   19 activation and window safety (checkGhost, timeline and matrix tests)
//   20 frozen cells are the visible snapshot, explicit and stationary (checkGhost)
//   22 JSON round-trip (checkGhost, every visited state)
//   43 the stored snapshot decides the collision (checkGhost: ghost loss needs the stored
//      status 'lethal' and a stored cell; the stored pair equals a fresh evaluation)
//   46 pursuit is continuous (checkGhost: one orthogonal cell or none, constant length)
//   18 avoidability (checkGhost: stored 'lethal' implies an effective free move exists)
// ---------------------------------------------------------------------------

/** Head-position history of `length` entries: filler far away, `marks` by index, then the head. */
function historyWith(head: Cell, marks: Record<number, Cell> = {}, length = 20): Cell[] {
  const h: Cell[] = Array.from({ length }, () => ({ x: 0, y: 19 }));
  for (const [i, c] of Object.entries(marks)) h[Number(i)] = { x: c.x, y: c.y };
  h[length - 1] = { x: head.x, y: head.y };
  return h;
}

/**
 * Playing state heading right with a straight body ending at `head`, a lethal ghost, tier
 * 'full', and a 20-entry history, with an HONEST stored snapshot (`refreshGhostSnapshot`).
 * A lethal ghost without `ghostBody` shows the replay window of `history`; with the default
 * 20-entry history that window is history indices 0 to 4, so `historyWith(head, { 0: cell })`
 * puts `cell` in the visible ghost. Pass `ghostBody` (head first) for a pursuing ghost.
 */
function ghostState(
  over: Partial<SnakeState> = {},
  head: Cell = { x: 10, y: 10 },
  config: Readonly<SnakeConfig> = CFG,
): SnakeState {
  const fragments = over.fragments ?? 8;
  const body: Cell[] = Array.from({ length: CFG.startLength + fragments }, (_, i) => ({
    x: head.x - i,
    y: head.y,
  }));
  const merged: SnakeState = {
    ...playing(1),
    body,
    dir: 'right',
    queue: [],
    fragment: { x: 5, y: 3 },
    fragments,
    score: fragments * CFG.pointsPerFragment,
    phase: phaseOf(fragments),
    ghost: { kind: 'lethal' },
    ghostBody: null,
    ghostDir: null,
    pursuitTick: 0,
    frozenGhostCells: null,
    placementTier: 'full',
    history: historyWith(head),
    lastEvents: [],
    ...over,
  };
  return refreshGhostSnapshot(merged, config);
}

/**
 * Fixture with a pursuing ghost that cannot move: the player runs up the right wall from (19, 3),
 * the ghost body is [(19,0), (19,1), (18,1), (18,2), (18,3), (18,4)] and the fragment is on
 * (18, 0), so every ghost direction is excluded (grid edge, own body, fragment).
 *   start    status 'lethal' (a free straight move (19, 2) exists)
 *   tick 1   the player moves to (19, 2): up (19,1) and left (18,2) are ghost cells, right is the
 *            wall: the stored status becomes 'dematerialized' (episode start event)
 *   tick 2   the player moves to (19, 1): up (19,0) and left (18,1) are ghost cells: still
 *            'dematerialized' (same episode, no event)
 *   tick 3   the player moves to (19, 0): left is the fragment cell (18, 0), no ghost cell:
 *            status 'lethal' again, no event
 */
function dematerializingRun(): SnakeState {
  const fragments = 8;
  const body: Cell[] = Array.from({ length: CFG.startLength + fragments }, (_, i) => ({
    x: 19,
    y: 3 + i,
  }));
  return ghostState(
    {
      body,
      dir: 'up',
      fragment: { x: 18, y: 0 },
      fragments,
      ghostBody: [
        { x: 19, y: 0 },
        { x: 19, y: 1 },
        { x: 18, y: 1 },
        { x: 18, y: 2 },
        { x: 18, y: 3 },
        { x: 18, y: 4 },
      ],
      ghostDir: 'up',
      history: body.map((c) => ({ ...c })).reverse(),
    },
    { x: 19, y: 3 },
  );
}

const ALLOWED_GHOST_TRANSITIONS: Record<GhostState['kind'], GhostState['kind'][]> = {
  harmless: ['harmless', 'warning', 'frozen'],
  warning: ['warning', 'armPending', 'frozen'],
  armPending: ['lethal', 'frozen'],
  lethal: ['lethal', 'frozen'],
  frozen: ['frozen'],
};

/**
 * A non-tick input (`turn`, `start`) or any input that returns the identical state never
 * advances the ghost: ghost state, frozen cells, the stored snapshot, the pursuit fields and the
 * history are untouched.
 */
function expectGhostUntouched(prev: SnakeState, next: SnakeState): void {
  expect(next.ghost).toEqual(prev.ghost);
  expect(next.frozenGhostCells).toBe(prev.frozenGhostCells);
  expect(next.ghostCells).toBe(prev.ghostCells);
  expect(next.ghostStatus).toBe(prev.ghostStatus);
  expect(next.ghostBody).toBe(prev.ghostBody);
  expect(next.ghostDir).toBe(prev.ghostDir);
  expect(next.pursuitTick).toBe(prev.pursuitTick);
  expect(next.history).toBe(prev.history);
}

/** The ghost state after only the collection hook of a tick (no step 8 countdown). */
function ghostAfterCollection(prev: SnakeState, next: SnakeState): GhostState {
  if (next.fragments === prev.fragments) return prev.ghost;
  if (next.fragments === 7 && prev.ghost.kind === 'harmless') {
    return { kind: 'warning', remaining: CFG.warningTicks };
  }
  if (next.fragments === 9 && prev.ghost.kind !== 'frozen') return { kind: 'frozen' };
  return prev.ghost;
}

/** Property 43, 18, 46 for a state whose snapshot was just stored (end of a playing tick). */
function checkSnapshot(next: SnakeState): void {
  // The stored pair equals a fresh evaluation of the post-move state, and the collision cells
  // are exactly the stored cells when the status is 'lethal'.
  expect(next.ghostCells).toEqual(visibleGhostCells(next, CFG));
  const threat = evaluateGhostThreat(next, next.ghostCells, CFG);
  expect(next.ghostStatus).toBe(threat.status);
  expect(snapshotLethalCells(next)).toEqual(threat.lethal);

  // Property 18 (Req 18.18): a stored 'lethal' status leaves an effective free move.
  const moves = evaluateMoves({
    head: next.body[0],
    dir: next.dir,
    queue: next.queue,
    body: next.body,
    fragment: next.fragment,
    gridSize: CFG.gridSize,
    lethalCells: next.ghostCells,
  });
  if (next.ghostStatus === 'lethal') {
    expect(moves.freeMoves.length > 0 || moves.bodyFreeMoves.length === 0).toBe(true);
  }
  if (next.ghostStatus === 'dematerialized') {
    expect(next.ghost.kind).toBe('lethal');
    expect(next.placementTier).toBe('full');
    expect(moves.freeMoves).toEqual([]);
    expect(moves.bodyFreeMoves.length).toBeGreaterThan(0);
  }
  if (next.ghost.kind === 'lethal') expect(next.ghostBody).not.toBeNull();
}

/** Properties 17 and 46 for one pursuing tick (both states pursue and the run continues). */
function checkPursuit(prev: SnakeState, next: SnakeState): void {
  const before = prev.ghostBody as Cell[];
  const after = next.ghostBody as Cell[];
  expect(after).toHaveLength(before.length);
  expect(next.pursuitTick).toBe(prev.pursuitTick + 1);
  for (const c of after) expect(inGrid(c)).toBe(true);

  const delta = Math.abs(after[0].x - before[0].x) + Math.abs(after[0].y - before[0].y);
  expect(delta).toBeLessThanOrEqual(1);
  const scheduled = pursuitMovesOnTick(prev.pursuitTick, next.fragments, CFG.pursuitPeriods);
  if (!scheduled) {
    expect(after).toEqual(before);
    expect(next.ghostDir).toBe(prev.ghostDir);
    return;
  }
  if (delta === 0) {
    // Stationary: no allowed direction (Req 18.34).
    expect(after).toEqual(before);
    return;
  }
  // A move: the body shifts, and the new head obeys every exclusion of Req 18.31 (Property 17).
  expect(after.slice(1)).toEqual(before.slice(0, -1));
  expect(before.some((c) => same(c, after[0]))).toBe(false);
  expect(same(after[0], next.body[0])).toBe(false);
  expect(
    reactionCorridor(next.body[0], next.dir, CFG.reactionCorridorCells).some((c) => same(c, after[0])),
  ).toBe(false);
  if (next.fragment !== null) expect(same(after[0], next.fragment)).toBe(false);
}

/**
 * Properties 17, 19, 20, 22, 43, 46 for one transition. Returns true when the step was a ghost
 * loss. The rules depend on the input kind: `input` decides which rule set applies.
 */
function checkGhost(prev: SnakeState, next: SnakeState, input: SnakeInput): boolean {
  // Property 22: JSON round-trip of every visited state.
  expect(JSON.parse(JSON.stringify(next))).toEqual(next);

  // Rule 1: a non-tick input, or any input that returns the identical state, never advances
  // the ghost (a `turn` only edits the queue; `start` only changes the session).
  if (input.kind !== 'tick' || next === prev) {
    expectGhostUntouched(prev, next);
    return false;
  }

  // Property 43 and 19: a ghost loss needs the STORED status 'lethal' at tick start, a lethal
  // ghost state (never warning, never armPending, so never on the activation tick), fragments 7
  // or 8 (never below 7, never from 9 on), tier 'full', and the entered cell must be one of the
  // cells that were stored (visible) at tick start.
  const ghostLoss = next.lossReason === 'ghost';
  if (prev.ghostStatus !== 'lethal') expect(ghostLoss).toBe(false);
  if (ghostLoss) {
    expect(prev.ghost.kind).toBe('lethal');
    expect(prev.fragments).toBeGreaterThanOrEqual(7);
    expect(prev.fragments).toBeLessThanOrEqual(8);
    expect(prev.placementTier).toBe('full');
    expect(next.fragments).toBe(prev.fragments);
    const target = moveCell(prev.body[0], next.dir);
    expect(prev.ghostCells.some((c) => same(c, target))).toBe(true);
  }

  // Rule 2: a tick that ends in `lost` returns before step 8, so the ghost is not advanced and
  // the stored snapshot stays what the player last saw.
  //   wall, self, ghost: the early return happens before collection.
  //   boardFull: raised after collection (step 6) or at the repair of step 8 (before the
  //     countdown), so only the collection hook may have changed the ghost state.
  if (next.session === 'lost') {
    if (next.lossReason === 'boardFull') {
      expect(next.ghost).toEqual(ghostAfterCollection(prev, next));
    } else {
      expect(next.ghost).toEqual(prev.ghost);
      expect(next.frozenGhostCells).toBe(prev.frozenGhostCells);
      expect(next.history).toBe(prev.history);
      expect(next.fragments).toBe(prev.fragments);
      expect(next.ghostCells).toBe(prev.ghostCells);
      expect(next.ghostStatus).toBe(prev.ghostStatus);
      expect(next.ghostBody).toBe(prev.ghostBody);
      expect(next.pursuitTick).toBe(prev.pursuitTick);
      expect(next.lastEvents).toEqual([]);
    }
    return ghostLoss;
  }

  // Rule 3: a tick that completed step 8 (session 'playing' or 'won'). Ghost state machine:
  // only the legal transitions, one countdown step per tick.
  expect(ALLOWED_GHOST_TRANSITIONS[prev.ghost.kind]).toContain(next.ghost.kind);
  if (prev.ghost.kind === 'warning' && next.ghost.kind === 'warning' && next.session === 'playing') {
    // Remaining drops by one, or stays at 1 while the activation is postponed (Req 18.10).
    if (next.ghost.remaining === prev.ghost.remaining) expect(prev.ghost.remaining).toBe(1);
    else expect(next.ghost.remaining).toBe(prev.ghost.remaining - 1);
  }

  if (next.session === 'won') {
    // A won run stores no new snapshot.
    expect(next.ghostCells).toBe(prev.ghostCells);
    expect(next.ghostStatus).toBe(prev.ghostStatus);
  } else {
    checkSnapshot(next);
  }

  // Req 18.24: exactly one `ghostDematerialized` per episode, first in the event list.
  const episodes = next.lastEvents.filter((e) => e.kind === 'ghostDematerialized').length;
  const episodeStart =
    next.session === 'playing' &&
    next.ghostStatus === 'dematerialized' &&
    prev.ghostStatus !== 'dematerialized';
  expect(episodes).toBe(episodeStart ? 1 : 0);
  if (episodeStart) expect(next.lastEvents[0]).toEqual({ kind: 'ghostDematerialized' });

  // Property 20 (frozen cells explicit and stationary, equal to the visible snapshot).
  if (prev.frozenGhostCells !== null) {
    expect(next.frozenGhostCells).toBe(prev.frozenGhostCells);
    expect(next.ghost.kind).toBe('frozen');
    expect(next.ghostCells).toEqual(prev.frozenGhostCells);
    expect(next.ghostBody).toBeNull();
    expect(ghostLoss).toBe(false);
  } else if (next.frozenGhostCells !== null) {
    // Set exactly once, from the snapshot the player saw on the collecting tick.
    expect(next.fragments).toBe(9);
    expect(prev.fragments).toBe(8);
    expect(next.frozenGhostCells).toEqual(prev.ghostCells);
    expect(next.frozenGhostCells).not.toBe(prev.ghostCells);
    expect(next.ghostBody).toBeNull();
  } else {
    expect(next.ghost.kind === 'frozen').toBe(false);
  }

  // Replay to pursuit (Req 18.30): the body is the replay window of the updated history,
  // reversed (newest replay cell = head), with the counter reset.
  if (next.session === 'playing' && next.ghost.kind === 'lethal' && prev.ghostBody === null) {
    const replayWindow = ghostCellsFromHistory(next.history, CFG);
    expect(next.ghostBody).toEqual([...replayWindow].reverse());
    expect(next.pursuitTick).toBe(0);
  }
  // Pursuit moves (Properties 17 and 46).
  if (
    next.session === 'playing' &&
    next.ghost.kind === 'lethal' &&
    prev.ghostBody !== null &&
    next.ghostBody !== null
  ) {
    checkPursuit(prev, next);
  }
  return ghostLoss;
}

/** Runs one tick and applies the per-step oracles. */
function tickChecked(s: SnakeState): SnakeState {
  const next = step(s, TICK);
  checkStep(s, next, TICK);
  checkGhost(s, next, TICK);
  return next;
}

describe('ghost visibility and fallback tier', () => {
  it('shows no ghost cells before fragment 5 and the delayed replay (6 cells) from fragment 5 on', () => {
    const marks = { 0: { x: 3, y: 3 }, 1: { x: 4, y: 3 }, 4: { x: 7, y: 3 } };
    const history = historyWith({ x: 10, y: 10 }, marks, 30);
    const early = step(ghostState({ fragments: 4, ghost: { kind: 'harmless' }, history }), TICK);
    expect(early.session).toBe('playing');
    expect(early.ghostCells).toEqual([]);
    expect(early.ghostStatus).toBe('hidden');
    const late = step(ghostState({ fragments: 5, ghost: { kind: 'harmless' }, history }), TICK);
    // The stored snapshot is the replay window of the history AFTER this tick's head entry.
    expect(late.ghostCells).toEqual(ghostCellsFromHistory(late.history, CFG));
    expect(late.ghostCells.length).toBe(CFG.ghostLength);
    expect(late.ghostStatus).toBe('harmless');
  });

  it('a harmless ghost never loses, even with fragment and head on ghost cells', () => {
    const history = historyWith({ x: 10, y: 10 }, { 0: { x: 10, y: 9 }, 1: { x: 10, y: 10 } });
    for (const fragments of [0, 4, 5, 6]) {
      const s = ghostState({ fragments, ghost: { kind: 'harmless' }, queue: ['up'], history });
      const next = step(s, TICK);
      expect(next.session).toBe('playing');
      expect(next.body[0]).toEqual({ x: 10, y: 9 });
    }
  });
});

describe('every lethal ghost segment is lethal on entry (task 2.17, Req 18.13 revised)', () => {
  const head = { x: 10, y: 10 };

  /** Six cells of a straight line through `target`, `index` 0 = head ... 5 = tail. */
  function line(target: Cell, vertical: boolean, index: number): Cell[] {
    return Array.from({ length: CFG.ghostLength }, (_, k) =>
      vertical
        ? { x: target.x, y: target.y + (k - index) }
        : { x: target.x + (k - index), y: target.y },
    );
  }

  const segments: [string, number][] = [
    ['head', 0],
    ['body', 3],
    ['tail', 5],
  ];

  it.each(segments)('entering the %s segment straight ahead loses with reason ghost', (_n, index) => {
    // Old rule (superseded): the cell directly ahead of the head was never lethal.
    const s = ghostState({ ghostBody: line({ x: 11, y: 10 }, true, index), ghostDir: 'down' });
    expect(s.ghostStatus).toBe('lethal');
    const next = tickChecked(s);
    expect(next.session).toBe('lost');
    expect(next.lossReason).toBe('ghost');
    expect(next.fragments).toBe(8);
    expect(next.body).toEqual(s.body);
    // The stored snapshot is exactly what the player saw.
    expect(next.ghostCells).toBe(s.ghostCells);
    expect(next.ghostStatus).toBe('lethal');
  });

  it.each(segments)('turning into the %s segment loses with reason ghost', (_n, index) => {
    const s = ghostState({
      ghostBody: line({ x: 10, y: 9 }, false, index),
      ghostDir: 'right',
      queue: ['up'],
    });
    expect(s.ghostStatus).toBe('lethal');
    const next = tickChecked(s);
    expect(next.session).toBe('lost');
    expect(next.lossReason).toBe('ghost');
    expect(next.body).toEqual(s.body);
  });

  it('survives when the same player takes the free alternative instead', () => {
    const s = ghostState({ ghostBody: line({ x: 11, y: 10 }, true, 3), ghostDir: 'down', queue: ['up'] });
    const next = tickChecked(s);
    expect(next.session).toBe('playing');
    expect(next.body[0]).toEqual({ x: 10, y: 9 });
  });

  it('a ghost cell on the head cell alone is harmless (overlap with the player)', () => {
    const history = historyWith(head, { 0: { x: 10, y: 10 } });
    const next = tickChecked(ghostState({ history }));
    expect(next.session).toBe('playing');
    expect(next.body[0]).toEqual({ x: 11, y: 10 });
  });

  it('overlap of the ghost with the player body alone causes nothing', () => {
    const body = [{ x: 9, y: 10 }, { x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }, { x: 5, y: 10 }, { x: 4, y: 10 }];
    const s = ghostState({ ghostBody: body, ghostDir: 'left' });
    const next = tickChecked(s);
    expect(next.session).toBe('playing');
  });

  it('collision uses the stored snapshot, not a recomputation from history', () => {
    // Stored cells and status say lethal on (11, 10) while the history window is far away.
    const s = ghostState({ ghostBody: line({ x: 11, y: 10 }, true, 2), ghostDir: 'down' });
    expect(ghostCellsFromHistory(s.history, CFG).some((c) => same(c, { x: 11, y: 10 }))).toBe(false);
    expect(step(s, TICK).lossReason).toBe('ghost');
    // The stored status decides: with status 'harmless' the same stored cells are harmless.
    const harmless: SnakeState = { ...s, ghostStatus: 'harmless' };
    expect(step(harmless, TICK).session).toBe('playing');
  });

  it('a displayed tail cell that the ghost vacates in the same tick is still lethal (player moves first)', () => {
    // Tail (11, 10) is displayed; the ghost head (16, 10) will move up or down this tick, which
    // vacates the tail. The player moved first against the displayed cells and loses.
    const ghostBody = [16, 15, 14, 13, 12, 11].map((x) => ({ x, y: 10 }));
    const s = ghostState({ ghostBody, ghostDir: 'left' });
    expect(s.ghostStatus).toBe('lethal');
    const next = tickChecked(s);
    expect(next.session).toBe('lost');
    expect(next.lossReason).toBe('ghost');
  });

  it('a cell the ghost would enter this tick is not lethal, and the ghost never takes the new head cell', () => {
    // Ghost head (12, 10) heading left toward the player, who steps into (11, 10) first.
    const ghostBody = [12, 13, 14, 15, 16, 17].map((x) => ({ x, y: 10 }));
    const s = ghostState({ ghostBody, ghostDir: 'left' });
    const next = tickChecked(s);
    expect(next.session).toBe('playing');
    expect(next.body[0]).toEqual({ x: 11, y: 10 });
    const ghostHead = (next.ghostBody as Cell[])[0];
    expect(same(ghostHead, next.body[0])).toBe(false);
    expect(next.ghostCells).toEqual(next.ghostBody);
  });
});

describe('the ghost remains a genuine threat', () => {
  const head = { x: 10, y: 10 };
  const ghostAbove = historyWith(head, { 0: { x: 10, y: 9 }, 1: { x: 10, y: 11 } });

  it('loses with reason ghost when a queued turn steers into a ghost cell (alternative free)', () => {
    const s = ghostState({ queue: ['up'], history: ghostAbove });
    const next = step(s, TICK);
    expect(next.session).toBe('lost');
    expect(next.lossReason).toBe('ghost');
    expect(next.fragments).toBe(8);
    expect(next.body).toEqual(s.body);
  });

  it('survives when the same scenario goes to the free alternative', () => {
    const straight = step(ghostState({ queue: [], history: ghostAbove }), TICK);
    expect(straight.session).toBe('playing');
    expect(straight.body[0]).toEqual({ x: 11, y: 10 });
    const oneFree = historyWith(head, { 0: { x: 10, y: 9 } });
    const down = step(ghostState({ queue: ['down'], history: oneFree }), TICK);
    expect(down.session).toBe('playing');
    expect(down.body[0]).toEqual({ x: 10, y: 11 });
  });

  it('kills on the cell directly ahead when it is a visible ghost cell (no immunity)', () => {
    // Old assertion "never kills on the cell directly ahead or the head cell" is superseded.
    const history = historyWith(head, { 0: { x: 11, y: 10 }, 1: { x: 10, y: 10 } });
    const next = step(ghostState({ history }), TICK);
    expect(next.session).toBe('lost');
    expect(next.lossReason).toBe('ghost');
  });

  it('fair-activation override: every legal move ghost-lethal, one body-free, survives', () => {
    // Head at the right wall: straight is the wall, up and down are both ghost cells.
    const edge = { x: 19, y: 10 };
    const history = historyWith(edge, { 0: { x: 19, y: 9 }, 1: { x: 19, y: 11 } });
    const dematerialized = ghostState({ queue: ['up'], history }, edge);
    expect(dematerialized.ghostStatus).toBe('dematerialized');
    const next = step(dematerialized, TICK);
    expect(next.session).toBe('playing');
    expect(next.body[0]).toEqual({ x: 19, y: 9 });
    // Control: with the alternative free of ghost, the same turn is a legitimate loss.
    const onlyUp = historyWith(edge, { 0: { x: 19, y: 9 } });
    const lost = step(ghostState({ queue: ['up'], history: onlyUp }, edge), TICK);
    expect(lost.session).toBe('lost');
    expect(lost.lossReason).toBe('ghost');
  });

  it('fallback tiers keep the ghost harmless only while the current fragment is a fallback placement', () => {
    for (const tier of ['reachable', 'anyFree'] as const) {
      const s = ghostState({ queue: ['up'], history: ghostAbove, placementTier: tier });
      expect(s.ghostStatus).toBe('fallback');
      const next = step(s, TICK);
      expect(next.session).toBe('playing');
      expect(next.body[0]).toEqual({ x: 10, y: 9 });
      expect(next.ghost).toEqual({ kind: 'lethal' });
    }
    // The next placement retries the full tier: after a collection on an open board the ghost is
    // dangerous again at once (status 'lethal', tier 'full').
    const lethalAgain = collectAhead(ghostState({ fragments: 7, placementTier: 'anyFree' }));
    expect(lethalAgain.fragments).toBe(8);
    expect(lethalAgain.placementTier).toBe('full');
    expect(lethalAgain.ghostStatus).toBe(
      evaluateGhostThreat(lethalAgain, lethalAgain.ghostCells, CFG).status,
    );
    expect(['lethal', 'dematerialized']).toContain(lethalAgain.ghostStatus);
  });

  it('a fragment on a lethal ghost cell is lost with the fragment count unchanged (Req 16.17)', () => {
    const s = ghostState({ queue: ['up'], history: ghostAbove, fragment: { x: 10, y: 9 } });
    const next = step(s, TICK);
    expect(next.session).toBe('lost');
    expect(next.lossReason).toBe('ghost');
    expect(next.fragments).toBe(8);
    expect(next.score).toBe(80);
    expect(next.fragment).toEqual({ x: 10, y: 9 });
    expect(next.body).toEqual(s.body);
  });

  it('only a lethal ghost kills: warning, armPending, harmless, frozen survive the same move', () => {
    const states: Partial<SnakeState>[] = [
      { ghost: { kind: 'harmless' } },
      { ghost: { kind: 'warning', remaining: 5 } },
      { ghost: { kind: 'warning', remaining: 1 } },
      { ghost: { kind: 'armPending' } },
      { ghost: { kind: 'frozen' }, frozenGhostCells: [{ x: 10, y: 9 }] },
    ];
    for (const over of states) {
      const s = ghostState({ queue: ['up'], history: ghostAbove, ...over });
      expect(s.ghostStatus).not.toBe('lethal');
      const next = step(s, TICK);
      expect(next.session).toBe('playing');
      expect(next.body[0]).toEqual({ x: 10, y: 9 });
    }
  });
});

describe('warning, activation timing, postponement', () => {
  it('emits the warning event and starts the full countdown at fragment 7', () => {
    const s = ghostState({ fragments: 6, ghost: { kind: 'harmless' } });
    const next = collectAhead(s);
    expect(next.fragments).toBe(7);
    expect(next.ghost).toEqual({ kind: 'warning', remaining: CFG.warningTicks });
    expect(CFG.warningTicks).toBe(20);
    expect(next.lastEvents).toEqual([{ kind: 'message', fragment: 7 }, { kind: 'warning' }]);
    expect(next.ghostStatus).toBe('warning');
    // No decrement on the starting tick: the first countdown step is the next tick.
    const after = step(next, TICK);
    expect(after.ghost).toEqual({ kind: 'warning', remaining: CFG.warningTicks - 1 });
    expect(after.lastEvents).toEqual([]);
  });

  it('fragment 8 leaves the ghost unchanged and emits no ghost event', () => {
    const lethal = collectAhead(ghostState({ fragments: 7, ghost: { kind: 'lethal' } }));
    expect(lethal.fragments).toBe(8);
    expect(lethal.ghost).toEqual({ kind: 'lethal' });
    expect(lethal.lastEvents).toEqual([]);
    const warning = collectAhead(ghostState({ fragments: 7, ghost: { kind: 'warning', remaining: 9 } }));
    expect(warning.ghost).toEqual({ kind: 'warning', remaining: 8 });
    expect(warning.lastEvents).toEqual([]);
  });

  it('warning ends -> armPending -> lethal; the first lethal step-5 evaluation is the third tick', () => {
    const s0 = ghostState({ fragments: 7, ghost: { kind: 'warning', remaining: 1 } });
    expect(s0.ghostStatus).toBe('warning');
    // Tick A: step 5 sees the stored 'warning'; the warning ends: armPending, not lethal.
    const a = tickChecked(s0);
    expect(a.ghost).toEqual({ kind: 'armPending' });
    expect(a.ghostStatus).toBe('armPending');
    // Tick B: step 5 sees the stored 'armPending' (not lethal); step 8 sets lethal and starts
    // the pursuit from the visible replay window (no move on that tick).
    const b = tickChecked(a);
    expect(b.ghost).toEqual({ kind: 'lethal' });
    expect(b.ghostStatus).toBe('lethal');
    expect(b.ghostBody).not.toBeNull();
    expect(b.ghostBody).toHaveLength(CFG.ghostLength);
    expect(b.pursuitTick).toBe(0);
    // Tick C: first tick whose step 5 sees a lethal ghost.
    const c = tickChecked(b);
    expect(c.ghost).toEqual({ kind: 'lethal' });
    for (const s of [a, b, c]) expect(s.session).toBe('playing');
  });

  it('never kills during the warning or on the activation ticks, then kills on the third tick (Property 19)', () => {
    // The newest cell of the replay window of tick B's end (history index 6) is (13, 10), three
    // cells ahead of the head. It is not visible while the ghost is warning or armPending.
    const history = historyWith({ x: 10, y: 10 }, { 6: { x: 13, y: 10 } });
    const s0 = ghostState({ fragments: 7, ghost: { kind: 'warning', remaining: 1 }, history });
    const a = tickChecked(s0); // head (11, 10), armPending
    expect(a.session).toBe('playing');
    const b = tickChecked(a); // head (12, 10), ghost lethal, stored status lethal
    expect(b.session).toBe('playing');
    expect(b.ghostStatus).toBe('lethal');
    expect((b.ghostBody as Cell[])[0]).toEqual({ x: 13, y: 10 });
    const c = step(b, TICK); // straight into the visible head cell of the lethal ghost
    expect(c.session).toBe('lost');
    expect(c.lossReason).toBe('ghost');
    checkGhost(b, c, TICK);
  });

  it('postpones the activation while a ghost cell is on the head or its neighbors (Req 18.10)', () => {
    // After the tick the head is (11, 10); the next window is history indices 0 to 5.
    const blockers: Cell[] = [
      { x: 11, y: 10 }, // head cell
      { x: 12, y: 10 }, // straight
      { x: 11, y: 9 }, // left of the heading
      { x: 11, y: 11 }, // right of the heading
    ];
    for (const cell of blockers) {
      const s = ghostState({
        fragments: 7,
        ghost: { kind: 'warning', remaining: 1 },
        history: historyWith({ x: 10, y: 10 }, { 5: cell }),
      });
      const next = tickChecked(s);
      expect(next.session).toBe('playing');
      expect(next.ghost).toEqual({ kind: 'warning', remaining: 1 });
      expect(next.ghostStatus).toBe('warning');
    }
    const clear = ghostState({
      fragments: 7,
      ghost: { kind: 'warning', remaining: 1 },
      history: historyWith({ x: 10, y: 10 }, { 5: { x: 15, y: 15 } }),
    });
    expect(step(clear, TICK).ghost).toEqual({ kind: 'armPending' });
  });
});

describe('freeze at fragment 9 and win at fragment 10', () => {
  const visible: Cell[] = [3, 4, 5, 6, 7, 8].map((x) => ({ x, y: 3 }));

  it('stores the visible snapshot cells once, with ghostFrozen and heartbeatStart events', () => {
    const before = ghostState({ fragments: 8, ghostBody: visible.map((c) => ({ ...c })), ghostDir: 'right' });
    expect(before.ghostCells).toEqual(visible);
    const frozen = collectAhead(before);
    expect(frozen.fragments).toBe(9);
    expect(frozen.ghost).toEqual({ kind: 'frozen' });
    // The cells the player saw, not a replay of the history (Property 20, revised).
    expect(frozen.frozenGhostCells).toEqual(before.ghostCells);
    expect(frozen.frozenGhostCells).not.toEqual(ghostCellsFromHistory(before.history, CFG));
    expect(frozen.frozenGhostCells).toHaveLength(CFG.ghostLength);
    expect(frozen.ghostStatus).toBe('frozen');
    expect(frozen.ghostBody).toBeNull();
    expect(frozen.ghostDir).toBeNull();
    expect(frozen.lastEvents).toEqual([
      { kind: 'message', fragment: 9 },
      { kind: 'ghostFrozen' },
      { kind: 'heartbeatStart' },
    ]);
    // The stored cells are a copy, not the snapshot's own objects.
    for (const c of frozen.frozenGhostCells as Cell[]) {
      expect(before.ghostCells.includes(c)).toBe(false);
      expect((before.ghostBody as Cell[]).includes(c)).toBe(false);
    }

    const snapshot = JSON.stringify(frozen.frozenGhostCells);
    const ref = frozen.frozenGhostCells;
    // Park the next fragment off the path so no tick collects it.
    let s: SnakeState = { ...frozen, fragment: { x: 2, y: 2 } };
    for (let t = 0; t < 5; t += 1) {
      const next = step(s, TICK);
      expect(next.session).toBe('playing');
      checkGhost(s, next, TICK);
      expect(next.frozenGhostCells).toBe(ref);
      expect(JSON.stringify(next.frozenGhostCells)).toBe(snapshot);
      expect(JSON.stringify(next.ghostCells)).toBe(snapshot);
      expect(next.ghost).toEqual({ kind: 'frozen' });
      expect(next.ghostStatus).toBe('frozen');
      expect(next.lastEvents).toEqual([]);
      s = next;
    }
  });

  it('a frozen ghost on the target cell never kills, and fragment 10 wins unaffected', () => {
    const s = ghostState(
      {
        fragments: 9,
        ghost: { kind: 'frozen' },
        frozenGhostCells: [{ x: 13, y: 10 }, { x: 12, y: 9 }],
      },
      { x: 12, y: 10 },
    );
    expect(s.ghostStatus).toBe('frozen');
    const won = collectAhead(s);
    expect(won.session).toBe('won');
    expect(won.score).toBe(100);
    expect(won.lossReason).toBeUndefined();
    expect(won.ghost).toEqual({ kind: 'frozen' });
    expect(won.frozenGhostCells).toBe(s.frozenGhostCells);
    expect(won.fragment).toBeNull();
    expect(step(won, TICK)).toBe(won);
  });
});

/** A self-avoiding in-grid ghost body of `ghostLength` cells, head first, from a seeded walk. */
function randomGhostBody(pick: (n: number) => number): Cell[] {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const body: Cell[] = [{ x: 3 + pick(14), y: 3 + pick(14) }];
    while (body.length < CFG.ghostLength) {
      const last = body[body.length - 1];
      const options = DIRS.map((d) => moveCell(last, d)).filter(
        (c) => inGrid(c) && !body.some((b) => same(b, c)),
      );
      if (options.length === 0) break;
      body.push(options[pick(options.length)]);
    }
    if (body.length === CFG.ghostLength) return body;
  }
  return Array.from({ length: CFG.ghostLength }, (_, i) => ({ x: 2 + i, y: 2 }));
}

/** Random ghost scenario: fragments 5 to 9, random ghost state, dense random-walk history. */
function ghostScenario(i: number): SnakeState {
  let s = seedFor(i);
  const pick = (n: number): number => {
    const r = nextInt(s, n);
    s = r.seed;
    return r.value;
  };
  const head: Cell = { x: 14, y: 10 };
  const fragments = 5 + pick(5);
  const history: Cell[] = Array.from({ length: 40 }, () => ({ x: 10 + pick(9), y: 6 + pick(9) }));
  history[history.length - 1] = head;
  let ghost: GhostState = { kind: 'harmless' };
  let frozenGhostCells: Cell[] | null = null;
  let ghostBody: Cell[] | null = null;
  let ghostDir: Dir | null = null;
  let pursuitTick = 0;
  if (fragments >= 9) {
    ghost = { kind: 'frozen' };
    frozenGhostCells = ghostCellsFromHistory(history, CFG);
  } else if (fragments >= 7) {
    const k = pick(4);
    if (k === 0) {
      ghost = { kind: 'warning', remaining: 1 + pick(3) };
    } else if (k === 1) {
      ghost = { kind: 'armPending' };
    } else {
      ghost = { kind: 'lethal' };
      if (pick(2) === 0) {
        ghostBody = randomGhostBody(pick);
        ghostDir = DIRS[pick(4)];
        pursuitTick = pick(6);
      }
    }
  }
  return ghostState(
    {
      fragments,
      ghost,
      frozenGhostCells,
      ghostBody,
      ghostDir,
      pursuitTick,
      history,
      placementTier: pick(5) === 0 ? 'reachable' : 'full',
      fragment: { x: 4, y: 3 + pick(5) },
      rngSeed: seedFor(i),
    },
    head,
  );
}

/** Lethal ghost near the right wall: dense replay cells around the head make overrides frequent. */
function edgeScenario(i: number): SnakeState {
  let seed = seedFor(i) ^ 0x0e0e0e;
  const pick = (n: number): number => {
    const r = nextInt(seed, n);
    seed = r.seed;
    return r.value;
  };
  const head: Cell = { x: 19, y: 3 + pick(14) };
  const history: Cell[] = Array.from({ length: 40 }, () => ({
    x: 18 + pick(2),
    y: head.y - 1 + pick(3),
  }));
  history[history.length - 1] = head;
  const queue: Dir[] = pick(2) === 0 ? [] : [pick(2) === 0 ? 'up' : 'down'];
  return ghostState({ fragments: 7 + pick(2), history, queue, rngSeed: seedFor(i) }, head);
}

describe('ghost properties over seeded runs', () => {
  // Bounded workload: 100 seeds x 120 random inputs from random ghost scenarios with per-step ghost oracles; local timeout only.
  it('Properties 17, 19, 20, 22, 43, 46 hold for random inputs from random ghost scenarios', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      let state = ghostScenario(i);
      for (const input of randomInputs(seedFor(i) ^ 0x3c6ef372, 120)) {
        const next = step(state, input);
        checkStep(state, next, input);
        checkGhost(state, next, input);
        state = next;
      }
    }
  }, 30000);

  // Bounded workload: 100 seeds x up to 800 steered ticks with per-step ghost oracles; local timeout only.
  it('the same properties hold for steered runs from fragment 6 through 9 and 10', () => {
    let collected = 0;
    for (let i = 0; i < ITERATIONS; i += 1) {
      const head: Cell = { x: 10, y: 10 };
      let s = ghostState(
        {
          fragments: 6,
          ghost: { kind: 'harmless' },
          history: historyWith(head, { 3: { x: 12, y: 8 }, 4: { x: 12, y: 9 } }, 30),
          fragment: { x: 14, y: 3 + (i % 10) },
          rngSeed: seedFor(i),
        },
        head,
      );
      const startFragments = s.fragments;
      for (let t = 0; t < 800 && s.session === 'playing'; t += 1) {
        const dir = steer(s);
        if (dir !== null) {
          const turned = step(s, { kind: 'turn', dir });
          checkStep(s, turned, { kind: 'turn', dir });
          checkGhost(s, turned, { kind: 'turn', dir });
          s = turned;
        }
        const next = step(s, TICK);
        checkStep(s, next, TICK);
        checkGhost(s, next, TICK);
        s = next;
      }
      collected += s.fragments - startFragments;
      if (isTerminal(s.session)) expect(step(s, TICK)).toBe(s);
    }
    expect(collected).toBeGreaterThan(0);
  }, 30000);

  it('ghost transitions leave frozen inputs untouched (no mutation)', () => {
    const marks = { 0: { x: 3, y: 3 }, 1: { x: 4, y: 3 }, 4: { x: 7, y: 3 } };
    const history = historyWith({ x: 10, y: 10 }, marks);
    const pursuing = [3, 4, 5, 6, 7, 8].map((x) => ({ x, y: 3 }));
    const inputs: SnakeState[] = [
      ghostState({ fragments: 6, ghost: { kind: 'harmless' }, history }),
      ghostState({ fragments: 7, ghost: { kind: 'warning', remaining: 1 }, history }),
      ghostState({ fragments: 7, ghost: { kind: 'armPending' }, history }),
      ghostState({ fragments: 8, history }),
      ghostState({ fragments: 8, ghostBody: pursuing, ghostDir: 'right' }),
      ghostState({ fragments: 8, queue: ['up'], history: historyWith({ x: 10, y: 10 }, { 0: { x: 10, y: 9 } }) }),
    ];
    for (const s of inputs) {
      deepFreeze(s);
      const snapshot = JSON.stringify(s);
      expect(() => step(s, TICK)).not.toThrow();
      expect(JSON.stringify(s)).toBe(snapshot);
    }
    for (const s of inputs.slice(0, 5)) {
      const frozenInput = deepFreeze(s);
      expect(() => collectAhead(frozenInput)).not.toThrow();
    }
  });
});

// ---------------------------------------------------------------------------
// Per-input ghost rules (regression for the per-tick oracle applied to `turn` inputs)
// ---------------------------------------------------------------------------

describe('turn inputs and collision ticks never advance the ghost', () => {
  const turnUp: SnakeInput = { kind: 'turn', dir: 'up' };

  it('turn input during warning(20) leaves the ghost state identical', () => {
    const s = ghostState({ fragments: 7, ghost: { kind: 'warning', remaining: CFG.warningTicks } });
    const next = step(s, turnUp);
    expect(next.queue).toEqual(['up']);
    expect(next.ghost).toEqual({ kind: 'warning', remaining: CFG.warningTicks });
    expect(next.ghost).toBe(s.ghost);
    checkStep(s, next, turnUp);
    expect(checkGhost(s, next, turnUp)).toBe(false);
  });

  it('turn input while armPending leaves armPending', () => {
    const s = ghostState({ fragments: 7, ghost: { kind: 'armPending' } });
    const next = step(s, turnUp);
    expect(next.queue).toEqual(['up']);
    expect(next.ghost).toEqual({ kind: 'armPending' });
    checkStep(s, next, turnUp);
    expect(checkGhost(s, next, turnUp)).toBe(false);
  });

  it('a turn input never moves the pursuing ghost or changes the snapshot', () => {
    const s = dematerializingRun();
    const next = step(s, { kind: 'turn', dir: 'left' });
    expect(next.queue).toEqual(['left']);
    expectGhostUntouched(s, next);
  });

  it('a collision tick while armPending ends lost with armPending unchanged', () => {
    const edge = { x: 19, y: 10 };
    const s = ghostState({ fragments: 7, ghost: { kind: 'armPending' } }, edge);
    const next = step(s, TICK);
    expect(next.session).toBe('lost');
    expect(next.lossReason).toBe('wall');
    expect(next.ghost).toEqual({ kind: 'armPending' });
    expect(next.history).toBe(s.history);
    checkStep(s, next, TICK);
    expect(checkGhost(s, next, TICK)).toBe(false);
  });

  it('a collision tick during warning ends lost with the warning unchanged', () => {
    const edge = { x: 19, y: 10 };
    const s = ghostState({ fragments: 7, ghost: { kind: 'warning', remaining: 12 } }, edge);
    const next = step(s, TICK);
    expect(next.session).toBe('lost');
    expect(next.lossReason).toBe('wall');
    expect(next.ghost).toEqual({ kind: 'warning', remaining: 12 });
    checkStep(s, next, TICK);
    expect(checkGhost(s, next, TICK)).toBe(false);
  });

  it('a self-collision tick leaves a warning unchanged as well', () => {
    const body = [{ x: 5, y: 5 }, { x: 5, y: 6 }, { x: 4, y: 6 }, { x: 4, y: 5 }, { x: 4, y: 4 }];
    // Head (5, 5) heading left: the target (4, 5) is a non-tail body cell.
    const s = ghostState({
      fragments: 2,
      ghost: { kind: 'warning', remaining: 7 },
      body,
      dir: 'left',
      score: 20,
    });
    const next = step(s, TICK);
    expect(next.session).toBe('lost');
    expect(next.lossReason).toBe('self');
    expect(next.ghost).toEqual({ kind: 'warning', remaining: 7 });
  });
});

// ---------------------------------------------------------------------------
// ghostStatus and dematerialization (Property 43, Req 18.22 to 18.25, 18.29)
// ---------------------------------------------------------------------------

describe('ghostStatus for each case (the stored snapshot)', () => {
  it('starts hidden and is kept by non-tick inputs', () => {
    const ready = init(1);
    expect(ready.ghostStatus).toBe('hidden');
    const started = step(ready, START);
    expect(started.ghostStatus).toBe('hidden');
    const turned = step(started, { kind: 'turn', dir: 'up' });
    expect(turned.ghostStatus).toBe('hidden');
    const withStatus = constructed({ ghostStatus: 'lethal' });
    expect(step(withStatus, { kind: 'turn', dir: 'up' }).ghostStatus).toBe('lethal');
  });

  // [name, constructed fields, status stored before the tick, status stored by the tick]
  const cases: [string, Partial<SnakeState>, GhostStatus, GhostStatus][] = [
    ['hidden: harmless before fragment 5', { fragments: 4, ghost: { kind: 'harmless' } }, 'hidden', 'hidden'],
    ['harmless: shown from fragment 5', { fragments: 5, ghost: { kind: 'harmless' } }, 'harmless', 'harmless'],
    ['warning', { fragments: 7, ghost: { kind: 'warning', remaining: 5 } }, 'warning', 'warning'],
    ['warning ends', { fragments: 7, ghost: { kind: 'warning', remaining: 1 } }, 'warning', 'armPending'],
    ['armPending then lethal', { fragments: 7, ghost: { kind: 'armPending' } }, 'armPending', 'lethal'],
    ['lethal', { fragments: 8, ghost: { kind: 'lethal' } }, 'lethal', 'lethal'],
    ['fallback: reachable-tier fragment', { placementTier: 'reachable' }, 'fallback', 'fallback'],
    ['fallback: anyFree-tier fragment', { placementTier: 'anyFree' }, 'fallback', 'fallback'],
    [
      'frozen',
      { fragments: 9, ghost: { kind: 'frozen' }, frozenGhostCells: [{ x: 3, y: 3 }] },
      'frozen',
      'frozen',
    ],
  ];

  it.each(cases)('%s', (_name, over, before, after) => {
    const s = ghostState(over);
    expect(s.ghostStatus).toBe(before);
    const next = tickChecked(s);
    expect(next.session).toBe('playing');
    expect(next.ghostStatus).toBe(after);
    expect(isGhostEffectivelyLethal(next)).toBe(after === 'lethal');
    expect(next.lastEvents.some((e) => e.kind === 'ghostDematerialized')).toBe(false);
  });

  it('dematerialized: lethal ghost, full tier, override applies, event on entry', () => {
    const s = dematerializingRun();
    expect(s.ghostStatus).toBe('lethal');
    const next = tickChecked(s);
    expect(next.session).toBe('playing');
    expect(next.body[0]).toEqual({ x: 19, y: 2 });
    expect(next.ghostStatus).toBe('dematerialized');
    expect(next.ghost).toEqual({ kind: 'lethal' });
    expect(isGhostEffectivelyLethal(next)).toBe(false);
    expect(next.lastEvents).toEqual([{ kind: 'ghostDematerialized' }]);
  });

  it('a lost tick stores no new snapshot and emits no episode event', () => {
    // Head against the wall with a dematerialized snapshot: the wall ends the run, and the
    // stored pair stays exactly what the player last saw.
    const edge = { x: 19, y: 10 };
    const dematerialized = ghostState(
      { history: historyWith(edge, { 0: { x: 19, y: 9 }, 1: { x: 19, y: 11 } }) },
      edge,
    );
    expect(dematerialized.ghostStatus).toBe('dematerialized');
    const next = tickChecked(dematerialized);
    expect(next.session).toBe('lost');
    expect(next.lossReason).toBe('wall');
    expect(next.ghostStatus).toBe('dematerialized');
    expect(next.ghostCells).toBe(dematerialized.ghostCells);
    expect(next.lastEvents).toEqual([]);
  });
});

describe('dematerialization episodes (Req 18.23, 18.24, 18.25)', () => {
  it('stays dematerialized for the episode with one event, then returns to lethal with no immunity', () => {
    const s0 = dematerializingRun();
    const t1 = tickChecked(s0);
    expect(t1.ghostStatus).toBe('dematerialized');
    expect(t1.lastEvents).toEqual([{ kind: 'ghostDematerialized' }]);
    // The ghost cannot move (all directions excluded), so the situation repeats.
    expect(t1.ghostBody).toEqual(s0.ghostBody);
    const t2 = tickChecked(t1);
    expect(t2.session).toBe('playing');
    expect(t2.body[0]).toEqual({ x: 19, y: 1 });
    expect(t2.ghostStatus).toBe('dematerialized');
    expect(t2.lastEvents).toEqual([]);
    // The player enters the ghost head cell (19, 0) while the stored status is dematerialized.
    const t3 = tickChecked(t2);
    expect(t3.session).toBe('playing');
    expect(t3.body[0]).toEqual({ x: 19, y: 0 });
    expect(t3.ghostStatus).toBe('lethal');
    expect(t3.lastEvents).toEqual([]);
    expect(isGhostEffectivelyLethal(t3)).toBe(true);
  });

  it('restoration grants no extended protection: with a free alternative the lethal cell kills again', () => {
    const t3 = tickChecked(tickChecked(tickChecked(dematerializingRun())));
    expect(t3.ghostStatus).toBe('lethal');
    // The same ghost, but the player is now in the open with a free straight move and a ghost
    // cell on the left: the status is lethal and turning into the cell loses.
    const open = ghostState(
      {
        ghostBody: [{ x: 9, y: 9 }, { x: 10, y: 9 }, { x: 11, y: 9 }, { x: 12, y: 9 }, { x: 13, y: 9 }, { x: 14, y: 9 }],
        ghostDir: 'left',
        queue: ['up'],
      },
      { x: 10, y: 10 },
    );
    expect(open.ghostStatus).toBe('lethal');
    expect(step(open, TICK).lossReason).toBe('ghost');
  });

  it('emits again for a new episode after the status left dematerialized', () => {
    const t1 = tickChecked(dematerializingRun());
    expect(t1.lastEvents).toEqual([{ kind: 'ghostDematerialized' }]);
    // Same fixture but with a stored status that is not dematerialized: a new episode starts.
    const again = step({ ...dematerializingRun(), ghostStatus: 'lethal' }, TICK);
    expect(again.ghostStatus).toBe('dematerialized');
    expect(again.lastEvents).toEqual([{ kind: 'ghostDematerialized' }]);
    // The previous status 'dematerialized' means the same episode continues: no event.
    const sameEpisode = step({ ...dematerializingRun(), ghostStatus: 'dematerialized' }, TICK);
    expect(sameEpisode.ghostStatus).toBe('dematerialized');
    expect(sameEpisode.lastEvents).toEqual([]);
  });

  it('evaluateGhostThreat is pure and its lethal cells are empty unless the status is lethal', () => {
    const s = deepFreeze(dematerializingRun());
    const dematerialized = tickChecked(s);
    const cells = deepFreeze(dematerialized.ghostCells.map((c) => ({ ...c })));
    const a = evaluateGhostThreat(dematerialized, cells, CFG);
    expect(a).toEqual(evaluateGhostThreat(dematerialized, cells, CFG));
    expect(a.status).toBe('dematerialized');
    expect(a.lethal).toEqual([]);
    const lethal = evaluateGhostThreat(s, s.ghostCells, CFG);
    expect(lethal.status).toBe('lethal');
    expect(lethal.lethal).toEqual(s.ghostCells);
  });
});

describe('Property 43: the stored snapshot is the collision evaluation', () => {
  // Bounded workload: 100 seeds x 2 scenarios x 60 random inputs with per-step invariant and ghost oracles; local timeout only.
  it('holds over seeded scenarios, including wall-adjacent heads', () => {
    const seen = new Set<GhostStatus>();
    for (let i = 0; i < ITERATIONS; i += 1) {
      for (const initial of [ghostScenario(i), edgeScenario(i)]) {
        let state = initial;
        for (const input of randomInputs(seedFor(i) ^ 0x43434343, 60)) {
          const next = step(state, input);
          checkStep(state, next, input);
          checkGhost(state, next, input);
          if (input.kind === 'tick' && next !== state) seen.add(next.ghostStatus);
          state = next;
        }
      }
    }
    // The dangerous status is exercised by the random scenarios; 'dematerialized' is covered by
    // the stationary-ghost fixture above because random walls end most runs first.
    expect(seen.has('lethal')).toBe(true);
  }, 30000);

  it('ticks whose stored status is not lethal never end in a ghost loss', () => {
    for (let i = 0; i < ITERATIONS; i += 1) {
      const base = edgeScenario(i);
      for (const placementTier of ['full', 'reachable'] as const) {
        let state: SnakeState = refreshGhostSnapshot({ ...base, placementTier }, CFG);
        for (const input of randomInputs(seedFor(i) ^ 0x5151, 40)) {
          const next = step(state, input);
          if (input.kind === 'tick' && next !== state) {
            if (state.ghostStatus !== 'lethal') expect(next.lossReason).not.toBe('ghost');
            if (next.lossReason === 'ghost') expect(state.ghostStatus).toBe('lethal');
          }
          state = next;
        }
      }
    }
  });

  it('the status is JSON round-trip safe and never mutates a frozen input state', () => {
    const s = deepFreeze(dematerializingRun());
    const snapshot = JSON.stringify(s);
    const next = step(s, TICK);
    expect(JSON.stringify(s)).toBe(snapshot);
    expect(JSON.parse(JSON.stringify(next))).toEqual(next);
  });
});

// ---------------------------------------------------------------------------
// Pursuit in the engine (task 2.17, Properties 17, 44, 46; Req 18.30 to 18.37)
// ---------------------------------------------------------------------------

const BIG: SnakeConfig = { ...CFG, gridSize: 40 };

function manhattan(a: Cell, b: Cell): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

/** Real continuous head path: (10..19, 0) then (19..10, 1). The head ends at (10, 1) heading left. */
function serpentineHistory(): Cell[] {
  const h: Cell[] = [];
  for (let x = 10; x <= 19; x += 1) h.push({ x, y: 0 });
  for (let x = 19; x >= 10; x -= 1) h.push({ x, y: 1 });
  return h;
}

/** Player of length 10 on row 1 heading left (body = the recorded path reversed), warning(1). */
function serpentineState(): SnakeState {
  const history = serpentineHistory();
  const body = history.map((c) => ({ ...c })).reverse().slice(0, CFG.startLength + 7);
  return ghostState(
    {
      fragments: 7,
      ghost: { kind: 'warning', remaining: 1 },
      body,
      dir: 'left',
      fragment: { x: 3, y: 5 },
      history,
    },
    { x: 10, y: 1 },
  );
}

describe('replay to pursuit transition (Req 18.30, Property 46)', () => {
  it('continues from the newest replay cell with no teleport, then pursues at 1 move per 2 ticks', () => {
    const s0 = serpentineState();
    expect(s0.ghostCells).toEqual([10, 11, 12, 13, 14].map((x) => ({ x, y: 0 })));

    const a = tickChecked(s0); // warning ends: armPending, still replaying
    expect(a.ghost).toEqual({ kind: 'armPending' });
    expect(a.ghostBody).toBeNull();
    const lastReplayHead = a.ghostCells[a.ghostCells.length - 1];
    expect(lastReplayHead).toEqual({ x: 15, y: 0 });

    const b = tickChecked(a); // lethal: the replay cells become the ghost body
    expect(b.ghost).toEqual({ kind: 'lethal' });
    expect(b.ghostBody).toEqual([16, 15, 14, 13, 12, 11].map((x) => ({ x, y: 0 })));
    expect(b.ghostDir).toBe('right');
    expect(b.pursuitTick).toBe(0);
    expect(b.ghostCells).toEqual(b.ghostBody);
    expect(b.ghostStatus).toBe('lethal');
    // The first pursuit head is adjacent to the last replay head: the path continues.
    expect(manhattan((b.ghostBody as Cell[])[0], lastReplayHead)).toBeLessThanOrEqual(1);

    const c = tickChecked(b); // pursuit tick 0 of 2: moves exactly one cell
    expect(c.pursuitTick).toBe(1);
    expect(manhattan((c.ghostBody as Cell[])[0], (b.ghostBody as Cell[])[0])).toBe(1);
    expect((c.ghostBody as Cell[]).slice(1)).toEqual((b.ghostBody as Cell[]).slice(0, -1));

    const d = tickChecked(c); // pursuit tick 1 of 2: holds
    expect(d.ghostBody).toEqual(c.ghostBody);
    let s = d;
    for (let t = 0; t < 5; t += 1) s = tickChecked(s);
    expect(s.session).toBe('playing');
  });
});

describe('pursuit speed, determinism, and pressure (Req 18.36, 18.40, Properties 44, 46)', () => {
  /** Player running along row 30 with the ghost far away on row 5 in a 40 x 40 field. */
  function openField(fragments: number): SnakeState {
    const body: Cell[] = Array.from({ length: CFG.startLength + fragments }, (_, i) => ({
      x: 12 - i,
      y: 30,
    }));
    return ghostState(
      {
        fragments,
        body,
        dir: 'right',
        fragment: { x: 0, y: 0 },
        history: body.map((c) => ({ ...c })).reverse(),
        ghostBody: [30, 31, 32, 33, 34, 35].map((x) => ({ x, y: 5 })),
        ghostDir: 'left',
        pursuitTick: 0,
      },
      { x: 12, y: 30 },
      BIG,
    );
  }

  function trajectory(fragments: number, ticks: number): Cell[][] {
    let s = openField(fragments);
    const out: Cell[][] = [s.ghostBody as Cell[]];
    for (let t = 0; t < ticks; t += 1) {
      const next = step(s, TICK, BIG);
      expect(next.session).toBe('playing');
      // Continuity: the head changes by one orthogonal cell or none, and never leaves the grid.
      const before = (s.ghostBody as Cell[])[0];
      const after = (next.ghostBody as Cell[])[0];
      expect(manhattan(before, after)).toBeLessThanOrEqual(1);
      expect((next.ghostBody as Cell[]).length).toBe(CFG.ghostLength);
      for (const c of next.ghostBody as Cell[]) expect(inGrid(c, BIG.gridSize)).toBe(true);
      out.push(next.ghostBody as Cell[]);
      s = next;
    }
    expect(s.pursuitTick).toBe(ticks);
    return out;
  }

  const headMoves = (path: Cell[][]): number =>
    path.slice(1).filter((cells, i) => !same(cells[0], path[i][0])).length;

  it('moves 12 of 24 ticks at 7 fragments (1 per 2) and 16 of 24 at 8 (2 per 3)', () => {
    expect(headMoves(trajectory(7, 24))).toBe(12);
    expect(headMoves(trajectory(8, 24))).toBe(16);
  });

  it('is deterministic: the same inputs give the same ghost trajectory', () => {
    expect(trajectory(8, 24)).toEqual(trajectory(8, 24));
    expect(trajectory(7, 24)).toEqual(trajectory(7, 24));
  });

  it('closes in on a player who circles, which a replayed or frozen ghost cannot do', () => {
    const cycle: Dir[] = ['left', 'up', 'right', 'down'];
    const loop: Cell[] = [{ x: 21, y: 21 }, { x: 21, y: 20 }, { x: 20, y: 20 }, { x: 20, y: 21 }];
    const ticks = 30;
    const nearest = (s: SnakeState): number =>
      Math.min(...s.ghostCells.map((c) => manhattan(c, s.body[0])));
    const circle = (initial: SnakeState): number[] => {
      const distances = [nearest(initial)];
      let s = initial;
      for (let t = 0; t < ticks; t += 1) {
        s = step(s, { kind: 'turn', dir: cycle[t % 4] }, BIG);
        s = step(s, TICK, BIG);
        expect(s.session).toBe('playing');
        distances.push(nearest(s));
      }
      return distances;
    };
    const base: Partial<SnakeState> = {
      body: loop.map((c) => ({ ...c })),
      dir: 'down',
      queue: [],
      fragment: { x: 35, y: 35 },
      history: [{ x: 21, y: 21 }],
    };
    const cells = [8, 7, 6, 5, 4, 3].map((x) => ({ x, y: 3 }));

    const pursuit = circle(
      ghostState({ ...base, fragments: 8, ghostBody: cells.map((c) => ({ ...c })), ghostDir: 'right' }, loop[0], BIG),
    );
    expect(pursuit[0]).toBeGreaterThanOrEqual(30);
    expect(pursuit[ticks]).toBeLessThanOrEqual(pursuit[0] - 15);

    const frozen = circle(
      ghostState(
        { ...base, fragments: 9, ghost: { kind: 'frozen' }, frozenGhostCells: cells.map((c) => ({ ...c })) },
        loop[0],
        BIG,
      ),
    );
    expect(Math.abs(frozen[ticks] - frozen[0])).toBeLessThanOrEqual(2);

    // A replayed ghost trails the player's own path (15 ticks behind inside the loop), so it is
    // never far from a circling player.
    const replay = circle(
      ghostState({ ...base, fragments: 6, ghost: { kind: 'harmless' } }, loop[0], BIG),
    );
    for (const d of replay.slice(15)) expect(d).toBeLessThanOrEqual(2);
  });
});

// ---------------------------------------------------------------------------
// Placement while pursuing, through the engine (spawn.test.ts has the pure cases)
// ---------------------------------------------------------------------------

describe('fragment placement while the ghost pursues', () => {
  it('never places a new fragment on a ghost cell or within 2 cells of the ghost head', () => {
    const ghostBody = [8, 7, 6, 5, 4, 3].map((x) => ({ x, y: 10 }));
    for (let i = 0; i < ITERATIONS; i += 1) {
      const before = ghostState({
        fragments: 7,
        ghostBody: ghostBody.map((c) => ({ ...c })),
        ghostDir: 'right',
        rngSeed: seedFor(i),
      });
      const after = collectAhead(before);
      expect(after.fragments).toBe(8);
      const placed = after.fragment as Cell;
      expect(after.placementTier).toBe('full');
      // The ghost head the placement saw is the head of the snapshot at tick start.
      expect(manhattan(placed, ghostBody[0])).toBeGreaterThan(CFG.pursuitPlacementRadius);
      expect(before.ghostCells.some((c) => same(c, placed))).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// Natural runs from init(seed): scripted autopilots through fragments 7 to 10
// ---------------------------------------------------------------------------

type Policy = 'evade' | 'dawdle' | 'suicide';
type Mode = 'careless' | 'evader';

function floodArea(start: Cell, blocked: ReadonlySet<string>, cap: number): number {
  const seen = new Set<string>([cellKey(start)]);
  const queue: Cell[] = [start];
  for (let i = 0; i < queue.length && seen.size < cap; i += 1) {
    for (const d of DIRS) {
      const n = moveCell(queue[i], d);
      const key = cellKey(n);
      if (!inGrid(n) || seen.has(key) || blocked.has(key)) continue;
      seen.add(key);
      queue.push(n);
    }
  }
  return seen.size;
}

function legalDirs(dir: Dir): Dir[] {
  return dir === 'up' || dir === 'down' ? [dir, 'left', 'right'] : [dir, 'up', 'down'];
}

/** The legal direction (straight, left, right) whose target keeps the most free space. */
function safestMove(s: SnakeState, blocked: ReadonlySet<string>): Dir {
  let best: Dir = s.dir;
  let bestArea = -1;
  for (const d of legalDirs(s.dir)) {
    const target = moveCell(s.body[0], d);
    if (!inGrid(target) || blocked.has(cellKey(target))) continue;
    const area = floodArea(target, blocked, 150);
    if (area > bestArea) {
      best = d;
      bestArea = area;
    }
  }
  return best;
}

/** BFS: the first direction of a shortest path from the head to a goal cell, or null. */
function firstStepToward(
  s: SnakeState,
  goal: (c: Cell) => boolean,
  blocked: ReadonlySet<string>,
): Dir | null {
  const start = s.body[0];
  const queue: { cell: Cell; first: Dir | null }[] = [{ cell: start, first: null }];
  const seen = new Set<string>([cellKey(start)]);
  for (let i = 0; i < queue.length; i += 1) {
    const { cell, first } = queue[i];
    for (const d of DIRS) {
      if (first === null && d === oppositeDir(s.dir)) continue;
      const n = moveCell(cell, d);
      const key = cellKey(n);
      if (!inGrid(n) || seen.has(key)) continue;
      if (blocked.has(key) && !goal(n)) continue;
      seen.add(key);
      const f = first ?? d;
      if (goal(n)) return f;
      queue.push({ cell: n, first: f });
    }
  }
  return null;
}

function desiredDir(s: SnakeState, policy: Policy): Dir {
  const lethal = snapshotLethalCells(s);
  const lethalKeys = new Set(lethal.map(cellKey));
  const bodyKeys = new Set(s.body.slice(0, -1).map(cellKey));
  const fragmentKey = s.fragment === null ? null : cellKey(s.fragment);
  if (policy === 'evade') {
    // Lethal snapshot cells and the body are walls; the target is the fragment.
    const blocked = new Set([...bodyKeys, ...lethalKeys]);
    return firstStepToward(s, (c) => cellKey(c) === fragmentKey, blocked) ?? safestMove(s, blocked);
  }
  if (policy === 'suicide' && lethal.length > 0) {
    // Drive straight at the nearest visible lethal ghost cell, never collecting a fragment.
    const blocked = new Set([...bodyKeys, ...(fragmentKey === null ? [] : [fragmentKey])]);
    const d = firstStepToward(s, (c) => lethalKeys.has(cellKey(c)), blocked);
    if (d !== null) return d;
  }
  // Dawdle: stay alive in the largest free space without collecting the fragment.
  const blocked = new Set([...bodyKeys, ...lethalKeys, ...(fragmentKey === null ? [] : [fragmentKey])]);
  return safestMove(s, blocked);
}

function choosePolicy(s: SnakeState, mode: Mode): Policy {
  if (s.fragments < 7) return 'evade';
  if (mode === 'evader') {
    // Wait out the warning without collecting, then evade the pursuing ghost and finish.
    return s.ghost.kind === 'lethal' || s.ghost.kind === 'frozen' ? 'evade' : 'dawdle';
  }
  return s.ghost.kind === 'lethal' ? 'suicide' : 'dawdle';
}

interface NaturalResult {
  final: SnakeState;
  sawLethal: boolean;
  ticks: number;
}

/** Plays from `init(seed)` with the autopilot, applying every oracle at every step. */
function playNatural(seed: number, mode: Mode, maxTicks: number): NaturalResult {
  let s = step(init(seed), START);
  let sawLethal = false;
  let ticks = 0;
  while (s.session === 'playing' && ticks < maxTicks) {
    const want = desiredDir(s, choosePolicy(s, mode));
    if (want !== s.dir && want !== oppositeDir(s.dir) && s.queue.length === 0) {
      const turn: SnakeInput = { kind: 'turn', dir: want };
      const turned = step(s, turn);
      checkStep(s, turned, turn);
      checkGhost(s, turned, turn);
      s = turned;
    }
    const next = step(s, TICK);
    checkStep(s, next, TICK);
    checkGhost(s, next, TICK);
    if (next.ghostStatus === 'lethal') sawLethal = true;
    s = next;
    ticks += 1;
  }
  return { final: s, sawLethal, ticks };
}

describe('natural runs from init(seed) with the real ghost', () => {
  it('a careless player who drives into a visible lethal ghost segment loses with reason ghost', () => {
    let ghostLosses = 0;
    let lethalRuns = 0;
    let maxFragments = 0;
    for (let i = 0; i < ITERATIONS; i += 1) {
      const result = playNatural(seedFor(i), 'careless', 900);
      if (result.sawLethal) lethalRuns += 1;
      maxFragments = Math.max(maxFragments, result.final.fragments);
      if (result.final.session === 'lost' && result.final.lossReason === 'ghost') {
        ghostLosses += 1;
        // Only fragments 7 and 8 can lose to the ghost, always against a stored lethal snapshot.
        expect(result.final.fragments).toBeGreaterThanOrEqual(7);
        expect(result.final.fragments).toBeLessThanOrEqual(8);
        expect(result.final.ghostStatus).toBe('lethal');
      }
    }
    expect(maxFragments).toBeGreaterThanOrEqual(7);
    expect(lethalRuns).toBeGreaterThanOrEqual(1);
    expect(ghostLosses).toBeGreaterThanOrEqual(1);
  }, 120000);

  it('an evading player (BFS, lethal snapshot cells and body are walls) wins at least one seeded run', () => {
    let wins = 0;
    let winsThroughPursuit = 0;
    for (let i = 0; i < ITERATIONS; i += 1) {
      const result = playNatural(seedFor(i), 'evader', 1200);
      if (result.final.session === 'won') {
        wins += 1;
        if (result.sawLethal) winsThroughPursuit += 1;
        expect(result.final.score).toBe(100);
        expect(result.final.fragments).toBe(CFG.fragmentsToWin);
      }
    }
    expect(wins).toBeGreaterThanOrEqual(1);
    expect(winsThroughPursuit).toBeGreaterThanOrEqual(1);
  }, 120000);
});
