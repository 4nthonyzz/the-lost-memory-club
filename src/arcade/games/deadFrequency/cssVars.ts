/**
 * Dead Frequency presentation -> CSS custom properties (pure, no DOM), plus the pure layout math of
 * the radio case.
 *
 * The `.df-radio` rules read these variables with a fallback, so a value edited in
 * `presentationConfig.ts` changes the radio. Sizes given in conceptual px become `cqw` (1cqw = 1% of
 * the radio width) through `layout.conceptualWidth`, so the case keeps scaling with its container.
 * Textures come from `pixelTextures.ts` (generated once, cached).
 */

import { getTexture } from './pixelTextures';
import { DF_PRESENTATION_CONFIG, type DfPresentationConfig } from './presentationConfig';

export type CssVars = Record<string, string>;

function num(value: number): string {
  return String(Number(value.toFixed(4)));
}

/** Conceptual px -> container width units. */
export function pxToCqw(px: number, cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG): string {
  return `${num((px / cfg.layout.conceptualWidth) * 100)}cqw`;
}

// ---------------------------------------------------------------- layout math

export interface TrackSpec {
  /** Flex weight (`fr`). */
  readonly fr: number;
  /** Minimum size, the `minmax` minimum. */
  readonly min: number;
}

/**
 * Resolves `minmax(min, Nfr)` tracks the way a grid does: free space is shared by weight, and a track
 * whose share is below its minimum is frozen at the minimum while the others share what is left.
 */
export function resolveTracks(available: number, tracks: readonly TrackSpec[]): number[] {
  const size: (number | null)[] = tracks.map(() => null);
  for (let guard = 0; guard <= tracks.length; guard++) {
    const frozen = size.reduce<number>((sum, s) => sum + (s ?? 0), 0);
    const weight = tracks.reduce((sum, t, i) => sum + (size[i] === null ? t.fr : 0), 0);
    const unit = weight > 0 ? Math.max(0, available - frozen) / weight : 0;
    let changed = false;
    tracks.forEach((t, i) => {
      if (size[i] === null && t.fr * unit < t.min) {
        size[i] = t.min;
        changed = true;
      }
    });
    if (!changed) return tracks.map((t, i) => size[i] ?? t.fr * unit);
  }
  return tracks.map((t, i) => size[i] ?? t.min);
}

export interface LayoutRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface RadioLayout {
  /** Width of the container in CSS px that the px figures refer to. */
  readonly containerWidthPx: number;
  /** CSS px per conceptual px at that width. */
  readonly scale: number;
  /** Track sizes in cqw (width independent). */
  readonly tracksCqw: {
    readonly columns: { readonly grille: number; readonly screen: number; readonly knobPanel: number };
    readonly rows: { readonly header: number; readonly screen: number; readonly buttonsRow: number };
    readonly caseHeight: number;
  };
  /** Region rectangles in cqw, relative to the case's outer corner. */
  readonly rectsCqw: Readonly<Record<'header' | 'grille' | 'bezel' | 'side' | 'row', LayoutRect>>;
  readonly bottomRow: {
    readonly availableWidthCqw: number;
    readonly requiredWidthCqw: number;
    readonly availableHeightCqw: number;
    readonly requiredHeightCqw: number;
    /** Requirement of each key label (text plus padding and border) against its configured width, in conceptual px. */
    readonly keys: Readonly<Record<'clear' | 'repeat' | 'transmit', { readonly needed: number; readonly width: number }>>;
    readonly fitsWidth: boolean;
    readonly fitsHeight: boolean;
    readonly keyLabelsFit: boolean;
    /** The pad is at least this many CSS px per side at `containerWidthPx`. */
    readonly padSizePx: number;
  };
  readonly knobPanel: {
    readonly availableHeightCqw: number;
    readonly requiredHeightCqw: number;
    /** Knob drawing size after the panel limits (cqw). */
    readonly knobCqw: number;
    /** Bottom of the panel's content and top of the bottom row, in cqw from the case's top. */
    readonly contentBottomCqw: number;
    readonly rowTopCqw: number;
    readonly fitsHeight: boolean;
    readonly fitsWidth: boolean;
    readonly overlapsBottomRow: boolean;
  };
  /** Rows and columns (with gaps) fit inside the case's inner box. */
  readonly tracksFit: boolean;
}

