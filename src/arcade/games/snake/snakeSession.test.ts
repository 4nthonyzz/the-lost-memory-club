import { describe, expect, it } from 'vitest';
import { DEFAULT_SNAKE_CONFIG } from './config';
import { init } from './engine';
import {
  SNAKE_KEY_BINDINGS,
  applyKeyAction,
  inputForAction,
  runTicks,
  sessionChange,
  statusText,
  tickIntervalMs,
} from './snakeSession';

describe('snakeSession', () => {
  it('binds only arrows, WASD and Enter (Escape stays a shell key)', () => {
    expect(Object.keys(SNAKE_KEY_BINDINGS).sort()).toEqual(
      [
        'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp',
        'KeyA', 'KeyD', 'KeyS', 'KeyW', 'Enter',
      ].sort(),
    );
    expect(SNAKE_KEY_BINDINGS.KeyW).toBe(SNAKE_KEY_BINDINGS.ArrowUp);
    expect(SNAKE_KEY_BINDINGS.KeyA).toBe(SNAKE_KEY_BINDINGS.ArrowLeft);
    expect(SNAKE_KEY_BINDINGS.KeyS).toBe(SNAKE_KEY_BINDINGS.ArrowDown);
    expect(SNAKE_KEY_BINDINGS.KeyD).toBe(SNAKE_KEY_BINDINGS.ArrowRight);
    expect(inputForAction('start')).toEqual({ kind: 'start' });
    expect(inputForAction('left')).toEqual({ kind: 'turn', dir: 'left' });
  });

  it('selects the tick interval by phase', () => {
    const base = init(1);
    for (const phase of [1, 2, 3, 4] as const) {
      expect(tickIntervalMs({ phase: phase }, DEFAULT_SNAKE_CONFIG)).toBe(
        DEFAULT_SNAKE_CONFIG.tickMs[phase - 1],
      );
    }
    expect(tickIntervalMs(base)).toBe(DEFAULT_SNAKE_CONFIG.tickMs[0]);
  });

  it('classifies session changes', () => {
    expect(sessionChange('ready', 'playing')).toBe('started');
    expect(sessionChange('playing', 'won')).toBe('won');
    expect(sessionChange('playing', 'lost')).toBe('lost');
    expect(sessionChange('playing', 'playing')).toBeNull();
    expect(sessionChange('won', 'ready')).toBeNull();
  });

  it('ignores turns while ready and reports start exactly once', () => {
    const ready = init(7);
    const turned = applyKeyAction(ready, 'up');
    expect(turned.state).toBe(ready);
    expect(turned.change).toBeNull();

    const started = applyKeyAction(ready, 'start');
    expect(started.state.session).toBe('playing');
    expect(started.change).toBe('started');

    const again = applyKeyAction(started.state, 'start');
    expect(again.state).toBe(started.state);
    expect(again.change).toBeNull();
  });

  it('runs no ticks while ready and stops at a terminal session', () => {
    const ready = init(3);
    expect(runTicks(ready, 5).ticks).toBe(0);

    const playing = applyKeyAction(ready, 'start').state;
    const run = runTicks(playing, 100);
    // Straight ahead from the grid center always ends at the wall.
    expect(run.state.session).toBe('lost');
    expect(run.change).toBe('lost');
    expect(run.ticks).toBeLessThan(100);
    expect(runTicks(run.state, 3).ticks).toBe(0);
  });

  it('builds status text per session', () => {
    const ready = init(5);
    expect(statusText(ready, false)).toContain('Press Enter');
    const playing = applyKeyAction(ready, 'start').state;
    expect(statusText(playing, false)).toBe('Score 0. Fragments 0 of 10. Phase 1.');
    expect(statusText(playing, true)).toContain('Paused');
  });
});
