// Cross-cutting audit of the in-world text (world-documents-and-ci, tasks 8.1 and 8.2).
// Both properties range over small closed sets (readable ids x languages, three manuals), so they use exhaustive
// enumeration instead of a random generator. Everything is read from the real tables; nothing is mocked.
import { describe, expect, it } from 'vitest';
import { getFlowStrings } from '../../ui/flowStrings';
import { MUSIC_CATALOG } from '../audio/worldAudio';
import { INTERACTABLE_DEFS } from '../layout/roomLayout';
import { turntableStatusText, trackBpmLabel, TURNTABLE_CARD_TAG, TURNTABLE_CARD_TITLE, TURNTABLE_FOOTER_HINT, TURNTABLE_LINER_NOTE } from '../overlay/turntableCatalog';
import type { LampId, PropInteractableId } from '../worldTypes';
import { READABLE_IDS, type ArchiveDocument } from './archiveDocuments';
import { LAMP_IDS, LAMP_MESSAGES, propPromptText, turntablePromptText } from './propState';
import {
  TRACK_TITLES_ES,
  localizeArchiveDocument,
  localizeTrackBpmLabel,
  localizeTrackTitle,
  localizeTurntableCard,
  localizeTurntableStatus,
} from './worldStrings';

const LANGUAGES = ['en', 'es'] as const;
type Lang = (typeof LANGUAGES)[number];

/** Stale cabinet names: the old LAST EXIT working titles in English and Spanish. */
const STALE_ANYWHERE = /shadow fight|[uú]ltima salida/i;
const STALE_TITLE = /shadow fight|unknown opponent|[uú]ltima salida|oponente desconocido/i;
/** A line that is nothing but the opponent phrase (optionally with trailing punctuation) acts as a title. */
const STALE_LINE_ONLY = /^\s*(unknown opponent|oponente desconocido)\s*[:.\-\u2013\u2014]*\s*$/i;
/** The shouted (all caps) form is how titles, tags and headers are written in this game. */
const STALE_SHOUTED = /UNKNOWN OPPONENT|OPONENTE DESCONOCIDO/;

/**
 * Prose rule. Label fields (tag, title, status, spec label/value, block heading, prompts, card titles, HUD lines)
 * must not contain any stale name. Body lines are prose: a descriptive "unknown opponent" inside a sentence is
 * allowed because it describes the antagonist and names no cabinet, but only when it cannot act as a title:
 * never shouted in capitals and never a line on its own. "SHADOW FIGHT" and "Ultima Salida" are cabinet names,
 * never descriptive prose, so they are banned everywhere.
 */
function proseViolations(line: string): string[] {
  const out: string[] = [];
  if (STALE_ANYWHERE.test(line)) out.push('stale cabinet name in prose');
  if (STALE_SHOUTED.test(line)) out.push('shouted opponent phrase acts as a title');
  if (STALE_LINE_ONLY.test(line)) out.push('line consists only of the opponent phrase');
  return out;
}

interface Field {
  where: string;
  text: string;
}

function documentFields(doc: ArchiveDocument): { labels: Field[]; prose: Field[] } {
  const labels: Field[] = [
    { where: 'tag', text: doc.tag },
    { where: 'title', text: doc.title },
    { where: 'status', text: doc.status },
  ];
  if (doc.statusLine) labels.push({ where: 'statusLine', text: doc.statusLine });
  for (const s of doc.specs) {
    labels.push({ where: 'spec.label', text: s.label }, { where: 'spec.value', text: s.value });
  }
  const prose: Field[] = [];
  for (const page of doc.pages) {
    labels.push({ where: 'page.label', text: page.label });
    for (const block of page.blocks) {
      labels.push({ where: 'heading', text: block.heading });
      for (const line of block.lines) prose.push({ where: `line under ${block.heading}`, text: line });
    }
  }
  return { labels, prose };
}

