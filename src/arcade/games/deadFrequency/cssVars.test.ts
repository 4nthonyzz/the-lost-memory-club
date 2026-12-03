import { describe, expect, it } from 'vitest';
import {
  buttonCssVars,
  computeRadioLayout,
  crtCssVars,
  grilleArtSize,
  knobCssVars,
  pxToCqw,
  radioCssVars,
  resolveTracks,
  type LayoutRect,
} from './cssVars';
import { DF_PRESENTATION_CONFIG as CFG, type DfPresentationConfig } from './presentationConfig';

/**
 * CHANGED (task 3.25): this table was the "original CSS fallbacks" of task 3.19 (palette #101410 / #43301f /
 * #85624a / #9a9d94, rows 12/58/22, columns 22/50/28, `--df-btn-*-fill/stroke` per state including
 * false-activation, no `--df-crt-radius` curvature). Task 3.25 supersedes them with the final palette, the
 * 12/56/24 rows, the 20/52/28 columns with `minmax` minimums, the new `--df-btn-*` colors (no false-activation
 * variables), the knob size 280 and the CRT curvature 0.15. They are also the `var(--df-..., fallback)` values in
 * `shared/arcade.css` (Vitest serves CSS imports as empty strings, so the file itself cannot be read here).
 */
const DEFAULT_CSS: Readonly<Record<string, string>> = {
  '--df-bg': '#0c110d',
  '--df-wood': '#644632',
  '--df-wood-dark': '#382419',
  '--df-wood-light': '#926841',
  '--df-metal': '#9a9175',
  '--df-controls': '#c2ab79',
  '--df-signal': '#91e65d',
  '--df-signal-dim': '#1f3a14',
  '--df-danger': '#9e3939',
  '--df-led': '#e0583a',
  '--df-text': '#d8e6c8',
  '--df-fs-title': '2.5cqw',
  '--df-fs-label': '1.5cqw',
  '--df-fs-readout': '2.3cqw',
  '--df-fs-small': '1.4cqw',
  '--df-pad': '2cqw',
  '--df-gap': '1.2cqw',
  '--df-px': '0.3125cqw',
  '--df-letter-spacing': '0.1cqw',
  '--df-text-shadow': '0.1563cqw',
  '--df-rows': 'minmax(5cqw, 12fr) minmax(26.5625cqw, 56fr) minmax(9.375cqw, 24fr)',
  '--df-cols': 'minmax(14.0625cqw, 20fr) minmax(43.75cqw, 52fr) minmax(23.4375cqw, 28fr)',
  '--df-pad-size': '6.875cqw',
  '--df-led-size': '2.1875cqw',
  '--df-key-h': '4.6875cqw',
  '--df-key-w-clear': '8.75cqw',
  '--df-key-w-repeat': '10.625cqw',
  '--df-key-w-transmit': '13.2813cqw',
  '--df-btn-bg': '#b89a62',
  '--df-btn-border': '#695032',
  '--df-btn-icon': '#292219',
  '--df-btn-highlight': '#d9c18d',
  '--df-btn-shadow': '#443322',
  '--df-btn-lit-bg': '#9cdb58',
  '--df-btn-lit-border': '#d4ff9c',
  '--df-btn-lit-icon': '#24391b',
  '--df-icon-size': '62%',
  '--df-press-shift': '0.3125cqw',
  '--df-btn-disabled-brightness': '0.6',
  '--df-knob-max': '21.875cqw',
  '--df-crt-radius': '0.75cqw',
};

const lower = (v: string): string => v.toLowerCase();

