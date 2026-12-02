/**
 * Test-only helpers for the VHS scene enrichment feature.
 *
 * Provides a recording Canvas 2D context (no real canvas, no new dependency),
 * a stable frame fingerprint, text-call extraction, a monospace text-bounds
 * estimator and a seeded PRNG. Not imported by production code.
 */

export interface RecordedCall {
  /** Method name, or `set:<property>` for style setters. */
  name: string;
  args: unknown[];
  /** Only present on `fillText` calls: canvas state at call time. */
  font?: string;
  textAlign?: string;
  textBaseline?: string;
}

export interface TextCall {
  text: string;
  x: number;
  y: number;
  font: string;
  textAlign: string;
  textBaseline: string;
}

export interface RecordingContext {
  /** Cast-ready stand-in for a CanvasRenderingContext2D. */
  ctx: CanvasRenderingContext2D;
  /** Live log of every recorded call, in order. */
  calls: RecordedCall[];
}

const RECORDED_METHODS = [
  'fillRect',
  'strokeRect',
  'clearRect',
  'rect',
  'fillText',
  'strokeText',
  'beginPath',
  'closePath',
  'moveTo',
  'lineTo',
  'quadraticCurveTo',
  'bezierCurveTo',
  'arc',
  'ellipse',
  'fill',
  'stroke',
  'clip',
  'save',
  'restore',
  'translate',
  'rotate',
  'scale',
  'setTransform',
  'resetTransform',
  'setLineDash',
  'drawImage',
] as const;

const GRADIENT_METHODS = ['createLinearGradient', 'createRadialGradient'] as const;

const STYLE_PROPERTIES = [
  'fillStyle',
  'strokeStyle',
  'font',
  'textAlign',
  'textBaseline',
  'globalAlpha',
  'globalCompositeOperation',
  'lineWidth',
  'lineCap',
  'lineJoin',
  'shadowBlur',
  'shadowColor',
  'shadowOffsetX',
  'shadowOffsetY',
  'lineDashOffset',
] as const;

const STYLE_DEFAULTS: Record<string, unknown> = {
  fillStyle: '#000000',
  strokeStyle: '#000000',
  font: '10px sans-serif',
  textAlign: 'start',
  textBaseline: 'alphabetic',
  globalAlpha: 1,
  globalCompositeOperation: 'source-over',
  lineWidth: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  shadowBlur: 0,
  shadowColor: 'rgba(0, 0, 0, 0)',
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  lineDashOffset: 0,
};

/** Default glyph advance as a fraction of font size for monospace fonts. */
export const MONOSPACE_ADVANCE = 0.6;

/** Extracts the pixel size from a CSS font string such as `bold 24px monospace`. Falls back to 10. */
export function fontPixelSize(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  return match ? Number(match[1]) : 10;
}

/** Creates a recording stand-in for a 2D context. Style reads return the last written value. */
export function createRecordingContext(): RecordingContext {
  const calls: RecordedCall[] = [];
  const state: Record<string, unknown> = { ...STYLE_DEFAULTS };
  const methods = new Set<string>(RECORDED_METHODS);
  const gradientMethods = new Set<string>(GRADIENT_METHODS);
  const styles = new Set<string>(STYLE_PROPERTIES);

  const record = (name: string, args: unknown[]): void => {
    if (name === 'fillText' || name === 'strokeText') {
      calls.push({
        name,
        args,
        font: String(state.font),
        textAlign: String(state.textAlign),
        textBaseline: String(state.textBaseline),
      });
      return;
    }
    calls.push({ name, args });
  };

  const target: Record<string, unknown> = {};
  const proxy = new Proxy(target, {
    get(_target, prop) {
      if (typeof prop !== 'string') return undefined;
      if (styles.has(prop)) return state[prop];
      if (methods.has(prop)) {
        return (...args: unknown[]) => {
          record(prop, args);
        };
      }
      if (gradientMethods.has(prop)) {
        return (...args: unknown[]) => {
          record(prop, args);
          return {
            addColorStop: (...stopArgs: unknown[]) => {
              record('gradient.addColorStop', stopArgs);
            },
          };
        };
      }
      if (prop === 'measureText') {
        return (text: string) => ({
          width: estimateTextWidth(String(text), String(state.font)),
        });
      }
      return undefined;
    },
    set(_target, prop, value) {
      if (typeof prop === 'string' && styles.has(prop)) {
        state[prop] = value;
        record(`set:${prop}`, [value]);
        return true;
      }
      return true;
    },
  });

  return { ctx: proxy as unknown as CanvasRenderingContext2D, calls };
}

function stableValue(value: unknown): unknown {
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return 'NaN';
    if (!Number.isFinite(value)) return value > 0 ? 'Infinity' : '-Infinity';
    // Round away floating-point noise so equal draws hash equally.
    return Math.round(value * 1e6) / 1e6;
  }
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') return '[object]';
  return value;
}

/** Stable JSON serialization of a call list (fixed key order, numbers rounded to 1e-6). */
export function serializeCalls(calls: readonly RecordedCall[]): string {
  return JSON.stringify(
    calls.map((call) => [
      call.name,
      stableValue(call.args),
      call.font ?? null,
      call.textAlign ?? null,
      call.textBaseline ?? null,
    ]),
  );
}

/** FNV-1a 32-bit hash, rendered as 8 hex chars. */
export function hashString(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Frame fingerprint: hash of the stable JSON plus the call count, so equal draw
 * sequences match and differing ones almost surely do not.
 */
export function fingerprint(calls: readonly RecordedCall[]): string {
  return `${calls.length}:${hashString(serializeCalls(calls))}`;
}

/** Returns every fillText call with its text, position and captured text state. */
export function textCalls(calls: readonly RecordedCall[]): TextCall[] {
  const result: TextCall[] = [];
  for (const call of calls) {
    if (call.name !== 'fillText') continue;
    result.push({
      text: String(call.args[0]),
      x: Number(call.args[1]),
      y: Number(call.args[2]),
      font: call.font ?? STYLE_DEFAULTS.font as string,
      textAlign: call.textAlign ?? 'start',
      textBaseline: call.textBaseline ?? 'alphabetic',
    });
  }
  return result;
}

/** Estimated width of `text` in a monospace font (glyph advance = 0.6 x font size). */
export function estimateTextWidth(text: string, font: string): number {
  return text.length * fontPixelSize(font) * MONOSPACE_ADVANCE;
}

export interface TextBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Estimates the bounding box of a recorded fillText call, honoring textAlign and textBaseline. */
export function estimateTextBounds(call: TextCall): TextBounds {
  const size = fontPixelSize(call.font);
  const width = estimateTextWidth(call.text, call.font);

  let left = call.x;
  switch (call.textAlign) {
    case 'center':
      left = call.x - width / 2;
      break;
    case 'right':
    case 'end':
      left = call.x - width;
      break;
    default:
      break;
  }

  let top = call.y - size * 0.8; // alphabetic: ascent above the baseline
  switch (call.textBaseline) {
    case 'top':
    case 'hanging':
      top = call.y;
      break;
    case 'middle':
      top = call.y - size / 2;
      break;
    case 'bottom':
    case 'ideographic':
      top = call.y - size;
      break;
    default:
      break;
  }

  return { left, right: left + width, top, bottom: top + size };
}

/** True when the estimated bounds lie inside [0, width] x [0, height]. */
export function isTextWithin(call: TextCall, width = 480, height = 360): boolean {
  const b = estimateTextBounds(call);
  return b.left >= 0 && b.top >= 0 && b.right <= width && b.bottom <= height;
}

/** Seeded PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
