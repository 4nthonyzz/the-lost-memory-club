import { useEffect, useRef, type PointerEvent } from 'react';
import type { ControlAction, JoystickZone } from './controlInput';
import type { UoLanguage } from './languagePreference';
import { uoText } from './uoText';
import {
  JOYSTICK_KEY_LABELS,
  PANEL_BUTTONS,
  createPointerOwnership,
  joystickActionChanges,
  joystickZoneFromPoint,
  zoneFromPressed,
  type ButtonMarker,
  type PanelButton,
  type PanelControlId,
  type PointerOwnership,
} from './controlPanelModel';

export interface ControlPanelProps {
  /** Merged held state (keyboard and pointer), so keyboard presses move the joystick and press the buttons. */
  pressed: Readonly<Record<ControlAction, boolean>>;
  /** Sets one action of the pointer source. The owner (the controller) merges it with the keyboard source. */
  onAction: (action: ControlAction, down: boolean) => void;
  /** Language of the visible names and accessible labels. Default English. */
  language?: UoLanguage;
}

const JOYSTICK_ACTIONS: readonly ControlAction[] = ['left', 'right', 'jump'];

/** Shape markers, so the buttons differ by shape and label and not by color alone. */
function Marker({ marker }: { marker: ButtonMarker }) {
  return (
    <svg className="arcade-uo-cabinet__marker" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {marker === 'circle' ? (
        <circle cx="12" cy="12" r="9" />
      ) : marker === 'square' ? (
        <rect x="3.5" y="3.5" width="17" height="17" rx="1.5" />
      ) : (
        <path d="M12 2.5 L20.5 5.5 V12 C20.5 17 16.5 20.5 12 22 C7.5 20.5 3.5 17 3.5 12 V5.5 Z" />
      )}
    </svg>
  );
}

function capture(event: PointerEvent<HTMLElement>): void {
  try {
    event.currentTarget.setPointerCapture(event.pointerId);
  } catch {
    // Capture is an improvement only. Without it, pointerup outside the control is still handled by the browser.
  }
}

/** Only the primary button of a mouse starts an interaction. Touch and pen have `button === 0`. */
function isPrimary(event: PointerEvent<HTMLElement>): boolean {
  return event.pointerType !== 'mouse' || event.button === 0;
}

/**
 * Control panel of the Unknown Opponent cabinet: a red ball-top joystick (A, D and W for jump) and three buttons:
 * QUICK (J, circle), HEAVY (K, square) and BLOCK (L, shield).
 *
 * Input: pointer only. The panel captures the pointer on pointerdown and releases its control on pointerup,
 * pointercancel and lostpointercapture, and on unmount. It reports actions through `onAction` (the pointer source of
 * the merged control input) and never dispatches a keyboard event. Attacks stay edge-triggered inside the engine,
 * so holding QUICK or HEAVY does not repeat the attack, and BLOCK is held while the pointer holds it.
 *
 * Display: everything comes from `pressed`, the merged held state, so a keyboard press moves the joystick and
 * presses the button in the same way. The joystick has discrete positions (`data-zone`) and returns to neutral
 * when the held state ends.
 *
 * Keyboard: the controls are additional input. They are not tab stops (`tabIndex=-1`) and pointerdown does not move
 * focus, so the panel never steals the game keys from the view container. Every control has a visible key label and
 * an accessible name.
 *
 * Layout (presentation only, no markup or handler differences): in the stacked layout the panel is one flex row
 * below the screen. In the wide "wings" layout the CSS gives the panel wrapper `display: contents`, so the joystick
 * becomes the left wing and the button column the right wing of the cabinet grid. All handlers, pointer capture and
 * accessible names stay on the same elements in both layouts.
 */