describe('DF presentation CSS variables', () => {
  it('maps px sizes to container units through conceptualWidth', () => {
    expect(pxToCqw(32)).toBe('2.5cqw');
    expect(pxToCqw(12.8, { ...CFG, layout: { ...CFG.layout, conceptualWidth: 640 } } as DfPresentationConfig)).toBe('2cqw');
  });

  it('default values reflect the final palette and config', () => {
    const vars = { ...radioCssVars(), ...buttonCssVars(), ...knobCssVars(), ...crtCssVars() };
    for (const [name, expected] of Object.entries(DEFAULT_CSS)) {
      expect(lower(vars[name] ?? ''), name).toBe(expected);
    }
  });

  it('exposes no false-activation variable and no disconnected state color', () => {
    const names = Object.keys({ ...radioCssVars(), ...buttonCssVars() });
    expect(names.filter((n) => n.includes('false'))).toEqual([]);
    expect(names.filter((n) => /^--df-btn-(normal|pressed|disabled)-(fill|stroke)$/.test(n))).toEqual([]);
  });

  it('exposes the four textures as PNG data URLs with sizes in cqw', () => {
    const vars = radioCssVars();
    for (const kind of ['wood', 'metal', 'plastic', 'grille']) {
      expect(vars[`--df-tex-${kind}`], kind).toMatch(/^url\("data:image\/png;base64,[A-Za-z0-9+/=]+"\)$/);
      expect(vars[`--df-tex-${kind}-w`], kind).toMatch(/cqw$/);
      expect(vars[`--df-tex-${kind}-h`], kind).toMatch(/cqw$/);
    }
    // 128 x 64 art pixels at 4 px each = 512 x 256 conceptual px.
    expect(vars['--df-tex-wood-w']).toBe('40cqw');
    expect(vars['--df-tex-wood-h']).toBe('20cqw');
  });

  it('follows the config when a value changes', () => {
    const custom = {
      ...CFG,
      palette: { ...CFG.palette, wood: '#112233' },
      crt: { ...CFG.crt, curvature: 0.4 },
      knob: { ...CFG.knob, size: 128 },
      buttons: { ...CFG.buttons, colors: { ...CFG.buttons.colors, litBackground: '#ABCDEF' }, pressShift: 2 },
    } as DfPresentationConfig;
    expect(radioCssVars(custom)['--df-wood']).toBe('#112233');
    expect(crtCssVars(custom)['--df-crt-radius']).toBe('2cqw');
    expect(knobCssVars(custom)['--df-knob-max']).toBe('10cqw');
    expect(buttonCssVars(custom)['--df-btn-lit-bg']).toBe('#ABCDEF');
    expect(buttonCssVars(custom)['--df-press-shift']).toBe('0.625cqw');
  });
});

// ---------------------------------------------------------------- layout helper

const intersects = (a: LayoutRect, b: LayoutRect): boolean =>
  a.x < b.x + b.w - 1e-9 && b.x < a.x + a.w - 1e-9 && a.y < b.y + b.h - 1e-9 && b.y < a.y + a.h - 1e-9;

/**
 * 640 x 360, 960 x 540 and 1280 x 720 are the required sizes. 1100 stands in for the arcade container: its real
 * width was not measured (it depends on the page, not on this module), so the helper takes any width. All lengths
 * inside the case are cqw, so the layout is the same at every width; only the CSS px figures scale.
 */
const WIDTHS = [640, 960, 1280, 1100];

