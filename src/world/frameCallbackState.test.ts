import { describe, expect, it } from 'vitest'
import { scanStateSetters, type Finding } from './frameCallbackScan'

/**
 * No React state setter inside a `useFrame` callback (world-frame-pacing-polish, task 3.2; Requirements 3.1, 3.2, 3.5).
 * Calling a setter every frame would re-render the tree at display rate. Sources are read as raw text through Vite.
 */

const raw = import.meta.glob(['./**/*.ts', './**/*.tsx', '!./**/*.test.ts', '!./**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const SOURCES = Object.entries(raw)

const BAD = `
import { useFrame } from '@react-three/fiber'
import { useState, useReducer } from 'react'
export function Bad() {
  const [n, setN] = useState(0)
  const [s, send] = useReducer((a: number) => a + 1, 0)
  useFrame((_, dt) => {
    setN(n + dt)
    send()
  })
  useFrame(function () {
    setOther(1)
  })
  return null
}
`

const CLEAN = `
import { useFrame } from '@react-three/fiber'
import { useRef, useState } from 'react'
export function Clean() {
  const [n, setN] = useState(0)
  const ref = useRef(0)
  const onClick = () => setN(1)
  useFrame((_, dt) => {
    ref.current += dt
    color.setRGB(1, 0, 0)
    vec.set(0, 0, 0)
  })
  return null
}
`

describe('frame callback state-setter scanner', () => {
  it('flags state setters, dispatch and set[A-Z] calls inside useFrame bodies', () => {
    const r = scanStateSetters('bad.tsx', BAD)
    expect(r.frameCallbacks).toBe(2)
    expect(r.findings.map((f) => f.text)).toEqual(['setN(n + dt)', 'send()', 'setOther(1)'])
  })

  it('accepts a clean body, including method calls and setters used outside useFrame', () => {
    const r = scanStateSetters('clean.tsx', CLEAN)
    expect(r.frameCallbacks).toBe(1)
    expect(r.findings).toEqual([])
  })

  it('flags a useFrame callback it cannot inspect', () => {
    const r = scanStateSetters('x.tsx', 'useFrame(handler)')
    expect(r.findings.map((f) => f.kind)).toEqual(['UnscannableCallback'])
  })

  it('scans real sources and finds no state setter in any useFrame callback under src/world', () => {
    const files = SOURCES.map(([f]) => f)
    expect(files).toContain('./scene/MemoryShiftDriver.tsx')
    const all: Finding[] = []
    let callbacks = 0
    for (const [file, source] of SOURCES) {
      const r = scanStateSetters(file, source)
      all.push(...r.findings)
      callbacks += r.frameCallbacks
    }
    expect(callbacks).toBeGreaterThan(0)
    const report = all.map((v) => `${v.file}:${v.line} ${v.kind}: ${v.text.slice(0, 80)}`).join('\n')
    expect(report).toBe('')
  })
})
