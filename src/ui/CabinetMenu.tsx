import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import './ui.css';
import { AttractPreview } from './CabinetEmblem';
import { getFlowStrings, type ArcadeKind } from './flowStrings';
import type { Language } from './preferences';

export interface CabinetMenuProps {
  language: Language;
  /** Which cabinet this is. Selects the theme, the emblem, and the objective and controls summary. */
  kind: ArcadeKind;
  /** Cabinet title, from `cabinetLabel`. */
  title: string;
  /** Name of the trapped friend, from `friendForGame`. */
  friend: string;
  /** Rescue status text, from `cabinetStatusLabel`. */
  statusLabel: string;
  /** Tokens the player holds. A win spends one (in the reducer); Start, Retry and a loss spend nothing. */
  tokens: number;
  /** True after a lost run: the first button reads RETRY and a line says the retry is free. */
  retry?: boolean;
  reducedDistortion?: boolean;
  onStart: () => void;
  onBack: () => void;
}

type MenuButton = 'start' | 'exit';
const ORDER: readonly MenuButton[] = ['start', 'exit'];

/** On-screen keycap indicators. They are decorative (aria-hidden) and light up with the matching physical key. */
export type KeycapId = 'up' | 'down' | 'left' | 'right' | 'w' | 'a' | 's' | 'd' | 'enter' | 'esc';

const KEYCAPS: readonly { id: KeycapId; label: string; group: 'arrows' | 'letters' | 'actions' }[] = [
  { id: 'up', label: '\u25b2', group: 'arrows' },
  { id: 'left', label: '\u25c0', group: 'arrows' },
  { id: 'down', label: '\u25bc', group: 'arrows' },
  { id: 'right', label: '\u25b6', group: 'arrows' },
  { id: 'w', label: 'W', group: 'letters' },
  { id: 'a', label: 'A', group: 'letters' },
  { id: 's', label: 'S', group: 'letters' },
  { id: 'd', label: 'D', group: 'letters' },
  { id: 'enter', label: 'Enter', group: 'actions' },
  { id: 'esc', label: 'Esc', group: 'actions' },
];

/** Maps a `KeyboardEvent.key` to the keycap it lights, or null. Space shares the Enter keycap. */
export function keycapForKey(key: string): KeycapId | null {
  switch (key) {
    case 'ArrowUp': return 'up';
    case 'ArrowDown': return 'down';
    case 'ArrowLeft': return 'left';
    case 'ArrowRight': return 'right';
    case 'Enter':
    case ' ': return 'enter';
    case 'Escape': return 'esc';
    default: {
      const lower = key.toLowerCase();
      return lower === 'w' || lower === 'a' || lower === 's' || lower === 'd' ? lower : null;
    }
  }
}

/**
 * Pre-game retro CRT arcade title screen for one unlocked cabinet. Purely presentational: the App owns the
 * state, the token spend and the launch. START (or RETRY) is selected on open. Up/Down and W/S move the
 * selection and wrap around between the two buttons. Enter or Space activates the selected button, and
 * Escape is the same as EXIT. The first activation wins, so the launch can fire only once per opening.
 */
