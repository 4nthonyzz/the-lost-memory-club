import { describe, expect, it } from 'vitest';
import { navDirectionFor, type NavDirection } from './navKeys';


// The project has no @types/node, so read files through Node's built-in fs with a minimal local type.
type NodeFs = { readFileSync(url: URL, encoding: 'utf8'): string };
type NodeProcess = { getBuiltinModule(id: 'node:fs'): NodeFs };
const nodeFs = (globalThis as unknown as { process: NodeProcess }).process.getBuiltinModule('node:fs');


const CODES: ReadonlyArray<readonly [string, NavDirection]> = [
  ['KeyW', 'up'],
  ['ArrowUp', 'up'],
  ['KeyA', 'left'],
  ['ArrowLeft', 'left'],
  ['KeyS', 'down'],
  ['ArrowDown', 'down'],
  ['KeyD', 'right'],
  ['ArrowRight', 'right'],
];

describe('navDirectionFor', () => {
  it.each(CODES)('maps code %s to %s', (code, direction) => {
    expect(navDirectionFor({ code, key: '' })).toBe(direction);
  });

  it.each([
    ['w', 'up'],
    ['W', 'up'],
    ['a', 'left'],
    ['A', 'left'],
    ['s', 'down'],
    ['S', 'down'],
    ['d', 'right'],
    ['D', 'right'],
  ] as const)('falls back to key %s -> %s when code is not a Nav_Key', (key, direction) => {
    expect(navDirectionFor({ code: 'Unidentified', key })).toBe(direction);
    expect(navDirectionFor({ code: '', key })).toBe(direction);
  });

  it('prefers code over key when code is a Nav_Key (AZERTY-style mismatch)', () => {
    // Physical KeyQ on AZERTY types "a"; physical KeyA types "q".
    expect(navDirectionFor({ code: 'KeyA', key: 'q' })).toBe('left');
    expect(navDirectionFor({ code: 'KeyW', key: 'z' })).toBe('up');
    expect(navDirectionFor({ code: 'KeyQ', key: 'a' })).toBe('left');
    expect(navDirectionFor({ code: 'KeyW', key: 'd' })).toBe('up');
    expect(navDirectionFor({ code: 'ArrowUp', key: 's' })).toBe('up');
  });

  it.each(['KeyQ', 'KeyZ', 'Space', 'Enter', 'Escape', 'Digit1', 'ShiftLeft', ''])(
    'returns none for unrelated code %s',
    (code) => {
      expect(navDirectionFor({ code, key: '' })).toBe('none');
    },
  );

  it.each(['q', 'z', 'Enter', ' ', 'Escape', 'ArrowUp', 'Dead', ''])(
    'returns none for unrelated key %s',
    (key) => {
      expect(navDirectionFor({ code: 'Unidentified', key })).toBe('none');
    },
  );

  it.each(['ctrlKey', 'altKey', 'metaKey'] as const)('returns none when %s is set', (mod) => {
    for (const [code] of CODES) {
      expect(navDirectionFor({ code, key: '', [mod]: true })).toBe('none');
    }
    expect(navDirectionFor({ code: 'Unidentified', key: 'w', [mod]: true })).toBe('none');
  });

  it('ignores explicitly false modifiers', () => {
    expect(
      navDirectionFor({ code: 'KeyW', key: 'w', ctrlKey: false, altKey: false, metaKey: false }),
    ).toBe('up');
  });

  it('returns none for malformed events without throwing', () => {
    expect(navDirectionFor(null as never)).toBe('none');
    expect(navDirectionFor(undefined as never)).toBe('none');
    expect(navDirectionFor({} as never)).toBe('none');
    expect(navDirectionFor({ code: 42, key: 7 } as never)).toBe('none');
    expect(navDirectionFor({ code: 'toString', key: 'constructor' })).toBe('none');
  });
});

describe('navKeys.ts source constraints', () => {
  const source = nodeFs.readFileSync(new URL('./navKeys.ts', import.meta.url), 'utf8');

  it('does not import from world or memories', () => {
    const imports = source.match(/^\s*(?:import|export)\b[^;]*?from\s+['"][^'"]+['"]/gm) ?? [];
    for (const line of imports) {
      expect(line).not.toMatch(/world|memories/);
    }
    expect(source).not.toMatch(/from\s+['"][^'"]*(world|memories)[^'"]*['"]/);
  });

  it.each(['document.', 'window.', 'localStorage', 'setTimeout', 'setInterval'])(
    'contains no %s token',
    (token) => {
      expect(source).not.toContain(token);
    },
  );
});
