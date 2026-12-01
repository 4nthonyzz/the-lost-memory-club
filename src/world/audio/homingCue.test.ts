// Feature: player-guidance, task 2.1. Properties 3 and 4 plus the engine gating (fast-check is not installed, so the
// properties are checked over dense deterministic samples). Audible quality is not covered by these tests.
import { describe, expect, it } from 'vitest'
import {
  HOMING_FAR_M,
  HOMING_IDLE_SEC,
  HOMING_NEAR_M,
  HOMING_PEAK_GAIN,
  HOMING_TAU_SEC,
  BGM_BASE_GAIN,
  SFX_BUS_GAIN,
  createWorldAudioEngine,
  homingGain,
  type AudioContextLike,
} from './worldAudio'

class P {
  value = 0
  targets: Array<{ target: number; time: number; tau: number }> = []
  setValueAtTime(v: number) {
    this.value = v
  }
  linearRampToValueAtTime(v: number) {
    this.value = v
  }
  exponentialRampToValueAtTime(v: number) {
    this.value = v
  }
  cancelScheduledValues() {}
  setTargetAtTime(target: number, time: number, tau: number) {
    this.targets.push({ target, time, tau })
  }
}
class N {
  connections: unknown[] = []
  disconnected = 0
  connect(d: unknown) {
    this.connections.push(d)
  }
  disconnect() {
    this.disconnected += 1
  }
}
class G extends N {
  gain = new P()
}
class O extends N {
  type = 'sine'
  frequency = new P()
  detune = new P()
  started: number | undefined
  stopCalls = 0
  onended: (() => void) | null = null
  start(w?: number) {
    this.started = w ?? 0
  }
  stop() {
    this.stopCalls += 1
  }
}
class F extends N {
  type = ''
  frequency = new P()
  Q = new P()
}
class S extends N {
  buffer: unknown = null
  loop = false
  onended: (() => void) | null = null
  start() {}
  stop() {}
}
class Ctx {
  currentTime = 0
  state = 'suspended'
  sampleRate = 8000
  destination = new N()
  closed = 0
  gains: G[] = []
  oscs: O[] = []
  created = 0
  resume() {
    this.state = 'running'
  }
  suspend() {
    this.state = 'suspended'
  }
  close() {
    this.closed += 1
    this.state = 'closed'
  }
  createGain() {
    this.created += 1
    const n = new G()
    this.gains.push(n)
    return n
  }
  createOscillator() {
    this.created += 1
    const n = new O()
    this.oscs.push(n)
    return n
  }
  createBiquadFilter() {
    return new F()
  }
  createBufferSource() {
    return new S()
  }
  createBuffer(_c: number, length: number) {
    const d = new Float32Array(length)
    return { getChannelData: () => d }
  }
  createDelay() {
    return new N()
  }
}

function setup() {
  const ctx = new Ctx()
  const engine = createWorldAudioEngine({ contextFactory: () => ctx as unknown as AudioContextLike })
  return { ctx, engine }
}

/** Unlocked engine. Returns the nodes created by the first audible setHomingCue call (the cue builds lazily). */
function withCue(distance = 0.5) {
  const s = setup()
  s.engine.unlock()
  const g0 = s.ctx.gains.length
  const o0 = s.ctx.oscs.length
  s.engine.setHomingCue(distance)
  const gains = s.ctx.gains.slice(g0)
  const oscs = s.ctx.oscs.slice(o0)
  // The level gain is the first gain built, and it is the only one connected to master.
  const level = gains[0]
  return { ...s, gains, oscs, level }
}

const lastTarget = (g: G) => g.gain.targets[g.gain.targets.length - 1]