export function CabinetMenu({ language, kind, title, friend, statusLabel, tokens, retry = false, reducedDistortion = false, onStart, onBack }: CabinetMenuProps) {
  const strings = getFlowStrings(language).cabinetMenu;
  /* Compact text for the cabinets that define it (LAST EXIT). Every other cabinet keeps its full text. */
  const compact = strings.compact[kind];
  const [selected, setSelected] = useState<MenuButton>('start');
  const selectedRef = useRef<MenuButton>('start');
  const startRef = useRef<HTMLButtonElement | null>(null);
  const backRef = useRef<HTMLButtonElement | null>(null);
  /* Keycap held down by the keyboard, and keycap lit by pointer hover over a button. Neither uses a timer. */
  const [heldKey, setHeldKey] = useState<KeycapId | null>(null);
  const [hoverKey, setHoverKey] = useState<KeycapId | null>(null);
  const settled = useRef(false);
  const onStartRef = useRef(onStart);
  const onBackRef = useRef(onBack);
  onStartRef.current = onStart;
  onBackRef.current = onBack;

  function select(next: MenuButton): void {
    selectedRef.current = next;
    setSelected(next);
  }

  function start(): void {
    if (settled.current) return;
    settled.current = true;
    onStartRef.current();
  }

  function back(): void {
    if (settled.current) return;
    settled.current = true;
    onBackRef.current();
  }

  /* The real button focus follows the selection, so screen readers and the focus ring agree with it. */
  useEffect(() => {
    (selected === 'start' ? startRef : backRef).current?.focus();
  }, [selected]);

  /* Keys work wherever focus is, because the world has no input while the menu is open. */
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (settled.current) return;
      const key = event.key;
      const cap = keycapForKey(key);
      if (cap) setHeldKey(cap);
      if (key === 'Escape') {
        event.preventDefault();
        back();
      } else if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'w' || key === 'W' || key === 's' || key === 'S') {
        event.preventDefault();
        const index = ORDER.indexOf(selectedRef.current);
        const step = key === 'ArrowUp' || key === 'w' || key === 'W' ? -1 : 1;
        select(ORDER[(index + step + ORDER.length) % ORDER.length]!);
      } else if ((key === 'Enter' || key === ' ') && !event.repeat) {
        event.preventDefault();
        if (selectedRef.current === 'start') start();
        else back();
      }
    }
    function onKeyUp(event: KeyboardEvent) {
      const cap = keycapForKey(event.key);
      if (cap) setHeldKey((current) => (current === cap ? null : current));
    }
    function clearHeld() {
      setHeldKey(null);
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearHeld);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearHeld);
    };
    // `start` and `back` only read refs, so the listener never goes stale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Keep Tab inside the two buttons while the menu is open. */
  function onDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab') return;
    const first = startRef.current;
    const last = backRef.current;
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      select('exit');
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      select('start');
    }
  }

  const className = `cabinet-menu cabinet-menu--${kind}${reducedDistortion ? ' cabinet-menu--reduced' : ' cabinet-menu--animated'}${retry ? ' cabinet-menu--retry' : ''}`;
  const startLabel = retry ? strings.retry : strings.start;

  return (
    <div className="modal-backdrop cabinet-menu-backdrop">
      <div className={className} role="dialog" aria-modal="true" aria-label={title} lang={language} translate="no" onKeyDown={onDialogKeyDown}>
        <AttractPreview kind={kind} animated={!reducedDistortion} hiScoreLabel={strings.hiScore} />
        {!compact && <p className="cabinet-menu__eyebrow">{strings.trapped(friend)}</p>}
        <p className="cabinet-menu__status">{statusLabel}</p>
        <p className="cabinet-menu__objective">{strings.objective[kind]}</p>
        {compact ? (
          <p className="cabinet-menu__controls cabinet-menu__controls--keys">
            {compact.controlKeys.map((entry) => (
              <span key={entry.keys} className="cabinet-menu__control">
                <kbd>{entry.keys}</kbd> {entry.action}
              </span>
            ))}
          </p>
        ) : (
          <p className="cabinet-menu__controls">{strings.controls[kind]}</p>
        )}
        {retry && (
          <p className="cabinet-menu__retry-line" role="status">
            {strings.retryLine}
          </p>
        )}
        <p className="cabinet-menu__note">{compact ? compact.startNote : strings.startNote}</p>
        <p className="cabinet-menu__tokens">{`\u25c9 ${strings.tokens(tokens)}`}</p>
        <div className="cabinet-menu__actions">
          <button
            type="button"
            className="cabinet-menu__btn cabinet-menu__btn--start"
            ref={startRef}
            aria-current={selected === 'start' ? 'true' : undefined}
            data-pressed={heldKey === 'enter' && selected === 'start' ? 'true' : undefined}
            onMouseEnter={() => setHoverKey('enter')}
            onMouseLeave={() => setHoverKey(null)}
            onFocus={() => select('start')}
            onClick={start}
          >
            <span className="cabinet-menu__cursor" aria-hidden="true">{'\u25b6'}</span>
            {startLabel}
          </button>
          <button
            type="button"
            className="cabinet-menu__btn cabinet-menu__btn--exit"
            ref={backRef}
            aria-current={selected === 'exit' ? 'true' : undefined}
            data-pressed={heldKey === 'enter' && selected === 'exit' ? 'true' : undefined}
            onMouseEnter={() => setHoverKey('esc')}
            onMouseLeave={() => setHoverKey(null)}
            onFocus={() => select('exit')}
            onClick={back}
          >
            <span className="cabinet-menu__cursor" aria-hidden="true">{'\u25b6'}</span>
            {strings.back}
          </button>
        </div>
        <div className="cabinet-menu__keycaps" aria-hidden="true">
          {(['arrows', 'letters', 'actions'] as const).map((group) => (
            <div key={group} className={`cabinet-menu__keygroup cabinet-menu__keygroup--${group}`}>
              {KEYCAPS.filter((cap) => cap.group === group).map((cap) => {
                const armed = (cap.id === 'enter' && selected === 'start') || (cap.id === 'esc' && selected === 'exit');
                return (
                  <span
                    key={cap.id}
                    className={`cabinet-menu__keycap cabinet-menu__keycap--${cap.id}`}
                    data-key={cap.id}
                    data-active={heldKey === cap.id || hoverKey === cap.id ? 'true' : undefined}
                    data-armed={armed ? 'true' : undefined}
                  >
                    {cap.label}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
        <p className="cabinet-menu__keys">{compact ? compact.keys : strings.keys}</p>
      </div>
    </div>
  );
}
