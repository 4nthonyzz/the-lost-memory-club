import { SECOND_TAPE_ID } from '../core/contracts';
import { ACTS } from './fragments/memoryCatalog';
import type { Language } from './i18n';
import { sceneString } from './sceneStrings';
import { TRANSPORT_FPS } from './restoration/types';
import { clueReveal } from './vhsVisuals';

/** Shared input of every scene-beat draw function. Canvas is 480x360. */
export interface BeatContext {
  ctx: CanvasRenderingContext2D;
  /** Playback position in seconds. */
  t: number;
  /** Reduced-distortion mode: beats show a static keyframe. */
  calm: boolean;
  language: Language;
}

const W = 480;
const H = 360;
const TAU = Math.PI * 2;

/** Static keyframe moments used when `calm` is true. */
const CALM_KEY_COUNTER = 6;
const CALM_KEY_CORRIDOR = 30;
const CALM_KEY_ANOMALY = 50;

const TAPE02 = ACTS.find((act) => act.tape.id === SECOND_TAPE_ID)?.tape ?? null;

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
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.stroke();
}

/** "CLUE RECORDED" badge: shown once the clue reveal is at least 0.5 inside the clue window, also when calm. */
function clueBadge(c: BeatContext): void {
  if (!TAPE02) return;
  const { ctx, t, language } = c;
  const frameWindow = TAPE02.clueWindows[0];
  if (!frameWindow) return;
  const start = frameWindow.startFrame / TRANSPORT_FPS;
  const end = frameWindow.endFrame / TRANSPORT_FPS;
  const inside = t >= start - 0.5 / TRANSPORT_FPS && t <= end + 0.5 / TRANSPORT_FPS;
  if (!inside || clueReveal(TAPE02, t, TAPE02.idealTracking) < 0.5) return;
  const text = sceneString('clueRecorded', language);
  rect(ctx, 'rgba(8, 10, 22, 0.85)', 120, 296, 240, 30);
  rect(ctx, '#ff4d4d', 120, 296, 4, 30);
  ctx.fillStyle = '#ffeaea';
  ctx.font = 'bold 16px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(text, 242, 317);
  ctx.textAlign = 'left';
}

/** 0 -> 19 s: reception counter with Maya's brass key beside the register. */
export function drawTape02Counter(c: BeatContext): void {
  const { ctx, calm } = c;
  const t = calm ? CALM_KEY_COUNTER : c.t;
  // Back wall and floor.
  const wall = ctx.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0, '#2a2236');
  wall.addColorStop(1, '#17121f');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, W, H);
  rect(ctx, '#1d1722', 0, 290, W, H - 290);
  // Neon-ish club sign.
  rect(ctx, '#ff4f91', 150, 36, 180, 6);
  rect(ctx, '#3b2a4d', 150, 44, 180, 22);
  rect(ctx, '#ffb3d1', 160, 50, 24, 10);
  rect(ctx, '#ffb3d1', 196, 50, 40, 10);
  rect(ctx, '#ffb3d1', 248, 50, 72, 10);
  // Shelves of tapes behind the counter.
  for (let row = 0; row < 2; row += 1) {
    rect(ctx, '#3c2c33', 30, 100 + row * 54, 140, 6);
    for (let i = 0; i < 12; i += 1) rect(ctx, ['#c75dff', '#3aa0ff', '#f3a712', '#e4572e'][(i + row) % 4]!, 34 + i * 11, 70 + row * 54, 8, 30);
  }
  // Angled counter: a trapezoid top and a front panel.
  ctx.fillStyle = '#6b3f2c';
  ctx.beginPath();
  ctx.moveTo(40, 220);
  ctx.lineTo(460, 190);
  ctx.lineTo(480, 236);
  ctx.lineTo(0, 262);
  ctx.closePath();
  ctx.fill();
  rect(ctx, '#4a2b1e', 0, 262, W, 60);
  rect(ctx, '#2f1c14', 0, 318, W, 6);
  line(ctx, '#8d5a40', 2, [[40, 220], [460, 190]]);
  // Register.
  rect(ctx, '#3b3d4d', 300, 160, 74, 38);
  rect(ctx, '#565a70', 304, 164, 66, 14);
  rect(ctx, '#20222e', 308, 182, 58, 10);
  // CRT monitor with an animated glow (static when calm).
  const glow = calm ? 0.8 : 0.65 + Math.sin(t * 3.1) * 0.15;
  rect(ctx, '#2c2e3c', 90, 128, 104, 82);
  rect(ctx, '#1a1b26', 98, 136, 88, 62);
  rect(ctx, `rgba(120, 255, 190, ${glow.toFixed(2)})`, 102, 140, 80, 54);
  rect(ctx, 'rgba(10, 40, 30, 0.7)', 108, 150, 50, 4);
  rect(ctx, 'rgba(10, 40, 30, 0.7)', 108, 162, 62, 4);
  rect(ctx, 'rgba(10, 40, 30, 0.7)', 108, 174, 36, 4);
  rect(ctx, '#2c2e3c', 126, 210, 48, 8);
  rect(ctx, `rgba(120, 255, 190, ${(glow * 0.12).toFixed(3)})`, 60, 110, 160, 130);
  // Maya's brass employee key beside the register.
  ctx.save();
  ctx.translate(250, 206);
  ctx.rotate(-0.12);
  ctx.fillStyle = '#d9a441';
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, TAU);
  ctx.fill();
  rect(ctx, '#17121f', -3, -3, 6, 6);
  rect(ctx, '#d9a441', 6, -3, 30, 6);
  rect(ctx, '#d9a441', 28, 3, 5, 7);
  rect(ctx, '#d9a441', 20, 3, 4, 5);
  rect(ctx, '#fff2b0', -5, -6, 5, 3);
  ctx.restore();
  // Glint: animated only when not calm; fixed sparkle when calm.
  const glint = calm ? 0.8 : clamp01(Math.sin(t * 2.2) * 1.4);
  if (glint > 0.05) {
    ctx.globalAlpha = glint;
    rect(ctx, '#ffffff', 248, 196, 2, 12);
    rect(ctx, '#ffffff', 243, 201, 12, 2);
    ctx.globalAlpha = 1;
  }
  // Name tag on the counter.
  rect(ctx, '#efe4c2', 380, 214, 50, 14);
  rect(ctx, '#a3302c', 384, 218, 22, 4);
}

