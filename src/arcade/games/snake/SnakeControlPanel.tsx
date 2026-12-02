import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import type { Dir } from './config';
import {
  STICK_PADS,
  mergeTilt,
  tiltFromOffset,
  turnForTiltChange,
  type StickTilt,
} from './snakePresentation';
import { snakeTextFor, type SnakeLanguage } from './snakeText';
import './snakeCabinet.css';

export interface SnakeControlPanelProps {
  /** Language of the accessible names and the plate. Default English. */
  language?: SnakeLanguage;
  /** Tilt shown for the held keyboard keys (the keyboard stays the primary control). */
  keyTilt: StickTilt;
  /**
   * Asks for a turn. The owner feeds it to the same controller path as a key press
   * (`SnakeController.input`), so the engine's reversal rules and input queue still decide.
   */
  onTurn: (dir: Dir) => void;
  /** Same action as the Enter key. */
  onStart: () => void;
  /** Moves keyboard focus back to the game container, so the game keys keep working. */
  refocus: () => void;
  /** Extra control shown next to START (the finale Skip button). */
  extra?: ReactNode;
  /**
   * Shows the START button and the "START: ENTER" plate. False when the host already started the run (its own
   * menu), so the cabinet has no button that does nothing. The plate then shows the movement keys only. Default true.
   */
  showStart?: boolean;
}

function capture(event: PointerEvent<HTMLElement>): void {
  try {
    event.currentTarget.setPointerCapture(event.pointerId);
  } catch {
    // Capture only improves tracking outside the control. Without it the release is still handled.
  }
}

/** Only the primary button of a mouse starts an interaction. Touch and pen have `button === 0`. */
function isPrimary(event: PointerEvent<HTMLElement>): boolean {
  return event.pointerType !== 'mouse' || event.button === 0;
}

/**
 * Control panel of the SNAKE.EXE cabinet: a 4-way ball-top joystick and a START button.
 *
 * Input: pointer input only adds a direction request (`onTurn`) when the pointer tilts the stick to a
 * new direction, or presses a direction pad, and a START request (`onStart`). The panel never builds a
 * keyboard event and never touches the engine, the queue or the reversal rules.
 * The pointer is captured on pointerdown and released on pointerup, pointercancel and
 * lostpointercapture. Holding the stick in one direction asks once, like a key press without repeat.
 *
 * Display: the stick shows the pointer tilt, or else the tilt of the held keys (`keyTilt`), in four
 * directions only. Nothing animates when reduced motion is on (see the CSS).
 *
 * Keyboard and focus: every control has `tabIndex=-1` and pointerdown calls `preventDefault`, then
 * `refocus`, so the panel never keeps focus and the game keys keep working after a click. Controls have
 * accessible names ("Joystick", "Up", "Down", "Left", "Right", "Start"). Escape is handled by the shell.
 */
