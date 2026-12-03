import type { CSSProperties, ReactElement } from 'react';
import { buttonCssVars } from './cssVars';
import type { Language } from './dialogue';
import type { DfButtonState, DfIconId } from './presentationConfig';
import { DF_PRESENTATION_CONFIG } from './presentationConfig';
import type { LedState } from './radioModel';

/**
 * DF Lost Signal pattern buttons (Task 3.18, icons and states redrawn in 3.25): four square beige
 * plastic buttons with crisp 32-unit SVG icons (ECG line, bell, beep dot with waves, music note), a
 * status LED, and BORRAR / REPETIR / TRANSMITIR keys. Props-driven, no listeners, no audio. Buttons
 * use `aria-disabled` (not `disabled`) so a focused button never loses focus.
 *
 * States: normal (beige relief), pressed (shifted by `buttons.pressShift` art pixels, less shadow),
 * lit (phosphor green background, dark icon) and disabled (dimmed, icon still recognizable). There is
 * no false activation state.
 */

/** Stroke width of the line icons, in the 32-unit icon box. */
const ICON_STROKE = 2.6;

/**
 * Icon geometry in a 32 x 32 box. Each glyph fills the box; the svg element is sized to
 * `buttons.iconCoverage` of the pad's inner surface by CSS.
 */
export function PadIcon(props: { icon: DfIconId }) {
  let shape: ReactElement;
  switch (props.icon) {
    case 'heartbeat':
      // ECG line: flat run, small bump, tall spike, dip, flat run.
      shape = (
        <polyline
          points="1,17 8,17 10,13 12,17 14,17 17,4 21,28 24,17 31,17"
          fill="none"
          stroke="currentColor"
          strokeWidth={ICON_STROKE}
          strokeLinejoin="miter"
          strokeLinecap="butt"
        />
      );
      break;
    case 'bell':
      // Chamfered bell silhouette and a clapper below it.
      shape = (
        <>
          <polygon points="14,3 18,3 18,5 22,7 24,11 24,19 26,22 28,24 28,26 4,26 4,24 6,22 8,19 8,11 10,7 14,5" fill="currentColor" />
          <polygon points="12,28 20,28 19,31 13,31" fill="currentColor" />
        </>
      );
      break;
    case 'beep':
      // Center dot with two sound-wave arcs on each side.
      shape = (
        <>
          <circle cx="16" cy="16" r="3.2" fill="currentColor" />
          <g fill="none" stroke="currentColor" strokeWidth={ICON_STROKE} strokeLinecap="butt">
            <path d="M10.34 10.34A8 8 0 0 0 10.34 21.66" />
            <path d="M21.66 10.34A8 8 0 0 1 21.66 21.66" />
            <path d="M6.81 6.81A13 13 0 0 0 6.81 25.19" />
            <path d="M25.19 6.81A13 13 0 0 1 25.19 25.19" />
          </g>
        </>
      );
      break;
    case 'melody':
      // Beamed pair of notes.
      shape = (
        <>
          <ellipse cx="9" cy="25" rx="4.6" ry="3.4" fill="currentColor" />
          <ellipse cx="21" cy="22" rx="4.6" ry="3.4" fill="currentColor" />
          <rect x="11.6" y="7" width="2.6" height="18" fill="currentColor" />
          <rect x="23.6" y="4" width="2.6" height="18" fill="currentColor" />
          <polygon points="11.6,7 26.2,3 26.2,9 11.6,13" fill="currentColor" />
        </>
      );
      break;
  }
  return (
    <svg
      viewBox="0 0 32 32"
      className="df-radio__icon"
      data-shape={props.icon}
      aria-hidden="true"
      focusable="false"
      shapeRendering="crispEdges"
    >
      {shape}
    </svg>
  );
}

/** The pad state that is drawn: the legacy `falseActivation` name is drawn as `normal`. */
export function drawnPadState(state: DfButtonState): Exclude<DfButtonState, 'falseActivation'> {
  return state === 'falseActivation' ? 'normal' : state;
}

