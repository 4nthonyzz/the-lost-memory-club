import { MEMORY_ID } from '../core/contracts';
import { ARCHIVE_TAPE } from './fragments/memoryCatalog';
import { sceneString } from './sceneStrings';
import type { BeatContext } from './tape02Scenes';
import { TRANSPORT_FPS } from './restoration/types';
import { clueReveal } from './vhsVisuals';

const W = 480;
const H = 360;
const TAU = Math.PI * 2;

/** Static keyframe moments used when `calm` is true. */
const CALM_KEY_SECURITY = 6;
const CALM_KEY_VCR = 22;
const CALM_KEY_FIRE = 40;
const CALM_KEY_PERFECT = 54;

/** Fire beat range, used to derive the forward-glitching timecode. */
const FIRE_START = 31;
const FIRE_END = 49.5;
const FIRE_MINUTES = ['23:51', '23:52', '23:53', '23:54', '23:55'] as const;

const SECURITY_TIMECODE = '23:00 - 23:42';
const VCR_TIMECODE = '23:43 - 23:50';
const PERFECT_TIMECODE = '23:56 - 23:58';

const ARCHIVE = ARCHIVE_TAPE.id === MEMORY_ID ? ARCHIVE_TAPE : null;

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

function circle(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, r: number): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function label(ctx: CanvasRenderingContext2D, text: string, color: string, font: string, x: number, y: number, align: CanvasTextAlign = 'left'): void {
  ctx.fillStyle = color;
  ctx.font = font;
  ctx.textAlign = align;
  ctx.fillText(text, x, y);
  ctx.textAlign = 'left';
}

/** "CLUE RECORDED" badge: shown once the clue reveal is at least 0.5 inside the clue window, also when calm. */
function clueBadge(c: BeatContext): void {
  if (!ARCHIVE) return;
  const { ctx, t, language } = c;
  const frameWindow = ARCHIVE.clueWindows[0];
  if (!frameWindow) return;
  const start = frameWindow.startFrame / TRANSPORT_FPS;
  const end = frameWindow.endFrame / TRANSPORT_FPS;
  const inside = t >= start - 0.5 / TRANSPORT_FPS && t <= end + 0.5 / TRANSPORT_FPS;
  if (!inside || clueReveal(ARCHIVE, t, ARCHIVE.idealTracking) < 0.5) return;
  rect(ctx, 'rgba(8, 10, 22, 0.85)', 120, 296, 240, 30);
  rect(ctx, '#ff4d4d', 120, 296, 4, 30);
  label(ctx, sceneString('clueRecorded', language), '#ffeaea', 'bold 16px monospace', 242, 317, 'center');
}

function screen(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, glow: string, fill: string, text: string): void {
  rect(ctx, '#0b0c12', x - 6, y - 6, w + 12, h + 30);
  rect(ctx, glow, x - 10, y - 10, w + 20, h + 20);
  rect(ctx, fill, x, y, w, h);
  rect(ctx, 'rgba(255, 255, 255, 0.12)', x + 4, y + 4, w - 8, 3);
  label(ctx, text, '#05080a', 'bold 12px monospace', x + w / 2, y + h / 2 + 4, 'center');
  rect(ctx, '#1a1c28', x + w / 2 - 14, y + h + 6, 28, 8);
}