/**
 * The region and track sizes of the 16:9 case, computed from the config (conceptual px, reported in cqw
 * and, for the given container width, in CSS px). Pure. This models the CSS grid (`--df-rows`,
 * `--df-cols`); real rendering still needs a human check in a browser.
 */
export function computeRadioLayout(
  containerWidthPx: number,
  cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG,
  labels: { readonly repeat: string; readonly transmit: string; readonly clear: string } = {
    ...cfg.buttons.labels,
    clear: 'BORRAR',
  },
): RadioLayout {
  const L = cfg.layout;
  const W = L.conceptualWidth;
  const H = W / L.aspectRatio;
  const cq = (px: number): number => (px / W) * 100;
  const rect = (x: number, y: number, w: number, h: number): LayoutRect => ({ x: cq(x), y: cq(y), w: cq(w), h: cq(h) });

  const padTop = L.padding * 0.8;
  const innerW = W - 2 * L.border - 2 * L.padding;
  const innerH = H - 2 * L.border - padTop - L.padding;
  const [cGrille, cScreen, cSide] = resolveTracks(innerW - 2 * L.gap, [
    { fr: L.columns.grille, min: L.minColumns.grille },
    { fr: L.columns.screen, min: L.minColumns.screen },
    { fr: L.columns.knobPanel, min: L.minColumns.knobPanel },
  ]) as [number, number, number];
  const [rHeader, rScreen, rRow] = resolveTracks(innerH - 2 * L.gap, [
    { fr: L.regions.header, min: L.minRegions.header },
    { fr: L.regions.screen, min: L.minRegions.screen },
    { fr: L.regions.buttonsRow, min: L.minRegions.buttonsRow },
  ]) as [number, number, number];

  const x0 = L.border + L.padding;
  const y0 = L.border + padTop;
  const yMid = y0 + rHeader + L.gap;
  const yRow = yMid + rScreen + L.gap;
  const xBezel = x0 + cGrille + L.gap;
  const xSide = xBezel + cScreen + L.gap;
  const rects = {
    header: rect(x0, y0, innerW, rHeader),
    grille: rect(x0, yMid, cGrille, rScreen + L.gap + rRow),
    bezel: rect(xBezel, yMid, cScreen, rScreen),
    side: rect(xSide, yMid, cSide, rScreen),
    row: rect(xBezel, yRow, cScreen + L.gap + cSide, rRow),
  };

  // Bottom row: four square pads, LED, BORRAR, REPETIR, TRANSMITIR on one line.
  const br = L.bottomRow;
  const rowW = cScreen + L.gap + cSide;
  const availW = rowW - 2 * L.panelBorder - 2 * br.paddingX;
  const reqW =
    4 * br.padSize + 3 * br.padGap + br.gap + br.ledSize + br.gap + br.keyWidths.clear + br.keyWidths.repeat + br.keyWidths.transmit + 2 * br.keyGap;
  const availH = rRow - 2 * L.panelBorder - 2 * br.paddingY;
  const reqH = Math.max(br.padSize, br.keyHeight);
  const adv = cfg.typography.sizes.small * 0.6 + cfg.typography.letterSpacing; // monospace advance
  const keyNeed = (text: string): number => text.length * adv + 2 * br.keyPaddingX + 2 * br.keyBorder;
  const keys = {
    clear: { needed: keyNeed(labels.clear), width: br.keyWidths.clear },
    repeat: { needed: keyNeed(labels.repeat), width: br.keyWidths.repeat },
    transmit: { needed: keyNeed(labels.transmit), width: br.keyWidths.transmit },
  };

  // Knob panel: plate, knob and label stacked inside the side panel (middle row only).
  const kp = L.knobPanel;
  const plateH = cfg.typography.sizes.readout + 2 * kp.platePadding + 2 * kp.plateBorder;
  const labelH = cfg.typography.sizes.label;
  const innerSideH = rScreen - 2 * L.panelBorder - 2 * kp.padding;
  const innerSideW = cSide - 2 * L.panelBorder - 2 * kp.padding;
  const fixedH = plateH + labelH + 2 * kp.gap;
  const knob = Math.max(0, Math.min(cfg.knob.size, innerSideH - fixedH, innerSideW));
  const reqSideH = fixedH + kp.minKnob;
  const contentBottom = yMid + L.panelBorder + kp.padding + fixedH + knob;

  return {
    containerWidthPx,
    scale: containerWidthPx / W,
    tracksCqw: {
      columns: { grille: cq(cGrille), screen: cq(cScreen), knobPanel: cq(cSide) },
      rows: { header: cq(rHeader), screen: cq(rScreen), buttonsRow: cq(rRow) },
      caseHeight: cq(H),
    },
    rectsCqw: rects,
    bottomRow: {
      availableWidthCqw: cq(availW),
      requiredWidthCqw: cq(reqW),
      availableHeightCqw: cq(availH),
      requiredHeightCqw: cq(reqH),
      keys,
      fitsWidth: reqW <= availW,
      fitsHeight: reqH <= availH,
      keyLabelsFit: Object.values(keys).every((k) => k.needed <= k.width),
      padSizePx: br.padSize * (containerWidthPx / W),
    },
    knobPanel: {
      availableHeightCqw: cq(innerSideH),
      requiredHeightCqw: cq(reqSideH),
      knobCqw: cq(knob),
      contentBottomCqw: cq(contentBottom),
      rowTopCqw: cq(yRow),
      fitsHeight: reqSideH <= innerSideH,
      fitsWidth: kp.minKnob <= innerSideW,
      overlapsBottomRow: contentBottom + L.panelBorder + kp.padding > yRow,
    },
    tracksFit: cGrille + cScreen + cSide + 2 * L.gap <= innerW + 1e-9 && rHeader + rScreen + rRow + 2 * L.gap <= innerH + 1e-9,
  };
}