/** Accessible name of a pad: the icon name plus a short state word while pressed or lit. */
export function padAriaLabel(icon: DfIconId, state: DfButtonState, language: Language): string {
  const b = DF_PRESENTATION_CONFIG.buttons;
  const drawn = drawnPadState(state);
  const word = drawn === 'pressed' ? b.stateNames[language].pressed : drawn === 'lit' ? b.stateNames[language].lit : '';
  return `${b.names[language][icon]}${word}`;
}

export interface PatternButtonsProps {
  /** One state per button, in the order heart, diamond, circle, note. Use `buttonStateFor`. */
  states: readonly DfButtonState[];
  led: LedState;
  /** Press of button `index` (0..3). Ignored while that button is disabled. */
  onPress: (index: number) => void;
  onRepeat: () => void;
  onTransmit: () => void;
  /** Optional small clear key (the engine supports a `clear` input). Hidden when omitted. */
  onClear?: () => void;
  repeatDisabled?: boolean;
  transmitDisabled?: boolean;
  clearDisabled?: boolean;
  reducedMotion?: boolean;
  /** Explicit labels. They win over the language. */
  labels?: { readonly repeat: string; readonly transmit: string };
  /**
   * Language of the on-device REPEAT / TRANSMIT labels: `buttons.labels` (Spanish) for 'es',
   * `buttons.labelsEn` for 'en'. Defaults to `narrative.defaultLanguage`.
   */
  language?: Language;
  /** Localized clear key label. Default `CLEAR_LABEL`. */
  clearLabel?: string;
}

export const CLEAR_LABEL = 'BORRAR';

export function PatternButtons(props: PatternButtonsProps) {
  const cfg = DF_PRESENTATION_CONFIG.buttons;
  const language = props.language ?? DF_PRESENTATION_CONFIG.narrative.defaultLanguage;
  const labels = props.labels ?? (language === 'en' ? cfg.labelsEn : cfg.labels);
  const motion = props.reducedMotion === true ? 'reduced' : 'full';

  return (
    <div
      className="df-radio__buttons"
      role="group"
      aria-label="Signal buttons"
      data-motion={motion}
      style={buttonCssVars(DF_PRESENTATION_CONFIG) as CSSProperties}
    >
      <div className="df-radio__pads">
        {cfg.icons.map((icon, index) => {
          const state = drawnPadState(props.states[index] ?? 'normal');
          const disabled = state === 'disabled';
          return (
            <button
              key={icon}
              type="button"
              className="df-radio__pad"
              data-state={state}
              data-icon={icon}
              aria-disabled={disabled}
              aria-pressed={state === 'pressed' ? true : undefined}
              aria-label={padAriaLabel(icon, state, language)}
              onClick={() => {
                if (!disabled) props.onPress(index);
              }}
            >
              <PadIcon icon={icon} />
            </button>
          );
        })}
      </div>
      <span className="df-radio__led" data-led={props.led} role="img" aria-label={`Signal light: ${props.led}`} />
      <div className="df-radio__keys">
        {props.onClear !== undefined ? (
          <button
            type="button"
            className="df-radio__key df-radio__key--clear"
            aria-disabled={props.clearDisabled === true}
            onClick={() => {
              if (props.clearDisabled !== true) props.onClear?.();
            }}
          >
            {props.clearLabel ?? CLEAR_LABEL}
          </button>
        ) : null}
        <button
          type="button"
          className="df-radio__key df-radio__key--repeat"
          aria-disabled={props.repeatDisabled === true}
          onClick={() => {
            if (props.repeatDisabled !== true) props.onRepeat();
          }}
        >
          {labels.repeat}
        </button>
        <button
          type="button"
          className="df-radio__key df-radio__key--transmit"
          aria-disabled={props.transmitDisabled === true}
          onClick={() => {
            if (props.transmitDisabled !== true) props.onTransmit();
          }}
        >
          {labels.transmit}
        </button>
      </div>
    </div>
  );
}
