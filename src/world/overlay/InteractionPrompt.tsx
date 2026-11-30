import type { StationId } from '../../core/contracts';
import { propPromptText } from '../logic/propState';
import type { InteractionTarget, LampId } from '../worldTypes';

// The VHS Station is one station covering both the CRT television and the VCR deck, so one unified prompt
// serves both. It names E and F: the F key still works and E is accepted as the equivalent (task 5.5).
export const PROMPT_TEXT: Readonly<Record<StationId, string>> = {
  vhs: '[E] / [F] Use TV & VCR',
  arcade: 'Press E to use the arcade cabinet',
};

const PROMPTS: Readonly<Record<'en' | 'es', Readonly<Record<StationId, string>>>> = {
  en: PROMPT_TEXT,
  es: {
    vhs: '[E] / [F] Usar TV y VCR',
    arcade: 'Pulsa E para usar la recreativa',
  },
};

const LAMPS_ON: Readonly<Record<LampId, boolean>> = { 'desk-lamp-left': true, 'desk-lamp-right': true };

export interface InteractionPromptProps {
  target?: StationId | InteractionTarget | null;
  lampOn?: Readonly<Record<LampId, boolean>>;
  playingTrack?: number | null;
  language?: 'en' | 'es';
}

function promptFor(target: StationId | InteractionTarget | null | undefined, lampOn: Readonly<Record<LampId, boolean>>, playingTrack: number | null, language: 'en' | 'es'): string {
  if (!target) return '';
  if (typeof target === 'string') return PROMPTS[language][target];
  if (target.type === 'station') return PROMPTS[language][target.station.id];
  return propPromptText(target.prop.id, lampOn, playingTrack, language);
}

/** The live region is always in the DOM; only its text changes. */
export function InteractionPrompt({ target, lampOn = LAMPS_ON, playingTrack = null, language = 'en' }: InteractionPromptProps) {
  const text = promptFor(target, lampOn, playingTrack, language);
  return (
    <div className="world-prompt-region" role="status" aria-live="polite" aria-atomic="true" lang={language}>
      {text ? <span className="world-chip world-prompt">{text}</span> : null}
    </div>
  );
}
