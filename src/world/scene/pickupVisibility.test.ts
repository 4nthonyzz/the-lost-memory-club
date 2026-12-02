// @vitest-environment node
/**
 * gameplay-polish 7.2-7.4: raised tape/token visibility with material-only changes, a static highlight under
 * reduced motion, and unchanged scene budgets.
 */
import { describe, expect, it } from 'vitest'
import { COMPUTED_DRAW_CALLS, COMPUTED_TRIANGLES } from './budgetBaseline'
import { M3_LIGHT_COUNT } from './Lighting'
import { sceneDetailReport } from './modelDetail'
import { TEXTURE_IDS, totalTextureMemoryBytes } from './proceduralTextures'
import {
  PRE_FEATURE_TAPE_GLOW_OPACITY,
  PRE_FEATURE_TOKEN_EMISSIVE,
  TAPE_PULSE_AMPLITUDE,
  TOKEN_EMISSIVE_BASE,
  TOKEN_EMISSIVE_REDUCED,
  TOKEN_PULSE_AMPLITUDE,
  tapePulseScale,
  tokenEmissiveIntensity,
  tokenPulseScale,
  tokenSpinDelta,
} from './pickupPulse'
import { materials } from './sharedResources'
import propsSource from './Props.tsx?raw'

const TIMES = [0, 100, 250, 577, 1000, 4321, 98765]

describe('7.2 raised visibility thresholds', () => {
  it('tape glow opacity exceeds the pre-feature 0.92', () => {
    for (const m of [materials.tapeGlowMaya, materials.tapeGlowLeo, materials.tapeGlowSam]) {
      expect(m.opacity).toBeGreaterThan(PRE_FEATURE_TAPE_GLOW_OPACITY)
      expect(m.opacity).toBe(0.98)
    }
  })

  it('token emissive intensity never drops below the 0.45 floor and exceeds the old 0.2', () => {
    expect(TOKEN_EMISSIVE_BASE).toBeGreaterThanOrEqual(0.45)
    for (const t of TIMES) {
      expect(tokenEmissiveIntensity(t, false)).toBeGreaterThanOrEqual(0.45)
      expect(tokenEmissiveIntensity(t, false)).toBeGreaterThan(PRE_FEATURE_TOKEN_EMISSIVE)
    }
  })

  it('pulse amplitudes are widened to 0.05 (token) and 0.04 (tape) and stay in the x/z scale only', () => {
    expect(TOKEN_PULSE_AMPLITUDE).toBe(0.05)
    expect(TAPE_PULSE_AMPLITUDE).toBe(0.04)
    expect(Math.max(...TIMES.map((t) => tokenPulseScale(t, false)))).toBeLessThanOrEqual(1.05 + 1e-9)
    expect(propsSource).toContain('scale.set(pulse, 1, pulse)')
    expect(propsSource).not.toMatch(/position\.y\s*[+-]?=/)
  })
})

describe('7.3 reduced motion', () => {
  it('holds a constant raised scale, no spin and the raised emissive intensity', () => {
    for (const t of TIMES) {
      expect(tokenPulseScale(t, true)).toBe(1 + TOKEN_PULSE_AMPLITUDE)
      expect(tapePulseScale(t, true)).toBe(1 + TAPE_PULSE_AMPLITUDE)
      expect(tokenEmissiveIntensity(t, true)).toBe(TOKEN_EMISSIVE_REDUCED)
      expect(tokenSpinDelta(0.016, true)).toBe(0)
    }
    expect(TOKEN_EMISSIVE_REDUCED).toBeGreaterThan(TOKEN_EMISSIVE_BASE)
    expect(tokenSpinDelta(0.5, false)).toBeGreaterThan(0)
  })

  it('PhysicalTape and ArcadeToken read useReducedMotion and pass it to the helpers', () => {
    const tape = propsSource.slice(propsSource.indexOf('function PhysicalTape'))
    const token = propsSource.slice(propsSource.indexOf('function ArcadeToken'), propsSource.indexOf('const WORLD_TOKEN_IDS'))
    expect(tape.slice(0, tape.indexOf('const WORLD_TAPE_IDS'))).toMatch(/useReducedMotion\(\)[\s\S]*tapePulseScale\(performance\.now\(\), reduced\)/)
    expect(token).toMatch(/useReducedMotion\(\)/)
    expect(token).toContain('tokenSpinDelta(delta, reduced)')
    expect(token).toContain('tokenPulseScale(now, reduced)')
    expect(token).toContain('tokenEmissiveIntensity(now, reduced)')
  })
})

describe('7.4 budgets unchanged', () => {
  const report = sceneDetailReport()

  it('keeps triangles, draw calls, lights and textures', () => {
    expect(report.totalTriangles).toBe(COMPUTED_TRIANGLES) // 19,988 before task 1.1 of rescued-friends, 19,864 after it, +120 friends (task 2.1), -196 (friend-art-upgrade 1.1) = 19,788, +174 for the 3 x 98 triangle friends (friend-art-upgrade 2.1) = 19,962, +8 for the active-tape beacon (visual-camera-polish 2.1) = 19,970, -220 for the 110 invisible faces of visual-camera-polish 3.1 part A = 19,750, +96 for the FOR J. evidence case (visual-camera-polish 3.1 part B) = 19,846, +32 for the intro-beacon-polish 2.1 beacon (8 -> 40 triangles) = 19,878
    expect(report.totalTriangles).toBe(COMPUTED_TRIANGLES)
    expect(report.totalTriangles).toBeLessThanOrEqual(20000)
    expect(report.totalDrawCalls).toBe(COMPUTED_DRAW_CALLS) // 403 before task 1.1, 402 after it, +3 friend figures (task 2.1); friend-art-upgrade 1.1 and visual-camera-polish 3.1 part A split no group; +1 beacon (visual-camera-polish 2.1) = 409, +6 FOR J. case (visual-camera-polish 3.1 part B) = 415
    expect(report.totalDrawCalls).toBe(415)
    expect(M3_LIGHT_COUNT).toBe(4)
    expect(report.textureCount).toBe(33) // 32 + the Character_Atlas of friend-art-upgrade 2.1
    expect(TEXTURE_IDS).toHaveLength(33)
    expect(report.textureMemoryBytes).toBe(totalTextureMemoryBytes())
  })

  it('adds no light, texture or extra mesh to the pickup components', () => {
    expect(propsSource).not.toMatch(/<(pointLight|spotLight|directionalLight|ambientLight)/)
    expect(propsSource).not.toMatch(/CanvasTexture|TextureLoader|\.clone\(\)/)
  })
})
