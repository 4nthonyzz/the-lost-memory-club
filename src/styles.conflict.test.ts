import { describe, expect, it } from 'vitest'

// Vitest replaces CSS modules (even with `?raw`) by an empty string, and the project has no
// @types/node, so read the file through Node's built-in fs with a minimal local type.
type NodeFs = { readFileSync(url: URL, encoding: 'utf8'): string }
type NodeProcess = { getBuiltinModule(id: 'node:fs'): NodeFs }
const nodeFs = (globalThis as unknown as { process: NodeProcess }).process.getBuiltinModule('node:fs')
const css = nodeFs.readFileSync(new URL('./styles.css', import.meta.url), 'utf8')

/** Guards against leftover merge-conflict markers and lost rules in styles.css. */

const HEAD_ONLY_SELECTORS = [
  '.scene-frame',
  '.save-row',
  '.tape-shelf',
  '.tape-shelf__item',
  '.tape-shelf__title',
  '.tape-shelf__locked',
  '.dev-panel',
  '.dev-panel .eyebrow',
  '.dev-panel__secrets',
  '.dev-panel__check',
  '.dev-panel__check input',
  'footer',
  '.journal-slot',
]

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

describe('styles.css merge resolution', () => {
  it('contains no conflict marker lines', () => {
    expect(css).not.toMatch(/^(<{7}|={7}|>{7})(\s|$)/m)
  })

  it('has exactly one .fineprint rule with the main-side values', () => {
    const rules = css.match(/^\.fineprint\s*\{[^}]*\}/gm) ?? []
    expect(rules).toHaveLength(1)
    expect(rules[0]).toContain('font-size: 11px !important')
    expect(rules[0]).toContain('color: #a4a9bc !important')
    expect(rules[0]).toContain('margin-top: 15px')
  })

  it.each(HEAD_ONLY_SELECTORS)('keeps the %s rule', (selector) => {
    expect(css).toMatch(new RegExp(`^${escapeRegExp(selector)}\\s*\\{`, 'm'))
  })

  it('keeps both @media blocks', () => {
    expect(css).toContain('@media(max-width: 850px)')
    expect(css).toContain('@media(max-width: 500px)')
  })

  it('has balanced braces', () => {
    const open = (css.match(/\{/g) ?? []).length
    const close = (css.match(/\}/g) ?? []).length
    expect(open).toBe(close)
  })
})
