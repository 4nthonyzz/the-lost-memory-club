import { describe, expect, it } from 'vitest';

// Vitest replaces CSS modules (even with `?raw`) by an empty string, and the project has no
// @types/node, so read the files through Node's built-in fs with a minimal local type.
type NodeFs = { readFileSync(url: URL, encoding: 'utf8'): string };
type NodeProcess = { getBuiltinModule(id: 'node:fs'): NodeFs };
const nodeFs = (globalThis as unknown as { process: NodeProcess }).process.getBuiltinModule('node:fs');
const read = (path: string): string => nodeFs.readFileSync(new URL(path, import.meta.url), 'utf8');

const FILES = {
  'styles.css': read('./styles.css'),
  'ui.css': read('./ui/ui.css'),
  'world.css': read('./world/overlay/world.css'),
};
const ALL = Object.values(FILES).join('\n');

/** cabinet-menu-hud 3.1: source checks for the two HUD stacks. Comments are stripped before matching. */
const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declarations of every rule (also inside @media) whose selector list contains `selector` exactly. */
function declarations(css: string, selector: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of strip(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!m[1].split(',').some((s) => s.trim() === selector)) continue;
    for (const decl of m[2].split(';')) {
      const i = decl.indexOf(':');
      if (i > 0) out.set(decl.slice(0, i).trim(), decl.slice(i + 1).trim());
    }
  }
  return out;
}

const STACKS: ReadonlyArray<readonly [string, string, 'top' | 'bottom']> = [
  ['ui.css', '.hud-stack', 'top'],
  ['world.css', '.world-stack', 'top'],
];

describe('HUD stack containers', () => {
  it.each([
    ['ui.css', '.hud-stack'],
    ['world.css', '.world-stack'],
  ])('%s: %s is a centred vertical flex column with an 8px gap', (file, selector) => {
    const d = declarations(FILES[file as keyof typeof FILES], selector);
    expect(d.get('display')).toBe('flex');
    expect(d.get('flex-direction')).toBe('column');
    expect(d.get('align-items')).toBe('center');
    expect(d.get('gap')).toBe('8px');
    expect(d.get('position')).toBe('absolute');
  });

  it.each([
    ['ui.css', '.hud-stack--top', 'top'],
    ['world.css', '.world-stack--top', 'top'],
    ['ui.css', '.hud-stack--bottom', 'bottom'],
    ['world.css', '.world-stack--bottom', 'bottom'],
  ])('%s: %s is anchored with %s only', (file, selector, edge) => {
    const d = declarations(FILES[file as keyof typeof FILES], selector);
    expect(d.has(edge)).toBe(true);
    expect(d.has(edge === 'top' ? 'bottom' : 'top')).toBe(false);
  });

  it('keeps the stacks below the modal layer (z-index 20) and above the corner HUD (z-index 5)', () => {
    for (const [file, selector] of STACKS) {
      const z = Number(declarations(FILES[file as keyof typeof FILES], selector).get('z-index'));
      expect(z).toBeGreaterThan(5);
      expect(z).toBeLessThan(20);
    }
  });
});

const STACKED_CHILDREN = [
  '.hud-objective',
  '.hud-hint',
  '.hud-status',
  '.world-capture',
  '.world-panel-notice',
  '.world-keyboard-look',
  '.world-prompt-region',
  '.world-message-region',
  '.world-hand-cue',
];

describe('stacked HUD children', () => {
  it.each(STACKED_CHILDREN)('%s has no fixed offsets, no absolute position and no centring transform', (selector) => {
    const d = declarations(ALL, selector);
    expect(d.size).toBeGreaterThan(0);
    for (const prop of ['top', 'bottom', 'left', 'right', 'inset']) expect(d.has(prop), `${selector} sets ${prop}`).toBe(false);
    expect(['absolute', 'fixed']).not.toContain(d.get('position'));
    expect(d.get('transform') ?? '').not.toContain('translate');
  });

  const order = (selector: string): number => Number(declarations(ALL, selector).get('order'));

  it('orders the top stack: objective, panel notice, hint and capture, keyboard look', () => {
    expect(order('.hud-objective')).toBeLessThan(order('.world-panel-notice'));
    expect(order('.world-panel-notice')).toBeLessThan(order('.hud-hint'));
    expect(order('.hud-hint')).toBe(order('.world-capture'));
    expect(order('.world-capture')).toBeLessThan(order('.world-keyboard-look'));
  });

  it('orders the bottom stack: coin cue, prop message, prompt, App toast', () => {
    expect(order('.world-hand-cue')).toBeLessThan(order('.world-message-region'));
    expect(order('.world-message-region')).toBeLessThan(order('.world-prompt-region'));
    expect(order('.world-prompt-region')).toBeLessThan(order('.hud-status'));
  });

  it('layers the bottom stack: toast above prompt above message', () => {
    const z = (selector: string): number => Number(declarations(ALL, selector).get('z-index'));
    expect(z('.hud-status')).toBeGreaterThan(z('.world-prompt-region'));
    expect(z('.world-prompt-region')).toBeGreaterThan(z('.world-message-region'));
  });

  it('cancels the flex gap of the empty live regions', () => {
    expect(declarations(ALL, '.world-prompt-region:empty').get('margin-bottom')).toBe('-8px');
    expect(declarations(ALL, '.world-message-region:empty').get('margin-bottom')).toBe('-8px');
  });
});

describe('stylesheet validity', () => {
  it('has no malformed hex colours in declaration values', () => {
    const bad: string[] = [];
    for (const [file, css] of Object.entries(FILES)) {
      for (const m of strip(css).matchAll(/:\s*[^;{}]*?(#[0-9a-zA-Z]+)\b[^;{}]*[;}]/g)) {
        if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(m[1])) bad.push(`${file}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('adds no animation to the HUD stack rules', () => {
    for (const selector of ['.hud-stack', '.hud-stack--top', '.hud-stack--bottom', '.world-stack', '.world-stack--top', '.world-stack--bottom']) {
      const d = declarations(ALL, selector);
      expect(d.has('animation')).toBe(false);
      expect(d.has('transition')).toBe(false);
    }
  });

  it('switches the hand cue animation off for reduced motion', () => {
    expect(strip(FILES['world.css'])).toMatch(/prefers-reduced-motion:\s*reduce\)\s*\{\s*\.world-hand-cue\s*\{\s*animation:\s*none/);
  });
});
