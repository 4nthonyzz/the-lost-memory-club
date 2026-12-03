import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { knobCssVars } from './cssVars';
import {
  angleOf,
  beginKnobDrag,
  dragAngleToDelta,
  keyboardStep,
  knobRotationFor,
  TUNER_MAX,
  TUNER_MIN,
  type KnobDrag,
} from './knobModel';
import { mixHex } from './pixelTextures';
import { DF_PRESENTATION_CONFIG } from './presentationConfig';

/**
 * DF Lost Signal tuning knob (Task 3.18; SVG redrawn in 3.25, interaction logic unchanged): an amber
 * frequency plate above an aged-brass SVG knob. The rotor (dark ring, `knob.grips` grips, face,
 * scratches, beige indicator) turns with the tuner value; the outer frequency marks and the light
 * (highlight top left, shadow bottom right) stay fixed. Props-driven; it never touches the engine, storage or window.
 * Pointer drag uses pointer capture, released on pointerup, pointercancel and lostpointercapture.
 * Pointer down only sets the reference angle (no jump). The plate shows the CURRENT tuning only
 * and carries no direction arrows.
 */

export interface TuningKnobProps {
  /** Tuner value 0..100. */
  tuned: number;
  /** Tuned frequency text for the plate, for example '103.8'. */
  mhzText: string;
  /** Called with a tuner delta (drag or keyboard). The owner applies it to the engine. */
  onTune: (delta: number) => void;
  /** True outside the tuning phase: no drag, no keys. */
  disabled?: boolean;
  /** On-device label under the knob. */
  label?: string;
  /** Accessible name of the slider. */
  ariaLabel?: string;
}

export const KNOB_LABEL = 'SINTON\u00CDA';

const RAD_TO_DEG = 180 / Math.PI;

function polar(angleDeg: number, radius: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: 50 + Math.sin(rad) * radius, y: 50 - Math.cos(rad) * radius };
}