function allPropPrompts(language: Lang): Field[] {
  const lampStates: Array<Record<LampId, boolean>> = [
    { 'desk-lamp-left': true, 'desk-lamp-right': true },
    { 'desk-lamp-left': false, 'desk-lamp-right': false },
  ];
  const ids = new Set<string>(INTERACTABLE_DEFS.map((d) => d.id));
  for (const id of READABLE_IDS) ids.add(id);
  for (const id of LAMP_IDS) ids.add(id);
  const tracks: Array<number | null> = [null, ...MUSIC_CATALOG.map((_, i) => i)];
  const out: Field[] = [];
  for (const id of ids) {
    for (const lamps of lampStates) {
      for (const track of tracks) {
        out.push({ where: `prompt ${id} (${language})`, text: propPromptText(id as PropInteractableId, lamps, track, language) });
      }
    }
  }
  for (const track of tracks) out.push({ where: `turntable prompt (${language})`, text: turntablePromptText(track, language) });
  return out;
}

function turntableFields(language: Lang): Field[] {
  const card = localizeTurntableCard(language);
  const out: Field[] = Object.entries(card).map(([key, text]) => ({ where: `turntable card ${key} (${language})`, text }));
  MUSIC_CATALOG.forEach((entry, i) => {
    out.push(
      { where: `track title ${i}`, text: localizeTrackTitle(i, language) },
      { where: `track bpm ${i}`, text: localizeTrackBpmLabel(entry, language) },
      { where: `status ${i}`, text: localizeTurntableStatus(i, language) },
    );
  });
  out.push({ where: 'status stopped', text: localizeTurntableStatus(null, language) });
  return out;
}

function hudFields(language: Lang): Field[] {
  const hud = getFlowStrings(language).hud;
  return [
    ...hud.controlsLines.map((text) => ({ where: `hud controls line (${language})`, text })),
    { where: 'hud controlsShow', text: hud.controlsShow },
    { where: 'hud controlsHide', text: hud.controlsHide },
    { where: 'hud controlsStatus', text: hud.controlsStatus },
  ];
}

