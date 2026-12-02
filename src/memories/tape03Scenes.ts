import { THIRD_TAPE_ID } from '../core/contracts';
import { ACTS } from './fragments/memoryCatalog';
import { sceneString } from './sceneStrings';
import type { BeatContext } from './tape02Scenes';
import { TRANSPORT_FPS } from './restoration/types';
import { clueReveal } from './vhsVisuals';

const W = 480;
const H = 360;
const TAU = Math.PI * 2;

/** Static keyframe moments used when `calm` is true. */
const CALM_KEY_CARRIER = 18;
const CALM_KEY_BRIDGE = 34;
const CALM_KEY_ANOMALY = 52;

/** Frequency sweep: starts at SWEEP_START, locks at LOCK_FREQ at LOCK_TIME (before the beat ends at 20 s). */
const SWEEP_START = 87.5;
const LOCK_FREQ = 89.4;
const LOCK_TIME = 15;
const FREQ_TEXT = '89.4';
const UNIT_TEXT = 'MHz';

const TAPE03 = ACTS.find((act) => act.tape.id === THIRD_TAPE_ID)?.tape ?? null;

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function rect(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function line(ctx: CanvasRenderingContext2D, color: string, width: number, points: ReadonlyArray<readonly [number, number]>): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
}

/** "CLUE RECORDED" badge: shown once the clue reveal is at least 0.5 inside the clue window, also when calm. */
function clueBadge(c: BeatContext): void {
  if (!TAPE03) return;
  const { ctx, t, language } = c;
  const frameWindow = TAPE03.clueWindows[0];
  if (!frameWindow) return;
  const start = frameWindow.startFrame / TRANSPORT_FPS;
  const end = frameWindow.endFrame / TRANSPORT_FPS;
  const inside = t >= start - 0.5 / TRANSPORT_FPS && t <= end + 0.5 / TRANSPORT_FPS;
  if (!inside || clueReveal(TAPE03, t, TAPE03.idealTracking) < 0.5) return;
  const text = sceneString('clueRecorded', language);
  rect(ctx, 'rgba(8, 10, 22, 0.85)', 120, 296, 240, 30);
  rect(ctx, '#ff4d4d', 120, 296, 4, 30);
  ctx.fillStyle = '#ffeaea';
  ctx.font = 'bold 16px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(text, 242, 317);
  ctx.textAlign = 'left';
}

/** 0 -> 20 s: radio / oscilloscope close-up, the dial sweeps and locks at 89.4 MHz. */
export function drawTape03Carrier(c: BeatContext): void {
  const { ctx, calm, language } = c;
  const t = calm ? CALM_KEY_CARRIER : c.t;
  const lock = clamp01((t - 0) / LOCK_TIME);
  const locked = t >= LOCK_TIME;
  // Ease-out sweep so the dial slows down as it approaches the station.
  const freq = locked ? LOCK_FREQ : SWEEP_START + (LOCK_FREQ - SWEEP_START) * (1 - (1 - lock) * (1 - lock));
  // Radio housing.
  rect(ctx, '#14161f', 0, 0, W, H);
  rect(ctx, '#2a2d3b', 20, 20, 440, 320);
  rect(ctx, '#1b1d29', 28, 28, 424, 304);
  // Oscilloscope screen.
  rect(ctx, '#0a1410', 48, 130, 384, 160);
  rect(ctx, '#27402f', 48, 130, 384, 2);
  rect(ctx, '#27402f', 48, 288, 384, 2);
  rect(ctx, '#27402f', 48, 130, 2, 160);
  rect(ctx, '#27402f', 430, 130, 2, 160);
  for (let i = 1; i < 8; i += 1) rect(ctx, 'rgba(60, 140, 90, 0.35)', 48 + i * 48, 132, 1, 156);
  for (let i = 1; i < 4; i += 1) rect(ctx, 'rgba(60, 140, 90, 0.35)', 50, 130 + i * 40, 380, 1);
  // Waveform: noisy spikes that calm down toward the lock; clean carrier once locked.
  const noise = locked ? 0.1 : 1 - lock * 0.85;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 96; i += 1) {
    const x = 50 + i * 3.96;
    const phase = i * 0.5 + (calm ? 0 : t * 6);
    let y = 210 + Math.sin(phase) * 18;
    if (!locked || calm) {
      const spike = Math.sin(i * 12.9898 + Math.floor(calm ? 3 : t * 8) * 78.233);
      if (spike > 0.82) y += (spike - 0.82) * 340 * noise * (i % 2 === 0 ? 1 : -1);
    }
    pts.push([x, Math.min(284, Math.max(136, y))]);
  }
  line(ctx, 'rgba(120, 255, 170, 0.25)', 6, pts);
  line(ctx, '#7dffb0', 2, pts);
  // Frequency readout.
  rect(ctx, '#05080a', 48, 48, 224, 62);
  ctx.fillStyle = locked ? '#7dffb0' : '#ffd166';
  ctx.font = 'bold 40px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(locked ? FREQ_TEXT : freq.toFixed(1), 58, 94);
  ctx.font = 'bold 18px monospace';
  ctx.fillText(UNIT_TEXT, 200, 94);
  // Dial scale with needle.
  rect(ctx, '#05080a', 292, 48, 140, 62);
  for (let i = 0; i < 15; i += 1) rect(ctx, '#8a8fa6', 300 + i * 8, 80 + (i % 5 === 0 ? 0 : 6), 2, i % 5 === 0 ? 20 : 14);
  const needleX = 300 + ((freq - SWEEP_START) / (LOCK_FREQ - SWEEP_START + 0.6)) * 108;
  rect(ctx, '#ff4d4d', needleX, 54, 3, 52);
  // Knobs.
  for (let k = 0; k < 2; k += 1) {
    ctx.fillStyle = '#3b3f55';
    ctx.beginPath();
    ctx.arc(90 + k * 70, 314, 10, 0, TAU);
    ctx.fill();
    line(ctx, '#d9a441', 2, [[90 + k * 70, 314], [90 + k * 70 + Math.cos(k + (locked ? 1.2 : lock * 2)) * 8, 314 + Math.sin(k + (locked ? 1.2 : lock * 2)) * 8]]);
  }
  // NO STATION warning badge: blinks about twice a second while sweeping, steady when calm.
  const badgeOn = calm || Math.floor(t * 4) % 2 === 0;
  if (badgeOn) {
    const text = sceneString('noStation', language);
    rect(ctx, '#3a0d12', 292, 292, 150, 28);
    rect(ctx, '#ff4d4d', 292, 292, 4, 28);
    ctx.fillStyle = '#ffeaea';
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(text, 369, 311);
    ctx.textAlign = 'left';
  }
}

