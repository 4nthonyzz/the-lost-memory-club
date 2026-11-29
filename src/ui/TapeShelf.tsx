import { useEffect, useRef, type KeyboardEvent } from 'react';
import './ui.css';
import { ACT_LINKS } from '../core/progression';
import { photoIdForTape, shelfTapeLabel, type DeckOption } from '../memories/storyFlow';
import { getFlowStrings } from './flowStrings';
import type { Language } from './preferences';
import { getUiStrings } from './strings';

export interface TapeShelfProps {
  language: Language;
  options: readonly DeckOption[];
  capturedPhotos?: readonly string[];
  onPick: (option: DeckOption) => void;
  onClose: () => void;
}

function labelFor(option: DeckOption, language: Language): string {
  const strings = getFlowStrings(language).shelf;
  switch (option.kind) {
    case 'pickup':
      return `${strings.pickup}: ${shelfTapeLabel(option.tapeId, language)}`;
    case 'locked': {
      const act = ACT_LINKS.find((link) => link.tapeId === option.tapeId)?.act ?? 0;
      return strings.lockedBy(act);
    }
    case 'box':
      return strings.box;
    case 'locked-box':
      return strings.boxLocked;
    case 'archive':
      return `${strings.archive}: ${strings.archiveLabel}`;
    case 'replay':
      return `${strings.replay}: ${shelfTapeLabel(option.tapeId, language)}`;
  }
}

function keyOf(option: DeckOption): string {
  return option.kind === 'pickup' || option.kind === 'replay' || option.kind === 'locked' ? `${option.kind}:${option.tapeId}` : option.kind;
}

function tapeIdFor(option: DeckOption): string | null {
  return option.kind === 'pickup' || option.kind === 'replay' ? option.tapeId : null;
}

function isInteractive(option: DeckOption): option is Extract<DeckOption, { kind: 'pickup' | 'box' | 'archive' | 'replay' }> {
  return option.kind === 'pickup' || option.kind === 'box' || option.kind === 'archive' || option.kind === 'replay';
}

/** The shelf inside the deck, including the Polaroid state for every tape. */
export function TapeShelf({ language, options, capturedPhotos = [], onPick, onClose }: TapeShelfProps) {
  const strings = getFlowStrings(language).shelf;
  const closeLabel = getUiStrings(language).shell.deck.close;
  const firstRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  const newOptions = options.filter((option) => option.kind !== 'replay' && option.kind !== 'locked' && option.kind !== 'locked-box');
  const firstInteractiveKey = newOptions[0] ? keyOf(newOptions[0]) : null;

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key.toLowerCase() !== 'e') return;
    const first = newOptions[0];
    if (!first) return;
    event.preventDefault();
    onPick(first);
  }

  return (
    <section className="deck-shelf" aria-labelledby="deck-shelf-title" lang={language} onKeyDown={onKeyDown}>
      <p className="eyebrow">{strings.heading}</p>
      <h2 id="deck-shelf-title">{strings.heading}</h2>
      <p className="deck-shelf__intro">{strings.intro}</p>
      {options.length === 0 ? (
        <p className="deck-shelf__empty">{strings.empty}</p>
      ) : (
        <ul className="deck-shelf__list">
          {options.map((option) => {
            const tapeId = tapeIdFor(option);
            const captured = tapeId !== null && capturedPhotos.includes(photoIdForTape(tapeId));
            return (
              <li key={keyOf(option)} className={`deck-shelf__row${isInteractive(option) ? '' : ' deck-shelf__row--locked'}`}>
                {isInteractive(option) ? (
                  <button
                    ref={keyOf(option) === firstInteractiveKey ? firstRef : undefined}
                    type="button"
                    className={`deck-shelf__item deck-shelf__item--${option.kind}`}
                    onClick={() => onPick(option)}
                  >
                    {labelFor(option, language)}
                  </button>
                ) : (
                  <div className="deck-shelf__item deck-shelf__item--locked" aria-disabled="true">
                    {labelFor(option, language)}
                  </div>
                )}
                {tapeId !== null && (
                  <span className={`deck-shelf__polaroid${captured ? ' deck-shelf__polaroid--captured' : ''}`}>
                    {captured ? strings.polaroidCaptured : strings.polaroidPending}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="fineprint">{strings.keyHint}</p>
      <button type="button" className="secondary" onClick={onClose}>
        {closeLabel}
      </button>
    </section>
  );
}
