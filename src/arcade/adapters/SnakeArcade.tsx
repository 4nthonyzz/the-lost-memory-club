import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { SnakeView } from '../games/snake/SnakeView';
import type { SnakeLanguage } from '../games/snake/snakeText';
import { createAudioEngine } from '../shared/audio/audioEngine';
import { createSubtitleQueue, type SubtitleLine, type VisibleSubtitle } from '../shared/subtitles';
import { createSnakeRunBridge, type SnakeRunBridge } from './snakeRunBridge';
import './snakeHost.css';

/** Caption ageing step. The queue is only aged while it holds a line. */
const CAPTION_STEP_MS = 250;
/**
 * Master volume of the game (0..1, scaled by the shared gain ceiling, which stays the hard limit). Full scale so the
 * synthesized cues sit clearly above the world music, which the world itself ducks while the arcade dialog is open.
 */
export const SNAKE_MASTER_VOLUME = 1;

export interface SnakeArcadeProps {
  /** Language of every visible and announced text. From the application preferences. */
  language: SnakeLanguage;
  /** Application preference. Lightens the CRT effects and shortens the finale. Never changes a rule. */
  reducedDistortion: boolean;
  /** Application-wide mute. Nothing is audible while true. */
  muted: boolean;
  /** Victory, delivered once after the finale completes (or when the player leaves with one pending). */
  onWin: (score: number) => void;
  /** Defeat, delivered once after the custom defeat presentation has been shown. */
  onLose: () => void;
  /**
   * Optional exit guard slot. The host calls `exitGuardRef.current?.()` before it closes the game
   * (Escape or Back). It returns true when it delivered a pending victory, in which case the host must
   * not close the game itself, because the victory already moves the application on.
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
 * The custom SNAKE.EXE inside the application's arcade cabinet list.
 *
 * It wraps the original `SnakeView` (engine, pixel renderer, cabinet artwork, corruption, ghost serpent,
 * procedural audio and finale are all the original ones) and translates its events to the host contract
 * through `createSnakeRunBridge`:
 *
 * - The run starts at once (the host's cabinet menu START is the start input), so there is no second menu.
 * - A victory is reported once, after the finale completes or is skipped, with the engine's own score.
 * - A defeat shows the custom overlay, then is reported once.
 * - It never creates progression, tokens or events: it only calls `onWin(score)` and `onLose()`.
 * - It registers no Escape listener. The host handles Escape and asks this component through `exitGuardRef`.
 * - Audio is synthesized only (shared audio engine). One engine per mount, disposed on unmount, muted by `muted`.
 * - It requests no file and reads no storage. Language, mute and reduced distortion come from the host.
 */
export function SnakeArcade({
  language,
  reducedDistortion,
  muted,
  onWin,
  onLose,
  exitGuardRef,
  seed,
  defeatHoldMs,
}: SnakeArcadeProps) {
  const onWinRef = useRef(onWin);
  const onLoseRef = useRef(onLose);
  onWinRef.current = onWin;
  onLoseRef.current = onLose;

  const [systemReducedMotion] = useState(systemPrefersReducedMotion);
  const settings = useMemo(
    () => ({ reducedMotion: systemReducedMotion || reducedDistortion, reducedDistortion }),
    [systemReducedMotion, reducedDistortion],
  );

  // One synthesized-audio engine per mount. No AudioContext exists until `unlock()` runs.
  const [audio] = useState(() => createAudioEngine());
  useEffect(() => {
    audio.setMuted(muted);
    audio.setVolume(SNAKE_MASTER_VOLUME);
  }, [audio, muted]);
  // Unlock in the same effect that releases the context. React StrictMode (development) replays mount effects:
  // the run's own start already unlocked the engine, the replay's cleanup closed that context, and the replayed
  // run does not start again. Unlocking here, after the cleanup, always leaves exactly one live context. The
  // cabinet menu START click gives the page the user activation browsers require for an AudioContext.
  useEffect(() => {
    audio.unlock();
    return () => {
      audio.dispose();
    };
  }, [audio]);

  // Terminal-result bridge. Created in the effect, so a StrictMode replay builds a fresh one.
  const bridgeRef = useRef<SnakeRunBridge | null>(null);
  useEffect(() => {
    const bridge = createSnakeRunBridge({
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

  // Ambient captions (sound descriptions), shown below the cabinet, always visible.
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

  // Polite status line for screen readers (the canvases are decorative).
  const [status, setStatus] = useState('');

  // Run start: the audio context is created here. If the browser leaves it suspended, the next key or
  // pointer press resumes it.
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
      className="lmc-snake-host"
      lang={language}
      onKeyDownCapture={retryAudioUnlock}
      onPointerDownCapture={retryAudioUnlock}
    >
      <SnakeView
        runId={0}
        settings={settings}
        language={language}
        autoStart
        onStart={handleStart}
        onWin={handleWin}
        onLost={handleLost}
        onFinaleComplete={handleFinaleComplete}
        onStatusChange={setStatus}
        onCaption={handleCaption}
        audio={audio}
        // The host gives the game a definite height (see snakeHost.css); the board is sized to fill it.
        fillContainerHeight
        // Explicit targets make the input capture clear held keys when the window loses focus or hides.
        {...(typeof window !== 'undefined' ? { windowTarget: window, documentTarget: document } : {})}
        {...(seed !== undefined ? { seed } : {})}
      />
      <div className="lmc-snake-captions" role="log" aria-live="polite" aria-atomic="false">
        {captions.map((line) => (
          <p key={line.id} className="lmc-snake-captions__line">
            {line.text}
          </p>
        ))}
      </div>
      <p className="lmc-snake-sr" role="status" aria-live="polite" aria-atomic="true">
        {status}
      </p>
    </div>
  );
}
