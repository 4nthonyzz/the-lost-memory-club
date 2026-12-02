// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEAD_FREQUENCY_GAME_ID, SHADOW_FIGHT_GAME_ID, SNAKE_GAME_ID } from '../core/contracts';
import type { CabinetRescueState } from '../core/cabinetStatus';
import { ACT_LINKS } from '../core/progression';
import { DEMO_ARCADE_SCORE } from '../memories/session';
import { ArcadeCabinets, FAILURE_SCREEN_MS } from './ArcadeCabinets';

/** Rescue states matching an `unlocked`/`completed` pair, so tests keep describing cabinets the old way. */
function statusesFor(unlocked: readonly string[], completed: readonly string[]): CabinetRescueState[] {
  return ACT_LINKS.map((link) => {
    const base = { gameId: link.gameId, act: link.act, tapeId: link.tapeId };
    if (completed.includes(link.gameId)) return { ...base, status: 'rescued' as const };
    if (unlocked.includes(link.gameId)) return { ...base, status: 'ready' as const };
    return { ...base, status: 'locked' as const, lockReason: 'missing-tape' as const };
  });
}

function renderCabinets(props: Partial<Parameters<typeof ArcadeCabinets>[0]> = {}) {
  const onWin = vi.fn();
  const onClose = vi.fn();
  const unlocked = props.unlocked ?? [SNAKE_GAME_ID];
  const completed = props.completed ?? [];
  render(
    createElement(ArcadeCabinets, {
      language: 'en',
      unlocked,
      completed,
      statuses: statusesFor(unlocked, completed),
      allowSimulation: false,
      onWin,
      onClose,
      ...props,
    }),
  );
  return { onWin, onClose };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/**
 * Plays SNAKE.EXE with no input: the snake runs into the wall and the run is lost. The custom game needs a few
 * seconds to reach the wall and shows its own "SIGNAL LOST" overlay for a short hold before the failure screen,
 * so the bound is larger than the one the basic game needed.
 */
function loseSnakeRun(): void {
  for (let step = 0; step < 200 && !document.querySelector('.arcade-failure'); step += 1) {
    act(() => {
      vi.advanceTimersByTime(140);
    });
  }
  expect(document.querySelector('.arcade-failure')).not.toBeNull();
}

describe('arcade cabinet loss and retry', () => {
  it('a lost run shows the failure screen, reports the loss once and asks the App for the retry menu when Continue is clicked', () => {
    vi.useFakeTimers();
    const onLose = vi.fn();
    const onRetryRequested = vi.fn();
    renderCabinets({ autoStartGameId: SNAKE_GAME_ID, muted: true, onLose, onRetryRequested });
    loseSnakeRun();
    expect(onLose).toHaveBeenCalledTimes(1);
    expect(onLose).toHaveBeenCalledWith(SNAKE_GAME_ID);
    expect(onRetryRequested).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: 'Continue (retry is free)' });
    fireEvent.click(button);
    expect(onRetryRequested).toHaveBeenCalledTimes(1);
    expect(onRetryRequested).toHaveBeenCalledWith(SNAKE_GAME_ID);
    // The game is not replayed from here (`.snake-cabinet` is the custom game's cabinet).
    expect(document.querySelector('.snake-cabinet')).toBeNull();
  });

  it('labels the Continue button truthfully in Spanish', () => {
    vi.useFakeTimers();
    renderCabinets({ language: 'es', autoStartGameId: SNAKE_GAME_ID, muted: true, onRetryRequested: vi.fn() });
    loseSnakeRun();
    expect(screen.getByRole('button', { name: 'Continuar (reintentar es gratis)' })).toBeTruthy();
  });

  it('moves on to the retry menu by itself after the failure screen has been shown', () => {
    vi.useFakeTimers();
    const onRetryRequested = vi.fn();
    renderCabinets({ autoStartGameId: SNAKE_GAME_ID, muted: true, onRetryRequested });
    loseSnakeRun();
    act(() => {
      vi.advanceTimersByTime(FAILURE_SCREEN_MS - 1);
    });
    expect(onRetryRequested).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(2);
    });
    expect(onRetryRequested).toHaveBeenCalledTimes(1);
  });

  it('without an App callback, Continue returns to the cabinet list instead of replaying', () => {
    vi.useFakeTimers();
    renderCabinets({ autoStartGameId: SNAKE_GAME_ID, muted: true });
    loseSnakeRun();
    fireEvent.click(screen.getByRole('button', { name: 'Continue (retry is free)' }));
    expect(screen.getByText('Arcade cabinets')).toBeTruthy();
    expect(document.querySelector('.snake-cabinet')).toBeNull();
  });
});

