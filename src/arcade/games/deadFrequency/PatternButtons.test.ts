import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SIGNAL_IDS } from './config';
import { buttonCssVars } from './cssVars';
import { drawnPadState, padAriaLabel, PadIcon, PatternButtons, type PatternButtonsProps } from './PatternButtons';
import { DF_PRESENTATION_CONFIG as CFG, validatePresentationConfig, type DfButtonState } from './presentationConfig';

const noop = (): void => undefined;

function render(extra: Partial<PatternButtonsProps> = {}): string {
  return renderToStaticMarkup(
    createElement(PatternButtons, {
      states: ['normal', 'normal', 'normal', 'normal'],
      led: 'idle',
      onPress: noop,
      onRepeat: noop,
      onTransmit: noop,
      ...extra,
    }),
  );
}

/** Accessible names of the four pads, in DOM order. */
const padLabels = (markup: string): string[] =>
  [...markup.matchAll(/<button[^>]*data-icon="[^"]*"[^>]*aria-label="([^"]*)"|<button[^>]*aria-label="([^"]*)"[^>]*data-icon="[^"]*"/g)].map(
    (m) => (m[1] ?? m[2]) as string,
  );

describe('pattern icons (task 3.25)', () => {
  it('uses the four approved icons in the keyboard order of the signals', () => {
    expect(CFG.buttons.icons).toEqual(['heartbeat', 'bell', 'beep', 'melody']);
    expect([...CFG.buttons.icons]).toEqual([...SIGNAL_IDS]);
  });

  it('draws an ECG line, a bell, a dot with waves and a music note, with no hearts, diamonds or solid circles', () => {
    const svg = (icon: (typeof CFG.buttons.icons)[number]): string => renderToStaticMarkup(createElement(PadIcon, { icon }));
    expect(svg('heartbeat')).toContain('<polyline');
    expect(svg('heartbeat')).toContain('data-shape="heartbeat"');
    expect(svg('bell')).toContain('<polygon');
    expect(svg('bell')).not.toContain('<circle');
    expect(svg('beep')).toContain('<circle'); // the center dot
    expect((svg('beep').match(/<path/g) ?? []).length).toBe(4); // two arcs on each side
    expect(svg('melody')).toContain('<ellipse'); // note heads
    for (const icon of CFG.buttons.icons) {
      const markup = svg(icon);
      expect(markup).toContain('viewBox="0 0 32 32"');
      expect(markup).not.toMatch(/heart(?!beat)|diamond/);
    }
    const markup = render();
    expect(markup).not.toMatch(/data-icon="(heart|diamond|circle|note)"/);
    expect(markup).not.toContain('df-radio__pad-cross');
  });

  it('occupies 60 to 65 percent of the inner surface of the pad', () => {
    expect(CFG.buttons.iconCoverage).toBeGreaterThanOrEqual(0.6);
    expect(CFG.buttons.iconCoverage).toBeLessThanOrEqual(0.65);
    expect(buttonCssVars()['--df-icon-size']).toBe('62%');
  });

  it('names the pads in Spanish by default and in English when the language is en', () => {
    expect(padLabels(render())).toEqual(['Latido', 'Campana', 'Pitido', 'Melodía']);
    expect(padLabels(render({ language: 'es' }))).toEqual(['Latido', 'Campana', 'Pitido', 'Melodía']);
    expect(padLabels(render({ language: 'en' }))).toEqual(['Heartbeat', 'Bell', 'Beep', 'Melody']);
  });

  it('adds a state word to the name while a pad is pressed or lit, in the language of the UI', () => {
    expect(padAriaLabel('bell', 'lit', 'es')).toBe('Campana, encendido');
    expect(padAriaLabel('bell', 'pressed', 'es')).toBe('Campana, pulsado');
    expect(padAriaLabel('bell', 'lit', 'en')).toBe('Bell, lit');
    expect(padAriaLabel('bell', 'disabled', 'en')).toBe('Bell');
    expect(padAriaLabel('bell', 'normal', 'es')).toBe('Campana');
  });

  it('has no falseActivation state: the legacy name is drawn as normal and has no color', () => {
    expect(drawnPadState('falseActivation')).toBe('normal');
    const markup = render({ states: ['falseActivation' as DfButtonState, 'lit', 'pressed', 'disabled'] });
    expect(markup).not.toContain('falseActivation');
    const states = [...markup.matchAll(/data-state="([^"]*)"/g)].map((m) => m[1]);
    expect(states).toEqual(['normal', 'lit', 'pressed', 'disabled']);
    expect(Object.keys(CFG.buttons.colors).some((k) => /false/i.test(k))).toBe(false);
    expect(Object.keys(buttonCssVars()).some((k) => /false/i.test(k))).toBe(false);
  });

  it('keeps the disabled icon recognizable: it still renders its shape and an aria-disabled button', () => {
    const markup = render({ states: ['disabled', 'normal', 'normal', 'normal'] });
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain('data-shape="heartbeat"');
    expect(CFG.buttons.disabledBrightness).toBeGreaterThan(0);
    expect(validatePresentationConfig()).toEqual([]);
  });

  it('uses the approved pad colors, a 1 to 2 art pixel press shift and the full bottom row labels', () => {
    expect(CFG.buttons.colors).toEqual({
      normalBackground: '#B89A62',
      normalBorder: '#695032',
      normalIcon: '#292219',
      highlight: '#D9C18D',
      shadow: '#443322',
      litBackground: '#9CDB58',
      litBorder: '#D4FF9C',
      litIcon: '#24391B',
    });
    expect(CFG.buttons.pressShift).toBeGreaterThanOrEqual(1);
    expect(CFG.buttons.pressShift).toBeLessThanOrEqual(2);
    const markup = render({ onClear: noop });
    expect(markup).toContain('BORRAR');
    expect(markup).toContain('REPETIR');
    expect(markup).toContain('TRANSMITIR');
    const english = render({ language: 'en' });
    expect(english).toContain('TRANSMIT<');
    expect(english).not.toContain('TRANSMITIR');
  });
});
