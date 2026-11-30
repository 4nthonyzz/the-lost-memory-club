import { useEffect, useRef, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import './ui.css';
import { ACTS } from '../memories/fragments/memoryCatalog';
import { photoIdForTape, shelfTapeLabel, type DeckOption } from '../memories/storyFlow';
import { getFlowStrings, tapeFriendLine } from './flowStrings';
import type { Language } from './preferences';
import { getUiStrings } from './strings';

export interface TapeShelfProps {
  language: Language;
  options: readonly DeckOption[];
  capturedPhotos?: readonly string[];
  onPick: (option: DeckOption) => void;
  onClose: () => void;
}

type TapeCardInfo = {
  code: string;
  time: string;
  title: string;
  accent: string;
  status: string;
};

function cardInfo(option: DeckOption, language: Language, strings: ReturnType<typeof getFlowStrings>['shelf']): TapeCardInfo {
  if (option.kind === 'archive') {
    return {
      code: 'ARCHIVE-09',
      time: 'LIVE',
      title: language === 'es' ? 'Cámara del televisor' : 'TV camera',
      accent: '#8fd4dc',
      status: strings.liveStatus,
    };
  }
  const act = ACTS.find((entry) => entry.tape.id === option.tapeId);
  const label = shelfTapeLabel(option.tapeId, language);
  const separator = label.indexOf('·');
  const title = separator >= 0 ? label.slice(separator + 1).trim().replace(/^\d{2}:\d{2}\s*[—-]\s*/, '') : label;
  return {
    code: `${language === 'es' ? 'CINTA' : 'TAPE'} ${String(act?.act ?? option.tapeId.slice(-1)).padStart(2, '0')}`,
    time: act?.tape.title.slice(0, 5) ?? '--:--',
    title,
    accent: act?.act === 1 ? '#5ce1e6' : act?.act === 2 ? '#ffb347' : '#ff5c5c',
    status: option.kind === 'insert' ? strings.readyStatus : strings.replayedStatus,
  };
}

function keyOf(option: DeckOption): string {
  return option.kind === 'insert' || option.kind === 'replay' ? `${option.kind}:${option.tapeId}` : option.kind;
}

function tapeIdFor(option: DeckOption): string | null {
  return option.kind === 'insert' || option.kind === 'replay' ? option.tapeId : null;
}

/** 1998-style VCR deck display. It only inserts tapes already collected in the room. */
export function TapeShelf({ language, options, capturedPhotos = [], onPick, onClose }: TapeShelfProps) {
  const strings = getFlowStrings(language).shelf;
  const closeLabel = getUiStrings(language).shell.deck.close;
  const firstRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  function onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key.toLowerCase() !== 'e') return;
    const first = options[0];
    if (!first) return;
    event.preventDefault();
    onPick(first);
  }

  const slotStatus = options.length > 0 ? strings.slotReady : strings.slotEmpty;

  return (
    <section className="deck-shelf deck-shelf--crt" aria-labelledby="deck-shelf-title" lang={language} onKeyDown={onKeyDown}>
      <header className="deck-shelf__display">
        <div>
          <p className="deck-shelf__display-title">{strings.deckHeader}</p>
          <p className="deck-shelf__display-status">{slotStatus}</p>
        </div>
        <button type="button" className="deck-shelf__close" onClick={onClose}>
          [{language === 'es' ? 'ESC' : 'ESC'}] {closeLabel}
        </button>
      </header>
      <h2 id="deck-shelf-title" className="deck-shelf__title">{strings.heading}</h2>
      <p className="deck-shelf__intro">{strings.intro}</p>
      {options.length === 0 ? (
        <div className="deck-shelf__empty-screen" role="status">
          <strong>{language === 'es' ? 'SIN CASETE DETECTADO' : 'NO CASSETTE DETECTED'}</strong>
          <span>{strings.empty}</span>
        </div>
      ) : (
        <ul className="deck-shelf__list">
          {options.map((option, index) => {
            const info = cardInfo(option, language, strings);
            const tapeId = tapeIdFor(option);
            const captured = tapeId !== null && capturedPhotos.includes(photoIdForTape(tapeId));
            return (
              <li key={keyOf(option)} className="deck-vhs-card" style={{ '--tape-accent': info.accent } as CSSProperties}>
                <div className="deck-vhs-card__spine" aria-hidden="true">
                  <span className="deck-vhs-card__stripe" />
                  <span className="deck-vhs-card__reel deck-vhs-card__reel--a" />
                  <span className="deck-vhs-card__reel deck-vhs-card__reel--b" />
                </div>
                <div className="deck-vhs-card__body">
                  <div className="deck-vhs-card__meta">
                    <strong>{info.code}</strong>
                    <span>{info.time}</span>
                  </div>
                  <h3>{info.title}</h3>
                  <span className="deck-vhs-card__status">{info.status}</span>
                  {tapeId !== null && tapeFriendLine(tapeId, language) !== '' && <span className="deck-vhs-card__friend">{tapeFriendLine(tapeId, language)}</span>}
                  {tapeId !== null && <span className={`deck-vhs-card__photo${captured ? ' deck-vhs-card__photo--captured' : ''}`}>{captured ? strings.polaroidCaptured : strings.polaroidPending}</span>}
                  <button ref={index === 0 ? firstRef : undefined} type="button" className="deck-vhs-card__insert" onClick={() => onPick(option)}>
                    {strings.insertButton}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="fineprint deck-shelf__key-hint">{strings.keyHint}</p>
    </section>
  );
}
