// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEAD_FREQUENCY_GAME_ID, SHADOW_FIGHT_GAME_ID, SNAKE_GAME_ID } from '../core/contracts';
import type { CabinetRescueState } from '../core/cabinetStatus';
import { ACT_LINKS } from '../core/progression';
import { DEMO_ARCADE_SCORE } from '../memories/session';
import { ArcadeCabinets } from './ArcadeCabinets';
import { getFlowStrings } from './flowStrings';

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
});

describe('arcade cabinets', () => {
  it('lists the three cabinets and explains why the locked ones are closed', () => {
    renderCabinets();
    expect(screen.getByText('SNAKE.EXE')).toBeTruthy();
    expect(screen.getByText(/Cabinet locked — complete SNAKE\.EXE and collect Tape 02 first/)).toBeTruthy();
    expect(screen.getByText(/Cabinet locked — complete SHADOW FIGHT and collect Tape 03 first/)).toBeTruthy();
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
        language === 'es' ? 'A\u00fan sin rescatar' : 'Not yet rescued',
        getFlowStrings(language).arcade.lockedBy(3),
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

  it('opens the playable game of the chosen cabinet and returns to the list with the back button', () => {
    renderCabinets({ unlocked: [SNAKE_GAME_ID, DEAD_FREQUENCY_GAME_ID], completed: [] });
    fireEvent.click(screen.getAllByRole('button', { name: 'Play' })[0]!);
    expect(screen.getByText('SNAKE.EXE')).toBeTruthy();
    expect(document.querySelector('.snake-board')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back to the cabinets' }));
    expect(screen.getByText('Arcade cabinets')).toBeTruthy();
  });
});
