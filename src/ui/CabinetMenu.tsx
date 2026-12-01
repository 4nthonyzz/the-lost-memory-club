import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import './ui.css';
import { getFlowStrings, type ArcadeKind } from './flowStrings';
import type { Language } from './preferences';

export interface CabinetMenuProps {
  language: Language;
  /** Which cabinet this is. Selects the objective and controls summary. */
  kind: ArcadeKind;
  /** Cabinet title, from `cabinetLabel`. */
  title: string;
  /** Name of the trapped friend, from `friendForGame`. */
  friend: string;
  /** Rescue status text, from `cabinetStatusLabel`. */
  statusLabel: string;
  /** Tokens the player holds. Start spends one in the App's launch flow, not here. */
  tokens: number;
  reducedDistortion?: boolean;
  onStart: () => void;
  onBack: () => void;
}

/**
 * Pre-game retro CRT menu for one unlocked arcade cabinet. Purely presentational: the App owns the state,
 * the token spend and the launch. Start is focused on open, Enter activates the focused button natively,
 * and Escape is the same as Back. Start can fire only once per opening.
 */
export function CabinetMenu({ language, kind, title, friend, statusLabel, tokens, reducedDistortion = false, onStart, onBack }: CabinetMenuProps) {
  const strings = getFlowStrings(language).cabinetMenu;
  const startRef = useRef<HTMLButtonElement | null>(null);
  const backRef = useRef<HTMLButtonElement | null>(null);
  const settled = useRef(false);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  function start(): void {
    if (settled.current) return;
    settled.current = true;
    onStart();
  }

  function back(): void {
    if (settled.current) return;
    settled.current = true;
    onBack();
  }

  useEffect(() => {
    startRef.current?.focus();
  }, []);

  /* Escape works wherever focus is, because the world no longer has input while the menu is open. */
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || settled.current) return;
      event.preventDefault();
      settled.current = true;
      onBackRef.current();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  /* Keep Tab inside the two buttons while the menu is open. */
  function onDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab') return;
    const first = startRef.current;
    const last = backRef.current;
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const className = `cabinet-menu${reducedDistortion ? ' cabinet-menu--reduced' : ' cabinet-menu--animated'}`;

  return (
    <div className="modal-backdrop cabinet-menu-backdrop">
      <div className={className} role="dialog" aria-modal="true" aria-label={strings.dialog(title)} lang={language} translate="no" onKeyDown={onDialogKeyDown}>
        <p className="cabinet-menu__eyebrow">{strings.trapped(friend)}</p>
        <h2 className="cabinet-menu__title">{title}</h2>
        <p className="cabinet-menu__status">{statusLabel}</p>
        <p className="cabinet-menu__objective">{strings.objective[kind]}</p>
        <p className="cabinet-menu__controls">{strings.controls[kind]}</p>
        <p className="cabinet-menu__note">{strings.startNote}</p>
        <p className="cabinet-menu__tokens">{`\u25c9 ${strings.tokens(tokens)}`}</p>
        <div className="cabinet-menu__actions">
          <button type="button" ref={startRef} onClick={start}>
            {strings.start}
          </button>
          <button type="button" className="secondary" ref={backRef} onClick={back}>
            {strings.back}
          </button>
        </div>
        <p className="cabinet-menu__keys">{strings.keys}</p>
      </div>
    </div>
  );
}