export function SnakeControlPanel({ language, keyTilt, onTurn, onStart, refocus, extra, showStart = true }: SnakeControlPanelProps) {
  const text = snakeTextFor(language).cabinet;
  const [pointerTilt, setPointerTilt] = useState<StickTilt>('neutral');
  const [startDown, setStartDown] = useState(false);
  const ownerRef = useRef<number | null>(null);
  const tiltRef = useRef<StickTilt>('neutral');

  const applyTilt = (next: StickTilt): void => {
    const turn = turnForTiltChange(tiltRef.current, next);
    tiltRef.current = next;
    setPointerTilt(next);
    if (turn !== null) onTurn(turn);
  };
  const release = (): void => {
    ownerRef.current = null;
    tiltRef.current = 'neutral';
    setPointerTilt('neutral');
  };

  const zoneOf = (event: PointerEvent<HTMLElement>): StickTilt => {
    const rect = event.currentTarget.getBoundingClientRect();
    const radius = Math.min(rect.width, rect.height) / 2;
    return tiltFromOffset(event.clientX - (rect.left + rect.width / 2), event.clientY - (rect.top + rect.height / 2), radius);
  };

  const stickDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (!isPrimary(event)) return;
    event.preventDefault();
    ownerRef.current = event.pointerId;
    capture(event);
    refocus();
    tiltRef.current = 'neutral';
    applyTilt(zoneOf(event));
  };
  const stickMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (ownerRef.current !== event.pointerId) return;
    applyTilt(zoneOf(event));
  };
  const stickRelease = (event: PointerEvent<HTMLDivElement>): void => {
    if (ownerRef.current !== event.pointerId) return;
    release();
  };

  const padDown =
    (dir: Dir) =>
    (event: PointerEvent<HTMLButtonElement>): void => {
      if (!isPrimary(event)) return;
      event.preventDefault();
      ownerRef.current = event.pointerId;
      capture(event);
      refocus();
      tiltRef.current = 'neutral';
      applyTilt(dir);
    };
  const padRelease = (event: PointerEvent<HTMLButtonElement>): void => {
    if (ownerRef.current !== event.pointerId) return;
    release();
  };

  const tilt = mergeTilt(pointerTilt, keyTilt);

  return (
    <div className="snake-cabinet__panel" role="group" aria-label={text.panelLabel}>
      <div className="snake-cabinet__stick" role="group" aria-label={text.joystickLabel} data-tilt={tilt}>
        {STICK_PADS.map((pad) => (
          <button
            key={pad.dir}
            type="button"
            className={`snake-cabinet__pad snake-cabinet__pad--${pad.dir}`}
            tabIndex={-1}
            aria-label={text.pads[pad.dir]}
            data-active={tilt === pad.dir}
            onPointerDown={padDown(pad.dir)}
            onPointerUp={padRelease}
            onPointerCancel={padRelease}
            onLostPointerCapture={padRelease}
            onClick={(event) => {
              // A click without a pointer (detail 0, for example from assistive technology) asks once.
              if (event.detail === 0) {
                refocus();
                onTurn(pad.dir);
              }
            }}
            onContextMenu={(event) => event.preventDefault()}
          >
            <span className="snake-cabinet__pad-arrow" aria-hidden="true" />
          </button>
        ))}
        <div
          className="snake-cabinet__stick-base"
          onPointerDown={stickDown}
          onPointerMove={stickMove}
          onPointerUp={stickRelease}
          onPointerCancel={stickRelease}
          onLostPointerCapture={stickRelease}
          onContextMenu={(event) => event.preventDefault()}
        >
          <span className="snake-cabinet__stick-well" aria-hidden="true" />
          <span className="snake-cabinet__stick-lever" aria-hidden="true">
            <span className="snake-cabinet__stick-shaft" />
            <span className="snake-cabinet__stick-ball" />
          </span>
        </div>
      </div>

      <div className="snake-cabinet__start-area">
        {showStart ? <button
          type="button"
          className="snake-cabinet__start"
          tabIndex={-1}
          aria-label={text.startLabel}
          aria-keyshortcuts="Enter"
          data-pressed={startDown}
          onPointerDown={(event) => {
            if (!isPrimary(event)) return;
            event.preventDefault(); // Keeps keyboard focus where it is.
            refocus();
            setStartDown(true);
          }}
          onPointerUp={() => setStartDown(false)}
          onPointerCancel={() => setStartDown(false)}
          onPointerLeave={() => setStartDown(false)}
          onClick={() => {
            refocus();
            onStart();
          }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <span className="snake-cabinet__start-lamp" aria-hidden="true" />
          <span className="snake-cabinet__start-text" aria-hidden="true">
            {text.startLabel.toUpperCase()}
          </span>
        </button> : null}
        <p className="snake-cabinet__plate" aria-hidden="true">
          {showStart ? text.keysPlate : text.keysPlateMoveOnly}
        </p>
        {extra}
      </div>
    </div>
  );
}