/** SVG arc path of radius `radius` between two angles (0 = up, clockwise), drawn clockwise. */
function arc(fromDeg: number, toDeg: number, radius: number): string {
  const a = polar(fromDeg, radius);
  const b = polar(toDeg, radius);
  return `M${a.x.toFixed(2)} ${a.y.toFixed(2)}A${radius} ${radius} 0 0 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

export function TuningKnob(props: TuningKnobProps) {
  const { tuned, mhzText, onTune, disabled = false, label = KNOB_LABEL, ariaLabel = 'Sintonía' } = props;
  const cfg = DF_PRESENTATION_CONFIG;
  const faceRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<KnobDrag | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const onTuneRef = useRef(onTune);
  onTuneRef.current = onTune;

  // Leaving the tuning phase ends any drag; the capture is released by the browser on disable.
  useEffect(() => {
    if (disabled) {
      dragRef.current = null;
      pointerIdRef.current = null;
    }
  }, [disabled]);

  const centerOf = (): { cx: number; cy: number } | null => {
    const el = faceRef.current;
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  };

  const endDrag = (): void => {
    dragRef.current = null;
    pointerIdRef.current = null;
  };

  const releaseCapture = (event: PointerEvent<HTMLDivElement>): void => {
    const el = event.currentTarget;
    if (pointerIdRef.current !== null && typeof el.hasPointerCapture === 'function' && el.hasPointerCapture(pointerIdRef.current)) {
      el.releasePointerCapture(pointerIdRef.current);
    }
    endDrag();
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (disabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const c = centerOf();
    if (c === null) return;
    event.currentTarget.focus({ preventScroll: true });
    if (typeof event.currentTarget.setPointerCapture === 'function') event.currentTarget.setPointerCapture(event.pointerId);
    pointerIdRef.current = event.pointerId;
    dragRef.current = beginKnobDrag(angleOf(c.cx, c.cy, event.clientX, event.clientY));
    event.preventDefault();
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (drag === null || disabled || event.pointerId !== pointerIdRef.current) return;
    const c = centerOf();
    if (c === null) return;
    const angle = angleOf(c.cx, c.cy, event.clientX, event.clientY);
    const delta = dragAngleToDelta(drag.lastAngle, angle, cfg.knob.sensitivity);
    dragRef.current = { lastAngle: angle };
    if (delta !== 0) onTuneRef.current(delta);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled || event.altKey || event.ctrlKey || event.metaKey) return;
    let direction: 1 | -1 | 0 = 0;
    let coarse = event.shiftKey;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        direction = 1;
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        direction = -1;
        break;
      case 'PageUp':
        direction = 1;
        coarse = true;
        break;
      case 'PageDown':
        direction = -1;
        coarse = true;
        break;
      default:
        return;
    }
    event.preventDefault();
    const delta = keyboardStep(tuned, direction, coarse, cfg) - tuned;
    if (delta !== 0) onTune(delta);
  };

  // Indicator: `length` sets how far the tip reaches; `width` is a relative thickness (6 draws the
  // original 3-unit line in the SVG's 100-unit box, so the stroke is width / 2).
  const indicator = cfg.knob.indicator;
  const indicatorStroke = indicator.width / 2;
  const tipY = 50 - 30 * (0.5 + indicator.length);
  const rotationDeg = knobRotationFor(tuned, cfg) * RAD_TO_DEG;
  const sweepDeg = cfg.knob.sweep * RAD_TO_DEG;
  const minDeg = cfg.knob.minAngle * RAD_TO_DEG;
  const tickCount = Math.max(2, cfg.knob.ticks);
  const ticks = Array.from({ length: tickCount }, (_unused, i) => {
    const a = minDeg + (sweepDeg * i) / (tickCount - 1);
    const major = i % 5 === 0 || i === tickCount - 1;
    return { a, major, from: polar(a, 47.5), to: polar(a, major ? 41 : 43.5) };
  });
  // Decorative grips turn with the rotor: from r 33.5 to 37.5, evenly spaced all around.
  const gripCount = Math.max(1, Math.round(cfg.knob.grips));
  const grips = Array.from({ length: gripCount }, (_unused, i) => {
    const a = (360 * i) / gripCount;
    return { a, odd: i % 2 === 1, from: polar(a, 33.5), to: polar(a, 37.5) };
  });
  const pal = cfg.palette;
  const look = {
    ring: mixHex(pal.woodDark, '#000000', 0.55),
    edge: mixHex(pal.woodDark, '#000000', 0.7),
    gripLight: mixHex(pal.metal, pal.woodDark, 0.4),
    gripDark: mixHex(pal.woodDark, '#000000', 0.25),
    brass: mixHex(pal.metal, pal.wood, 0.3),
    brassDark: mixHex(pal.metal, pal.woodDark, 0.6),
    brassLight: mixHex(pal.metal, '#FFFFFF', 0.35),
    shadow: mixHex(pal.woodDark, '#000000', 0.55),
    scratch: mixHex(pal.metal, '#FFFFFF', 0.15),
    beige: cfg.buttons.colors.highlight,
  };

  return (
    <div className="df-radio__tuner" data-disabled={disabled}>
      <div className="df-radio__plate" aria-hidden="true">
        <span className="df-radio__plate-value">{mhzText}</span> <span className="df-radio__plate-unit">MHz</span>
      </div>
      <div
        ref={faceRef}
        className="df-radio__knob"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel}
        aria-valuemin={TUNER_MIN}
        aria-valuemax={TUNER_MAX}
        aria-valuenow={Math.round(tuned)}
        aria-valuetext={`${mhzText} MHz`}
        aria-orientation="horizontal"
        aria-disabled={disabled}
        style={knobCssVars(cfg) as CSSProperties}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={releaseCapture}
        onPointerCancel={releaseCapture}
        onLostPointerCapture={endDrag}
        onKeyDown={handleKeyDown}
      >
        <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false" shapeRendering="crispEdges">
          {/* Fixed outer frequency marks: they never turn with the knob. */}
          <g data-part="ticks">
            {ticks.map((t) => (
              <line
                key={t.a}
                data-tick=""
                x1={t.from.x}
                y1={t.from.y}
                x2={t.to.x}
                y2={t.to.y}
                stroke={cfg.palette.controls}
                strokeWidth={t.major ? 2.4 : 1.6}
              />
            ))}
          </g>
          {/* Rotor: dark ring, grips, aged brass face, scratches and the beige indicator turn together. */}
          <g data-part="rotor" transform={`rotate(${rotationDeg.toFixed(2)} 50 50)`}>
            <circle cx="50" cy="50" r="38" fill={look.ring} />
            {grips.map((g) => (
              <line
                key={g.a}
                data-grip=""
                x1={g.from.x}
                y1={g.from.y}
                x2={g.to.x}
                y2={g.to.y}
                stroke={g.odd ? look.gripLight : look.gripDark}
                strokeWidth="1.8"
              />
            ))}
            <circle cx="50" cy="50" r="32" fill="none" stroke={look.edge} strokeWidth="1.2" />
            <circle cx="50" cy="50" r="30.5" fill={look.brassDark} />
            <circle cx="50" cy="50" r="28.5" fill={look.brass} />
            {/* Pixel details: scratches and worn specks. */}
            <g fill="none" stroke={look.scratch} strokeWidth="0.7">
              <path d="M36 58 L41 56 M60 63 L65 62 M44 72 L47 70" />
            </g>
            <g fill={look.brassDark}>
              <rect x="58" y="36" width="1.5" height="1.5" />
              <rect x="38" y="64" width="1.5" height="1.5" />
              <rect x="63" y="52" width="1.5" height="1.5" />
            </g>
            <circle cx="50" cy="50" r="8" fill={look.brassDark} />
            <circle cx="50" cy="50" r="6.2" fill={look.brass} />
            {indicator.style === 'dot' ? (
              <>
                <circle cx="50" cy={tipY} r={indicatorStroke * 1.2 + 1} fill={look.edge} />
                <circle cx="50" cy={tipY} r={indicatorStroke * 1.2} fill={look.beige} />
              </>
            ) : (
              <>
                <line x1="50" y1="50" x2="50" y2={tipY} stroke={look.edge} strokeWidth={indicatorStroke + 1.6} />
                <line x1="50" y1="50" x2="50" y2={tipY} stroke={look.beige} strokeWidth={indicatorStroke} />
              </>
            )}
          </g>
          {/* Light stays fixed: highlight at the top left, shadow at the bottom right. */}
          <g data-part="light" fill="none">
            <path d={arc(-95, -25, 25.5)} stroke={look.brassLight} strokeWidth="2.4" />
            <path d={arc(-75, -45, 21)} stroke={look.brassLight} strokeWidth="1.2" />
            <path d={arc(95, 165, 25.5)} stroke={look.shadow} strokeWidth="3" />
            <path d={arc(100, 160, 36.5)} stroke={look.shadow} strokeWidth="2.4" />
            <rect x="31" y="34" width="2" height="2" fill={look.brassLight} stroke="none" />
            <rect x="35" y="31" width="1.5" height="1.5" fill={look.brassLight} stroke="none" />
          </g>
        </svg>
      </div>
      <div className="df-radio__knob-label">{label}</div>
    </div>
  );
}
