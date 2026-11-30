import type { Language } from './i18n';

export interface CaptureConfirmation {
  /** First line, always shown. */
  headline: string;
  /** Second line: the unlock announcement, or the next-step hint. */
  detail: string;
}

/**
 * Builds the two-line confirmation shown after a successful capture.
 * `willUnlockArcade` must come from the real unlock rule computed by the caller;
 * the unlock text is never produced unless it is true.
 */
export function buildCaptureConfirmation(willUnlockArcade: boolean, nextStepHint: string, language: Language): CaptureConfirmation {
  const es = language === 'es';
  const headline = es ? 'POLAROID CAPTURADA' : 'POLAROID CAPTURED';
  if (willUnlockArcade) return { headline, detail: es ? 'RECREATIVA DESBLOQUEADA' : 'ARCADE UNLOCKED' };
  return { headline, detail: nextStepHint };
}