describe('homingGain (Properties 3 and 4)', () => {
  const samples: number[] = []
  for (let d = 0; d <= 20; d += 0.05) samples.push(d)

  it('is monotonic non-increasing and bounded to [0, peak]', () => {
    let prev = Infinity
    for (const d of samples) {
      const v = homingGain(d)
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(HOMING_PEAK_GAIN)
      expect(v).toBeLessThanOrEqual(prev)
      prev = v
    }
  })

  it('is at peak near the tape and zero from HOMING_FAR_M on', () => {
    expect(homingGain(0)).toBe(HOMING_PEAK_GAIN)
    expect(homingGain(HOMING_NEAR_M)).toBe(HOMING_PEAK_GAIN)
    expect(homingGain(HOMING_FAR_M)).toBe(0)
    expect(homingGain(50)).toBe(0)
    expect(homingGain(Infinity)).toBe(0)
    expect(homingGain(5)).toBeGreaterThan(0)
    expect(homingGain(5)).toBeLessThan(HOMING_PEAK_GAIN)
  })

  it('is zero for null, NaN and negative distances', () => {
    expect(homingGain(null)).toBe(0)
    expect(homingGain(NaN)).toBe(0)
    expect(homingGain(-1)).toBe(0)
  })

  it('is zero whenever muted, locked or an overlay is open, for any distance', () => {
    for (const d of samples) {
      expect(homingGain(d, { muted: true })).toBe(0)
      expect(homingGain(d, { unlocked: false })).toBe(0)
      expect(homingGain(d, { overlayOpen: true })).toBe(0)
    }
    expect(homingGain(1, { muted: false, unlocked: true, overlayOpen: false })).toBe(HOMING_PEAK_GAIN)
  })

  it('stays well below the music bed and the SFX bus', () => {
    // Peak 0.05 is about -26 dBFS; the SFX bus is 0.6 and loud one-shots reach about 0.5 at master.
    expect(20 * Math.log10(HOMING_PEAK_GAIN)).toBeLessThan(-24)
    expect(HOMING_PEAK_GAIN).toBeLessThan(SFX_BUS_GAIN / 10)
    expect(HOMING_PEAK_GAIN).toBeLessThan(BGM_BASE_GAIN / 2)
  })
})