/** 19 -> 40 s: dark back corridor, humming generator and Leo reaching for the cable. */
export function drawTape02Corridor(c: BeatContext): void {
  const { ctx, calm } = c;
  const t = calm ? CALM_KEY_CORRIDOR : c.t;
  const wall = ctx.createLinearGradient(0, 0, 0, H);
  wall.addColorStop(0, '#0d0f18');
  wall.addColorStop(1, '#05060b');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, W, H);
  // Perspective corridor walls and floor.
  ctx.fillStyle = '#151827';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(160, 90);
  ctx.lineTo(160, 250);
  ctx.lineTo(0, 360);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#10121e';
  ctx.beginPath();
  ctx.moveTo(480, 0);
  ctx.lineTo(320, 90);
  ctx.lineTo(320, 250);
  ctx.lineTo(480, 360);
  ctx.closePath();
  ctx.fill();
  rect(ctx, '#1b1d2c', 160, 250, 160, 4);
  rect(ctx, '#0a0b12', 160, 90, 160, 160);
  // Pipes along the wall.
  line(ctx, '#2a2f45', 5, [[0, 60], [160, 120]]);
  line(ctx, '#2a2f45', 5, [[480, 60], [320, 120]]);
  // Generator unit.
  rect(ctx, '#3a4256', 170, 160, 120, 90);
  rect(ctx, '#2a3042', 170, 160, 120, 10);
  for (let i = 0; i < 6; i += 1) rect(ctx, '#1a1e2c', 182 + i * 16, 180, 8, 50);
  rect(ctx, '#d9a441', 170, 244, 120, 6);
  // Warning LED blinking at 1.5 Hz (<= 2 Hz); steady on when calm.
  const ledOn = calm || Math.floor(t * 3) % 2 === 0;
  rect(ctx, '#2a1010', 266, 168, 12, 12);
  if (ledOn) {
    rect(ctx, '#ff3b30', 268, 170, 8, 8);
    rect(ctx, 'rgba(255, 59, 48, 0.2)', 258, 160, 28, 28);
  }
  // Cable hanging from the generator.
  line(ctx, '#111318', 4, [[180, 250], [196, 280], [214, 292], [236, 296]]);
  // Rising pixel smoke plumes (fixed phase when calm).
  for (let i = 0; i < 14; i += 1) {
    const phase = calm ? (i * 0.071) % 1 : (t * 0.35 + i * 0.071) % 1;
    const x = 200 + (i % 4) * 22 + Math.sin(i * 1.7 + phase * 5) * 6;
    const y = 160 - phase * 110;
    const size = 5 + phase * 9;
    ctx.globalAlpha = (1 - phase) * 0.45;
    rect(ctx, '#7c8196', x, y, size, size);
  }
  ctx.globalAlpha = 1;
  // Leo reaching for the cable: arm goes from lowered (0) to extended (1).
  const reach = calm ? 0.6 : clamp01((c.t - 19) / 21);
  const shoulderX = 96;
  const shoulderY = 204;
  rect(ctx, '#ffc04d', 70, 200, 52, 100); // torso
  ctx.fillStyle = '#f0c9a8';
  ctx.beginPath();
  ctx.arc(96, 176, 20, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#2a1d22';
  ctx.beginPath();
  ctx.arc(96, 170, 20, Math.PI, TAU);
  ctx.fill();
  rect(ctx, '#2b2e44', 74, 300, 18, 56);
  rect(ctx, '#2b2e44', 100, 300, 18, 56);
  const handX = shoulderX + 18 + reach * 90;
  const handY = shoulderY + 70 - reach * 74;
  line(ctx, '#ffc04d', 12, [[shoulderX + 22, shoulderY + 6], [handX, handY]]);
  ctx.fillStyle = '#f0c9a8';
  ctx.beginPath();
  ctx.arc(handX, handY, 7, 0, TAU);
  ctx.fill();
  // Flashlight cone from the corridor end.
  ctx.fillStyle = 'rgba(255, 240, 200, 0.05)';
  ctx.beginPath();
  ctx.moveTo(150, 200);
  ctx.lineTo(300, 160);
  ctx.lineTo(300, 260);
  ctx.closePath();
  ctx.fill();
}

