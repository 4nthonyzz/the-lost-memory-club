import { useEffect, useRef, type CSSProperties } from 'react';
import { crtCssVars } from './cssVars';
import { hexToRgba, mixHex } from './pixelTextures';
import { DF_PRESENTATION_CONFIG } from './presentationConfig';
import { hashNoise, wavePoints } from './waveModel';

/**
 * DF Lost Signal CRT screen (Task 3.18, refined in 3.25). A props-driven canvas: phosphor grid, scanlines,
 * exactly ONE wave, the "RX SIGNAL" label and the CURRENT tuned MHz (never the target), plus glass depth
 * (thick dark frame, moderate vignette, discreet reflection) and pixel noise. No global listeners. With
 * `timeMs` the parent drives the animation; without it the component runs its own requestAnimationFrame
 * loop (cancelled on unmount). `reducedMotion` freezes the animation and `reducedDistortion` removes
 * noise, jitter and corruption from the drawing. Nothing flashes: every effect is a constant-alpha layer.
 */

export interface CrtScreenProps {
  /** Signal clarity 0..1 (see `clarityOf`). */
  clarity: number;
  /** Tuned frequency text, for example '103.8'. Never the target. */
  tunedMHz: string;
  /** Wave corruption 0..1. */
  corruption?: number;
  /** Interference 0..1 (speckle). */
  interference?: number;
  /** Scanline jitter in canvas pixels at the reference width (0 = none). */
  jitter?: number;
  /** Animation clock in ms. When omitted the component animates itself. */
  timeMs?: number;
  reducedMotion?: boolean;
  reducedDistortion?: boolean;
  /** Text label at the top left. Defaults to the on-device label. */
  label?: string;
  /** Accessible text for the drawing. */
  description?: string;
}

export const CRT_LABEL = 'RX SIGNAL \u25B6';

export interface CrtDrawOptions {
  /** Draws the scanline pass. Defaults to `effects.crtScanlines`. */
  readonly scanlines?: boolean;
  /** Adds the noise term to the wave. Defaults to `effects.waveNoise`. */
  readonly waveNoise?: boolean;
  readonly clarity: number;
  readonly tunedMHz: string;
  readonly corruption: number;
  readonly interference: number;
  readonly jitter: number;
  readonly timeMs: number;
  readonly reducedMotion: boolean;
  readonly reducedDistortion: boolean;
  readonly label: string;
}

/** Number of base noise specks on a glass of w x h CSS px (0 in reduced distortion). */
export function noiseSpeckCount(w: number, h: number, reducedDistortion: boolean): number {
  if (reducedDistortion) return 0;
  const unit = Math.max(1, Math.round(w / 240));
  return Math.floor((w / unit) * (h / unit) * DF_PRESENTATION_CONFIG.crt.noiseDensity);
}