describe('engine homing cue', () => {
  it('does nothing before unlock', () => {
    const { ctx, engine } = setup()
    engine.setHomingCue(0.5)
    expect(ctx.oscs).toHaveLength(0)
  })

  it('builds a hum with an LFO and targets the curve value through setTargetAtTime', () => {
    const { ctx, level, oscs } = withCue(5)
    expect(oscs).toHaveLength(3)
    expect(oscs.every((o) => o.started !== undefined)).toBe(true)
    expect(level.connections).toContain(ctx.gains[0]) // master
    expect(level.gain.value).toBe(0)
    const t = lastTarget(level)
    expect(t.target).toBeCloseTo(homingGain(5), 10)
    expect(t.tau).toBe(HOMING_TAU_SEC)
  })

  it('follows distance and skips redundant re-schedules', () => {
    const { engine, level } = withCue(8)
    const far = lastTarget(level).target
    engine.setHomingCue(2)
    const near = lastTarget(level).target
    expect(near).toBeGreaterThan(far)
    const count = level.gain.targets.length
    engine.setHomingCue(2)
    engine.setHomingCue(2.00001)
    expect(level.gain.targets).toHaveLength(count)
  })

  it('ramps to 0 when the active tape becomes null, then stops the nodes after the idle time', () => {
    const { ctx, engine, level, oscs, gains } = withCue(1)
    engine.setHomingCue(null)
    expect(lastTarget(level).target).toBe(0)
    expect(oscs.every((o) => o.stopCalls === 0)).toBe(true)
    ctx.currentTime += HOMING_IDLE_SEC + 0.1
    engine.setHomingCue(null)
    expect(oscs.every((o) => o.stopCalls >= 1 && o.disconnected >= 1)).toBe(true)
    expect(gains.every((g) => g.disconnected >= 1)).toBe(true)
    // A new audible request rebuilds the cue.
    const before = ctx.oscs.length
    engine.setHomingCue(1)
    expect(ctx.oscs.length).toBe(before + 3)
  })

  it('is silent while an overlay is open, muted, or hidden', () => {
    const { engine, level } = withCue(1)
    expect(lastTarget(level).target).toBe(HOMING_PEAK_GAIN)
    engine.setHomingCue(1, true)
    expect(lastTarget(level).target).toBe(0)
    engine.setHomingCue(1, false)
    expect(lastTarget(level).target).toBe(HOMING_PEAK_GAIN)
    engine.setMuted(true)
    engine.setHomingCue(1)
    expect(lastTarget(level).target).toBe(0)
    engine.setMuted(false)
    engine.setHomingCue(1)
    expect(lastTarget(level).target).toBe(HOMING_PEAK_GAIN)
    engine.setHidden(true)
    engine.setHomingCue(1)
    expect(lastTarget(level).target).toBe(0)
  })

  it('never builds nodes when muted, overlay open, or no tape is active', () => {
    for (const run of [
      (e: ReturnType<typeof setup>['engine']) => {
        e.setMuted(true)
        e.setHomingCue(0.5)
      },
      (e: ReturnType<typeof setup>['engine']) => e.setHomingCue(0.5, true),
      (e: ReturnType<typeof setup>['engine']) => e.setHomingCue(null),
      (e: ReturnType<typeof setup>['engine']) => e.setHomingCue(HOMING_FAR_M + 1),
    ]) {
      const { ctx, engine } = setup()
      engine.unlock()
      const before = ctx.created
      run(engine)
      expect(ctx.created).toBe(before)
    }
  })

  it('allocates no nodes per frame once built', () => {
    const { ctx, engine } = withCue(3)
    const before = ctx.created
    for (let i = 0; i < 500; i += 1) engine.setHomingCue(3 + (i % 7) * 0.01)
    expect(ctx.created).toBe(before)
  })

  it('stops and disconnects every node on dispose', () => {
    const { ctx, engine, oscs, gains } = withCue(1)
    engine.dispose()
    expect(oscs.every((o) => o.stopCalls >= 1 && o.disconnected >= 1)).toBe(true)
    expect(gains.every((g) => g.disconnected >= 1)).toBe(true)
    expect(ctx.closed).toBe(1)
    const before = ctx.created
    expect(() => engine.setHomingCue(0.5)).not.toThrow()
    expect(ctx.created).toBe(before)
  })

  it('never throws without Web Audio', () => {
    const e = createWorldAudioEngine({ contextFactory: () => null })
    expect(() => {
      e.unlock()
      e.setHomingCue(1)
      e.setHomingCue(null, true)
      e.dispose()
    }).not.toThrow()
    const t = createWorldAudioEngine({
      contextFactory: () => {
        throw new Error('blocked')
      },
    })
    expect(() => {
      t.unlock()
      t.setHomingCue(1)
    }).not.toThrow()
  })

  it('swallows errors from a broken context and stops retrying', () => {
    const { ctx, engine } = setup()
    engine.unlock()
    ctx.createOscillator = () => {
      throw new Error('boom')
    }
    expect(() => engine.setHomingCue(1)).not.toThrow()
    const before = ctx.created
    engine.setHomingCue(1)
    expect(ctx.created).toBe(before)
  })
})

describe('homing cue source', () => {
  const raw = import.meta.glob('./worldAudio.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
  const source = Object.values(raw)[0] ?? ''
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')

  it('uses no JS timers anywhere in the engine', () => {
    expect(strip(source)).not.toMatch(/\b(setInterval|setTimeout|requestAnimationFrame)\b/)
  })

  it('has no allocation in the per-frame setHomingCue path', () => {
    const start = source.indexOf('function setHomingCue(')
    const end = source.indexOf('function teardownAfterFailure(')
    expect(start).toBeGreaterThan(0)
    expect(end).toBeGreaterThan(start)
    const hot = strip(source.slice(start, end))
    expect(hot).not.toMatch(/\bnew\s/)
    expect(hot).not.toMatch(/=>/)
    expect(hot).not.toMatch(/\.(map|filter|slice|concat)\(/)
    expect(hot).not.toMatch(/[=(,]\s*\[/)
    // The only builder call sits behind the one-time `if (!homing)` guard.
    expect(hot.match(/buildHoming\(/g)).toHaveLength(1)
  })
})
