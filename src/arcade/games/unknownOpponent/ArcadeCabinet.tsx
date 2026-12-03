import type { ChangeEvent, ReactNode, Ref } from 'react';
import type { ArcadeSettings } from '../../shared/settings';
import './unknownOpponent.css';
import type { UoLanguage } from './languagePreference';
import { uoText } from './uoText';

export interface ArcadeCabinetProps {
  /** Only the two reduced-mode flags are read (they set the restrained scanlines of the screen). */
  settings: Pick<ArcadeSettings, 'reducedMotion' | 'reducedDistortion'>;
  /** Narrative language. */
  language: UoLanguage;
  /**
   * Language selector handler. When omitted, the selector is not rendered: the integrated LAST EXIT takes its
   * language from the application preferences and keeps no second language setting.
   */
  onLanguageChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
  /** The cabinet root. The view sets the `--uo-corruption` custom property on it (lighting only). */
  rootRef?: Ref<HTMLDivElement>;
  /** The control panel. Below the screen in the stacked layout, split into two side wings in the wide layout. */
  panel: ReactNode;
  /** True while the cabinet is expanded (browser fullscreen or the CSS fallback). Drives the toggle's state only. */
  expanded?: boolean;
  /** Toggles the expanded view. When omitted, the EXPAND button is not shown. */
  onToggleExpanded?: () => void;
  /** The screen content (the arena canvas). */
  children: ReactNode;
}

/**
 * Original late-1990s arcade cabinet for LAST EXIT (UNKNOWN OPPONENT): a dark frame, a one-line header (marquee, small
 * Midnight Rentals branding, optional language selector, EXPAND toggle), a recessed screen bezel with restrained
 * scanlines (a local CRT wrapper, so the reduced modes apply), and the control panel slot. Presentation only: it
 * holds no game state and no input logic.
 *
 * Layout: styles live in `unknownOpponent.css` under `.arcade-uo-cabinet` only. Two layouts exist, chosen by the
 * view through `data-layout` on the `.arcade-uo` container: "stacked" (the panel below the screen) and "wings"
 * (joystick left, buttons right, the screen between them).
 */
export function ArcadeCabinet({
  settings,
  language,
  onLanguageChange,
  rootRef,
  panel,
  expanded = false,
  onToggleExpanded,
  children,
}: ArcadeCabinetProps) {
  const tx = uoText(language);
  const crt = ['arcade-uo-crt', 'arcade-uo-cabinet__screen'];
  if (settings.reducedMotion) crt.push('arcade-uo-crt--reduced-motion');
  if (settings.reducedDistortion) crt.push('arcade-uo-crt--reduced-distortion');
  const expandLabel = language === 'es' ? (expanded ? 'Salir de la vista ampliada' : 'Ampliar recreativa') : expanded ? 'Exit expanded view' : 'Expand cabinet';
  const expandText = language === 'es' ? (expanded ? 'SALIR' : 'AMPLIAR') : expanded ? 'EXIT' : 'EXPAND';
  return (
    <div
      ref={rootRef}
      className={settings.reducedMotion ? 'arcade-uo-cabinet arcade-uo-cabinet--reduced-motion' : 'arcade-uo-cabinet'}
    >
      <div className="arcade-uo-cabinet__header">
        <h2 className="arcade-uo-cabinet__marquee" translate="no">
          {tx.title}
        </h2>
        <span className="arcade-uo-cabinet__brand">Midnight Rentals</span>
        {onLanguageChange !== undefined && (
          <label className="arcade-uo-cabinet__lang">
            <span>Language</span>
            <select value={language} onChange={onLanguageChange} aria-label="Language">
              <option value="en">English</option>
              <option value="es">Español</option>
            </select>
          </label>
        )}
        {onToggleExpanded !== undefined && (
          <button
            type="button"
            className="arcade-uo-cabinet__expand"
            aria-pressed={expanded}
            aria-label={expandLabel}
            onClick={onToggleExpanded}
          >
            {expandText}
          </button>
        )}
      </div>
      <div className="arcade-uo-cabinet__bezel">
        <div className={crt.join(' ')}>
          <div className="arcade-uo-crt__content">{children}</div>
          <div className="arcade-uo-crt__layer arcade-uo-crt__scanlines" aria-hidden="true" />
          <div className="arcade-uo-crt__layer arcade-uo-crt__vignette" aria-hidden="true" />
          <div className="arcade-uo-crt__layer arcade-uo-crt__glow" aria-hidden="true" />
        </div>
      </div>
      {panel}
    </div>
  );
}
