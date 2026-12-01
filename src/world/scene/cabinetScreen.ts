/**
 * Cabinet screen state (rescued-friends task 4.1). Pure: no three.js, React or DOM imports, so it is unit-testable without WebGL.
 *
 * Today the "unstable" cabinet signal is the animated attract texture (redrawn in place at up to 24 Hz by Effects) tinted by the
 * Memory_Shift blend. The screens are MeshBasicMaterial (no emissive channel), so the screen brightness is the material colour
 * multiplier. A rescued cabinet keeps its own material and texture: its texture is frozen on the clean frame 0 and its base colour
 * multiplier becomes a warm steady tint. Nothing is added to the scene.
 */
import type { ArcadeGameKind, FriendId } from '../worldTypes'
import { ARCADE_SCREEN_BASE_COLORS, BASE_ARCADE_SCREEN_COLOR, mixHex } from './memoryShift'
import type { AttractTextureId, Ctx2D } from './proceduralTextures'

export interface CabinetScreenState {
  /** True while the haunted flicker/glitch signal runs (animated attract redraws). Never true under reduced motion. */
  flicker: boolean
  /** Constant brightness factor of the screen colour multiplier (the MeshBasicMaterial has no emissive channel). */
  emissiveIntensity: number
  /** Colour multiplier of the screen before it is scaled by emissiveIntensity and tinted by Memory_Shift. */
  tint: string
  /** True while the attract texture is redrawn over time. False means a static frame. */
  animate: boolean
}

export const UNSTABLE_SCREEN_INTENSITY = 1
export const CLEARED_SCREEN_INTENSITY = 1
export const UNSTABLE_SCREEN_TINT = BASE_ARCADE_SCREEN_COLOR
/** Slightly warm white: the rescued glow reads calm next to the cold green, violet and amber attract art. */
export const CLEARED_SCREEN_TINT = '#fff0d6'

/** Which screen state a cabinet shows. Reduced motion freezes both states. */
export function cabinetScreenState(rescued: boolean, reduced: boolean): CabinetScreenState {
  if (rescued) return { flicker: false, emissiveIntensity: CLEARED_SCREEN_INTENSITY, tint: CLEARED_SCREEN_TINT, animate: false }
  return { flicker: !reduced, emissiveIntensity: UNSTABLE_SCREEN_INTENSITY, tint: UNSTABLE_SCREEN_TINT, animate: !reduced }
}

/** Per-friend cabinet: the arcade game kind, its attract texture and its own screen material key. */
export const FRIEND_CABINETS: Readonly<Record<FriendId, { game: ArcadeGameKind; texture: AttractTextureId; material: 'arcadeScreenSnake' | 'arcadeScreenMaze' | 'arcadeScreenFrequency' }>> = Object.freeze({
  maya: { game: 'snake', texture: 'attractSnake', material: 'arcadeScreenSnake' },
  leo: { game: 'maze', texture: 'attractMaze', material: 'arcadeScreenMaze' },
  sam: { game: 'frequency', texture: 'attractFrequency', material: 'arcadeScreenFrequency' },
})

const FRIEND_ORDER: readonly FriendId[] = ['maya', 'leo', 'sam']

/** The friend whose cabinet shows `game`. */
export function friendOfGame(game: ArcadeGameKind): FriendId {
  return FRIEND_ORDER.find((f) => FRIEND_CABINETS[f].game === game) ?? 'maya'
}