export function ControlPanel({ pressed, onAction, language = 'en' }: ControlPanelProps) {
  const tx = uoText(language);
  const ownershipRef = useRef<PointerOwnership | null>(null);
  if (ownershipRef.current === null) ownershipRef.current = createPointerOwnership();
  const ownership = ownershipRef.current;
  const zoneRef = useRef<JoystickZone>('neutral');
  const onActionRef = useRef(onAction);
  useEffect(() => {
    onActionRef.current = onAction;
  });

  const act = (action: ControlAction, down: boolean): void => onActionRef.current(action, down);

  // Release everything this panel holds when it unmounts (retry or exit).
  useEffect(
    () => () => {
      const held: readonly PanelControlId[] = ownership.releaseAll();
      for (const control of held) {
        if (control === 'joystick') for (const a of JOYSTICK_ACTIONS) onActionRef.current(a, false);
        else onActionRef.current(control, false);
      }
      zoneRef.current = 'neutral';
    },
    [ownership],
  );

  const applyZone = (next: JoystickZone): void => {
    for (const change of joystickActionChanges(zoneRef.current, next)) act(change.action, change.down);
    zoneRef.current = next;
  };
  const zoneOf = (event: PointerEvent<HTMLElement>): JoystickZone =>
    joystickZoneFromPoint(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());

  const stickDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (!isPrimary(event)) return;
    event.preventDefault();
    ownership.claim('joystick', event.pointerId);
    capture(event);
    // Start from a clean joystick, so a release that was lost earlier can never leave a stale direction.
    for (const a of JOYSTICK_ACTIONS) act(a, false);
    zoneRef.current = 'neutral';
    applyZone(zoneOf(event));
  };
  const stickMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (!ownership.isOwner('joystick', event.pointerId)) return;
    applyZone(zoneOf(event));
  };
  const stickRelease = (event: PointerEvent<HTMLDivElement>): void => {
    if (!ownership.release('joystick', event.pointerId)) return;
    applyZone('neutral');
  };

  const buttonDown =
    (button: PanelButton) =>
    (event: PointerEvent<HTMLButtonElement>): void => {
      if (!isPrimary(event)) return;
      event.preventDefault(); // Keeps keyboard focus where it is.
      ownership.claim(button.action, event.pointerId);
      capture(event);
      act(button.action, true);
    };
  const buttonRelease =
    (button: PanelButton) =>
    (event: PointerEvent<HTMLButtonElement>): void => {
      if (!ownership.release(button.action, event.pointerId)) return;
      act(button.action, false);
    };

  const zone = zoneFromPressed(pressed);

  return (
    <div className="arcade-uo-cabinet__panel" role="group" aria-label={tx.controlPanel}>
      <div
        className="arcade-uo-cabinet__stick"
        role="group"
        aria-label={tx.joystick}
        data-zone={zone}
        onPointerDown={stickDown}
        onPointerMove={stickMove}
        onPointerUp={stickRelease}
        onPointerCancel={stickRelease}
        onLostPointerCapture={stickRelease}
        onContextMenu={(event) => event.preventDefault()}
      >
        <span className="arcade-uo-cabinet__stick-key arcade-uo-cabinet__stick-key--up" aria-hidden="true">
          {JOYSTICK_KEY_LABELS.up}
        </span>
        <span className="arcade-uo-cabinet__stick-key arcade-uo-cabinet__stick-key--left" aria-hidden="true">
          {JOYSTICK_KEY_LABELS.left}
        </span>
        <span className="arcade-uo-cabinet__stick-key arcade-uo-cabinet__stick-key--right" aria-hidden="true">
          {JOYSTICK_KEY_LABELS.right}
        </span>
        <span className="arcade-uo-cabinet__stick-well" aria-hidden="true" />
        <span className="arcade-uo-cabinet__stick-lever" aria-hidden="true">
          <span className="arcade-uo-cabinet__stick-shaft" />
          <span className="arcade-uo-cabinet__stick-ball" />
        </span>
      </div>
      <div className="arcade-uo-cabinet__buttons">
        {PANEL_BUTTONS.map((button) => (
          <button
            key={button.action}
            type="button"
            className={`arcade-uo-cabinet__button arcade-uo-cabinet__button--${button.action}`}
            tabIndex={-1}
            aria-label={tx.buttons[button.action as 'quick' | 'heavy' | 'block'].aria}
            aria-pressed={pressed[button.action]}
            data-action={button.action}
            data-marker={button.marker}
            onPointerDown={buttonDown(button)}
            onPointerUp={buttonRelease(button)}
            onPointerCancel={buttonRelease(button)}
            onLostPointerCapture={buttonRelease(button)}
            onContextMenu={(event) => event.preventDefault()}
          >
            <span className="arcade-uo-cabinet__cap" aria-hidden="true">
              <Marker marker={button.marker} />
              <span className="arcade-uo-cabinet__cap-key">{button.key}</span>
            </span>
            <span className="arcade-uo-cabinet__button-name" aria-hidden="true">
              {tx.buttons[button.action as 'quick' | 'heavy' | 'block'].name}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
