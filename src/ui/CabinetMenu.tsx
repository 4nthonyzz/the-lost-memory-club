import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import './ui.css';
import { CabinetEmblem } from './CabinetEmblem';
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

/**
 * Pre-game retro CRT arcade title screen for one unlocked cabinet. Purely presentational: the App owns the
 * state, the token spend and the launch. START (or RETRY) is selected on open. Up/Down and W/S move the
 * selection and wrap around between the two buttons. Enter or Space activates the selected button, and
 * Escape is the same as EXIT. The first activation wins, so the launch can fire only once per opening.
 */
export function CabinetMenu({ language, kind, title, friend, statusLabel, tokens, retry = false, reducedDistortion = false, onStart, onBack }: CabinetMenuProps) {
  const strings = getFlowStrings(language).cabinetMenu;
  const [selected, setSelected] = useState<MenuButton>('start');
  const selectedRef = useRef<MenuButton>('start');
  const startRef = useRef<HTMLButtonElement | null>(null);
  const backRef = useRef<HTMLButtonElement | null>(null);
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
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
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
      <div className={className} role="dialog" aria-modal="true" aria-label={strings.dialog(title)} lang={language} translate="no" onKeyDown={onDialogKeyDown}>
        <CabinetEmblem kind={kind} />
        <p className="cabinet-menu__eyebrow">{strings.trapped(friend)}</p>
        <h2 className="cabinet-menu__title">{title}</h2>
        <p className="cabinet-menu__status">{statusLabel}</p>
        <p className="cabinet-menu__objective">{strings.objective[kind]}</p>
        <p className="cabinet-menu__controls">{strings.controls[kind]}</p>
        {retry && (
          <p className="cabinet-menu__retry-line" role="status">
            {strings.retryLine}
          </p>
        )}
        <p className="cabinet-menu__note">{strings.startNote}</p>
        <p className="cabinet-menu__tokens">{`\u25c9 ${strings.tokens(tokens)}`}</p>
        <div className="cabinet-menu__actions">
          <button
            type="button"
            className="cabinet-menu__btn cabinet-menu__btn--start"
            ref={startRef}
            aria-current={selected === 'start' ? 'true' : undefined}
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
            onFocus={() => select('exit')}
            onClick={back}
          >
            <span className="cabinet-menu__cursor" aria-hidden="true">{'\u25b6'}</span>
            {strings.back}
          </button>
        </div>
        <p className="cabinet-menu__keys">{strings.keys}</p>
      </div>
    </div>
  );
}
