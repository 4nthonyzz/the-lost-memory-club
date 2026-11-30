// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EndingScreen } from './EndingScreen';
import type { EndingView } from './viewModels';

const endings: EndingView[] = [
  { id: 'bittersweet-dawn', title: 'October 1st', choiceLabel: 'Turn off the television and open the door', text: 'Morning light cuts through the shop.' },
  { id: 'archivists-truth', title: 'What FOR J. Said', choiceLabel: 'Listen to the FOR J. message', text: 'The final frame holds still.' },
];

function renderScreen(props: Partial<Parameters<typeof EndingScreen>[0]> = {}) {
  const onChosen = vi.fn();
  const onPower = vi.fn();
  render(
    createElement(EndingScreen, {
      language: 'en',
      reducedDistortion: true,
      endings,
      chosenId: null,
      secretMissing: [],
      onChosen,
      memberTitleKey: null,
      polaroidCount: 0,
      arcadeCount: 0,
      playSeconds: null,
      onPower,
      ...props,
    }),
  );
  return { onChosen, onPower };
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('EndingScreen choice', () => {
  it('lists the unlocked endings and reports the chosen one', () => {
    const { onChosen } = renderScreen();
    fireEvent.click(screen.getByRole('button', { name: /Listen to the FOR J/ }));
    expect(onChosen).toHaveBeenCalledWith('archivists-truth');
  });

  it('shows the readable missing items of the locked secret ending', () => {
    renderScreen({ secretMissing: ["Julian and Maya\u2019s box", '3 anomalous Polaroids (1/3)'] });
    const locked = document.querySelector('.ending__choice--locked')?.textContent ?? '';
    expect(locked).toContain("Missing: Julian and Maya\u2019s box, 3 anomalous Polaroids (1/3)");
  });

  it('explains that nothing is unlocked yet when the list is empty', () => {
    renderScreen({ endings: [] });
    expect(screen.getByText('Restore ARCHIVE 09 to see what the camera recorded.')).toBeTruthy();
  });
});

describe('EndingScreen chosen scene: a single continuous cinematic (task 42.1 / 42.2)', () => {
  it('goes straight from the choice into the full-screen CRT cinematic the instant chosenId is set, with no extra step', () => {
    renderScreen({ chosenId: 'bittersweet-dawn' });
    expect(screen.getByRole('heading', { name: 'October 1st' })).toBeTruthy();
    expect(screen.getByText('Morning light cuts through the shop.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Turn off the television/ })).toBeNull();
  });

  it.each(['bittersweet-dawn', 'forever-1998', 'archivists-truth'] as const)(
    'wraps the %s cinematic in the full-screen overlay, never the plain choice layout',
    (id) => {
      renderScreen({ chosenId: id, endings: [{ id, title: 'T', choiceLabel: 'L', text: 'X' }] });
      const overlay = document.querySelector('.ending-cinematic-overlay');
      expect(overlay, id).not.toBeNull();
      expect(overlay?.querySelector(`.ending--${id}`)).not.toBeNull();
    },
  );

  it('never wraps the plain choice list in the full-screen overlay', () => {
    renderScreen();
    expect(document.querySelector('.ending-cinematic-overlay')).toBeNull();
  });

  it('falls back to the choice list when the chosen id is not unlocked', () => {
    renderScreen({ chosenId: 'forever-1998' });
    expect(screen.getByRole('button', { name: /Turn off the television/ })).toBeTruthy();
  });

  it('shows no member card and no restart button while the CRT route is still playing (reducedDistortion off)', () => {
    renderScreen({ chosenId: 'bittersweet-dawn', reducedDistortion: false, onRestart: vi.fn() });
    expect(document.querySelector('.member-card')).toBeNull();
    expect(screen.queryByRole('button', { name: /Restart the run/ })).toBeNull();
    expect(screen.getByRole('status', { name: '' }).textContent ?? screen.getByText(/signal is settling/)).toBeTruthy();
  });

  it('shows the operator/member card inline, in the same screen, the instant the CRT route completes (reducedDistortion)', () => {
    renderScreen({ chosenId: 'archivists-truth', memberTitleKey: 'relentless-archivist', polaroidCount: 3, arcadeCount: 3, playSeconds: 150 });
    const overlay = document.querySelector('.ending-cinematic-overlay')!;
    const card = overlay.querySelector('.member-card');
    expect(card).not.toBeNull();
    expect(card?.querySelector('.member-card__title')?.textContent).toContain('The One Who Heard FOR J.');
    expect(card?.querySelector('.member-card__stats')?.textContent).toContain('3/3');
    expect(card?.querySelector('.member-card__stats')?.textContent).toContain('2:30');
  });

  it('never shows a close button on the inline card: there is nothing separate to return to', () => {
    renderScreen({ chosenId: 'bittersweet-dawn' });
    expect(screen.queryByRole('button', { name: 'Close card' })).toBeNull();
  });

  it('reports power off from the inline card', () => {
    const { onPower } = renderScreen({ chosenId: 'bittersweet-dawn' });
    fireEvent.click(screen.getByRole('button', { name: 'Power off TV' }));
    expect(onPower).toHaveBeenCalledTimes(1);
  });

  it('offers a clean restart button beside the inline card once the route completes, and calls it on click', () => {
    const onRestart = vi.fn();
    renderScreen({ chosenId: 'bittersweet-dawn', onRestart });
    const restart = screen.getByRole('button', { name: /Restart the run/ });
    expect(restart).toBeTruthy();
    fireEvent.click(restart);
    expect(onRestart).toHaveBeenCalledTimes(1);
  });

  it('hides the restart button entirely when onRestart is not supplied', () => {
    renderScreen({ chosenId: 'bittersweet-dawn' });
    expect(screen.queryByRole('button', { name: /Restart the run/ })).toBeNull();
  });
});

describe('EndingScreen keyboard navigation (task 39.2)', () => {
  it('digits 1 and 2 choose the matching card directly, in list order', () => {
    const { onChosen } = renderScreen();
    const list = screen.getByRole('button', { name: /Turn off the television/ }).closest('ul')!;
    fireEvent.keyDown(list, { key: '2' });
    expect(onChosen).toHaveBeenCalledWith('archivists-truth');
  });

  it('ArrowDown and ArrowUp move focus between the ending cards, wrapping at both ends', () => {
    renderScreen();
    const first = screen.getByRole('button', { name: /Turn off the television/ });
    const second = screen.getByRole('button', { name: /Listen to the FOR J/ });
    first.focus();
    const list = first.closest('ul')!;
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(list, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(second);
  });

  it('each card shows its 1-based numeric key so the choice is clear at a glance', () => {
    renderScreen();
    const first = screen.getByRole('button', { name: /Turn off the television/ });
    const second = screen.getByRole('button', { name: /Listen to the FOR J/ });
    expect(first.querySelector('.ending__choice-key')?.textContent).toBe('1');
    expect(second.querySelector('.ending__choice-key')?.textContent).toBe('2');
  });
});