/** 0 -> 13 s: security camera view of the darkened arcade row. */
export function drawArchiveSecurity(c: BeatContext): void {
  const { ctx, calm, language } = c;
  const t = calm ? CALM_KEY_SECURITY : c.t;
  // Dark room, floor and ceiling in perspective.
  rect(ctx, '#05070c', 0, 0, W, H);
  rect(ctx, '#0a0d16', 0, 250, W, 110);
  line(ctx, '#11141f', 2, [[0, 250], [W, 250]]);
  for (let i = 0; i < 8; i += 1) line(ctx, 'rgba(40, 46, 70, 0.5)', 1, [[240 + (i - 3.5) * 14, 250], [240 + (i - 3.5) * 80, H]]);
  // Cabinets silhouettes along the row.
  for (let i = 0; i < 6; i += 1) {
    const x = 20 + i * 76;
    rect(ctx, '#0c0e17', x, 70, 62, 190);
    rect(ctx, '#080a11', x, 70, 62, 14);
  }
  // Three glowing screens.
  screen(ctx, 40, 120, 100, 70, 'rgba(60, 255, 120, 0.18)', '#3cdc78', sceneStringExe(language, 'snakeExe'));
  screen(ctx, 190, 120, 100, 70, 'rgba(220, 40, 70, 0.18)', '#dc2846', sceneStringExe(language, 'lastExit'));
  screen(ctx, 340, 120, 100, 70, 'rgba(60, 210, 255, 0.18)', '#3cd2ff', sceneStringExe(language, 'deadFrequency'));
  // Soft glow spill on the floor.
  rect(ctx, 'rgba(60, 255, 120, 0.06)', 30, 270, 120, 10);
  rect(ctx, 'rgba(220, 40, 70, 0.06)', 180, 270, 120, 10);
  rect(ctx, 'rgba(60, 210, 255, 0.06)', 330, 270, 120, 10);
  // Moving scanline flicker (not drawn when calm): one slow, faint band.
  if (!calm) {
    const y = (t * 70) % H;
    rect(ctx, 'rgba(180, 200, 220, 0.06)', 0, y, W, 14);
    rect(ctx, 'rgba(180, 200, 220, 0.1)', 0, y + 14, W, 2);
  }
  // Camera HUD.
  rect(ctx, 'rgba(0, 0, 0, 0.55)', 0, 0, W, 30);
  const recOn = calm || Math.floor(t * 1.5) % 2 === 0;
  if (recOn) circle(ctx, '#ff2d2d', 24, 15, 6);
  label(ctx, sceneString('archiveLive', language), '#ffeaea', 'bold 16px monospace', 38, 21);
  label(ctx, SECURITY_TIMECODE, '#9aa3bd', 'bold 14px monospace', 452, 346, 'right');
  label(ctx, 'CAM 02', '#9aa3bd', '12px monospace', 28, 346);
}

function sceneStringExe(language: BeatContext['language'], key: 'snakeExe' | 'lastExit' | 'deadFrequency'): string {
  return sceneString(key, language);
}

