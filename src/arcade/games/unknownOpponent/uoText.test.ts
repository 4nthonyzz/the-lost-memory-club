/** LAST EXIT screen text: canonical title and control key triples (EN and ES). */
import { describe, expect, it } from 'vitest';
import { uoText } from './uoText';

describe('uoText LAST EXIT naming and controls', () => {
  it('uses LAST EXIT as the title in both languages', () => {
    expect(uoText('en').title).toBe('LAST EXIT');
    expect(uoText('es').title).toBe('LAST EXIT');
  });

  it('does not use the legacy name as the game name', () => {
    for (const lang of ['en', 'es'] as const) {
      const t = uoText(lang);
      for (const s of [t.title, t.groupLabel, t.statusReady, t.canvasLabel]) {
        expect(s).not.toMatch(/unknown opponent|oponente desconocido|última salida/i);
      }
    }
  });

  it('lists movement and the key triples in statusReady and canvasLabel', () => {
    for (const lang of ['en', 'es'] as const) {
      const t = uoText(lang);
      for (const s of [t.statusReady, t.canvasLabel]) {
        expect(s).toContain('A/D');
        for (const triple of ['J/Z/1', 'K/X/2', 'L/C/3']) expect(s).toContain(triple);
      }
      expect(t.controlsHint).toContain('J/Z/1');
    }
  });
});
