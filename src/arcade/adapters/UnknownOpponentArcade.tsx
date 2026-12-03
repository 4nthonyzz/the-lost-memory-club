import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { UnknownOpponentView } from '../games/unknownOpponent/UnknownOpponentView';
import type { UoLanguage } from '../games/unknownOpponent/languagePreference';
import { createAudioEngine } from '../shared/audio/audioEngine';
import { createSubtitleQueue, type SubtitleLine, type VisibleSubtitle } from '../shared/subtitles';
import { createUnknownOpponentRunBridge, type UnknownOpponentRunBridge } from './unknownOpponentRunBridge';
import './unknownOpponentHost.css';

/** Caption ageing step. The queue is only aged while it holds a line. */
const CAPTION_STEP_MS = 250;

/**
 * Master volume of the game (0..1, scaled by the shared gain ceiling, which stays the hard limit). Full scale so the
 * synthesized cues sit clearly above the world music, which the world itself ducks while the arcade dialog is open.
 */
export const UNKNOWN_OPPONENT_MASTER_VOLUME = 1;

export interface UnknownOpponentArcadeProps {
  /** Language of every visible and announced text. From the application preferences. */
  language: UoLanguage;
  /** Application preference. Lightens the CRT effects and shortens the finale. Never changes a rule. */
  reducedDistortion: boolean;
  /** Application-wide mute. Nothing is audible while true. */
  muted: boolean;
  /** Victory, delivered once after the original finale completes (or when the player leaves with one pending). */
  onWin: (score: number) => void;
  /** Defeat, delivered once after the defeat presentation (or when the player leaves with one pending). */
  onLose: () => void;
  /**
   * Optional exit guard slot. The host calls `exitGuardRef.current?.()` before it closes the game (Escape or Back).
   * It returns true when it delivered a pending result, in which case the host must not close the game itself,
   * because the result already moves the application on.
   */
  exitGuardRef?: MutableRefObject<(() => boolean) | null>;
  /** Seed override for tests. Default: one random seed per mount, as in the original game. */
  seed?: number;
  /** Defeat presentation hold override for tests. */
  defeatHoldMs?: number;
}

function systemPrefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * The approved UNKNOWN OPPONENT (08-B.3) inside the application's arcade cabinet list, shown to the player as
 * LAST EXIT (game id `shadow-fight-001`).
 *
 * It wraps the original `UnknownOpponentView` (combat engine, adaptive enemy, sprites, renderer, cabinet, horror
 * effects, procedural audio, victory and defeat sequences are the original ones) and translates its events to the
 * host contract through `createUnknownOpponentRunBridge`:
 *
 * - The run starts at once (the host's cabinet menu START is the start input), so there is no second START screen.
 * - A victory is reported once, after the original finale completes or is skipped, with the engine's own score.
 * - A defeat shows the original defeat presentation, then is reported once. A completed defeat is never discarded.
 * - It never creates progression, tokens, rewards or events: it only calls `onWin(score)` and `onLose()`.
 * - It registers no Escape listener. The host handles Escape and asks this component through `exitGuardRef`.
 * - Audio is hybrid (Block 09-A): procedural cues and music through the shared audio engine (one engine per mount,
 *   recreated after a StrictMode cleanup, resumed on a user gesture, disposed on unmount and muted by `muted`), plus
 *   optional recordings enabled in `games/unknownOpponent/uoAudioManifest.ts` (none by default). No speech synthesis.
 * - It requests no file and reads no storage. Language, mute and reduced distortion come from the host.
 */
export function UnknownOpponentArcade({
  language,
  reducedDistortion,
  muted,
  onWin,
  onLose,
  exitGuardRef,
  seed,
  defeatHoldMs,
}: UnknownOpponentArcadeProps) {
  const onWinRef = useRef(onWin);
  const onLoseRef = useRef(onLose);
  onWinRef.current = onWin;
  onLoseRef.current = onLose;

  const [systemReducedMotion] = useState(systemPrefersReducedMotion);
  const settings = useMemo(
    () => ({ reducedMotion: systemReducedMotion || reducedDistortion, reducedDistortion, muted }),
    [systemReducedMotion, reducedDistortion, muted],
  );

  // One synthesized-audio engine per mount. No AudioContext exists until `unlock()` runs.
  const [audio] = useState(() => createAudioEngine());
  useEffect(() => {
    audio.setMuted(muted);
    audio.setVolume(UNKNOWN_OPPONENT_MASTER_VOLUME);
  }, [audio, muted]);

  // Unlock in the same effect that releases the context. React StrictMode (development) replays mount effects: the
  // replay's cleanup closes the context created by the first run, and the replayed run does not start again.
  // Unlocking here, after the cleanup, always leaves exactly one live context. The host menu click gives the page
  // the user activation browsers require for an AudioContext.
  useEffect(() => {
    audio.unlock();
    return () => {
      audio.dispose();
    };
  }, [audio]);

  // Terminal-result bridge. Created in the effect, so a StrictMode replay builds a fresh one.
  const bridgeRef = useRef<UnknownOpponentRunBridge | null>(null);
  useEffect(() => {
    const bridge = createUnknownOpponentRunBridge({
      onWin: (score) => onWinRef.current(score),
      onLose: () => onLoseRef.current(),
      ...(defeatHoldMs !== undefined ? { defeatHoldMs } : {}),
    });
    bridgeRef.current = bridge;
    return () => {
      bridge.dispose();
      if (bridgeRef.current === bridge) bridgeRef.current = null;
    };
  }, [defeatHoldMs]);

  // Exit guard for the host (Escape and Back).
  useEffect(() => {
    if (exitGuardRef === undefined) return undefined;
    const guard = (): boolean => bridgeRef.current?.requestExit() ?? false;
    exitGuardRef.current = guard;
    return () => {
      if (exitGuardRef.current === guard) exitGuardRef.current = null;
    };
  }, [exitGuardRef]);

  // Ambient captions (sound descriptions) and phase lines, shown below the cabinet, always visible.
  const [captionQueue] = useState(() => createSubtitleQueue());
  const [captions, setCaptions] = useState<readonly VisibleSubtitle[]>([]);
  const refreshCaptions = useCallback(() => {
    setCaptions(captionQueue.visible({ ambientCaptions: true }));
  }, [captionQueue]);
  const handleCaption = useCallback(
    (line: SubtitleLine) => {
      captionQueue.enqueue(line);
      refreshCaptions();
    },
    [captionQueue, refreshCaptions],
  );
  const hasCaptions = captions.length > 0;
  useEffect(() => {
    if (!hasCaptions) return undefined;
    const handle = setInterval(() => {
      captionQueue.advance(CAPTION_STEP_MS);
      refreshCaptions();
    }, CAPTION_STEP_MS);
    return () => clearInterval(handle);
  }, [hasCaptions, captionQueue, refreshCaptions]);

  // Polite status line for screen readers (the canvas is decorative).
  const [status, setStatus] = useState('');

  // Run start: the audio context is created here. If the browser leaves it suspended, the next key or pointer press
  // resumes it.
  const handleStart = useCallback(() => {
    audio.unlock();
  }, [audio]);

  // Any key or pointer press inside the game (a real user gesture) creates or resumes the context when it is not
  // running: 'suspended' (browser autoplay policy) and 'idle' (no context, for example after a closed one).
  const retryAudioUnlock = useCallback(() => {
    const current = audio.status();
    if (current === 'suspended' || current === 'idle') audio.unlock();
  }, [audio]);

  const handleWin = useCallback((score: number) => bridgeRef.current?.engineWon(score), []);
  const handleLost = useCallback(() => bridgeRef.current?.engineLost(), []);
  const handleFinaleComplete = useCallback(() => bridgeRef.current?.finaleComplete(), []);

  return (
    <div
      className="lmc-uo-host"
      lang={language}
      onKeyDownCapture={retryAudioUnlock}
      onPointerDownCapture={retryAudioUnlock}
    >
      <UnknownOpponentView
        runId={0}
        settings={settings}
        language={language}
        autoStart
        // Block 09-A: optional recordings from `games/unknownOpponent/uoAudioManifest.ts` (all disabled by default).
        recordedAudio
        onStart={handleStart}
        onWin={handleWin}
        onLost={handleLost}
        onFinaleComplete={handleFinaleComplete}
        onStatusChange={setStatus}
        onCaption={handleCaption}
        audio={audio}
        // Explicit targets make the input capture clear held keys when the window loses focus or hides.
        {...(typeof window !== 'undefined' ? { windowTarget: window, documentTarget: document } : {})}
        {...(seed !== undefined ? { seed } : {})}
      />
      <div className="lmc-uo-captions" role="log" aria-live="polite" aria-atomic="false">
        {captions.map((line) => (
          <p key={line.id} className="lmc-uo-captions__line">
            {line.text}
          </p>
        ))}
      </div>
      <p className="lmc-uo-sr" role="status" aria-live="polite" aria-atomic="true">
        {status}
      </p>
    </div>
  );
}