/** 20 -> 48 s: split cutaway of the smoky back room with the bridged generator wires. */
export function drawTape03Bridge(c: BeatContext): void {
  const { ctx, calm } = c;
  const t = calm ? CALM_KEY_BRIDGE : c.t;
  // Split screen: left panel the generator, right panel the console and phone.
  const left = ctx.createLinearGradient(0, 0, 0, H);
  left.addColorStop(0, '#14121c');
  left.addColorStop(1, '#07060b');
  ctx.fillStyle = left;
  ctx.fillRect(0, 0, W, H);
  rect(ctx, '#0d0f17', 242, 0, 238, H);
  rect(ctx, '#05060a', 238, 0, 4, H);
  rect(ctx, '#1a1c28', 0, 290, W, 70);
  // Left: generator with bridged wires.
  rect(ctx, '#3a4256', 40, 120, 150, 140);
  rect(ctx, '#2a3042', 40, 120, 150, 12);
  for (let i = 0; i < 7; i += 1) rect(ctx, '#1a1e2c', 54 + i * 19, 146, 9, 70);
  rect(ctx, '#d9a441', 40, 252, 150, 8);
  rect(ctx, '#161820', 60, 226, 40, 20);
  rect(ctx, '#161820', 130, 226, 40, 20);
  const wireA: Array<[number, number]> = [[80, 226], [100, 190], [150, 170], [190, 190]];
  const wireB: Array<[number, number]> = [[150, 226], [130, 196], [110, 178], [80, 180]];
  line(ctx, '#e4572e', 4, wireA);
  line(ctx, '#3aa0ff', 4, wireB);
  // Arc between the wire ends, only when not calm. On-phase twice per second at most.
  if (!calm && Math.floor(t * 4) % 2 === 0) {
    const jitter = Math.sin(t * 40) * 6;
    line(ctx, '#fff6a8', 2, [[190, 190], [196 + jitter, 176], [186, 164 - jitter], [204, 150]]);
    line(ctx, 'rgba(160, 200, 255, 0.5)', 5, [[150, 170], [160 + jitter, 160], [172, 168]]);
    rect(ctx, 'rgba(255, 240, 160, 0.12)', 120, 120, 120, 100);
  }
  // Smoke drifting through both panels (fixed phase when calm).
  for (let i = 0; i < 18; i += 1) {
    const phase = calm ? (i * 0.057) % 1 : (t * 0.25 + i * 0.057) % 1;
    const x = 30 + ((i * 53) % 420) + Math.sin(i * 1.3 + phase * 4) * 8;
    const y = 280 - phase * 240;
    const size = 8 + phase * 16;
    ctx.globalAlpha = (1 - phase) * 0.28;
    rect(ctx, '#8d90a0', x, y, size, size);
  }
  ctx.globalAlpha = 1;
  // Right: console desk with the emergency phone.
  rect(ctx, '#2b2e44', 266, 220, 190, 70);
  rect(ctx, '#1b1d2c', 266, 216, 190, 6);
  rect(ctx, '#0a1410', 280, 120, 90, 70);
  rect(ctx, 'rgba(120, 255, 170, 0.35)', 286, 128, 78, 54);
  line(ctx, '#7dffb0', 2, [[288, 160], [300, 146], [312, 168], [326, 140], [340, 160], [358, 150]]);
  rect(ctx, '#a3302c', 392, 190, 54, 26);
  rect(ctx, '#d9d2c0', 398, 184, 42, 8);
  rect(ctx, '#2a2030', 408, 176, 22, 10);
  line(ctx, '#111318', 3, [[446, 204], [456, 230], [440, 250]]);
  // Sam's silhouette leaning towards the phone.
  const lean = calm ? 0.5 : 0.5 + Math.sin(t * 0.8) * 0.15;
  ctx.fillStyle = '#050509';
  ctx.beginPath();
  ctx.arc(354 + lean * 10, 142, 18, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(328, 290);
  ctx.lineTo(334 + lean * 10, 164);
  ctx.lineTo(374 + lean * 10, 164);
  ctx.lineTo(384, 290);
  ctx.closePath();
  ctx.fill();
  line(ctx, '#050509', 12, [[370 + lean * 10, 176], [396, 192 - lean * 4]]);
  // Rim light from the arcing generator edge.
  rect(ctx, 'rgba(255, 190, 90, 0.35)', 332 + lean * 10, 150, 2, 100);
}

/** 48 -> 60 s: signal interference surge with the untraceable 89.4 MHz trace. */
export function drawTape03Anomaly(c: BeatContext): void {
  const { ctx, calm } = c;
  const t = calm ? CALM_KEY_ANOMALY : c.t;
  rect(ctx, '#05070d', 0, 0, W, H);
  // Spectrum grid.
  for (let i = 1; i < 10; i += 1) rect(ctx, 'rgba(70, 90, 140, 0.25)', i * 48, 40, 1, 250);
  for (let i = 0; i < 6; i += 1) rect(ctx, 'rgba(70, 90, 140, 0.25)', 24, 40 + i * 50, 432, 1);
  // Interference noise floor: bar heights are deterministic; they shift over time only when not calm.
  const seed = calm ? 7 : Math.floor(t * 6);
  for (let i = 0; i < 80; i += 1) {
    const r = Math.abs(Math.sin(i * 91.7 + seed * 17.3));
    const h = 8 + r * 70 * clamp01((t - 46) / 3 + 0.35);
    rect(ctx, 'rgba(160, 190, 255, 0.45)', 28 + i * 5.3, 290 - h, 3, h);
  }
  // Interference bands (not drawn when calm).
  if (!calm) {
    for (let i = 0; i < 4; i += 1) {
      const y = (c.t * 60 + i * 80) % H;
      const shift = Math.sin(c.t * 4 + i) * 16;
      rect(ctx, 'rgba(200, 220, 255, 0.12)', shift, y, W, 8 + (i % 2) * 6);
    }
  }
  // The untraceable trace at 89.4 MHz: a strong vertical line at the 89.4 position of the scale.
  const traceX = 28 + ((89.4 - 87.5) / 2.5) * 424 * 0.7 + 60;
  rect(ctx, 'rgba(255, 77, 77, 0.2)', traceX - 10, 40, 20, 250);
  rect(ctx, '#ff4d4d', traceX - 1, 40, 3, 250);
  // Ring around the trace: pulses at about 1.5 Hz, steady when calm.
  const ring = calm ? 1 : 0.6 + 0.4 * Math.abs(Math.sin(t * 1.5 * Math.PI));
  ctx.strokeStyle = `rgba(255, 120, 120, ${ring.toFixed(2)})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(traceX, 165, 40, 0, TAU);
  ctx.stroke();
  // Frequency label and scale.
  rect(ctx, '#05080a', traceX - 56, 296, 112, 26);
  ctx.fillStyle = '#ff9a9a';
  ctx.font = 'bold 18px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${FREQ_TEXT} ${UNIT_TEXT}`, traceX, 315);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#8a8fa6';
  ctx.font = '12px monospace';
  ctx.fillText('SOURCE: ??', 32, 34);
  // Timestamp.
  rect(ctx, '#ff4d4d', 28, 330, 10, 10);
  ctx.fillStyle = '#ff4d4d';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'right';
  ctx.fillText('23:50', 452, 346);
  ctx.textAlign = 'left';
  clueBadge(c);
}