describe('arcade cabinets', () => {
  it('lists the three cabinets and explains why the locked ones are closed', () => {
    renderCabinets();
    expect(screen.getByText('SNAKE.EXE')).toBeTruthy();
    expect(screen.getByText('Leo \u2014 Locked: find Tape 02')).toBeTruthy();
    expect(screen.getByText('Sam \u2014 Locked: find Tape 03')).toBeTruthy();
    const playButtons = screen.getAllByRole('button', { name: 'Play' });
    expect((playButtons[0] as HTMLButtonElement).disabled).toBe(false);
    expect((playButtons[1] as HTMLButtonElement).disabled).toBe(true);
  });

  /** Validates: Requirements 2.8 */
  for (const language of ['en', 'es'] as const) {
    it(`labels a locked, a ready and a rescued cabinet, and names the rescued friend (${language})`, () => {
      // Snake rescued (Maya), Shadow Fight ready, Dead Frequency locked.
      renderCabinets({ language, unlocked: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID], completed: [SNAKE_GAME_ID] });
      const statuses = Array.from(document.querySelectorAll('.arcade-cabinet__status')).map((node) => node.textContent);
      expect(statuses).toEqual([
        language === 'es' ? 'Recuerdo recuperado \u2014 Maya rescatada' : 'Memory recovered \u2014 Maya rescued',
        language === 'es' ? 'Leo \u2014 A\u00fan sin rescatar' : 'Leo \u2014 Not yet rescued',
        language === 'es' ? 'Sam \u2014 Bloqueado: encuentra la Cinta 03' : 'Sam \u2014 Locked: find Tape 03',
      ]);
      // Machine-readable modifiers stay unchanged.
      const items = document.querySelectorAll('.arcade-cabinet');
      expect(items[0]!.classList.contains('arcade-cabinet--done')).toBe(true);
      expect(items[1]!.classList.contains('arcade-cabinet--locked')).toBe(false);
      expect(items[2]!.classList.contains('arcade-cabinet--locked')).toBe(true);
    });
  }

  it('shows the quick win only when simulation is allowed, and reports the real game id', () => {
    const { onWin } = renderCabinets({ unlocked: [SNAKE_GAME_ID, SHADOW_FIGHT_GAME_ID], allowSimulation: true });
    expect(screen.getAllByRole('button', { name: /Quick win/ })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: /Quick win/ })[1]!);
    expect(onWin).toHaveBeenCalledWith(SHADOW_FIGHT_GAME_ID, DEMO_ARCADE_SCORE);
  });

  it('hides the quick win in production', () => {
    renderCabinets({ allowSimulation: false });
    expect(screen.queryByRole('button', { name: /Quick win/ })).toBeNull();
  });

  it('closes with Escape from the cabinet list', () => {
    const { onClose } = renderCabinets();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('gives the custom SNAKE.EXE the whole dialog: no repeated title or help line, one compact footer with Esc and Back', () => {
    renderCabinets({ autoStartGameId: SNAKE_GAME_ID, muted: true });
    const section = document.querySelector('.arcade-cabinets--snake');
    expect(section).not.toBeNull();
    expect(section?.querySelector(':scope > .eyebrow')).toBeNull();
    expect(section?.textContent).not.toContain('Recover all 10 tape fragments. The arrow keys steer');
    const footer = section?.querySelector(':scope > .arcade-cabinets__snake-footer');
    expect(footer?.textContent).toContain('Esc returns to the cabinets.');
    expect(footer?.querySelector('button')?.textContent).toBe('Back to the cabinets');
    // The cabinet's own START button is gone: the cabinet menu already started the run.
    expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  });

  it('opens the playable game of the chosen cabinet and returns to the list with the back button', () => {
    renderCabinets({ unlocked: [SNAKE_GAME_ID, DEAD_FREQUENCY_GAME_ID], completed: [] });
    fireEvent.click(screen.getAllByRole('button', { name: 'Play' })[0]!);
    expect(screen.getAllByText('SNAKE.EXE').length).toBeGreaterThan(0);
    expect(document.querySelector('.snake-cabinet')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the cabinets' }));
    expect(screen.getByText('Arcade cabinets')).toBeTruthy();
  });
});
