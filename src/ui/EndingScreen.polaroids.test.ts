// @vitest-environment jsdom
// friend-art-upgrade task 5: EndingScreen forwards polaroidSlots to the inline MemberCard (Requirements 4.1, 4.2, 4.3).
import { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EndingScreen } from './EndingScreen';
import type { PolaroidSlot } from './polaroidSlots';
import type { EndingView } from './viewModels';

const endings: EndingView[] = [
  { id: 'bittersweet-dawn', title: 'October 1st', choiceLabel: 'Turn off the television and open the door', text: 'Morning light cuts through the shop.' },
];

function renderChosen(polaroidSlots?: readonly PolaroidSlot[]) {
  return render(
    createElement(EndingScreen, {
      language: 'en',
      reducedDistortion: true, // routeComplete starts true, so the inline card renders immediately
      endings,
      chosenId: 'bittersweet-dawn',
      onChosen: vi.fn(),
      memberTitleKey: null,
      polaroidCount: 2,
      arcadeCount: 1,
      polaroidSlots,
      playSeconds: 60,
      onPower: vi.fn(),
    }),
  );
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('EndingScreen forwards polaroidSlots to MemberCard', () => {
  it('renders a portrait for each slot passed in, and none for empty slots', () => {
    const slots: PolaroidSlot[] = [
      { friend: 'maya', state: 'rescued' },
      { friend: 'leo', state: 'developed' },
      { friend: 'sam', state: 'empty' },
    ];
    const { container } = renderChosen(slots);
    const cards = Array.from(container.querySelectorAll('.ending__epilogue-card .member-card__polaroid'));
    expect(cards.map((card) => card.getAttribute('data-slot-state'))).toEqual(['rescued', 'developed', 'empty']);
    expect(cards[0]!.querySelector('svg.friend-portrait--maya')).not.toBeNull();
    expect(cards[0]!.querySelector('svg')?.classList.contains('friend-portrait--silhouette')).toBe(false);
    expect(cards[0]!.querySelector('.member-card__caption')?.textContent).toBe('Maya \u00b7 Rescued');
    expect(cards[1]!.querySelector('svg')?.classList.contains('friend-portrait--silhouette')).toBe(true);
    expect(cards[2]!.querySelector('svg')).toBeNull();
  });

  it('shows all three portraits when every slot is rescued', () => {
    const { container } = renderChosen([
      { friend: 'maya', state: 'rescued' },
      { friend: 'leo', state: 'rescued' },
      { friend: 'sam', state: 'rescued' },
    ]);
    for (const friend of ['maya', 'leo', 'sam']) expect(container.querySelector(`.member-card svg.friend-portrait--${friend}`)).not.toBeNull();
  });

  it('keeps the legacy amber boxes when no slots are passed', () => {
    const { container } = renderChosen(undefined);
    expect(container.querySelector('.member-card svg')).toBeNull();
    expect(container.querySelectorAll('.member-card__polaroid--filled')).toHaveLength(2);
  });
});
