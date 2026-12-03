import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DF_PRESENTATION_CONFIG as CFG, validatePresentationConfig } from './presentationConfig';
import { KNOB_LABEL, TuningKnob } from './TuningKnob';

const render = (tuned: number, extra: Record<string, unknown> = {}): string =>
  renderToStaticMarkup(createElement(TuningKnob, { tuned, mhzText: '103.8', onTune: () => undefined, ...extra }));

const count = (markup: string, needle: string): number => markup.split(needle).length - 1;

/** The part of the SVG between two `data-part` markers. */
function part(markup: string, from: string, to?: string): string {
  const start = markup.indexOf(`data-part="${from}"`);
  const end = to === undefined ? markup.length : markup.indexOf(`data-part="${to}"`);
  return markup.slice(start, end);
}

const rotation = (markup: string): number => Number(/data-part="rotor" transform="rotate\((-?[\d.]+) 50 50\)"/.exec(markup)?.[1]);

describe('TuningKnob rendering (task 3.25)', () => {
  it('keeps the approved knob config and adds 36 grips', () => {
    const k = CFG.knob;
    expect(k.size).toBe(280);
    expect(k.ticks).toBe(11);
    expect(k.grips).toBe(36);
    expect(k.sensitivity).toBeCloseTo(100 / (1.5 * Math.PI), 12);
    expect(k.indicator).toEqual({ style: 'line', length: 0.4, width: 6 });
    expect(k.minAngle).toBeCloseTo(-0.75 * Math.PI, 12);
    expect(k.sweep).toBeCloseTo(1.5 * Math.PI, 12);
    expect([k.fineStep, k.coarseStep]).toEqual([1, 10]);
    expect(validatePresentationConfig()).toEqual([]);
  });

  it('draws 36 grips inside the rotor and 11 fixed ticks outside it', () => {
    const markup = render(50);
    expect(count(markup, 'data-grip=""')).toBe(36);
    expect(count(markup, 'data-tick=""')).toBe(11);
    expect(count(part(markup, 'rotor', 'light'), 'data-grip=""')).toBe(36);
    expect(count(part(markup, 'ticks', 'rotor'), 'data-tick=""')).toBe(11);
    expect(count(part(markup, 'ticks', 'rotor'), 'data-grip=""')).toBe(0);
    expect(count(part(markup, 'rotor', 'light'), 'data-tick=""')).toBe(0);
  });

  it('turns the grips with the value while the ticks and the light stay fixed', () => {
    const low = render(0);
    const high = render(100);
    expect(rotation(low)).toBeCloseTo((CFG.knob.minAngle * 180) / Math.PI, 1);
    expect(rotation(high) - rotation(low)).toBeCloseTo((CFG.knob.sweep * 180) / Math.PI, 1);
    expect(part(low, 'rotor', 'light')).not.toBe(part(high, 'rotor', 'light'));
    // Apart from its rotation the rotor is identical.
    const strip = (s: string): string => s.replace(/rotate\([^)]*\)/, '');
    expect(strip(part(low, 'rotor', 'light'))).toBe(strip(part(high, 'rotor', 'light')));
    expect(part(low, 'ticks', 'rotor')).toBe(part(high, 'ticks', 'rotor'));
    expect(part(low, 'light')).toBe(part(high, 'light'));
  });

  it('keeps the slider semantics, the plate and the SINTONÍA label', () => {
    const markup = render(42, { ariaLabel: 'Sintonía' });
    expect(markup).toContain('role="slider"');
    expect(markup).toContain('aria-valuenow="42"');
    expect(markup).toContain('aria-valuetext="103.8 MHz"');
    expect(markup).toContain(KNOB_LABEL);
    expect(markup).toContain('103.8');
    expect(render(10, { disabled: true })).toContain('aria-disabled="true"');
    // The beige indicator uses the highlight color of the buttons config.
    expect(markup.toLowerCase()).toContain(CFG.buttons.colors.highlight.toLowerCase());
  });
});
