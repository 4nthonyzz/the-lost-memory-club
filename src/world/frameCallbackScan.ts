import * as ts from 'typescript'

/**
 * Static allocation scanner logic (arcade-input-and-frame-pacing, tasks 10.3 and 10.4; Requirements 7.5-7.8).
 *
 * TEST SUPPORT ONLY: imported by `frameCallbackAllocation.test.ts` and `frameCallbackScan.test.ts`. No app code may
 * import it, so it is never part of the production bundle. It uses only the `typescript` compiler API (a devDependency)
 * and has no import from arcade, memories or core, so it stays inside the `src/world` boundary rules.
 *
 * Finds each `useFrame(callback)` call and reports any `new` expression, object literal or array literal inside the
 * callback body. Calls to helpers known to allocate (INDIRECT_ALLOCATORS) are reported too, because the allocation
 * happens in the helper and not syntactically in the callback. Every report must be matched by an ALLOWLIST entry
 * with a non-empty reason.
 */

/** Helpers that allocate internally; a call to one inside a frame callback needs an allow-list entry. */
export const INDIRECT_ALLOCATORS: readonly string[] = ['applyShift', 'blendPalette']

export interface AllowEntry {
  /** Path relative to `src/world/`, as produced by the glob (for example `./scene/MemoryShiftDriver.tsx`). */
  readonly file: string
  /** Substring that must appear in the source text of the reported node. */
  readonly match: string
  /** Why the allocation cannot be avoided. Must be non-empty. */
  readonly reason: string
}

export const ALLOWLIST: readonly AllowEntry[] = [
  {
    file: './scene/MemoryShiftDriver.tsx',
    match: 'applyShift(',
    reason:
      'applyShift calls blendPalette, which returns a fresh palette object per call. This runs only while the memory ' +
      'shift is animating (it returns early once settled). A blendPaletteInto helper is a documented follow-up outside this feature.',
  },
]

export interface Finding {
  readonly file: string
  readonly line: number
  readonly kind: string
  readonly text: string
}

export interface ScanResult {
  readonly findings: Finding[]
  /** Number of `useFrame(...)` calls seen in the scanned region. */
  readonly frameCallbacks: number
}

function parse(file: string, source: string): ts.SourceFile {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind)
  const diagnostics = (sf as unknown as { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics ?? []
  if (diagnostics.length > 0) {
    throw new Error(`Cannot parse ${file}: ${ts.flattenDiagnosticMessageText(diagnostics[0].messageText, '\n')}`)
  }
  return sf
}

function scanRegion(sf: ts.SourceFile, file: string, root: ts.Node): ScanResult {
  const findings: Finding[] = []
  let frameCallbacks = 0
  const report = (node: ts.Node, label: string): void => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
    findings.push({ file, line: line + 1, kind: label, text: node.getText(sf) })
  }

  const scanBody = (body: ts.Node): void => {
    const visit = (n: ts.Node): void => {
      if (ts.isNewExpression(n)) report(n, 'NewExpression')
      else if (ts.isObjectLiteralExpression(n)) report(n, 'ObjectLiteralExpression')
      else if (ts.isArrayLiteralExpression(n)) report(n, 'ArrayLiteralExpression')
      else if (ts.isCallExpression(n)) {
        const callee = n.expression
        const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : ''
        if (INDIRECT_ALLOCATORS.includes(name)) report(n, 'IndirectAllocatorCall')
      }
      ts.forEachChild(n, visit)
    }
    visit(body)
  }

  const find = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'useFrame') {
      frameCallbacks++
      const cb = n.arguments[0]
      if (cb && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb))) {
        scanBody(cb.body)
      } else {
        // A non-inline callback cannot be scanned here; fail loudly instead of skipping it silently.
        report(n, 'UnscannableCallback')
      }
    }
    ts.forEachChild(n, find)
  }
  find(root)
  return { findings, frameCallbacks }
}

/** Scans one source text. Throws on a file that cannot be parsed. */
export function scanSource(file: string, source: string): Finding[] {
  const sf = parse(file, source)
  return scanRegion(sf, file, sf).findings
}

/**
 * Scans only the top-level function (or arrow-function constant) called `name` in a source text.
 * Throws if the file cannot be parsed or the function is not found.
 */
export function scanFunction(file: string, source: string, name: string): ScanResult {
  const sf = parse(file, source)
  let target: ts.Node | undefined
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === name) target = stmt
    else if (ts.isVariableStatement(stmt)) {
      for (const d of stmt.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.name.text === name) target = d
      }
    }
  }
  if (!target) throw new Error(`Function ${name} not found in ${file}`)
  return scanRegion(sf, file, target)
}

const STATE_SETTER_NAME = /^set[A-Z]/

/** Names bound as the setter/dispatch of `useState` / `useReducer` anywhere in the source file. */
function collectDeclaredSetters(sf: ts.SourceFile): Set<string> {
  const names = new Set<string>()
  const visit = (n: ts.Node): void => {
    if (
      ts.isVariableDeclaration(n) &&
      ts.isArrayBindingPattern(n.name) &&
      n.initializer &&
      ts.isCallExpression(n.initializer)
    ) {
      const callee = n.initializer.expression
      const hook = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : ''
      if (hook === 'useState' || hook === 'useReducer') {
        const second = n.name.elements[1]
        if (second && ts.isBindingElement(second) && ts.isIdentifier(second.name)) names.add(second.name.text)
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return names
}

/**
 * Reports React state setter calls inside `useFrame(...)` callback bodies (world-frame-pacing-polish, task 3.2).
 * A call is flagged when its callee is an identifier that is a `useState` setter or `useReducer` dispatch declared in
 * the same file, or any bare identifier named `set[A-Z]...`. Method calls such as `color.setRGB(...)` are not flagged.
 */
export function scanStateSetters(file: string, source: string): ScanResult {
  const sf = parse(file, source)
  const declared = collectDeclaredSetters(sf)
  const findings: Finding[] = []
  let frameCallbacks = 0
  const report = (node: ts.Node, kind: string): void => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf))
    findings.push({ file, line: line + 1, kind, text: node.getText(sf) })
  }
  const scanBody = (body: ts.Node): void => {
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
        const name = n.expression.text
        if (declared.has(name) || STATE_SETTER_NAME.test(name)) report(n, 'StateSetterCall')
      }
      ts.forEachChild(n, visit)
    }
    visit(body)
  }
  const find = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'useFrame') {
      frameCallbacks++
      const cb = n.arguments[0]
      if (cb && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb))) scanBody(cb.body)
      else report(n, 'UnscannableCallback')
    }
    ts.forEachChild(n, find)
  }
  find(sf)
  return { findings, frameCallbacks }
}

/** Splits findings into those covered by an allow-list entry (with a non-empty reason) and those that are not. */
export function applyAllowlist(
  findings: readonly Finding[],
  allow: readonly AllowEntry[],
): { violations: Finding[]; used: Set<AllowEntry> } {
  const used = new Set<AllowEntry>()
  const violations: Finding[] = []
  for (const f of findings) {
    const entry = allow.find((a) => a.file === f.file && f.text.includes(a.match))
    if (entry && entry.reason.trim().length > 0) used.add(entry)
    else violations.push(f)
  }
  return { violations, used }
}
