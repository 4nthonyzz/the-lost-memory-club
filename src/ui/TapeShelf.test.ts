// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID } from '../core/contracts';
import { tapeFriendLine } from './flowStrings';
import type { DeckOption } from '../memories/storyFlow';
import { TapeShelf } from './TapeShelf';

const options: DeckOption[] = [
  { kind: 'replay', tapeId: SECOND_TAPE_ID },
  { kind: 'replay', tapeId: FIRST_TAPE_ID },
];

function renderShelf(list: DeckOption[] = options, capturedPhotos: readonly string[] = []) {
  const onPick = vi.fn();
  const onClose = vi.fn();
  render(createElement(TapeShelf, { language: 'en', options: list, capturedPhotos, onPick, onClose }));
  return { onPick, onClose };
}

afterEach(() => {
  cleanup();
});

describe('TapeShelf', () => {
  it('lists only tapes already collected in the room', () => {
    renderShelf();
    expect(screen.getByText('TAPE 02')).toBeTruthy();
    expect(screen.getByText('TAPE 01')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /INSERT TAPE/ })).toHaveLength(2);
  });

  it('shows the captured Polaroid badge beside a replay and the pending hint otherwise', () => {
    renderShelf([
      { kind: 'replay', tapeId: FIRST_TAPE_ID },
      { kind: 'replay', tapeId: SECOND_TAPE_ID },
    ], [`${FIRST_TAPE_ID}:${FIRST_TAPE_ID}-memory`]);
    expect(screen.getByText('★ Polaroid captured')).toBeTruthy();
    expect(screen.getByText(/Polaroid pending/)).toBeTruthy();
  });

  it('inserts the selected collected tape', () => {
    const { onPick } = renderShelf();
    fireEvent.click(screen.getAllByRole('button', { name: /INSERT TAPE/ })[0]!);
    expect(onPick).toHaveBeenCalledWith({ kind: 'replay', tapeId: SECOND_TAPE_ID });
  });

  it('inserts the first collected tape with E', () => {
    const { onPick } = renderShelf([{ kind: 'replay', tapeId: FIRST_TAPE_ID }]);
    fireEvent.keyDown(document.activeElement!, { key: 'e' });
    expect(onPick).toHaveBeenCalledWith({ kind: 'replay', tapeId: FIRST_TAPE_ID });
  });

  it('does nothing on E when no collected tapes are ready', () => {
    const { onPick } = renderShelf([]);
    fireEvent.keyDown(document.activeElement!, { key: 'e' });
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByText(/No collected tapes are ready/)).toBeTruthy();
  });

  it('shows the Friend reference line for each of the three tapes in English and Spanish', () => {
    const expected = [
      [FIRST_TAPE_ID, 'Maya'],
      [SECOND_TAPE_ID, 'Leo'],
      [THIRD_TAPE_ID, 'Sam'],
    ] as const;
    for (const language of ['en', 'es'] as const) {
      for (const [tapeId, friend] of expected) {
        render(createElement(TapeShelf, { language, options: [{ kind: 'replay', tapeId }], onPick: vi.fn(), onClose: vi.fn() }));
        const line = document.querySelector('.deck-vhs-card__friend');
        expect(line?.textContent).toContain(friend);
        expect(line?.textContent).toBe(tapeFriendLine(tapeId, language));
        cleanup();
      }
    }
  });

  it('closes from its button', () => {
    const { onClose } = renderShelf();
    fireEvent.click(screen.getByRole('button', { name: /\[ESC\] Close/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
