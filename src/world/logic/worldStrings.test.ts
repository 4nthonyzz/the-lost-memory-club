import { describe, expect, it } from 'vitest';
import {
  ARCHIVE_DOCUMENTS,
  READABLE_IDS,
  archiveDocumentText,
} from './archiveDocuments';
import {
  ARCHIVE_DOCUMENTS_ES,
  TRACK_TITLES_ES,
  WORLD_PROPER_NOUNS,
  localizeArchiveChrome,
  localizeArchiveDocument,
  localizeCaptureText,
  localizeInsertCoin,
  localizeTrackBpmLabel,
  localizeTrackTitle,
  localizeTurntableCard,
  localizeTurntableStatus,
  localizeWebglFallback,
  localizeWorldLabel,
  type WorldLanguage,
} from './worldStrings';
import { CAPTURE_TEXT } from '../overlay/CaptureOverlay';
import { MUSIC_CATALOG } from '../audio/worldAudio';
import {
  TURNTABLE_CARD_TAG,
  TURNTABLE_CARD_TITLE,
  TURNTABLE_FOOTER_HINT,
  TURNTABLE_LINER_NOTE,
  trackBpmLabel,
  turntableStatusText,
} from '../overlay/turntableCatalog';

/** Common English words that must never appear as whole words in Spanish text. Words that are also Spanish (a, no, me, he, has) are left out. */
const ENGLISH_STOP_WORDS: readonly string[] = [
  'the', 'and', 'of', 'to', 'is', 'are', 'with', 'for', 'you', 'your', 'it', 'its', 'this', 'that', 'from', 'in', 'on',
  'at', 'by', 'was', 'were', 'be', 'not', 'or', 'an', 'have', 'who', 'what', 'when', 'where', 'will', 'do', 'does',
  'did', 'all', 'every', 'press', 'click', 'use', 'read', 'open', 'close', 'view', 'unavailable',
];

/** Every user-visible string of the tables, keyed by a readable path, for one language. */
function collect(language: WorldLanguage): Map<string, string> {
  const out = new Map<string, string>();
  for (const id of READABLE_IDS) out.set(`doc:${id}`, archiveDocumentText(localizeArchiveDocument(id, language)));
  const chrome = localizeArchiveChrome(language);
  out.set('chrome:pageLabels', chrome.pageLabels.join('\n'));
  out.set('chrome:footerHint', chrome.footerHint);
  out.set('chrome:bookPageHeadings', chrome.bookPageHeadings.join('\n'));
  out.set('chrome:bookPageNumbers', chrome.bookPageNumbers.join('\n'));
  out.set('chrome:bookStamp', chrome.bookStamp);
  out.set('chrome:cabinetAwaitingService', chrome.cabinetAwaitingService);
  out.set('chrome:statusAria', chrome.statusAria);
  out.set('chrome:pagesAria', chrome.pagesAria);
  out.set('chrome:notebookAdditionsHeading', chrome.notebookAdditionsHeading);
  const card = localizeTurntableCard(language);
  for (const [k, v] of Object.entries(card)) out.set(`turntable:${k}`, v);
  MUSIC_CATALOG.forEach((entry, i) => {
    out.set(`track:${i}:title`, localizeTrackTitle(i, language));
    out.set(`track:${i}:bpm`, localizeTrackBpmLabel(entry, language));
  });
  for (const playing of [null, 0, 1, 2, 3, 4]) out.set(`status:${playing}`, localizeTurntableStatus(playing, language));
  out.set('capture', localizeCaptureText(language));
  for (const [k, v] of Object.entries(localizeWebglFallback(language))) out.set(`webgl:${k}`, v);
  out.set('worldLabel', localizeWorldLabel(language));
  out.set('insertCoin', localizeInsertCoin(language));
  return out;
}

const EN = collect('en');
const ES = collect('es');

function stripProperNouns(text: string): string {
  let result = text;
  for (const noun of [...WORLD_PROPER_NOUNS].sort((a, b) => b.length - a.length)) result = result.split(noun).join(' ');
  return result;
}