/** Size of the speaker-grille texture in art pixels: the grille panel's inside, from the layout. */
export function grilleArtSize(cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG): { width: number; height: number } {
  const layout = computeRadioLayout(cfg.layout.conceptualWidth, cfg);
  const W = cfg.layout.conceptualWidth;
  const toArt = (cqw: number): number => Math.max(16, Math.floor((((cqw / 100) * W) - 2 * cfg.layout.panelBorder) / cfg.textures.pixelScale));
  return { width: toArt(layout.rectsCqw.grille.w), height: toArt(layout.rectsCqw.grille.h) };
}

// ---------------------------------------------------------------- variables

/** Palette, typography, layout, bottom row and textures of the case (set on the `.df-radio` root). */
export function radioCssVars(cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG): CssVars {
  const p = cfg.palette;
  const s = cfg.typography.sizes;
  const l = cfg.layout;
  const px = (v: number): string => pxToCqw(v, cfg);
  const fr = (v: number): string => `${num(v * 100)}fr`;
  const scale = cfg.textures.pixelScale;
  const tex = (kind: 'wood' | 'metal' | 'plastic'): { url: string; w: string; h: string } => {
    const t = getTexture(kind, cfg);
    return { url: `url("${t.url}")`, w: px(t.width * scale), h: px(t.height * scale) };
  };
  const wood = tex('wood');
  const metal = tex('metal');
  const plastic = tex('plastic');
  const grilleSize = grilleArtSize(cfg);
  const grille = getTexture('grille', cfg, grilleSize);
  const br = l.bottomRow;
  const kp = l.knobPanel;
  return {
    '--df-aspect': String(l.aspectRatio),
    '--df-bg': p.background,
    '--df-wood': p.wood,
    '--df-wood-dark': p.woodDark,
    '--df-wood-light': p.woodLight,
    '--df-metal': p.metal,
    '--df-controls': p.controls,
    '--df-signal': p.signal,
    '--df-signal-dim': p.signalDim,
    '--df-danger': p.danger,
    '--df-led': p.led,
    '--df-text': p.text,
    '--df-font': cfg.typography.fontFamily,
    '--df-letter-spacing': px(cfg.typography.letterSpacing),
    '--df-text-shadow': px(cfg.typography.textShadow),
    '--df-fs-title': px(s.title),
    '--df-fs-label': px(s.label),
    '--df-fs-readout': px(s.readout),
    '--df-fs-small': px(s.small),
    '--df-pad': px(l.padding),
    '--df-gap': px(l.gap),
    '--df-border': px(l.border),
    '--df-panel-border': px(l.panelBorder),
    '--df-rows': `minmax(${px(l.minRegions.header)}, ${fr(l.regions.header)}) minmax(${px(l.minRegions.screen)}, ${fr(l.regions.screen)}) minmax(${px(l.minRegions.buttonsRow)}, ${fr(l.regions.buttonsRow)})`,
    '--df-cols': `minmax(${px(l.minColumns.grille)}, ${fr(l.columns.grille)}) minmax(${px(l.minColumns.screen)}, ${fr(l.columns.screen)}) minmax(${px(l.minColumns.knobPanel)}, ${fr(l.columns.knobPanel)})`,
    // One art pixel, shared by every material and every stepped shadow.
    '--df-px': px(scale),
    '--df-tex-wood': wood.url,
    '--df-tex-wood-w': wood.w,
    '--df-tex-wood-h': wood.h,
    '--df-tex-metal': metal.url,
    '--df-tex-metal-w': metal.w,
    '--df-tex-metal-h': metal.h,
    '--df-tex-plastic': plastic.url,
    '--df-tex-plastic-w': plastic.w,
    '--df-tex-plastic-h': plastic.h,
    '--df-tex-grille': `url("${grille.url}")`,
    '--df-tex-grille-w': px(grille.width * scale),
    '--df-tex-grille-h': px(grille.height * scale),
    // Knob panel.
    '--df-side-pad': px(kp.padding),
    '--df-side-gap': px(kp.gap),
    '--df-plate-pad': px(kp.platePadding),
    '--df-plate-border': px(kp.plateBorder),
    // Bottom row.
    '--df-row-pad-x': px(br.paddingX),
    '--df-row-pad-y': px(br.paddingY),
    '--df-row-gap': px(br.gap),
    '--df-pad-gap': px(br.padGap),
    '--df-key-gap': px(br.keyGap),
    '--df-pad-size': px(br.padSize),
    '--df-led-size': px(br.ledSize),
    '--df-key-h': px(br.keyHeight),
    '--df-key-pad-x': px(br.keyPaddingX),
    '--df-key-border': px(br.keyBorder),
    '--df-key-w-clear': px(br.keyWidths.clear),
    '--df-key-w-repeat': px(br.keyWidths.repeat),
    '--df-key-w-transmit': px(br.keyWidths.transmit),
  };
}

