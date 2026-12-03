/**
 * Pure controller helpers for SnakeView (task 2.8): key mapping, tick interval selection,
 * session-change detection (the basis of the start, win and lost emission decisions) and the
 * status text for the shell's live region. No React, DOM, timers or randomness; every function
 * is a total, deterministic function of its arguments.
 *
 * The engine (engine.ts) remains the only place that changes game rules. This module only
 * routes view inputs into `step` and reports what changed.
 */

import type { SessionState } from '../../shared/session';
import {
  DEFAULT_SNAKE_CONFIG,
  type Dir,
  type SnakeConfig,
  type SnakeInput,
  type SnakeState,
} from './config';
import { step } from './engine';
import { fillText, snakeTextFor, type SnakeLanguage } from './snakeText';

/** What a bound game key means to the Snake view. */
export type SnakeKeyAction = Dir | 'start';

/**
 * Game key bindings (KeyboardEvent.code). WASD mirrors the arrows. Escape is a shell binding owned by the panel and is
 * deliberately absent here.
 */
export const SNAKE_KEY_BINDINGS: Readonly<Record<string, SnakeKeyAction>> = Object.freeze({
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
  Enter: 'start',
});

/** Maps a key action to the engine input. */
export function inputForAction(action: SnakeKeyAction): SnakeInput {
  return action === 'start' ? { kind: 'start' } : { kind: 'turn', dir: action };
}

/** Tick interval for the state's phase (Req 17.13). Falls back to phase 1 for a bad phase. */
export function tickIntervalMs(
  state: Pick<SnakeState, 'phase'>,
  config: Readonly<SnakeConfig> = DEFAULT_SNAKE_CONFIG,
): number {
  const value = config.tickMs[state.phase - 1];
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : config.tickMs[0];
}

/** A session change that matters to the shell. */
export type SessionChange = 'started' | 'won' | 'lost' | null;

/** Compares the session before and after one engine input. */
export function sessionChange(before: SessionState, after: SessionState): SessionChange {
  if (before === after) return null;
  if (before === 'ready' && after === 'playing') return 'started';
  if (before === 'playing' && after === 'won') return 'won';
  if (before === 'playing' && after === 'lost') return 'lost';
  return null;
}

export interface SessionStep {
  state: SnakeState;
  change: SessionChange;
}

/**
 * Applies one key action. Turn inputs while 'ready' are ignored by the engine (Req 15.7) and
 * `start` is ignored outside 'ready', so the result then holds the identical state and `null`.
 */
export function applyKeyAction(
  state: SnakeState,
  action: SnakeKeyAction,
  config: Readonly<SnakeConfig> = DEFAULT_SNAKE_CONFIG,
): SessionStep {
  const next = step(state, inputForAction(action), config);
  return { state: next, change: sessionChange(state.session, next.session) };
}

export interface TickRun {
  state: SnakeState;
  /** Ticks actually applied (stops early on a terminal session). */
  ticks: number;
  change: SessionChange;
}

/** Runs up to `count` ticks, stopping as soon as the session is no longer 'playing'. */
export function runTicks(
  state: SnakeState,
  count: number,
  config: Readonly<SnakeConfig> = DEFAULT_SNAKE_CONFIG,
): TickRun {
  let current = state;
  let ticks = 0;
  const limit = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  while (ticks < limit && current.session === 'playing') {
    current = step(current, { kind: 'tick' }, config);
    ticks += 1;
  }
  return { state: current, ticks, change: sessionChange(state.session, current.session) };
}

/**
 * Text for the shell's polite live region. It only changes when the session, score, fragment
 * count, phase, pause flag, loss reason or the coarse ghost kind changes, so announcements are
 * naturally throttled (the per-tick ghost status and warning countdown are not part of it).
 */
export function statusText(
  state: Readonly<SnakeState>,
  paused: boolean,
  config: Readonly<Pick<SnakeConfig, 'fragmentsToWin'>> = DEFAULT_SNAKE_CONFIG,
  language?: SnakeLanguage,
): string {
  const s = snakeTextFor(language).status;
  switch (state.session) {
    case 'ready':
      return s.ready;
    case 'won':
      return fillText(s.won, { score: state.score });
    case 'lost':
      return fillText(s.lost, { score: state.score });
    case 'playing': {
      if (paused) return s.paused;
      const base = fillText(s.playing, {
        score: state.score,
        fragments: state.fragments,
        goal: config.fragmentsToWin,
        phase: state.phase,
      });
      switch (state.ghost.kind) {
        case 'warning':
          return `${base} ${s.warning}`;
        case 'armPending':
        case 'lethal':
          return `${base} ${s.danger}`;
        case 'frozen':
          return `${base} ${s.frozen}`;
        default:
          return base;
      }
    }
  }
}