function words(text: string): string[] {
  return stripProperNouns(text).toLowerCase().match(/\p{L}+/gu) ?? [];
}

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe('worldStrings English source', () => {
  it('returns the existing English data unchanged', () => {
    for (const id of READABLE_IDS) expect(localizeArchiveDocument(id, 'en')).toBe(ARCHIVE_DOCUMENTS[id]);
    expect(localizeCaptureText('en')).toBe(CAPTURE_TEXT);
    const card = localizeTurntableCard('en');
    expect(card.tag).toBe(TURNTABLE_CARD_TAG);
    expect(card.title).toBe(TURNTABLE_CARD_TITLE);
    expect(card.footerHint).toBe(TURNTABLE_FOOTER_HINT);
    expect(card.linerNote).toBe(TURNTABLE_LINER_NOTE);
    MUSIC_CATALOG.forEach((entry, i) => {
      expect(localizeTrackTitle(i, 'en')).toBe(entry.title);
      expect(localizeTrackBpmLabel(entry, 'en')).toBe(trackBpmLabel(entry));
    });
    for (const playing of [null, 0, 1, 2, 3, 4]) expect(localizeTurntableStatus(playing, 'en')).toBe(turntableStatusText(playing));
  });
});

// **Feature: premerge-polish, Property 5: Translation tables never mix languages**
// **Validates: Requirements 3.1, 3.2, 3.7**
describe('Property 5: translation tables never mix languages', () => {
  it('no Spanish value contains an English stop word as a whole word (proper nouns excluded)', () => {
    const offenders: string[] = [];
    for (const [key, text] of ES) {
      for (const w of words(text)) if (ENGLISH_STOP_WORDS.includes(w)) offenders.push(`${key}: ${w}`);
    }
    expect(offenders).toEqual([]);
  });

  it('every Spanish value that contains translatable words differs from its English counterpart', () => {
    const same: string[] = [];
    for (const [key, es] of ES) {
      const letters = words(es).join('');
      if (letters.length >= 3 && es === EN.get(key)) same.push(key);
    }
    expect(same).toEqual([]);
  });

  it('the English tables contain stop words, so the check above can fail', () => {
    const enWords = new Set([...EN.values()].flatMap(words));
    expect(['the', 'to', 'for'].every((w) => enWords.has(w))).toBe(true);
  });
});

// **Feature: premerge-polish, Property 6: EN/ES tables are structurally identical**
// **Validates: Requirements 3.6**
describe('Property 6: EN/ES tables are structurally identical', () => {
  it('have the same keys', () => {
    expect([...ES.keys()]).toEqual([...EN.keys()]);
    expect(Object.keys(ARCHIVE_DOCUMENTS_ES).sort()).toEqual([...READABLE_IDS].sort());
    expect(TRACK_TITLES_ES).toHaveLength(MUSIC_CATALOG.length);
    expect(Object.keys(localizeTurntableCard('es')).sort()).toEqual(Object.keys(localizeTurntableCard('en')).sort());
    expect(Object.keys(localizeWebglFallback('es')).sort()).toEqual(Object.keys(localizeWebglFallback('en')).sort());
    expect(Object.keys(localizeArchiveChrome('es')).sort()).toEqual(Object.keys(localizeArchiveChrome('en')).sort());
  });

  it.each([...READABLE_IDS])('document %s has the same pages, blocks, lines, specs and flags', (id) => {
    const en = localizeArchiveDocument(id, 'en');
    const es = localizeArchiveDocument(id, 'es');
    expect(es.id).toBe(en.id);
    expect(es.theme).toBe(en.theme);
    expect(es.accent).toBe(en.accent);
    expect(es.pages).toHaveLength(en.pages.length);
    expect(es.specs).toHaveLength(en.specs.length);
    expect(es.statusLine === undefined).toBe(en.statusLine === undefined);
    en.pages.forEach((page, p) => {
      expect(es.pages[p].blocks).toHaveLength(page.blocks.length);
      page.blocks.forEach((block, b) => {
        expect(es.pages[p].blocks[b].lines).toHaveLength(block.lines.length);
        expect(Boolean(es.pages[p].blocks[b].highlight)).toBe(Boolean(block.highlight));
      });
    });
  });

  it('chrome arrays and track tables have the same length', () => {
    const en = localizeArchiveChrome('en');
    const es = localizeArchiveChrome('es');
    expect(es.pageLabels).toHaveLength(en.pageLabels.length);
    expect(es.bookPageHeadings).toHaveLength(en.bookPageHeadings.length);
    expect(es.bookPageNumbers).toHaveLength(en.bookPageNumbers.length);
  });

  it('Spanish block headings are unique within a page (they are React keys)', () => {
    for (const id of READABLE_IDS) {
      for (const page of localizeArchiveDocument(id, 'es').pages) {
        const headings = page.blocks.map((b) => b.heading);
        expect(new Set(headings).size).toBe(headings.length);
      }
    }
  });
});

