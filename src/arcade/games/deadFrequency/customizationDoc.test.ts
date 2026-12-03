import { describe, expect, it } from 'vitest';
import guide from './CUSTOMIZATION.md?raw';
import { DEFAULT_DEAD_FREQUENCY_CONFIG } from './config';
import { DF_PRESENTATION_CONFIG } from './presentationConfig';

/**
 * Keeps CUSTOMIZATION.md honest (Req 33.25).
 *
 * Extraction rule (simple on purpose):
 *  1. Fenced code blocks (```) are removed first.
 *  2. The text between the gameplay-table markers is the gameplay table. Everything else is the body.
 *  3. In the body, every inline code span (`...`) that looks like a dotted path, whose first segment is
 *     a top-level section of DF_PRESENTATION_CONFIG (for example `palette.signal`), must resolve to an
 *     existing property. Segments may be property names, round numbers or ids with hyphens.
 *  4. In the gameplay table, the first inline code span of each row is a key (dotted for nested ones)
 *     that must exist in DEFAULT_DEAD_FREQUENCY_CONFIG.
 *  5. Every top-level section must appear in the body as `section` or as the root of a dotted path.
 * The guide is loaded with Vite's `?raw` import, so no Node typings are needed.
 */

const TABLE_START = '<!-- gameplay-table:start -->';
const TABLE_END = '<!-- gameplay-table:end -->';

function withoutFences(text: string): string {
  return text.replace(/```[\s\S]*?```/g, '');
}

function exists(root: unknown, path: string): boolean {
  let node: unknown = root;
  for (const segment of path.split('.')) {
    if (node === null || typeof node !== 'object' || !Object.prototype.hasOwnProperty.call(node, segment)) {
      return false;
    }
    node = (node as Record<string, unknown>)[segment];
  }
  return true;
}

const startAt = guide.indexOf(TABLE_START);
const endAt = guide.indexOf(TABLE_END);
const tableText = startAt >= 0 && endAt > startAt ? guide.slice(startAt + TABLE_START.length, endAt) : '';
const bodyText = withoutFences(
  startAt >= 0 && endAt > startAt ? guide.slice(0, startAt) + guide.slice(endAt + TABLE_END.length) : guide,
);

const sections = Object.keys(DF_PRESENTATION_CONFIG);
const spans = [...bodyText.matchAll(/`([^`\n]+)`/g)].map((m) => (m[1] ?? '').trim());
const DOTTED = /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z0-9-]+)+$/;
const dottedPresentation = spans.filter((s) => DOTTED.test(s) && sections.includes(s.split('.')[0] ?? ''));

describe('CUSTOMIZATION.md', () => {
  it('is written and has the gameplay table markers', () => {
    expect(guide.length).toBeGreaterThan(1000);
    expect(startAt).toBeGreaterThanOrEqual(0);
    expect(endAt).toBeGreaterThan(startAt);
  });

  it('mentions presentation properties and every one of them exists in DF_PRESENTATION_CONFIG', () => {
    expect(dottedPresentation.length).toBeGreaterThan(20);
    const missing = dottedPresentation.filter((path) => !exists(DF_PRESENTATION_CONFIG, path));
    expect(missing).toEqual([]);
  });

  it('lists gameplay keys that all exist in the Dead Frequency engine default config', () => {
    const keys = tableText
      .split('\n')
      .filter((row) => row.startsWith('|') && !row.includes('Parámetro de'))
      .map((row) => /`([^`]+)`/.exec(row)?.[1])
      .filter((key): key is string => key !== undefined);
    expect(keys.length).toBeGreaterThan(10);
    const missing = keys.filter((key) => !exists(DEFAULT_DEAD_FREQUENCY_CONFIG, key));
    expect(missing).toEqual([]);
  });

  it('mentions every top-level section of DF_PRESENTATION_CONFIG', () => {
    const roots = new Set(spans.map((s) => s.split('.')[0] ?? ''));
    const unmentioned = sections.filter((section) => !roots.has(section));
    expect(unmentioned).toEqual([]);
  });

  it('never names the hidden identity of Leo', () => {
    expect(guide.toLowerCase()).not.toContain('archivist');
  });
});