describe('Property 1: no stale cabinet title in a label field', () => {
  // **Validates: Requirements 1.1, 1.2, 1.4, 4.5**
  const combos = READABLE_IDS.flatMap((id) => LANGUAGES.map((language) => [id, language] as const));

  it.each(combos)('document %s (%s): label fields carry no stale title and prose cannot act as one', (id, language) => {
    const { labels, prose } = documentFields(localizeArchiveDocument(id, language));
    for (const f of labels) expect(f.text, `${id}/${language} ${f.where}`).not.toMatch(STALE_TITLE);
    for (const f of prose) expect(proseViolations(f.text), `${id}/${language} ${f.where}: ${f.text}`).toEqual([]);
  });

  it.each(LANGUAGES)('prop prompts (%s) carry no stale title', (language) => {
    const prompts = allPropPrompts(language);
    expect(prompts.length).toBeGreaterThan(READABLE_IDS.length);
    for (const f of prompts) expect(f.text, f.where).not.toMatch(STALE_TITLE);
    for (const lamp of LAMP_IDS) {
      expect(LAMP_MESSAGES[lamp].on).not.toMatch(STALE_TITLE);
      expect(LAMP_MESSAGES[lamp].off).not.toMatch(STALE_TITLE);
    }
  });

  it.each(LANGUAGES)('turntable catalog texts (%s) carry no stale title', (language) => {
    for (const f of turntableFields(language)) expect(f.text, f.where).not.toMatch(STALE_TITLE);
    // The raw English constants are the source of the English card.
    for (const text of [TURNTABLE_CARD_TAG, TURNTABLE_CARD_TITLE, TURNTABLE_FOOTER_HINT, TURNTABLE_LINER_NOTE, turntableStatusText(null)]) {
      expect(text).not.toMatch(STALE_TITLE);
    }
    for (const entry of MUSIC_CATALOG) expect(trackBpmLabel(entry)).not.toMatch(STALE_TITLE);
    for (const title of TRACK_TITLES_ES) expect(title).not.toMatch(STALE_TITLE);
  });

  it.each(LANGUAGES)('HUD default texts (%s) carry no stale title', (language) => {
    for (const f of hudFields(language)) expect(f.text, f.where).not.toMatch(STALE_TITLE);
  });

  it.each([
    ['en', 'LAST EXIT Manual'],
    ['es', 'Manual de LAST EXIT'],
  ] as const)('manual-maze title is exactly the new name (%s)', (language, title) => {
    expect(localizeArchiveDocument('manual-maze', language).title).toBe(title);
    expect(propPromptText('manual-maze', { 'desk-lamp-left': true, 'desk-lamp-right': true }, null, language)).toContain(title);
  });

  it('the prose rule flags a title-like opponent line and allows a descriptive sentence', () => {
    expect(proseViolations('UNKNOWN OPPONENT')).not.toEqual([]);
    expect(proseViolations('Unknown opponent:')).not.toEqual([]);
    expect(proseViolations('SHADOW FIGHT is old')).not.toEqual([]);
    expect(proseViolations('The unknown opponent copies the way you move.')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Property 2: control-key token parity
// ---------------------------------------------------------------------------------------------------------------

type ManualId = 'manual-snake' | 'manual-maze' | 'manual-frequency';

interface KeyToken {
  /** Human label of the token in failure messages. */
  name: string;
  en: RegExp;
  es: RegExp;
}

/** A single key (letter or digit) written on its own, case sensitive, e.g. "A" in "A or D" but not in "Arrow". */
const key = (k: string): KeyToken => ({
  name: k,
  en: new RegExp(`(?<![A-Za-z0-9])${k}(?![A-Za-z0-9])`),
  es: new RegExp(`(?<![A-Za-z0-9])${k}(?![A-Za-z0-9])`),
});
const ESC: KeyToken = { name: 'Esc', en: /\bEsc\b/, es: /\bEsc\b/ };

const REQUIRED_TOKENS: Readonly<Record<ManualId, readonly KeyToken[]>> = {
  'manual-snake': [{ name: 'WASD', en: /\bWASD\b/, es: /\bWASD\b/ }, { name: 'arrow keys', en: /Arrow keys/, es: /flechas/ }, ESC],
  'manual-maze': ['A', 'D', 'W', 'J', 'Z', '1', 'K', 'X', '2', 'L', 'C', '3'].map(key).concat(ESC),
  'manual-frequency': [
    ...['A', 'D', 'W', 'S'].map(key),
    { name: 'Shift / Mayús', en: /\bShift\b/, es: /\bMay\u00fas\b/ },
    { name: '0.1 MHz', en: /\b0\.1 MHz\b/, es: /\b0,1 MHz\b/ },
    ESC,
  ],
};

/** The CONTROLS / CONTROLES block lines of a manual, joined for token search. */
function controlLines(id: ManualId, language: Lang): string[] {
  const heading = language === 'es' ? 'CONTROLES' : 'CONTROLS';
  const doc = localizeArchiveDocument(id, language);
  const blocks = doc.pages.flatMap((p) => p.blocks).filter((b) => b.heading === heading);
  expect(blocks, `${id}/${language} has exactly one ${heading} block`).toHaveLength(1);
  return [...blocks[0].lines];
}

const MANUALS: readonly ManualId[] = ['manual-snake', 'manual-maze', 'manual-frequency'];

describe('Property 2: English/Spanish control-key token parity', () => {
  // **Validates: Requirements 2.1, 2.2, 2.4, 2.6, 4.1, 4.6, 4.7**
  it.each(MANUALS)('%s: every required key token appears in both the English and the Spanish CONTROLS block', (id) => {
    const en = controlLines(id, 'en').join('\n');
    const es = controlLines(id, 'es').join('\n');
    for (const token of REQUIRED_TOKENS[id]) {
      const inEn = token.en.test(en);
      const inEs = token.es.test(es);
      expect(inEn, `${id} EN is missing ${token.name}`).toBe(true);
      expect(inEs, `${id} ES is missing ${token.name}`).toBe(true);
      expect(inEn, `${id} parity of ${token.name}`).toBe(inEs);
    }
  });

  it.each(MANUALS)('%s: the English and Spanish CONTROLS blocks have the same number of lines', (id) => {
    expect(controlLines(id, 'es')).toHaveLength(controlLines(id, 'en').length);
  });

  it.each(LANGUAGES)('manual-maze (%s) binds no S or Down action', (language) => {
    const text = controlLines('manual-maze', language).join('\n');
    expect(text).not.toMatch(/(?<![A-Za-z0-9])S(?![A-Za-z0-9])/);
    expect(text).not.toMatch(/\bDown\b|\babajo\b/);
  });

  it.each(LANGUAGES)('manual-frequency (%s) names no fine-tune step other than 0.1 MHz', (language) => {
    const text = controlLines('manual-frequency', language).join('\n');
    const steps = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s*MHz/g)].map((m) => m[1].replace(',', '.'));
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) expect(step).toBe('0.1');
  });
});
