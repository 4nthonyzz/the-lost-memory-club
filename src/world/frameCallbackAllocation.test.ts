import { describe, expect, it } from 'vitest'
import { ALLOWLIST, applyAllowlist, scanSource, type Finding } from './frameCallbackScan'

/**
 * Static allocation scanner run (arcade-input-and-frame-pacing, task 10.3; Requirements 7.5-7.8).
 *
 * Parses every non-test `.ts`/`.tsx` file under `src/world/` (scanner logic lives in `frameCallbackScan.ts`) and fails
 * on any unallowed allocation inside a `useFrame` callback body.
 *
 * Sources are read as raw text through Vite (the project has no @types/node).
 */

const raw = import.meta.glob(['./**/*.ts', './**/*.tsx', '!./**/*.test.ts', '!./**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const SOURCES = Object.entries(raw)

describe('frame callback allocation scanner', () => {
  it('finds source files to scan, including the known useFrame callers', () => {
    const files = SOURCES.map(([f]) => f)
    expect(files.length).toBeGreaterThan(10)
    expect(files).toContain('./scene/MemoryShiftDriver.tsx')
    expect(files).toContain('./controller/usePlayerRig.ts')
    expect(files).toContain('./scene/EndingCinematic.tsx')
  })

  it('parses every file under src/world and finds no unallowed allocation in a useFrame callback', () => {
    const all: Finding[] = []
    for (const [file, source] of SOURCES) all.push(...scanSource(file, source))
    const { violations } = applyAllowlist(all, ALLOWLIST)
    const report = violations.map((v) => `${v.file}:${v.line} ${v.kind}: ${v.text.slice(0, 80)}`).join('\n')
    expect(report).toBe('')
  })

  it('gives every allow-list entry a non-empty reason, and every entry matches a real finding', () => {
    for (const a of ALLOWLIST) {
      expect(a.file.length).toBeGreaterThan(0)
      expect(a.match.length).toBeGreaterThan(0)
      expect(a.reason.trim().length).toBeGreaterThan(0)
    }
    const all: Finding[] = []
    for (const [file, source] of SOURCES) all.push(...scanSource(file, source))
    const { used } = applyAllowlist(all, ALLOWLIST)
    for (const a of ALLOWLIST) expect(used.has(a), `stale allow-list entry ${a.file} ${a.match}`).toBe(true)
  })

  it('includes the MemoryShiftDriver applyShift/blendPalette entry', () => {
    expect(ALLOWLIST.some((a) => a.file === './scene/MemoryShiftDriver.tsx' && a.match.includes('applyShift'))).toBe(true)
  })
})
