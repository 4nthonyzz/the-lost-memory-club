// @vitest-environment jsdom
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { WorldOverlay } from './WorldOverlay';
import { WorldMessage } from './WorldMessage';
import { WebglFallback } from './WebglFallback';
import { CAPTURE_TEXT } from './CaptureOverlay';
import { WORLD_PROPER_NOUNS, localizeCaptureText, localizeWebglFallback } from '../logic/worldStrings';
import { LAMP_MESSAGES } from '../logic/propState';

afterEach(cleanup);

const STOP_WORDS = ['the', 'and', 'with', 'you', 'your', 'is', 'are', 'of', 'to', 'for', 'press', 'close', 'page', 'status', 'document', 'turntable'];

function englishWords(text: string): string[] {
  let t = text;
  for (const noun of [...WORLD_PROPER_NOUNS].sort((a, b) => b.length - a.length)) t = t.split(noun).join(' ');
  return (t.toLowerCase().match(/\p{L}+/gu) ?? []).filter((w) => STOP_WORDS.includes(w));
}

describe('World language wiring', () => {
  it('CAPTURE_TEXT stays the English single-source text', () => {
    expect(CAPTURE_TEXT).toBe(localizeCaptureText('en'));
  });

  it('re-renders the archive card and capture chip when the language prop changes, without unmounting', () => {
    const { container, rerender } = render(createElement(WorldOverlay, { mode: 'capturePending', card: 'manual-snake', language: 'en' }));
    const card = container.querySelector('[data-world-card]');
    expect(card?.getAttribute('aria-label')).toBe('SNAKE.EXE Manual');
    expect(container.textContent).toContain(localizeCaptureText('en'));
    rerender(createElement(WorldOverlay, { mode: 'capturePending', card: 'manual-snake', language: 'es' }));
    expect(container.querySelector('[data-world-card]')).toBe(card);
    expect(card?.getAttribute('aria-label')).toBe('Manual de SNAKE.EXE');
    expect(container.textContent).toContain(localizeCaptureText('es'));
    expect(container.textContent).not.toContain(localizeCaptureText('en'));
    expect(card?.querySelector('ul')?.getAttribute('aria-label')).toBe('Estado del documento');
  });

  it('the Spanish card for every readable id and the turntable has no English stop words', () => {
    const ids = ['manual-snake', 'manual-maze', 'manual-frequency', 'desk-notebook', 'cork-board', 'poster-shift', 'poster-archive', 'record-player'] as const;
    for (const id of ids) {
      const { container, unmount } = render(createElement(WorldOverlay, { mode: 'active', card: id, language: 'es', notebookLines: ['Nota'] }));
      const card = container.querySelector('[data-world-card]');
      const labels = [...(card?.querySelectorAll('[aria-label]') ?? [])].map((e) => e.getAttribute('aria-label')).join(' ');
      expect(englishWords(`${card?.textContent ?? ''} ${labels}`), id).toEqual([]);
      unmount();
    }
  });

  it('the turntable card and INSERT COIN cue follow the language', () => {
    const { container, rerender } = render(createElement(WorldOverlay, { mode: 'active', card: 'record-player', language: 'en', handAction: 'coin' }));
    expect(container.textContent).toContain('INSERT COIN');
    rerender(createElement(WorldOverlay, { mode: 'active', card: 'record-player', language: 'es', handAction: 'coin' }));
    expect(container.textContent).toContain('INSERTAR MONEDA');
    expect(container.querySelector('[role="listbox"]')?.getAttribute('aria-label')).toBe('Lista de pistas');
  });

  it('the WebGL fallback renders in the requested language', () => {
    const es = localizeWebglFallback('es');
    const { getByRole, getByText, rerender } = render(createElement(WebglFallback, { onInspect: () => undefined, language: 'es' }));
    expect(getByRole('group').getAttribute('aria-label')).toBe(es.groupLabel);
    expect(getByText(es.useArcade)).toBeTruthy();
    rerender(createElement(WebglFallback, { onInspect: () => undefined, language: 'en' }));
    expect(getByText(localizeWebglFallback('en').useArcade)).toBeTruthy();
  });

  it('lamp messages follow the real lamp state in Spanish (not a string comparison)', () => {
    const on = { 'desk-lamp-left': true, 'desk-lamp-right': true } as const;
    const off = { 'desk-lamp-left': false, 'desk-lamp-right': true } as const;
    const msg = (isOn: boolean) => ({ id: 'desk-lamp-left' as const, text: isOn ? LAMP_MESSAGES['desk-lamp-left'].on : LAMP_MESSAGES['desk-lamp-left'].off });
    const { container, rerender } = render(createElement(WorldMessage, { message: msg(true), language: 'es', lampOn: on }));
    expect(container.textContent).toContain('ENCENDIDA');
    rerender(createElement(WorldMessage, { message: msg(false), language: 'es', lampOn: off }));
    expect(container.textContent).toContain('APAGADA');
    rerender(createElement(WorldMessage, { message: msg(true), language: 'es' }));
    expect(container.textContent).toContain('ENCENDIDA');
  });
});
