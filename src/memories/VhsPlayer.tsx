import { useEffect, useReducer, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { MEMORY_ID } from '../core/contracts';
import { createVhsAudio, tensionLevel, type VhsAudio } from './audio/vhsAudio';
import { PERFECT_TRACKING_CLUE_ID } from './fragments/memoryCatalog';
import { buildCaptureConfirmation } from './captureCopy';
import { isCaptureWindowOpen, shouldShowMissedMessage } from './captureState';
import { getPlayerStrings, type Language } from './i18n';
import { createTransportState, transportReducer } from './restoration/transportReducer';
import { TRANSPORT_FPS, type ClueDetection, type TapeDefinition, type TransportState } from './restoration/types';
import { subtitleAt } from './subtitles';
import { createVhsRenderer, SCREEN_HEIGHT, SCREEN_WIDTH } from './vhsRenderer';
import { computeVisualParams, formatClock, formatTimecode } from './vhsVisuals';
import './VhsPlayer.css';

export interface VhsPlayerProps {
  tape: TapeDefinition;
  /** Kept for compatibility. The tape is chosen by the world; the player has no tape menu. */
  inventory?: readonly TapeDefinition[];
  onSelectTape?: (tape: TapeDefinition) => void;
  language: Language;
  reducedDistortion: boolean;
  muted: boolean;
  onMutedChange?: (muted: boolean) => void;
  onClueDetected: (detection: ClueDetection) => void;
  onEvidenceCaptured?: (detection: ClueDetection, image: string) => void;
  onPhotoCaptured?: (tapeId: string, photoId: string) => void;
  onClose: () => void;
  /** True when capturing this tape's Polaroid makes the linked cabinet playable. Defaults to false (never claims an unlock). */
  willUnlockArcade?: boolean;
  /** Plain-text next step shown under the capture confirmation when no cabinet unlocks. */
  nextStepHint?: string;
}

type NoticeKind = 'clue' | 'perfect' | 'photo';

const NOTICE_DURATION_MS = 3500;

/** The tape is already in the deck (the 3D insertion played first): load it with a clean signal and start playing at 0. */
function createPlayingState(tape: TapeDefinition): TransportState {
  let state = transportReducer(createTransportState(), { type: 'LOAD_TAPE', tape });
  state = transportReducer(state, { type: 'SET_TRACKING', value: tape.idealTracking });
  return transportReducer(state, { type: 'PLAY' });
}

export function VhsPlayerContent({ tape, language, reducedDistortion, muted, onClueDetected, onEvidenceCaptured, onPhotoCaptured, onClose, willUnlockArcade = false, nextStepHint = '' }: VhsPlayerProps) {
  const strings = getPlayerStrings(language);
  const [state, dispatch] = useReducer(transportReducer, tape, createPlayingState);
  const [notice, setNotice] = useState<NoticeKind | null>(null);
  const [photoTaken, setPhotoTaken] = useState(false);
  const [flash, setFlash] = useState(false);
  const [ejecting, setEjecting] = useState(false);

  const rootRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const photoTakenRef = useRef(false);
  const prevCaptureReadyRef = useRef(false);
  /** True from a Space keydown that was consumed for capture until its keyup, so no native button click or key repeat toggles playback. */
  const spaceSwallowedRef = useRef(false);
  const stateRef = useRef(state);
  const reducedRef = useRef(reducedDistortion);
  const languageRef = useRef(language);
  const reportedRef = useRef<Set<string>>(new Set());
  const previousModeRef = useRef(state.mode);
  const audioRef = useRef<VhsAudio | null>(null);

  const params = computeVisualParams(state, reducedDistortion);
  const subtitle = subtitleAt(tape.id, state.position, language);
  const playing = state.mode === 'playing';
  const captureReady = isCaptureWindowOpen(tape, state.position, photoTaken);
  const missed = shouldShowMissedMessage(tape, state.mode, state.position, photoTaken);
  const photoId = `${tape.id}-memory`;
  const anomalyZones = tape.clueWindows.map((window) => ({
    key: window.clueId,
    left: (window.startFrame / TRANSPORT_FPS / tape.duration) * 100,
    width: ((window.endFrame - window.startFrame) / TRANSPORT_FPS / tape.duration) * 100,
  }));

  useEffect(() => {
    stateRef.current = state;
    reducedRef.current = reducedDistortion;
    languageRef.current = language;
  });

  useEffect(() => {
    rootRef.current?.focus();
  }, []);

  // The ref is only a same-tick double-fire guard; it must never outlive the state it mirrors.
  useEffect(() => {
    if (!photoTaken) photoTakenRef.current = false;
  }, [photoTaken]);

  // Scrubbing into an open capture window while paused resumes playback (rising edge only).
  useEffect(() => {
    if (captureReady && !prevCaptureReadyRef.current && state.mode === 'paused') dispatch({ type: 'PLAY' });
    prevCaptureReadyRef.current = captureReady;
  }, [captureReady, state.mode]);

  useEffect(() => {
    const audio = createVhsAudio();
    audioRef.current = audio;
    // The E press that started the insertion is the user gesture; the context may resume now.
    void audio.resume().catch(() => undefined);
    return () => {
      audio.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    try {
      audioRef.current?.update({
        mode: state.mode,
        signalQuality: state.signalQuality,
        tension: tensionLevel(params.reveal, state.mode),
        muted,
        reducedDistortion,
      });
    } catch {
      audioRef.current?.dispose();
      audioRef.current = null;
    }
  }, [state.mode, state.signalQuality, params.reveal, muted, reducedDistortion]);

  useEffect(() => {
    if (previousModeRef.current === state.mode) return;
    previousModeRef.current = state.mode;
    try {
      audioRef.current?.click();
    } catch {
      audioRef.current?.dispose();
      audioRef.current = null;
    }
  }, [state.mode]);

  // A clue counts as found when the film plays through its moment. No pausing or tuning is required.
  useEffect(() => {
    for (const window of tape.clueWindows) {
      if (reportedRef.current.has(window.clueId)) continue;
      if (state.position < window.startFrame / TRANSPORT_FPS + 0.4) continue;
      reportedRef.current.add(window.clueId);
      const detection: ClueDetection = { tapeId: tape.id, clueId: window.clueId };
      onClueDetected(detection);
      try {
        const image = canvasRef.current?.toDataURL('image/png');
        if (image) onEvidenceCaptured?.(detection, image);
      } catch {
        // Evidence capture is optional and cannot interrupt the story.
      }
      setNotice(tape.id === MEMORY_ID && window.clueId === PERFECT_TRACKING_CLUE_ID ? 'perfect' : 'clue');
    }
  }, [state.position, tape, onClueDetected, onEvidenceCaptured]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_DURATION_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(false), 260);
    return () => clearTimeout(timer);
  }, [flash]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: ReturnType<typeof createVhsRenderer> = null;
    try {
      renderer = createVhsRenderer(canvas);
    } catch {
      renderer = null;
    }
    let frameId = 0;
    let last = performance.now();
    const loop = (now: number) => {
      try {
        const seconds = Math.min(0.1, Math.max(0, (now - last) / 1000));
        last = now;
        const current = stateRef.current;
        if (current.mode === 'playing' || current.mode === 'rewind' || current.mode === 'ffwd') {
          dispatch({ type: 'TICK', seconds });
        }
        renderer?.draw({
          tapeId: current.tape?.id ?? '',
          time: Number.isFinite(now) ? now / 1000 : 0,
          position: current.position,
          mode: current.mode,
          params: computeVisualParams(current, reducedRef.current),
          language: languageRef.current,
        });
      } catch {
        const context = canvas.getContext('2d');
        if (context) {
          context.fillStyle = '#090b12';
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.fillStyle = '#d6dbe9';
          context.font = '14px monospace';
          context.fillText('VHS', 18, 28);
        }
      }
      frameId = requestAnimationFrame(loop);
    };
    frameId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frameId);
  }, []);

  function wakeAudio(): void {
    try {
      void audioRef.current?.resume();
    } catch {
      audioRef.current?.dispose();
      audioRef.current = null;
    }
  }

  function togglePlayback(): void {
    dispatch({ type: playing ? 'PAUSE' : 'PLAY' });
  }

  function eject(): void {
    if (ejecting) return;
    setEjecting(true);
    window.setTimeout(onClose, 350);
  }

  /** Takes the Polaroid without pausing the tape. */
  function capturePhoto(): void {
    if (!captureReady || photoTaken || photoTakenRef.current) return;
    photoTakenRef.current = true;
    try {
      const image = canvasRef.current?.toDataURL('image/png');
      if (image) onEvidenceCaptured?.({ tapeId: tape.id, clueId: photoId }, image);
    } catch {
      // Capturing a photo is optional and must not interrupt playback.
    }
    onPhotoCaptured?.(tape.id, photoId);
    setPhotoTaken(true);
    setFlash(!reducedDistortion);
    setNotice('photo');
    // The capture button unmounts; keep keyboard focus on the player so other controls keep working.
    rootRef.current?.focus();
  }

  /**
   * Runs in the capture phase so Space is claimed before a focused Play/Pause or Eject button can turn it
   * into a native click. While the window is open Space only captures; after the capture the rest of that
   * key press (repeats and keyup) is swallowed so it cannot toggle playback either.
   */
  function handleSpaceCapture(event: ReactKeyboardEvent<HTMLElement>): void {
    if (event.key !== ' ' && event.key !== 'Spacebar') return;
    // A fresh press outside the window means the previous keyup was lost (e.g. focus left the player).
    if (!event.repeat && !captureReady) spaceSwallowedRef.current = false;
    if (!captureReady && !spaceSwallowedRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    if (captureReady && !event.repeat) {
      spaceSwallowedRef.current = true;
      capturePhoto();
    }
  }

  function handleSpaceKeyUp(event: ReactKeyboardEvent<HTMLElement>): void {
    if (event.key !== ' ' && event.key !== 'Spacebar') return;
    if (!spaceSwallowedRef.current) return;
    spaceSwallowedRef.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLElement>): void {
    wakeAudio();
    if (event.target instanceof HTMLButtonElement && (event.key === ' ' || event.key === 'Enter')) return;
    if (event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault();
      if (captureReady) capturePhoto();
      else togglePlayback();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      eject();
    }
  }

  const confirmation = buildCaptureConfirmation(willUnlockArcade, nextStepHint, language);
  const photoNoticeText = confirmation.detail ? `${confirmation.headline} \u2014 ${confirmation.detail}` : confirmation.headline;
  const noticeText = notice === 'perfect' ? strings.perfectTracking : notice === 'photo' ? photoNoticeText : strings.clueRecorded;
  const rootClass = ['vhs-player', 'vhs-player--film', reducedDistortion ? 'vhs-player--reduced' : '', ejecting ? 'vhs-player--ejecting' : ''].filter(Boolean).join(' ');

  return (
    <section ref={rootRef} className={rootClass} aria-label={strings.region} translate="no" tabIndex={-1} onKeyDownCapture={handleSpaceCapture} onKeyUpCapture={handleSpaceKeyUp} onKeyDown={handleKeyDown} onPointerDown={wakeAudio}>
      <div className="vhs-tv" translate="no">
        <div className="vhs-screen" role="img" aria-label={strings.screenLabel}>
          <canvas ref={canvasRef} width={SCREEN_WIDTH} height={SCREEN_HEIGHT} />
          <div className="vhs-tint" aria-hidden="true" />
          <div className="vhs-scanlines" aria-hidden="true" />
          <div className="vhs-rgb" aria-hidden="true" />
          <div className="vhs-osd" aria-hidden="true" translate="no">
            <span className="vhs-osd__mode">{playing ? `PLAY ${'\u25b6'}` : strings.modes[state.mode]}</span>
            <span className="vhs-osd__time">{formatTimecode(state.position)}</span>
          </div>
          {flash && <div className="vhs-flash" aria-hidden="true" />}
          {notice && (
            <div className={`vhs-notice vhs-notice--${notice}`} role="status" translate="no">
              {noticeText}
            </div>
          )}
          {captureReady && (
            <div className="vhs-anomaly-hud" aria-live="polite" translate="no">
              {strings.anomalyHud}
            </div>
          )}
          {captureReady && (
            <button
              type="button"
              className="vhs-capture-button"
              onClick={capturePhoto}
              onMouseDown={(event) => event.preventDefault()}
              translate="no"
            >
              {strings.captureButton}
            </button>
          )}
          {missed && (
            <div className="vhs-missed-message" role="status" translate="no">
              {strings.missedAnomaly}
            </div>
          )}
        </div>
      </div>
      <p className="vhs-subtitle" lang={language} translate="no">{subtitle ?? '\u00a0'}</p>

      <div className="vhs-timeline" translate="no">
        <div className="vhs-timeline__track">
          {anomalyZones.map((zone) => (
            <span key={zone.key} className="vhs-timeline__zone" style={{ left: `${zone.left}%`, width: `${zone.width}%` }} />
          ))}
          <input
            type="range"
            className="vhs-timeline__input"
            min={0}
            max={tape.duration}
            step={0.04}
            value={Math.min(state.position, tape.duration)}
            aria-label={strings.timeline}
            aria-valuetext={`${formatClock(state.position)} / ${formatClock(tape.duration)}`}
            onChange={(event) => dispatch({ type: 'SEEK', position: Number(event.currentTarget.value) })}
          />
        </div>
        <div className="vhs-timeline__times" aria-hidden="true">
          <span>{formatClock(state.position)}</span>
          <span>{formatClock(tape.duration)}</span>
        </div>
      </div>

      <div className="vhs-controls vhs-controls--minimal" translate="no">
        <button type="button" className="vhs-controls__main" onClick={togglePlayback}>
          {playing ? `\u275a\u275a ${strings.pause}` : `\u25b6 ${strings.play}`}
        </button>
        <button type="button" className="vhs-secondary" onClick={eject}>
          {'\u23cf'} {strings.close}
        </button>
      </div>
    </section>
  );
}