describe('manual-maze Spanish text (LAST EXIT fighter)', () => {
  const doc = ARCHIVE_DOCUMENTS_ES['manual-maze'];
  const blocks = doc.pages.flat();
  const controls = blocks.find((b) => b.heading === 'CONTROLES');
  const controlsText = (controls?.lines ?? []).join('\n');
  const allText = [doc.tag, doc.title, doc.status, doc.statusLine ?? '', ...blocks.flatMap((b) => [b.heading, ...b.lines])].join('\n');

  it('uses the LAST EXIT manual title and no old game titles', () => {
    expect(doc.title).toBe('Manual de LAST EXIT');
    expect(allText).not.toMatch(/SHADOW FIGHT|UNKNOWN OPPONENT|[ÚU]ltima Salida/i);
  });

  it('CONTROLES block lists the fighter key tokens', () => {
    expect(controls).toBeDefined();
    for (const token of [/\bA\b/, /\bD\b/, /\bJ\b/, /\bZ\b/, /\b1\b/, /\bK\b/, /\bX\b/, /\b2\b/, /\bL\b/, /\bC\b/, /\b3\b/, /\bW\b/, /\bEsc\b/]) {
      expect(controlsText).toMatch(token);
    }
  });

  it('CONTROLES block makes no S or Down binding claims', () => {
    expect(controlsText).not.toMatch(/\bS\b/);
    expect(controlsText).not.toMatch(/abajo|\bdown\b/i);
  });

  it('has the new status pill and status line', () => {
    expect(doc.status).toBe('M\u00c1QUINA 02 // JUGABLE');
    expect(doc.statusLine).toBe('Estado de la m\u00e1quina: en servicio, ranura de monedas activa');
  });
});

describe('manual-snake Spanish Maya link and audio-cue hint (task 6.1)', () => {
  const block = ARCHIVE_DOCUMENTS_ES['manual-snake'].pages[1].find((b) => b.heading.startsWith('ESCUCHA'));
  const text = (block?.lines ?? []).join('\n');

  it('names Maya and the real Snake audio cues', () => {
    expect(block).toBeDefined();
    expect(text).toMatch(/Maya/);
    for (const token of [/fantasma/, /latido/, /noveno fragmento/, /est\u00e1tica/, /distorsi\u00f3n/, /interferencia/]) {
      expect(text).toMatch(token);
    }
  });
});

describe('manual-maze Spanish Leo link and audio-cue hint (task 6.2)', () => {
  const block = ARCHIVE_DOCUMENTS_ES['manual-maze'].pages[1].find((b) => b.heading.startsWith('ESCUCHA'));
  const text = (block?.lines ?? []).join('\n');

  it('names Leo, the tape and the real LAST EXIT audio cues', () => {
    expect(block).toBeDefined();
    expect(block?.lines.length).toBeLessThanOrEqual(3);
    for (const token of [/Leo/, /Cinta 02/, /23:41/, /La llave sobre el mostrador/, /ataque enemigo/, /BAJO/, /saltar/, /contraataque listo/]) {
      expect(text).toMatch(token);
    }
  });
});

