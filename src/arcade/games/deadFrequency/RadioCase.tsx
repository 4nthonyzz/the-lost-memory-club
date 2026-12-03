import type { CSSProperties, ReactNode } from 'react';
import { radioCssVars } from './cssVars';
import { DF_PRESENTATION_CONFIG } from './presentationConfig';
import { corruptionVarsFor, formatRound, formatScore } from './radioModel';

/**
 * DF Lost Signal radio case (Task 3.18, 3.25): a 16:9 pixel-art wooden case that scales with its width
 * (container query units, see `.df-radio` in `shared/arcade.css`). Grid areas: header over three
 * columns, then grille | bezel | side, then grille | row (the bottom row spans the center and right
 * columns, so it never reaches under the knob panel). Layout slots only: the header (antenna,
 * title, round and score), the speaker grille, and the `screen`, `knobPanel` and `buttonRow`
 * slots that the integration task fills with `CrtScreen`, `TuningKnob` and `PatternButtons`.
 * Per-round corruption is exposed as CSS custom properties. The palette, font sizes, padding and
 * grid proportions of `presentationConfig.ts` are set here as `--df-*` variables (`radioCssVars`).
 * The optional subtitle overlay is
 * absolutely positioned, hidden by default, and never shifts the layout.
 */

export interface RadioCaseProps {
  round: number;
  totalRounds?: number;
  score: number;
  reducedMotion?: boolean;
  reducedDistortion?: boolean;
  screen: ReactNode;
  knobPanel: ReactNode;
  buttonRow: ReactNode;
  /** Subtitle text. Shown only when `subtitlesEnabled` is true (default off). */
  subtitle?: string | null;
  subtitlesEnabled?: boolean;
  /** Language tag of the subtitle text. */
  subtitleLang?: string;
  /** Localized header words (default `ROUND` and `SCORE`). */
  roundLabel?: string;
  scoreLabel?: string;
}

export const RADIO_TITLE = 'DEAD FREQUENCY // THE LOST SIGNAL';

function Antenna() {
  return (
    <svg className="df-radio__antenna" viewBox="0 0 16 16" aria-hidden="true" focusable="false" shapeRendering="crispEdges" fill="currentColor">
      <rect x="7" y="3" width="2" height="2" />
      <rect x="7" y="5" width="2" height="1" />
      <rect x="6" y="6" width="1" height="3" />
      <rect x="9" y="6" width="1" height="3" />
      <rect x="5" y="9" width="1" height="3" />
      <rect x="10" y="9" width="1" height="3" />
      <rect x="4" y="12" width="1" height="2" />
      <rect x="11" y="12" width="1" height="2" />
      <rect x="7" y="9" width="2" height="1" />
      <rect x="5" y="14" width="6" height="1" />
      <rect x="3" y="1" width="1" height="3" />
      <rect x="12" y="1" width="1" height="3" />
      <rect x="1" y="2" width="1" height="1" />
      <rect x="14" y="2" width="1" height="1" />
    </svg>
  );
}

export function RadioCase(props: RadioCaseProps) {
  const total = props.totalRounds ?? 5;
  const vars = corruptionVarsFor(props.round, {
    reducedMotion: props.reducedMotion === true,
    reducedDistortion: props.reducedDistortion === true,
  }) as CSSProperties;
  const showSubtitle = props.subtitlesEnabled === true && props.subtitle !== null && props.subtitle !== undefined && props.subtitle !== '';

  return (
    <div
      className="df-radio"
      style={{ ...vars, ...radioCssVars(DF_PRESENTATION_CONFIG) } as CSSProperties}
      data-round={props.round}
      data-reduced-motion={props.reducedMotion === true}
      data-reduced-distortion={props.reducedDistortion === true}
    >
      <div className="df-radio__case">
        <header className="df-radio__header">
          <Antenna />
          <h2 className="df-radio__title">{RADIO_TITLE}</h2>
          <div className="df-radio__counter">
            <span>{formatRound(props.round, total).replace(/^ROUND/, props.roundLabel ?? 'ROUND')}</span>
            <span>{formatScore(props.score).replace(/^SCORE/, props.scoreLabel ?? 'SCORE')}</span>
          </div>
        </header>
        {/* Decorative speaker: slots, screws, dust and wear come from the grille texture (see `pixelTextures.ts`). */}
        <div className="df-radio__grille" aria-hidden="true" />
        <div className="df-radio__bezel">{props.screen}</div>
        <div className="df-radio__side">{props.knobPanel}</div>
        <div className="df-radio__row">{props.buttonRow}</div>
        <span className="df-radio__screw df-radio__screw--tl" aria-hidden="true" />
        <span className="df-radio__screw df-radio__screw--tr" aria-hidden="true" />
        <span className="df-radio__screw df-radio__screw--bl" aria-hidden="true" />
        <span className="df-radio__screw df-radio__screw--br" aria-hidden="true" />
        {showSubtitle ? (
          <p className="df-radio__subtitle" role="status" aria-live="polite" lang={props.subtitleLang}>
            {props.subtitle}
          </p>
        ) : null}
      </div>
    </div>
  );
}