describe('radio layout helper (computeRadioLayout)', () => {
  it('resolves minmax(min, fr) tracks: shares by weight and freezes a track at its minimum', () => {
    expect(resolveTracks(100, [{ fr: 1, min: 0 }, { fr: 3, min: 0 }])).toEqual([25, 75]);
    const sizes = resolveTracks(100, [{ fr: 1, min: 40 }, { fr: 3, min: 0 }]);
    expect(sizes[0]).toBe(40);
    expect(sizes[1]).toBeCloseTo(60, 9);
  });

  it.each(WIDTHS)('at %ipx the bottom row fits and the knob panel does not overlap it', (width) => {
    const layout = computeRadioLayout(width);
    const b = layout.bottomRow;
    expect(b.requiredWidthCqw).toBeLessThanOrEqual(b.availableWidthCqw);
    expect(b.requiredHeightCqw).toBeLessThanOrEqual(b.availableHeightCqw);
    expect(b.fitsWidth && b.fitsHeight && b.keyLabelsFit).toBe(true);
    for (const [name, key] of Object.entries(b.keys)) expect(key.needed, `${name} label`).toBeLessThanOrEqual(key.width);

    const k = layout.knobPanel;
    expect(k.fitsHeight && k.fitsWidth).toBe(true);
    expect(k.overlapsBottomRow).toBe(false);
    expect(k.contentBottomCqw).toBeLessThan(k.rowTopCqw);
    // The knob stays visible at a usable size (at least the configured minimum).
    expect(k.knobCqw).toBeGreaterThanOrEqual((CFG.layout.knobPanel.minKnob / CFG.layout.conceptualWidth) * 100 - 1e-9);

    const r = layout.rectsCqw;
    expect(intersects(r.side, r.row)).toBe(false);
    expect(intersects(r.bezel, r.row)).toBe(false);
    expect(intersects(r.grille, r.bezel)).toBe(false);
    expect(intersects(r.grille, r.row)).toBe(false);
    expect(intersects(r.header, r.grille)).toBe(false);
    // The row starts under the bezel and ends under the side panel (spans the center and right columns).
    expect(r.row.x).toBeCloseTo(r.bezel.x, 9);
    expect(r.row.x + r.row.w).toBeCloseTo(r.side.x + r.side.w, 9);
    expect(layout.tracksFit).toBe(true);
    // Everything stays inside the 100cqw x caseHeight case.
    for (const rect of Object.values(r)) {
      expect(rect.x + rect.w).toBeLessThanOrEqual(100 + 1e-9);
      expect(rect.y + rect.h).toBeLessThanOrEqual(layout.tracksCqw.caseHeight + 1e-9);
    }
    // Pads keep a usable hit area in CSS px.
    expect(b.padSizePx).toBeGreaterThanOrEqual(44);
  });

  it('scales uniformly: the cqw figures do not depend on the container width', () => {
    const a = computeRadioLayout(640);
    const b = computeRadioLayout(1280);
    expect(a.tracksCqw).toEqual(b.tracksCqw);
    expect(a.rectsCqw).toEqual(b.rectsCqw);
    expect(a.bottomRow.padSizePx * 2).toBeCloseTo(b.bottomRow.padSizePx, 9);
    expect(computeRadioLayout(1280).tracksCqw.caseHeight).toBeCloseTo(56.25, 9);
  });

  it('reports the nominal 1280 x 720 track sizes in cqw', () => {
    const t = computeRadioLayout(1280).tracksCqw;
    // columns share (1280 - 10 - 51.2 - 30.72) = 1188.08 px as 20 : 52 : 28
    expect(t.columns.grille).toBeCloseTo(18.5638, 2);
    expect(t.columns.screen).toBeCloseTo(48.2658, 2);
    expect(t.columns.knobPanel).toBeCloseTo(25.9895, 2);
    // rows share (720 - 10 - 46.08 - 30.72) = 633.2 px as 12 : 56 : 24
    expect(t.rows.header).toBeCloseTo(6.4524, 2);
    expect(t.rows.screen).toBeCloseTo(30.1114, 2);
    expect(t.rows.buttonsRow).toBeCloseTo(12.9049, 2);
  });

  it('detects an overflow: a row too narrow for its keys does not fit', () => {
    const wide = {
      ...CFG,
      layout: { ...CFG.layout, bottomRow: { ...CFG.layout.bottomRow, keyWidths: { clear: 300, repeat: 300, transmit: 300 } } },
    } as DfPresentationConfig;
    expect(computeRadioLayout(1280, wide).bottomRow.fitsWidth).toBe(false);
    const longLabel = computeRadioLayout(1280, CFG, { repeat: 'REPETIR', transmit: 'TRANSMITIR TODO', clear: 'BORRAR' });
    expect(longLabel.bottomRow.keyLabelsFit).toBe(false);
  });

  it('sizes the grille texture from the layout', () => {
    const size = grilleArtSize();
    const l = computeRadioLayout(CFG.layout.conceptualWidth);
    const px = (cqw: number): number => (cqw / 100) * CFG.layout.conceptualWidth;
    expect(size.width).toBe(Math.floor((px(l.rectsCqw.grille.w) - 2 * CFG.layout.panelBorder) / CFG.textures.pixelScale));
    expect(size.height).toBeGreaterThan(size.width);
  });
});