function scaleHex(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * k))))
  return `#${ch.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

/**
 * The colour Memory_Shift restores at t = 0 for a cabinet screen. Unrescued: exactly the existing base (white with a texture, the flat
 * game colour without). Rescued: the warm steady tint (with a texture), or the flat game colour mixed toward it (without).
 */
export function cabinetScreenBaseColor(game: ArcadeGameKind, textured: boolean, rescued: boolean): string {
  // The colour multiplier is identical with and without reduced motion (only the animation differs).
  const state = cabinetScreenState(rescued, false)
  const tint = scaleHex(state.tint, state.emissiveIntensity)
  if (textured) return tint
  const flat = ARCADE_SCREEN_BASE_COLORS[game]
  return rescued ? mixHex(flat, tint, 0.3) : flat
}

/** Diegetic in-scene canvas text, kept in English like every other canvas text in the world (see src/world/README.md). */
export const RESCUED_BADGE_TEXT = 'RESCUED'
export const RESCUED_SUBTITLE_TEXT = 'SIGNAL CLEAR'

export interface RescuedOverlayTheme {
  /** Calm emerald: status bar fill, divider, subtitle. */
  emerald: string
  /** Warm gold: badge border, title, bar frame, pips. */
  gold: string
  /** Near-black green behind the badge and under the bar. */
  panel: string
}

export const RESCUED_OVERLAY_THEME: RescuedOverlayTheme = Object.freeze({ emerald: '#2ecc8f', gold: '#f2c14e', panel: '#06140f' })

/**
 * Friend-art-upgrade 3.1. Draws the Rescued_Badge on a Cabinet_Screen canvas that already holds the clean attract frame 0:
 * a framed RESCUED panel with a SIGNAL CLEAR line and a full emerald and gold status bar near the bottom. Pure: only calls the
 * 2D context, never clears it, uses no randomness, and scales every size by `w / 256` (the screens are 256 x 256).
 * The caller draws it only on the frozen rescued frame, so there is no per-frame cost.
 */
export function drawRescuedOverlay(ctx: Ctx2D, w: number, h: number, theme: RescuedOverlayTheme = RESCUED_OVERLAY_THEME): void {
  const k = w / 256
  const fill = (x: number, y: number, rw: number, rh: number, color: string, alpha = 1) => {
    ctx.globalAlpha = alpha
    ctx.fillStyle = color
    ctx.fillRect(x, y, rw, rh)
  }
  const stroke = (x: number, y: number, rw: number, rh: number, color: string, lw: number, alpha = 1) => {
    ctx.globalAlpha = alpha
    ctx.strokeStyle = color
    ctx.lineWidth = lw
    ctx.strokeRect(x, y, rw, rh)
  }
  const label = (s: string, x: number, y: number, px: number, color: string, alpha = 1) => {
    ctx.globalAlpha = alpha
    ctx.font = `bold ${Math.max(7, Math.round(px))}px monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = color
    ctx.fillText(s, x, y)
  }
  // Badge panel: dark ground, gold frame, thin emerald inner line and four gold corner studs.
  const px = 28 * k
  const py = 76 * k
  const pw = w - 2 * px
  const ph = 88 * k
  fill(px, py, pw, ph, theme.panel, 0.9)
  stroke(px + k, py + k, pw - 2 * k, ph - 2 * k, theme.gold, 2 * k)
  stroke(px + 6 * k, py + 6 * k, pw - 12 * k, ph - 12 * k, theme.emerald, k, 0.8)
  for (const [sx, sy] of [[px, py], [px + pw - 6 * k, py], [px, py + ph - 6 * k], [px + pw - 6 * k, py + ph - 6 * k]] as const) fill(sx, sy, 6 * k, 6 * k, theme.gold)
  // Title with a one-pixel emerald shadow, divider and the status line.
  label(RESCUED_BADGE_TEXT, w / 2 + 1.5 * k, py + 30 * k + 1.5 * k, 30 * k, theme.emerald, 0.9)
  label(RESCUED_BADGE_TEXT, w / 2, py + 30 * k, 30 * k, theme.gold)
  fill(w / 2 - 70 * k, py + 52 * k, 140 * k, k, theme.emerald, 0.9)
  label(RESCUED_SUBTITLE_TEXT, w / 2, py + 68 * k, 14 * k, theme.emerald)
  // Calm status bar: dark track, full emerald fill, gold frame, gold pips and a gold end cap.
  const bx = 20 * k
  const bw = w - 2 * bx
  const bh = 12 * k
  const by = h - 28 * k
  fill(bx, by, bw, bh, theme.panel, 0.92)
  fill(bx + 2 * k, by + 2 * k, bw - 4 * k, bh - 4 * k, theme.emerald, 0.95)
  for (let i = 1; i < 8; i++) fill(bx + (bw * i) / 8, by + 2 * k, k, bh - 4 * k, theme.panel, 0.55)
  fill(bx + bw - 10 * k, by + 2 * k, 8 * k, bh - 4 * k, theme.gold)
  stroke(bx, by, bw, bh, theme.gold, k)
  ctx.globalAlpha = 1
}

/** Attract textures a rescued friend freezes on the clean frame 0, keyed by texture id. */
export function frozenAttractTextures(rescued: { readonly maya: boolean; readonly leo: boolean; readonly sam: boolean } | undefined): Readonly<Partial<Record<AttractTextureId, boolean>>> {
  const out: Partial<Record<AttractTextureId, boolean>> = {}
  if (!rescued) return out
  for (const f of FRIEND_ORDER) if (rescued[f]) out[FRIEND_CABINETS[f].texture] = true
  return out
}
