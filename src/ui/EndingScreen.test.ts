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
  const onFinish = vi.fn();
  render(
    createElement(EndingScreen, {
      language: 'en',
      reducedDistortion: true,
      endings,
      chosenId: null,
      secretMissing: [],
      onChosen,
      onFinish,
      ...props,
    }),
  );
  return { onChosen, onFinish };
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
    const { onChosen, onFinish } = renderScreen();
    fireEvent.click(screen.getByRole('button', { name: /Listen to the FOR J/ }));
    expect(onChosen).toHaveBeenCalledWith('archivists-truth');
    expect(onFinish).not.toHaveBeenCalled();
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

describe('EndingScreen chosen scene', () => {
  it('keeps the chosen scene on screen until the player continues', () => {
    const { onFinish } = renderScreen({ chosenId: 'bittersweet-dawn' });
    expect(screen.getByRole('heading', { name: 'October 1st' })).toBeTruthy();
    expect(screen.getByText('Morning light cuts through the shop.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Turn off the television/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to the member card' }));
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it.each(['bittersweet-dawn', 'forever-1998', 'archivists-truth'] as const)(
    'wraps the %s cinematic in the full-screen overlay, never the plain choice layout (task 41.2)',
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

  it('offers a clean restart button next to Continue when onRestart is supplied, and calls it on click', () => {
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
