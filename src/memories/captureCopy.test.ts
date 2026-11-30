import { describe, expect, it } from 'vitest';
import { buildCaptureConfirmation } from './captureCopy';
import { getPlayerStrings, type Language } from './i18n';

const LANGS: Language[] = ['en', 'es'];
const HINTS = ['', 'Win the previous cabinet first', 'Find the tape', 'Pausa en el fotograma', 'x'.repeat(200)];

describe('buildCaptureConfirmation', () => {
  it('Property 3: claims unlock only when told to', () => {
    // **Validates: Requirements 2.1, 2.2, 2.4**
    for (const language of LANGS) {
      const unlockText = language === 'es' ? 'RECREATIVA DESBLOQUEADA' : 'ARCADE UNLOCKED';
      for (const hint of HINTS) {
        expect(buildCaptureConfirmation(true, hint, language).detail).toContain(unlockText);
        expect(buildCaptureConfirmation(false, hint, language).detail).not.toContain(unlockText);
      }
    }
  });

  it('Property 4: passes the hint through when the arcade is not unlocked', () => {
    // **Validates: Requirements 2.2, 2.3**
    for (const language of LANGS) {
      for (const hint of HINTS) {
        const result = buildCaptureConfirmation(false, hint, language);
        expect(result.detail).toBe(hint);
        expect(result.headline).toBe(language === 'es' ? 'POLAROID CAPTURADA' : 'POLAROID CAPTURED');
      }
    }
  });
});

describe('capture strings', () => {
  it('has the specified EN text', () => {
    const en = getPlayerStrings('en');
    expect(en.captureButton).toBe('[SPACE] CAPTURE ANOMALY NOW!');
    expect(en.missedAnomaly).toBe('Anomaly missed \u2014 Replay the tape and press [SPACE] during the distortion to capture the Polaroid');
  });

  it('has non-empty, distinct EN and ES text for every new key', () => {
    // **Validates: Requirements 5.3**
    const en = getPlayerStrings('en');
    const es = getPlayerStrings('es');
    for (const key of ['anomalyHud', 'captureButton', 'missedAnomaly'] as const) {
      expect(en[key].length).toBeGreaterThan(0);
      expect(es[key].length).toBeGreaterThan(0);
      expect(es[key]).not.toBe(en[key]);
    }
    expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
  });
});