/** 40 -> 60 s: close-up of the unplugged, sparking cable. Clue badge inside the clue window. */
export function drawTape02Anomaly(c: BeatContext): void {
  const { ctx, calm } = c;
  const t = calm ? CALM_KEY_ANOMALY : c.t;
  rect(ctx, '#0b0c12', 0, 0, W, H);
  // Concrete floor and generator housing.
  rect(ctx, '#1c1e29', 0, 250, W, 110);
  rect(ctx, '#2f3547', 0, 0, 150, 250);
  rect(ctx, '#232837', 0, 0, 150, 18);
  rect(ctx, '#d9a441', 0, 232, 150, 10);
  // Empty socket on the housing.
  rect(ctx, '#161820', 60, 130, 70, 70);
  rect(ctx, '#050507', 76, 148, 12, 34);
  rect(ctx, '#050507', 100, 148, 12, 34);
  // Unplugged cable lying across the floor, plug close to the socket.
  line(ctx, '#0c0d12', 18, [[120, 210], [190, 250], [270, 270], [360, 250], [440, 290]]);
  line(ctx, '#252836', 4, [[120, 205], [190, 245], [270, 265], [360, 245], [440, 285]]);
  rect(ctx, '#8e93a6', 118, 196, 28, 24);
  rect(ctx, '#d9a441', 146, 202, 14, 5);
  rect(ctx, '#d9a441', 146, 210, 14, 5);
  // Sparks at the plug (fewer, fixed positions when calm).
  const count = calm ? 8 : 22;
  for (let i = 0; i < count; i += 1) {
    const a = i * 2.39 + (calm ? 0 : t * 9);
    const r = 8 + (calm ? (i * 11) % 38 : (t * 90 + i * 17) % 52);
    rect(ctx, i % 3 === 0 ? '#fff6a8' : '#ffb02e', 150 + Math.cos(a) * r, 206 + Math.sin(a) * r * 0.7, 3, 3);
  }
  rect(ctx, 'rgba(255, 190, 70, 0.14)', 90, 170, 130, 90);
  // CRT tracking distortion bands only when not calm.
  if (!calm) {
    for (let i = 0; i < 4; i += 1) {
      const y = (c.t * 70 + i * 90) % H;
      const shift = Math.sin(c.t * 5 + i) * 14;
      rect(ctx, 'rgba(200, 220, 255, 0.14)', shift, y, W, 10 + (i % 2) * 6);
      rect(ctx, 'rgba(0, 0, 0, 0.35)', -shift, y + 14, W, 3);
    }
  }
  // Timestamp.
  ctx.fillStyle = '#ff4d4d';
  ctx.font = 'bold 20px monospace';
  ctx.textAlign = 'right';
  ctx.fillText('23:41', 452, 44);
  ctx.textAlign = 'left';
  rect(ctx, '#ff4d4d', 28, 30, 10, 10);
  clueBadge(c);
}

