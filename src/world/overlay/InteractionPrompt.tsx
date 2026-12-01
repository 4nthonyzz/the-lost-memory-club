import { memo } from 'react';
import { DEAD_FREQUENCY_GAME_ID, SHADOW_FIGHT_GAME_ID, SNAKE_GAME_ID, type StationId } from '../../core/contracts';
import { propPromptText } from '../logic/propState';
import { friendLabel } from '../logic/worldStrings';
import type { ArcadeGameKind, InteractionTarget, LampId } from '../worldTypes';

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
  /** Status line per arcade game id; shown under the prompt when the target is an arcade cabinet. */
  cabinetStatusLines?: Readonly<Record<string, string>>;
}

/** Arcade game id of each cabinet theme (same mapping the App uses to open a cabinet). */
const GAME_ID_BY_KIND: Readonly<Record<ArcadeGameKind, string>> = {
  snake: SNAKE_GAME_ID,
  maze: SHADOW_FIGHT_GAME_ID,
  frequency: DEAD_FREQUENCY_GAME_ID,
};

function cabinetStatusFor(target: StationId | InteractionTarget | null | undefined, lines: Readonly<Record<string, string>> | undefined): string {
  if (!lines || !target || typeof target === 'string' || target.type !== 'station') return '';
  const kind = target.station.arcadeGame;
  return kind ? lines[GAME_ID_BY_KIND[kind]] ?? '' : '';
}

function promptFor(target: StationId | InteractionTarget | null | undefined, lampOn: Readonly<Record<LampId, boolean>>, playingTrack: number | null, language: 'en' | 'es'): string {
  if (!target) return '';
  if (typeof target === 'string') return PROMPTS[language][target];
  if (target.type === 'station') return PROMPTS[language][target.station.id];
  if (target.type === 'friend') return friendLabel(target.friend.id, language);
  return propPromptText(target.prop.id, lampOn, playingTrack, language);
}

/** The live region is always in the DOM; only its text changes. */
export const InteractionPrompt = memo(function InteractionPrompt({ target, lampOn = LAMPS_ON, playingTrack = null, language = 'en', cabinetStatusLines }: InteractionPromptProps) {
  const text = promptFor(target, lampOn, playingTrack, language);
  const statusLine = text ? cabinetStatusFor(target, cabinetStatusLines) : '';
  return (
    <div className="world-prompt-region" role="status" aria-live="polite" aria-atomic="true" lang={language}>
      {text ? <span className="world-chip world-prompt">{text}</span> : null}
      {statusLine ? <span className="world-chip world-prompt-status">{statusLine}</span> : null}
    </div>
  );
});
