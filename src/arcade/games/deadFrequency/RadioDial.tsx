import { useEffect, useRef, type PointerEvent } from 'react';
import { DIAL_MAX_DEG, DIAL_MIN_DEG, pointerAngleDeg, type RadioWaveform } from './radioModel';

/**
 * Original radio dial and oscilloscope drawing for the Dead Frequency view (Batch 06). Plain SVG,
 * no external asset. The dial is a pointer-driven rotary knob that reports pointer angles to the
 * controller (`dialPointerDown/Move/Up/Cancel`); the controller owns the drag rules.
 */

// ---------------------------------------------------------------------------
// Oscilloscope trace (pure)
// ---------------------------------------------------------------------------

/** Deterministic pseudo noise in -1..1 for sample `i` (no Math.random). */
function jitter(i: number): number {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

/**
 * SVG polyline `points` of the oscilloscope trace. Pure and deterministic in its inputs, so a
 * static (reduced motion) trace never changes between renders of the same state.
 *
 * - The amplitude follows the signal strength; the noise term follows the tuning static.
 * - From round 3 (`unnatural`) the trace carries three recurring spikes and a slow second
 *   harmonic that do not belong to a natural carrier wave; `distorted` adds uneven jitter to
 *   them (it is false in reduced distortion, so the shapes stay clean and readable).
 * - A lit Valid_Cue raises the trace a little so the cue reads on the scope too.
 */
export function waveformPoints(
  waveform: Readonly<RadioWaveform>,
  width = 240,
  height = 80,
  samples = 96,
): string {
  const mid = height / 2;
  const amplitude = Math.max(0.08, Math.min(1, waveform.amplitude)) * (height * 0.36);
  const noise = Math.max(0, Math.min(1, waveform.noise)) * (height * 0.22);
  const cycles = 3;
  const lift = waveform.cueLit ? 1.2 : 1;
  const points: string[] = [];
  for (let i = 0; i < samples; i += 1) {
    const t = i / (samples - 1);
    let y = Math.sin(2 * Math.PI * cycles * t) * amplitude * lift;
    y += jitter(i) * noise;
    if (waveform.unnatural) {
      y += Math.sin(2 * Math.PI * 0.75 * t + 1) * amplitude * 0.5;
      for (const center of [0.2, 0.52, 0.81]) {
        const distance = Math.abs(t - center);
        if (distance < 0.025) {
          const spike = (1 - distance / 0.025) * height * 0.3;
          y += (i % 2 === 0 ? -1 : 1) * spike * (waveform.distorted ? 1 + 0.5 * jitter(i + 7) : 1);
        }
      }
    }
    const py = Math.min(height - 2, Math.max(2, mid - y));
    points.push(`${(t * width).toFixed(1)},${py.toFixed(1)}`);
  }
  return points.join(' ');
}

export interface RadioScopeProps {
  waveform: Readonly<RadioWaveform>;
  /** Short text equivalent for assistive technology. */
  description: string;
}

/** Oscilloscope face with the trace and, when animated, a slow sweep line (CSS only). */
export function RadioScope({ waveform, description }: RadioScopeProps) {
  return (
    <div
      className={`arcade-radio__scope${waveform.animated ? ' arcade-radio__scope--animated' : ''}`}
      role="img"
      aria-label={description}
      data-unnatural={waveform.unnatural}
    >
      <svg viewBox="0 0 240 80" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <line x1="0" y1="40" x2="240" y2="40" className="arcade-radio__scope-axis" />
        <line x1="60" y1="0" x2="60" y2="80" className="arcade-radio__scope-grid" />
        <line x1="120" y1="0" x2="120" y2="80" className="arcade-radio__scope-grid" />
        <line x1="180" y1="0" x2="180" y2="80" className="arcade-radio__scope-grid" />
        <polyline points={waveformPoints(waveform)} className="arcade-radio__scope-trace" fill="none" />
      </svg>
      {waveform.animated ? <span className="arcade-radio__scope-sweep" aria-hidden="true" /> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rotary dial
// ---------------------------------------------------------------------------

export interface RadioDialProps {
  /** Tuner value, 0..100. */
  normalized: number;
  /** Dial pointer angle in degrees (0 = up, clockwise positive). */
  angleDeg: number;
  /** For example '89.4 MHz'. */
  valueText: string;
  /** True only while tuning in a running, unpaused session. */
  active: boolean;
  dragging: boolean;
  onPointerAngleDown(angleDeg: number): void;
  onPointerAngleMove(angleDeg: number): void;
  onPointerEnd(): void;
  /** Explains why the dial is inactive (visible text), or null while active. */
  inactiveNote: string | null;
}

const TICKS = Array.from({ length: 11 }, (_, i) => DIAL_MIN_DEG + ((DIAL_MAX_DEG - DIAL_MIN_DEG) * i) / 10);

function polar(angleDeg: number, radius: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: 100 + Math.sin(rad) * radius, y: 100 - Math.cos(rad) * radius };
}

export function RadioDial(props: RadioDialProps) {
  const { normalized, angleDeg, valueText, active, dragging, inactiveNote } = props;
  const ref = useRef<HTMLDivElement | null>(null);
  const capturedPointer = useRef<number | null>(null);

  const release = (): void => {
    const pointerId = capturedPointer.current;
    capturedPointer.current = null;
    const el = ref.current;
    if (pointerId === null || el === null) return;
    try {
      if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
    } catch {
      // The pointer may already be gone.
    }
  };

  // The controller ended the drag (pause, phase change, exit): never keep the capture.
  useEffect(() => {
    if (!dragging) release();
  }, [dragging]);

  // Unmount: no capture is left behind.
  useEffect(() => release, []);

  const angleOf = (event: PointerEvent<HTMLDivElement>): number => {
    const rect = event.currentTarget.getBoundingClientRect();
    return pointerAngleDeg(event.clientX - (rect.left + rect.width / 2), event.clientY - (rect.top + rect.height / 2));
  };

  const handleDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (!active) return;
    event.preventDefault();
    capturedPointer.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Capture is best effort; moves are still tracked for this pointer id.
    }
    event.currentTarget.focus({ preventScroll: true });
    props.onPointerAngleDown(angleOf(event));
  };

  const handleMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (capturedPointer.current === null || event.pointerId !== capturedPointer.current) return;
    props.onPointerAngleMove(angleOf(event));
  };

  const handleUp = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.pointerId !== capturedPointer.current) return;
    release();
    props.onPointerEnd();
  };

  const handleCancel = (): void => {
    release();
    props.onPointerEnd();
  };

  const handleLost = (): void => {
    capturedPointer.current = null;
    props.onPointerEnd();
  };

  const tip = polar(angleDeg, 56);
  const base = polar(angleDeg, 18);

  return (
    <div className="arcade-radio__dial-wrap">
      <div
        ref={ref}
        className={`arcade-radio__dial${active ? '' : ' arcade-radio__dial--inactive'}${dragging ? ' arcade-radio__dial--dragging' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label="Tuning dial"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={normalized}
        aria-valuetext={valueText}
        aria-disabled={!active}
        aria-keyshortcuts="ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight"
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleCancel}
        onLostPointerCapture={handleLost}
      >
        <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">
          <circle cx="100" cy="100" r="92" className="arcade-radio__dial-bezel" />
          {TICKS.map((tick, i) => {
            const outer = polar(tick, 90);
            const inner = polar(tick, i % 5 === 0 ? 74 : 80);
            return (
              <line key={tick} x1={inner.x} y1={inner.y} x2={outer.x} y2={outer.y} className="arcade-radio__dial-tick" />
            );
          })}
          <circle cx="100" cy="100" r="60" className="arcade-radio__dial-knob" />
          <circle cx="100" cy="100" r="46" className="arcade-radio__dial-cap" />
          <line x1={base.x} y1={base.y} x2={tip.x} y2={tip.y} className="arcade-radio__dial-pointer" />
          <circle cx={tip.x} cy={tip.y} r="5" className="arcade-radio__dial-pointer-dot" />
        </svg>
      </div>
      {inactiveNote !== null ? <p className="arcade-df__inactive-note">{inactiveNote}</p> : null}
    </div>
  );
}