/** Colors, icon size, press shift and disabled brightness of the pads. */
export function buttonCssVars(cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG): CssVars {
  const c = cfg.buttons.colors;
  return {
    '--df-btn-bg': c.normalBackground,
    '--df-btn-border': c.normalBorder,
    '--df-btn-icon': c.normalIcon,
    '--df-btn-highlight': c.highlight,
    '--df-btn-shadow': c.shadow,
    '--df-btn-lit-bg': c.litBackground,
    '--df-btn-lit-border': c.litBorder,
    '--df-btn-lit-icon': c.litIcon,
    '--df-icon-size': `${num(cfg.buttons.iconCoverage * 100)}%`,
    '--df-press-shift': pxToCqw(cfg.buttons.pressShift * cfg.textures.pixelScale, cfg),
    '--df-btn-disabled-brightness': String(cfg.buttons.disabledBrightness),
  };
}

/** Largest knob drawing, as container width units. */
export function knobCssVars(cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG): CssVars {
  return { '--df-knob-max': pxToCqw(cfg.knob.size, cfg) };
}

/** Screen curvature: corner radius, at most 5% of the radio width (restrained on purpose). */
export function crtCssVars(cfg: DfPresentationConfig = DF_PRESENTATION_CONFIG): CssVars {
  const curvature = Math.min(1, Math.max(0, cfg.crt.curvature));
  return { '--df-crt-radius': `${num(curvature * 5)}cqw` };
}