/** Draws one frame in CSS pixels (the caller applies the device pixel ratio transform). */
export function drawCrt(ctx: CanvasRenderingContext2D, w: number, h: number, o: CrtDrawOptions): void {
  const cfg = DF_PRESENTATION_CONFIG;
  const pal = cfg.palette;
  const unit = Math.max(1, Math.round(w / 240)); // one "art pixel" of the glass
  const calm = o.reducedDistortion;
  const t = o.reducedMotion ? 0 : o.timeMs;
  const step = Math.floor(t / cfg.wave.noiseStepMs);

  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = mixHex(pal.background, pal.signalDim, 0.28);
  ctx.fillRect(0, 0, w, h);

  // Faint grid.
  ctx.strokeStyle = hexToRgba(pal.signal, 0.14);
  ctx.lineWidth = unit;
  ctx.beginPath();
  for (let c = 1; c < cfg.crt.gridColumns; c++) {
    const x = Math.round((c / cfg.crt.gridColumns) * w);
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let r = 1; r < cfg.crt.gridRows; r++) {
    const y = Math.round((r / cfg.crt.gridRows) * h);
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  // Exactly one wave, with phosphor glow.
  const corruption = calm ? 0 : o.corruption;
  const pts = wavePoints(o.clarity, t, corruption, w, h, cfg, o.reducedMotion, o.waveNoise ?? cfg.effects.waveNoise);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'butt';
  ctx.strokeStyle = pal.signal;
  ctx.lineWidth = Math.max(cfg.wave.lineWidth, unit * 1.5);
  ctx.shadowColor = pal.signal;
  ctx.shadowBlur = calm ? unit * 2 : unit * 4 * (0.5 + cfg.crt.glow);
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Scanline streaks (jitter is removed in reduced distortion). `effects.crtScanlines` turns the
  // whole pass off, jitter included.
  if (o.scanlines ?? cfg.effects.crtScanlines) {
    const rowStep = unit * 2;
    ctx.fillStyle = `rgba(0, 0, 0, ${cfg.crt.scanlineAlpha})`;
    for (let y = 0, row = 0; y < h; y += rowStep, row++) {
      const j = calm || o.jitter <= 0 ? 0 : Math.round(hashNoise(row, step) * o.jitter * (w / 640));
      ctx.fillRect(j, y, w, unit);
    }
  }

  // Pixel noise: a constant, faint speckle that only moves with the animation clock (frozen with
  // reduced motion, absent with reduced distortion). The count comes from `crt.noiseDensity`.
  const specks = noiseSpeckCount(w, h, calm);
  if (specks > 0) {
    ctx.fillStyle = hexToRgba(pal.signal, cfg.crt.noiseAlpha);
    for (let i = 0; i < specks; i++) {
      const x = Math.floor(((hashNoise(i + 311, step) + 1) / 2) * (w / unit)) * unit;
      const y = Math.floor(((hashNoise(i + 1709, step) + 1) / 2) * (h / unit)) * unit;
      ctx.fillRect(x, y, unit, unit);
    }
  }

  // Interference speckle.
  if (!calm && o.interference > 0) {
    const count = Math.floor(o.interference * 60);
    ctx.fillStyle = hexToRgba(pal.signal, cfg.crt.noiseAlpha * 3);
    for (let i = 0; i < count; i++) {
      const x = Math.floor(((hashNoise(i, step) + 1) / 2) * w);
      const y = Math.floor(((hashNoise(i + 977, step) + 1) / 2) * h);
      ctx.fillRect(x, y, unit, unit);
    }
  }

  // Curvature: moderate vignette (`crt.curvature` 0 = flat, no vignette).
  if (cfg.crt.curvature > 0) {
    const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.66);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, `rgba(0, 0, 0, ${Math.min(0.6, cfg.crt.curvature * 2.5)})`);
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);
  }

  // Glass depth: a thick dark inner frame with a faint phosphor rim just inside it.
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
  ctx.lineWidth = unit * 4;
  ctx.strokeRect(unit * 2, unit * 2, w - unit * 4, h - unit * 4);
  ctx.strokeStyle = hexToRgba(pal.signal, 0.12);
  ctx.lineWidth = unit;
  ctx.strokeRect(unit * 4.5, unit * 4.5, w - unit * 9, h - unit * 9);

  // Subtle glass reflection: a soft corner wedge and two small glints, constant alpha.
  ctx.fillStyle = hexToRgba(pal.text, cfg.crt.reflectionAlpha);
  ctx.beginPath();
  ctx.moveTo(unit * 7, unit * 7);
  ctx.lineTo(w * 0.34, unit * 7);
  ctx.lineTo(unit * 7, h * 0.34);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(w - unit * 12, unit * 7, unit * 4, unit);
  ctx.fillRect(w - unit * 9, unit * 9, unit, unit * 3);

  // Labels, each with a hard one-pixel shadow.
  const label = (text: string, x: number, y: number): void => {
    ctx.fillStyle = pal.signalDim;
    ctx.fillText(text, x + unit, y + unit);
    ctx.fillStyle = pal.signal;
    ctx.fillText(text, x, y);
  };
  ctx.font = `bold ${Math.max(9, Math.round(h * 0.085))}px ${cfg.typography.fontFamily}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  label(o.label, unit * 9, unit * 8);
  ctx.font = `bold ${Math.max(10, Math.round(h * 0.1))}px ${cfg.typography.fontFamily}`;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'right';
  label(`${o.tunedMHz} MHz`, w - unit * 9, h - unit * 8);
  ctx.restore();
}

export function CrtScreen(props: CrtScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const sizeRef = useRef({ w: 0, h: 0 });
  const clockRef = useRef(0);
  const paintRef = useRef<(() => void) | null>(null);

  const selfAnimated = props.timeMs === undefined && props.reducedMotion !== true;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return undefined;
    let frame = 0;
    let disposed = false;
    const hasRaf = typeof requestAnimationFrame === 'function';

    const paint = (): void => {
      const p = propsRef.current;
      const ctx = canvas.getContext('2d');
      if (ctx === null) return;
      const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
      const w = Math.max(1, canvas.clientWidth || sizeRef.current.w || 320);
      const h = Math.max(1, canvas.clientHeight || sizeRef.current.h || 180);
      sizeRef.current = { w, h };
      const bw = Math.round(w * dpr);
      const bh = Math.round(h * dpr);
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawCrt(ctx, w, h, {
        clarity: p.clarity,
        tunedMHz: p.tunedMHz,
        corruption: p.corruption ?? 0,
        interference: p.interference ?? 0,
        jitter: p.jitter ?? 0,
        timeMs: p.timeMs ?? clockRef.current,
        reducedMotion: p.reducedMotion === true,
        reducedDistortion: p.reducedDistortion === true,
        label: p.label ?? CRT_LABEL,
      });
    };

    const loop = (ts: number): void => {
      if (disposed) return;
      clockRef.current = ts;
      paint();
      frame = requestAnimationFrame(loop);
    };

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(() => paint());
      observer.observe(canvas);
    }

    paintRef.current = paint;
    if (selfAnimated && hasRaf) frame = requestAnimationFrame(loop);
    else paint();

    return () => {
      disposed = true;
      paintRef.current = null;
      if (frame !== 0 && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [selfAnimated]);

  // Static redraw when inputs change and no loop is running.
  useEffect(() => {
    if (selfAnimated) return;
    paintRef.current?.();
  });

  return (
    <canvas
      ref={canvasRef}
      className="df-radio__canvas"
      role="img"
      style={crtCssVars(DF_PRESENTATION_CONFIG) as CSSProperties}
      aria-label={props.description ?? `Signal screen. Tuned to ${props.tunedMHz} MHz.`}
    />
  );
}
