/**
 * Type-only voice contract kept for the controller's optional `voice` dependency.
 *
 * The original game shared a voice player that could fall back to browser speech synthesis. The integrated
 * DEAD FREQUENCY never uses speech synthesis: recorded voices are played by the sample player (`dfSamples.ts`)
 * from the explicit local manifest (`audioManifest.ts`), and a missing recording falls back to subtitles. The
 * controller only ever cancels this optional player (pause and exit), so these types keep its contract and the
 * original tests without bringing the speech-synthesis module along.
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