/** 13 -> 31 s: VCR deck close-up, spinning reels, glowing ribbon and Julian ghosted in the CRT glass. */
export function drawArchiveVcr(c: BeatContext): void {
  const { ctx, calm } = c;
  const t = calm ? CALM_KEY_VCR : c.t;
  rect(ctx, '#07080d', 0, 0, W, H);
  // CRT above the deck with Julian's ghost.
  rect(ctx, '#1a1c27', 100, 14, 280, 150);
  rect(ctx, '#05080a', 116, 28, 248, 122);
  const glass = ctx.createLinearGradient(0, 28, 0, 150);
  glass.addColorStop(0, '#16303a');
  glass.addColorStop(1, '#08141a');
  ctx.fillStyle = glass;
  ctx.fillRect(116, 28, 248, 122);
  const sway = calm ? 0 : Math.sin(t * 0.9) * 4;
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = '#020306';
  ctx.beginPath();
  ctx.arc(240 + sway, 70, 17, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(206 + sway, 150);
  ctx.lineTo(214 + sway, 92);
  ctx.lineTo(266 + sway, 92);
  ctx.lineTo(274 + sway, 150);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  rect(ctx, 'rgba(255, 255, 255, 0.07)', 124, 34, 80, 8);
  rect(ctx, 'rgba(255, 255, 255, 0.04)', 124, 44, 30, 60);
  // VCR deck body.
  rect(ctx, '#2a2d3b', 40, 190, 400, 140);
  rect(ctx, '#1b1d29', 40, 190, 400, 10);
  rect(ctx, '#0a0b10', 70, 214, 340, 82);
  // Reels.
  const spin = calm ? 0.6 : t * 3;
  const reels: ReadonlyArray<readonly [number, number]> = [[150, 255], [330, 255]];
  reels.forEach(([cx, cy], idx) => {
    circle(ctx, '#3b3f55', cx, cy, 30);
    circle(ctx, '#0a0b10', cx, cy, 8);
    for (let k = 0; k < 6; k += 1) {
      const a = spin * (idx === 0 ? 1 : -1) + (k * TAU) / 6;
      line(ctx, '#d9d2c0', 3, [[cx + Math.cos(a) * 9, cy + Math.sin(a) * 9], [cx + Math.cos(a) * 25, cy + Math.sin(a) * 25]]);
    }
    ctx.strokeStyle = '#8a8fa6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 30, 0, TAU);
    ctx.stroke();
  });
  // Glowing ribbon between the reels; the glow travels along it when not calm.
  const ribbon: Array<[number, number]> = [[150, 285], [200, 296], [280, 296], [330, 285]];
  line(ctx, 'rgba(255, 190, 90, 0.25)', 8, ribbon);
  line(ctx, '#7a4a1e', 3, ribbon);
  const glow = calm ? 0.5 : (t * 0.35) % 1;
  const gx = 160 + glow * 160;
  rect(ctx, 'rgba(255, 220, 140, 0.55)', gx - 14, 291, 28, 5);
  // Deck details.
  circle(ctx, '#ff4d4d', 62, 310, 4);
  rect(ctx, '#05080a', 350, 308, 70, 14);
  label(ctx, VCR_TIMECODE, '#9aa3bd', 'bold 14px monospace', 452, 352, 'right');
  label(ctx, 'PLAY', '#7dffb0', 'bold 12px monospace', 76, 314);
}

/** 31 -> 49.5 s: amber firelight on the storefront shutter with rising embers; timecode glitches forward. */
export function drawArchiveFire(c: BeatContext): void {
  const { ctx, calm } = c;
  const t = calm ? CALM_KEY_FIRE : c.t;
  rect(ctx, '#0b0605', 0, 0, W, H);
  // Shutter with horizontal slats.
  rect(ctx, '#2a2320', 50, 30, 380, 260);
  for (let i = 0; i < 26; i += 1) {
    rect(ctx, i % 2 === 0 ? '#3a302b' : '#2f2723', 50, 30 + i * 10, 380, 8);
    rect(ctx, 'rgba(0, 0, 0, 0.35)', 50, 38 + i * 10, 380, 2);
  }
  rect(ctx, '#17110f', 0, 290, W, 70);
  // Amber glow, gently breathing when not calm (slow, low amplitude).
  const breathe = calm ? 0.5 : 0.5 + Math.sin(t * 1.6) * 0.08;
  const glow = ctx.createRadialGradient(240, 300, 10, 240, 300, 280);
  glow.addColorStop(0, `rgba(255, 150, 40, ${(0.5 * breathe + 0.2).toFixed(2)})`);
  glow.addColorStop(1, 'rgba(255, 90, 20, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  // Flames at the base.
  for (let i = 0; i < 9; i += 1) {
    const flick = calm ? 0.5 : 0.5 + Math.sin(t * 3 + i * 1.7) * 0.5;
    const h = 36 + ((i * 37) % 30) + flick * 14;
    const x = 80 + i * 40;
    ctx.fillStyle = 'rgba(255, 110, 30, 0.8)';
    ctx.beginPath();
    ctx.moveTo(x - 16, 300);
    ctx.lineTo(x, 300 - h);
    ctx.lineTo(x + 16, 300);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 210, 100, 0.85)';
    ctx.beginPath();
    ctx.moveTo(x - 7, 300);
    ctx.lineTo(x, 300 - h * 0.6);
    ctx.lineTo(x + 7, 300);
    ctx.closePath();
    ctx.fill();
  }
  // Rising pixel embers and smoke (fixed phase when calm).
  for (let i = 0; i < 22; i += 1) {
    const phase = calm ? (i * 0.047) % 1 : (t * 0.3 + i * 0.047) % 1;
    const x = 60 + ((i * 41) % 360) + Math.sin(i * 1.9 + phase * 5) * 10;
    const y = 290 - phase * 260;
    ctx.globalAlpha = (1 - phase) * 0.9;
    rect(ctx, i % 3 === 0 ? '#ffd27a' : '#ff8a2a', x, y, 3, 3);
  }
  for (let i = 0; i < 10; i += 1) {
    const phase = calm ? (i * 0.1) % 1 : (t * 0.18 + i * 0.1) % 1;
    const x = 70 + ((i * 83) % 340) + Math.sin(i + phase * 3) * 12;
    const y = 250 - phase * 230;
    const size = 14 + phase * 26;
    ctx.globalAlpha = (1 - phase) * 0.22;
    rect(ctx, '#3a3532', x, y, size, size);
  }
  ctx.globalAlpha = 1;
  // Timecode: advances 23:51 -> 23:55 with a brief forward glitch right before each change (calm: fixed 23:51).
  let code: string = FIRE_MINUTES[0];
  if (!calm) {
    const progress = clamp01((t - FIRE_START) / (FIRE_END - FIRE_START));
    const scaled = progress * (FIRE_MINUTES.length - 1);
    const idx = Math.min(FIRE_MINUTES.length - 1, Math.floor(scaled));
    const glitching = idx < FIRE_MINUTES.length - 1 && scaled - idx > 0.92;
    code = FIRE_MINUTES[glitching ? idx + 1 : idx];
  }
  rect(ctx, '#ff4d4d', 28, 330, 10, 10);
  label(ctx, code, '#ff4d4d', 'bold 20px monospace', 452, 346, 'right');
}

/** 49.5 -> 60 s: clean perfect-signal close-up of the FOR J. archival case. No noise bands or flicker in any mode. */
export function drawArchivePerfect(c: BeatContext): void {
  const { ctx, calm, language } = c;
  const t = calm ? CALM_KEY_PERFECT : c.t;
  rect(ctx, '#0a0c14', 0, 0, W, H);
  // Desk lamp light cone.
  const cone = ctx.createRadialGradient(300, 80, 10, 300, 250, 260);
  cone.addColorStop(0, 'rgba(255, 220, 150, 0.5)');
  cone.addColorStop(1, 'rgba(255, 220, 150, 0)');
  ctx.fillStyle = cone;
  ctx.fillRect(0, 0, W, H);
  // Reception desk.
  rect(ctx, '#2b2118', 0, 230, W, 130);
  rect(ctx, '#3a2c1f', 0, 230, W, 8);
  // Lamp.
  rect(ctx, '#1b1d29', 372, 214, 40, 14);
  line(ctx, '#3b3f55', 5, [[392, 214], [380, 150], [330, 90]]);
  ctx.fillStyle = '#d9a441';
  ctx.beginPath();
  ctx.moveTo(300, 80);
  ctx.lineTo(352, 72);
  ctx.lineTo(344, 106);
  ctx.closePath();
  ctx.fill();
  rect(ctx, '#fff0c0', 312, 98, 28, 4);
  // Archival case.
  rect(ctx, '#05060a', 112, 196, 260, 44);
  rect(ctx, '#1a1d2b', 100, 150, 260, 76);
  rect(ctx, '#2a2d3b', 100, 150, 260, 8);
  rect(ctx, '#0e1018', 114, 164, 232, 50);
  rect(ctx, '#e8dcc0', 150, 170, 160, 38);
  rect(ctx, '#a3302c', 150, 170, 6, 38);
  label(ctx, sceneString('forJ', language), '#2a1a14', 'bold 22px monospace', 234, 197, 'center');
  // Tracking readout: steady, no flicker.
  rect(ctx, 'rgba(5, 8, 10, 0.85)', 20, 28, 440, 44);
  rect(ctx, '#7dffb0', 20, 28, 4, 44);
  label(ctx, sceneString('perfectSignal', language), '#7dffb0', 'bold 18px monospace', 240, 57, 'center');
  label(ctx, PERFECT_TIMECODE, '#9aa3bd', 'bold 14px monospace', 452, 346, 'right');
  // Gentle slow dust motion only when not calm, no bands.
  if (!calm) {
    for (let i = 0; i < 8; i += 1) {
      const phase = (t * 0.05 + i * 0.125) % 1;
      ctx.globalAlpha = 0.25;
      rect(ctx, '#ffe9b0', 290 + ((i * 29) % 120), 120 + phase * 100, 2, 2);
    }
    ctx.globalAlpha = 1;
  }
  clueBadge({ ...c, t: c.t });
}
