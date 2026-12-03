import { describe, expect, it } from 'vitest'
import {
  ALLOWLIST,
  applyAllowlist,
  scanFunction,
  scanSource,
  type AllowEntry,
} from './frameCallbackScan'

/**
 * Scanner fixtures and file-specific checks (arcade-input-and-frame-pacing, task 10.4; Requirements 7.5-7.8).
 * The scanner itself lives in `frameCallbackScan.ts`; the whole-tree run is in `frameCallbackAllocation.test.ts`.
 */

const raw = import.meta.glob(['./scene/EndingCinematic.tsx', './scene/FriendFigures.tsx', './scene/Props.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const src = (file: string): string => {
  const s = raw[file]
  if (typeof s !== 'string') throw new Error(`missing source ${file}`)
  return s
}

const BAD = `
import { useFrame } from '@react-three/fiber'
export function Bad() {
  useFrame(() => {
    const v = new Vector3(1, 2, 3)
    const o = { x: 1 }
    const a = [1, 2]
    helper(v, o, a)
  })
  return null
}
`

const CLEAN = `
export function Good() {
  useFrame((_, dt) => {
    ref.current.rotation.y += dt
  })
  return null
}
`

const SHIFT = `
export function Shift() {
  useFrame((_, dt) => {
    applyShift(t, dt)
  })
  return null
}
`

describe('scanner fixtures', () => {
  it('flags new, object literal and array literal in a deliberately bad useFrame body', () => {
    const kinds = scanSource('./bad.tsx', BAD).map((f) => f.kind)
    expect(kinds).toEqual(['NewExpression', 'ObjectLiteralExpression', 'ArrayLiteralExpression'])
  })

  it('reports no finding for a clean body, and ignores allocations outside useFrame', () => {
    expect(scanSource('./clean.tsx', CLEAN)).toEqual([])
    expect(scanSource('./outside.tsx', `const x = { a: new Map() }\nfunction f() { return [1] }`)).toEqual([])
  })

  it('reports a callback that is not an inline function instead of skipping it', () => {
    expect(scanSource('./ref.tsx', `useFrame(tick)`).map((f) => f.kind)).toEqual(['UnscannableCallback'])
  })

  it('throws on a file that cannot be parsed', () => {
    expect(() => scanSource('./broken.ts', 'function (')).toThrow(/Cannot parse/)
  })

  it('flags a call to a known allocating helper', () => {
    expect(scanSource('./shift.tsx', SHIFT).map((f) => f.kind)).toEqual(['IndirectAllocatorCall'])
  })

  it('accepts an allow-listed call that has a reason', () => {
    const allow: AllowEntry[] = [{ file: './shift.tsx', match: 'applyShift(', reason: 'Runs only while animating.' }]
    const { violations, used } = applyAllowlist(scanSource('./shift.tsx', SHIFT), allow)
    expect(violations).toEqual([])
    expect(used.has(allow[0])).toBe(true)
  })

  it('rejects an allow-list entry with an empty or blank reason', () => {
    for (const reason of ['', '   ']) {
      const allow: AllowEntry[] = [{ file: './shift.tsx', match: 'applyShift(', reason }]
      const { violations, used } = applyAllowlist(scanSource('./shift.tsx', SHIFT), allow)
      expect(violations).toHaveLength(1)
      expect(used.size).toBe(0)
    }
  })

  it('does not let an allow-list entry for another file cover a finding', () => {
    const allow: AllowEntry[] = [{ file: './other.tsx', match: 'applyShift(', reason: 'x' }]
    expect(applyAllowlist(scanSource('./shift.tsx', SHIFT), allow).violations).toHaveLength(1)
  })

  it('keeps every real allow-list entry reasoned', () => {
    for (const a of ALLOWLIST) expect(a.reason.trim().length).toBeGreaterThan(0)
  })
})

describe('specific frame callbacks are allocation-free', () => {
  it('EndingCinematic.tsx: every useFrame body in the file is clean', () => {
    const file = './scene/EndingCinematic.tsx'
    const findings = scanSource(file, src(file))
    expect(findings).toEqual([])
    for (const fn of ['CtrScreen', 'EndingCinematic']) {
      expect(scanFunction(file, src(file), fn).frameCallbacks, fn).toBeGreaterThanOrEqual(1)
    }
  })

  it('FriendFigures has a clean useFrame body', () => {
    const file = './scene/FriendFigures.tsx'
    expect(src(file)).toContain('useFrame(')
    expect(scanSource(file, src(file))).toEqual([])
  })

  it.each(['ArcadeToken', 'PhysicalTape', 'TapeBeacon', 'ForJBox'])('Props.tsx %s has a clean useFrame body', (name) => {
    const file = './scene/Props.tsx'
    const { findings, frameCallbacks } = scanFunction(file, src(file), name)
    expect(frameCallbacks).toBe(1)
    expect(findings).toEqual([])
  })
})
