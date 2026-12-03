import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { DeadFrequencyView } from '../games/deadFrequency/DeadFrequencyView';
import { captionText } from '../games/deadFrequency/dfText';
import type { Language as DfLanguage } from '../games/deadFrequency/dialogue';
import { createAudioEngine } from '../shared/audio/audioEngine';
import { createSubtitleQueue, type SubtitleLine, type VisibleSubtitle } from '../shared/subtitles';
import { createDeadFrequencyRunBridge, type DeadFrequencyRunBridge } from './deadFrequencyRunBridge';
import './deadFrequencyHost.css';

/** Caption ageing step. The queue is only aged while it holds a line. */
const CAPTION_STEP_MS = 250;

/**
 * Master volume of the game (0..1, scaled by the shared gain ceiling, which stays the hard limit). Full scale so the
 * pattern tones sit clearly above the world music, which the world itself ducks while the arcade dialog is open.
 */
export const DEAD_FREQUENCY_MASTER_VOLUME = 1;

export interface DeadFrequencyArcadeProps {
  /** Language of every visible text, subtitle and recorded voice. From the application preferences. */
  language: DfLanguage;
  /** Application preference. Removes screen noise, corruption and wave distortion. Never changes a rule. */
  reducedDistortion: boolean;
  /** Application-wide mute. Nothing is audible while true; narrative text is then always shown. */
  muted: boolean;
  /** Victory, delivered once when the player leaves the completion screen (or leaves with one pending). */
  onWin: (score: number) => void;
  /** Defeat, delivered once after the original defeat finale (or when the player leaves with one pending). */
  onLose: () => void;
  /**
   * Optional exit guard slot. The host calls `exitGuardRef.current?.()` before it closes the game (Escape or Back).
   * It returns true when it delivered a pending result, in which case the host must not close the game itself.
   */
  exitGuardRef?: MutableRefObject<(() => boolean) | null>;
  /** Seed override for tests. Default: one random seed per mount, as in the original game. */
  seed?: number;
}

function systemPrefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * The original DEAD FREQUENCY V3 ("The Lost Signal") inside the application's arcade cabinet list (game id
 * `dead-frequency-001`).
 *
 * It wraps the original `DeadFrequencyView` (engine, dynamic tuning, circular knob, CRT waveform, stabilization,
 * patterns, horror scheduler, corruption, radio artwork and finales are the original ones) and translates its
 * events to the host contract through `createDeadFrequencyRunBridge`:
 *
 * - The run starts at once (the host's cabinet menu START is the start input), so there is no second START screen.
 * - A victory is reported once with the engine's own score, after the original finale.
 * - A defeat plays the original defeat finale, then is reported once. A completed defeat is never discarded.
 * - It never creates progression, tokens, rewards or events: it only calls `onWin(score)` and `onLose()`.
 * - It registers no Escape listener. The host handles Escape and asks this component through `exitGuardRef`.
 * - Audio is hybrid: the procedural tones, static and horror layers go through the shared audio engine (one per
 *   mount, recreated after a StrictMode cleanup, resumed on a user gesture, disposed on unmount, muted by
 *   `muted`); optional recordings are played by the view's sample player from the explicit local manifest
 *   (`games/deadFrequency/audioManifest.ts`). Nothing is requested unless enabled there. No speech synthesis.
 * - It reads no storage. Language, mute and reduced distortion come from the host.
 */
export function DeadFrequencyArcade({ language, reducedDistortion, muted, onWin, onLose, exitGuardRef, seed }: DeadFrequencyArcadeProps) {
  const onWinRef = useRef(onWin);
  const onLoseRef = useRef(onLose);
  onWinRef.current = onWin;
  onLoseRef.current = onLose;

  const [systemReducedMotion] = useState(systemPrefersReducedMotion);
  const settings = useMemo(
    () => ({
      reducedMotion: systemReducedMotion || reducedDistortion,
      reducedDistortion,
      muted,
      masterVolume: DEAD_FREQUENCY_MASTER_VOLUME,
    }),
    [systemReducedMotion, reducedDistortion, muted],
  );

  // One synthesized-audio engine per mount. No AudioContext exists until `unlock()` runs.
  const [audio] = useState(() => createAudioEngine());
  useEffect(() => {
    audio.setMuted(muted);
    audio.setVolume(DEAD_FREQUENCY_MASTER_VOLUME);
  }, [audio, muted]);

  // Unlock in the same effect that releases the context (React StrictMode replays mount effects: the replay's
  // cleanup closes the first context and this unlock creates the next one, so exactly one live context remains).
  useEffect(() => {
    audio.unlock();
    return () => {
      audio.dispose();
    };
  }, [audio]);

  // Terminal-result bridge. Created in the effect, so a StrictMode replay builds a fresh one.
  const bridgeRef = useRef<DeadFrequencyRunBridge | null>(null);
  useEffect(() => {
    const bridge = createDeadFrequencyRunBridge({
      onWin: (score) => onWinRef.current(score),
      onLose: () => onLoseRef.current(),
    });
    bridgeRef.current = bridge;
    return () => {
      bridge.dispose();
      if (bridgeRef.current === bridge) bridgeRef.current = null;
    };
  }, []);

  // Exit guard for the host (Escape and Back).
  useEffect(() => {
    if (exitGuardRef === undefined) return undefined;
    const guard = (): boolean => bridgeRef.current?.requestExit() ?? false;
    exitGuardRef.current = guard;
    return () => {
      if (exitGuardRef.current === guard) exitGuardRef.current = null;
    };
  }, [exitGuardRef]);

  // Ambient sound captions, one compact line below the radio, in the host language.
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

  // Polite status line for screen readers.
  const [status, setStatus] = useState('');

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
  const handleFinaleComplete = useCallback((kind: 'victory' | 'defeat') => {
    // The defeat hands over to the host's failure screen and RETRY menu; the victory waits for the player.
    if (kind === 'defeat') bridgeRef.current?.presentationComplete();
  }, []);
  const handleExit = useCallback(() => bridgeRef.current?.presentationComplete(), []);

  return (
    <div className="lmc-df-host" lang={language} onKeyDownCapture={retryAudioUnlock} onPointerDownCapture={retryAudioUnlock}>
      <DeadFrequencyView
        runId={0}
        settings={settings}
        language={language}
        autoStart
        showCompactHelp
        onStart={handleStart}
        onWin={handleWin}
        onLost={handleLost}
        onFinaleComplete={handleFinaleComplete}
        onExit={handleExit}
        onStatusChange={setStatus}
        onCaption={handleCaption}
        audio={audio}
        {...(typeof window !== 'undefined' ? { windowTarget: window, documentTarget: document } : {})}
        {...(seed !== undefined ? { seed } : {})}
      />
      <div className="lmc-df-captions" role="log" aria-live="polite" aria-atomic="false">
        {captions.map((line) => (
          <p key={line.id} className="lmc-df-captions__line">
            {captionText(line.text, language)}
          </p>
        ))}
      </div>
      <p className="lmc-df-sr" role="status" aria-live="polite" aria-atomic="true">
        {status}
      </p>
    </div>
  );
}
