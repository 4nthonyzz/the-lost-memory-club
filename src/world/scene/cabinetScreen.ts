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
import type { AttractTextureId } from './proceduralTextures'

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

/** Attract textures a rescued friend freezes on the clean frame 0, keyed by texture id. */
export function frozenAttractTextures(rescued: { readonly maya: boolean; readonly leo: boolean; readonly sam: boolean } | undefined): Readonly<Partial<Record<AttractTextureId, boolean>>> {
  const out: Partial<Record<AttractTextureId, boolean>> = {}
  if (!rescued) return out
  for (const f of FRIEND_ORDER) if (rescued[f]) out[FRIEND_CABINETS[f].texture] = true
  return out
}
