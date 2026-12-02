/**
 * Type-only voice contract used by the narrative delivery.
 *
 * The original game could speak phase lines through a shared voice player (recordings or browser speech
 * synthesis). The integrated LAST EXIT uses procedural audio only: no recording, no sample and no speech
 * synthesis. The adapter never supplies a voice player, so every line stays a caption. These types remain so the
 * delivery module and its original tests keep their contract.
 */

export type VoiceLang = 'en' | 'es';

export interface VoiceLine {
  readonly id: string;
  readonly text: string;
  readonly lang: VoiceLang;
}

export type VoiceMode = 'recorded' | 'speech' | 'subtitles';

export interface VoiceHandle {
  readonly id: string;
  /** 'subtitles' means no sound (the only mode of the integrated game). */
  readonly mode: VoiceMode;
  readonly active: boolean;
  cancel(): void;
}

export interface VoicePlayerStatus {
  readonly disposed: boolean;
  readonly active: boolean;
  readonly mode: VoiceMode | 'none';
}

export interface VoicePlayer {
  speak(line: VoiceLine, onEnd?: () => void): VoiceHandle;
  cancel(): void;
  syncSettings(): void;
  dispose(): void;
  readonly status: VoicePlayerStatus;
}