describe('manual-frequency Spanish Sam link and audio-cue hint (task 6.3)', () => {
  const block = ARCHIVE_DOCUMENTS_ES['manual-frequency'].pages[1].find((b) => b.heading.startsWith('ESCUCHA'));
  const text = (block?.lines ?? []).join('\n');

  it('names Sam, the tape and the real DEAD FREQUENCY audio cues', () => {
    expect(block).toBeDefined();
    expect(block?.lines.length).toBeLessThanOrEqual(3);
    for (const token of [/Sam/, /Cinta 03/, /23:58/, /El sabotaje/, /voz de la emisora/, /latido/, /campana/, /pitido/, /melod\u00eda/, /est\u00e1tica/, /deriva/, /desplazado/]) {
      expect(text).toMatch(token);
    }
  });
});

describe('manual-snake Spanish text (SNAKE.EXE controls)', () => {
  const doc = ARCHIVE_DOCUMENTS_ES['manual-snake'];
  const controls = doc.pages.flat().find((b) => b.heading === 'CONTROLES');
  const controlsText = (controls?.lines ?? []).join('\n');

  it('CONTROLES block lists WASD, flechas, Intro and Esc and keeps the tail line', () => {
    expect(controls).toBeDefined();
    for (const token of [/WASD/, /flechas/, /Intro/, /\bEsc\b/, /Nunca cruces tu propia cola/]) {
      expect(controlsText).toMatch(token);
    }
  });
});

describe('manual-frequency Spanish text (DEAD FREQUENCY tuning)', () => {
  const doc = ARCHIVE_DOCUMENTS_ES['manual-frequency'];
  const controls = doc.pages.flat().find((b) => b.heading === 'CONTROLES');
  const controlsText = (controls?.lines ?? []).join('\n');

  it('CONTROLES block lists the tuning key tokens', () => {
    expect(controls).toBeDefined();
    for (const token of [/\bA\b/, /\bD\b/, /\bW\b/, /\bS\b/, /May\u00fas/, /0,1 MHz/, /\bEsc\b/, /1 a 4/, /Retroceso/, /Intro/, /flechas/]) {
      expect(controlsText).toMatch(token);
    }
  });

  it('has the playable pill and the online status line', () => {
    expect(doc.status).toBe('M\u00c1QUINA 03 // JUGABLE');
    expect(doc.statusLine).toBe('Estado de la m\u00e1quina: en servicio, ranura de monedas activa');
  });
});

describe('proper nouns', () => {
  it('stay unchanged: each occurs as often in the Spanish tables as in the English tables', () => {
    const en = [...EN.values()].join('\n');
    const es = [...ES.values()].join('\n');
    for (const noun of WORLD_PROPER_NOUNS) expect(count(es, noun)).toBe(count(en, noun));
    // The list is not vacuous: the main names do occur.
    for (const noun of ['SNAKE.EXE', 'LAST EXIT', 'DEAD FREQUENCY', 'TAPE 001', 'FOR J.', 'VHS', 'CRT', 'MHz', 'JULIAN']) {
      expect(count(en, noun)).toBeGreaterThan(0);
    }
  });

  it('game titles stay in the document titles of both languages', () => {
    expect(localizeArchiveDocument('manual-snake', 'es').title).toContain('SNAKE.EXE');
    expect(localizeArchiveDocument('manual-maze', 'es').title).toContain('LAST EXIT');
    expect(localizeArchiveDocument('manual-frequency', 'es').title).toContain('DEAD FREQUENCY');
  });
});

describe('desk-notebook Spanish FOR J. and ARCHIVE-09 note (task 7.2)', () => {
  const block = ARCHIVE_DOCUMENTS_ES['desk-notebook'].pages[1].find((b) => b.heading.startsWith('AMBAS'));
  const text = (block?.lines ?? []).join('\n');

  it('names the FOR J. box, ARCHIVE-09, Maya, Julian and that both are needed', () => {
    expect(block).toBeDefined();
    expect(block?.lines.length).toBeLessThanOrEqual(3);
    for (const token of [/FOR J\./, /ARCHIVE-09/, /Maya/, /Julian/, /Para Julian/, /ambas/]) {
      expect(text).toMatch(token);
    }
  });
});
