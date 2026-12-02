import type { ReactNode } from 'react';
import type { ArcadeSettings } from '../../shared/settings';
import { snakeTextFor, type SnakeLanguage } from './snakeText';
import './snakeCabinet.css';

export interface SnakeCabinetProps {
  /** Language of the marquee text. Default English. */
  language?: SnakeLanguage;
  /** Only the two reduced-mode flags are read. They select the static or lighter screen effects. */
  settings: Pick<ArcadeSettings, 'reducedMotion' | 'reducedDistortion'>;
  /** The HUD canvas. It sits above the board, outside every screen effect. */
  hud: ReactNode;
  /** The board canvas. The screen effect layers cover only this element. */
  board: ReactNode;
  /**
   * Optional transparent canvas for the overlay text (ready, paused, won, lost, finale). It is
   * placed over the board and above every screen effect layer, so the text is never covered.
   */
  text?: ReactNode;
  /** The control panel below the screen. */
  panel: ReactNode;
}

const SCREWS = ['tl', 'tr', 'bl', 'br'] as const;

/**
 * Original late-1970s/early-1980s arcade cabinet for SNAKE.EXE: an aged frame of dark painted metal
 * with chipped corners, scratches and screws, a lit marquee ("SNAKE.EXE", "THE HUNGRY TAPE"), a thick
 * bezel around the screen, and the control panel below. No third-party branding or design is used.
 *
 * Presentation only: no game state and no input logic. The frame decoration (screws, scratches,
 * chips) lives in the cabinet padding and in the background of the cabinet element, so it never
 * overlaps the screen. The CRT layers (scanlines, glow, vignette, static noise, curvature) are
 * aria-hidden, ignore the pointer and cover only the board, never the HUD canvas or the overlay
 * text canvas (which is drawn above them). Styles are in
 * `snakeCabinet.css` and are all scoped under `.snake-cabinet`.
 */
export function SnakeCabinet({ language, settings, hud, board, text, panel }: SnakeCabinetProps) {
  const cabinetText = snakeTextFor(language).cabinet;
  const classes = ['snake-cabinet'];
  if (settings.reducedMotion) classes.push('snake-cabinet--reduced-motion');
  if (settings.reducedDistortion) classes.push('snake-cabinet--reduced-distortion');

  return (
    <div className={classes.join(' ')}>
      {SCREWS.map((place) => (
        <span key={place} className={`snake-cabinet__screw snake-cabinet__screw--${place}`} aria-hidden="true" />
      ))}
      <header className="snake-cabinet__marquee-box">
        <h2 className="snake-cabinet__marquee" translate="no">{cabinetText.marquee}</h2>
        <p className="snake-cabinet__subtitle">{cabinetText.subtitle}</p>
      </header>
      <div className="snake-cabinet__bezel">
        <div className="snake-cabinet__screen">
          {hud}
          <div className="snake-cabinet__board">
            {board}
            <div className="snake-cabinet__fx snake-cabinet__fx--noise" aria-hidden="true" />
            <div className="snake-cabinet__fx snake-cabinet__fx--scanlines" aria-hidden="true" />
            <div className="snake-cabinet__fx snake-cabinet__fx--glow" aria-hidden="true" />
            <div className="snake-cabinet__fx snake-cabinet__fx--vignette" aria-hidden="true" />
            <div className="snake-cabinet__fx snake-cabinet__fx--curve" aria-hidden="true" />
            {text}
          </div>
        </div>
      </div>
      {panel}
    </div>
  );
}
