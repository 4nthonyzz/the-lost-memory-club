import { localizeCaptureText, type WorldLanguage } from '../logic/worldStrings';

/** English capture chip text, kept exported for existing importers. The single source is worldStrings.ts. */
export const CAPTURE_TEXT = localizeCaptureText('en');

export function CaptureOverlay({ language = 'en' }: { language?: WorldLanguage }) {
  return (
    <div className="world-capture">
      <span className="world-chip" lang={language}>{localizeCaptureText(language)}</span>
    </div>
  );
}
