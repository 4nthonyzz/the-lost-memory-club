import { describe, expect, it } from 'vitest';

/** Reads every src file as raw text (no DOM) and checks that none reads the browser locale. */
const raw = import.meta.glob(['../**/*.ts', '../**/*.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '');
}

export function findLocaleReads(source: string): boolean {
  return /\bnavigator\s*\??\.\s*(language|languages)\b/.test(stripComments(source));
}

describe('no browser-locale detection', () => {
  it('scans source files', () => {
    expect(Object.keys(raw).length).toBeGreaterThan(20);
  });

  it('no file in src/ reads navigator.language or navigator.languages', () => {
    const offenders = Object.entries(raw)
      .filter(([file]) => !/\.test\.tsx?$/.test(file))
      .filter(([, source]) => findLocaleReads(source))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });

  it('self-check: the scanner detects reads but ignores comments', () => {
    expect(findLocaleReads('const l = navigator.language;')).toBe(true);
    expect(findLocaleReads('const l = navigator.languages[0];')).toBe(true);
    expect(findLocaleReads('// navigator.language')).toBe(false);
  });
});
