import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createRealClock, type Clock } from '../../shared/clock';
import { EMPTY_HELD, type HeldKeys, type KeyTargetLike, type SignalTargetLike } from '../../shared/input';
import type { ArcadeSettings } from '../../shared/settings';
import type { AudioEngine } from '../../shared/audio/audioEngine';
import type { SubtitleLine } from '../../shared/subtitles';
// Integration change: the original imported the global shared stylesheet (shared/arcade.css) here. It is not part of
// this project; its few Snake rules live, scoped, in adapters/snakeHost.css (imported by SnakeArcade).
import { DEFAULT_SNAKE_CONFIG, type Dir, type SnakeConfig, type SnakeState } from './config';
import { init } from './engine';
import {
  HUD_CANVAS_WIDTH_PX,
  HUD_COMPACT_BAND_PX,
  canvasSizePx,
  hudCanvasHeightPx,
  renderSnake,
  renderSnakeHud,
  renderSnakeOverlayText,
  type Canvas2DLike,
} from './renderer';
import { SnakeCabinet } from './SnakeCabinet';
import { SnakeControlPanel } from './SnakeControlPanel';
import { snakeTextFor, type SnakeLanguage } from './snakeText';
import {
  SYSTEM_MESSAGE_MS,
  createSnakeController,
  type RunFlags,
  type SnakeController,
  type VisibilityTargetLike,
} from './snakeController';
import {
  SNAKE_CELL_ART_PX,
  heldAfterKey,
  snakeAvailableHeight,
  snakeBoardSizePx,
  tiltFromHeld,
  type StickTilt,
} from './snakePresentation';

/** Art pixels per grid cell of the pixel board (10 gives a 200 x 200 board for the 20-cell grid). */
const DEFAULT_CELL_PX = SNAKE_CELL_ART_PX;

// Re-exported so existing imports of these names keep working.
export { SYSTEM_MESSAGE_MS };
export type { VisibilityTargetLike };

export interface SnakeViewProps {
  /**
   * The panel's run counter for this mount. It is only echoed as a data attribute; the
   * shell's run guard id is owned by the panel, which decides emissions in the callbacks.
   */
  runId: number;
  /** Current shared settings. Read on every frame, so toggles apply without a remount. */
  settings: Pick<ArcadeSettings, 'reducedMotion' | 'reducedDistortion'>;
  /** Called once when the run goes ready -> playing (the Enter start input). */
  onStart: () => void;
  /** Called once when the engine reports 'won', before any presentation. */
  onWin: (score: number) => void;
  /** Called once when the engine reports 'lost'. The shell emits no event for a loss. */
  onLost?: () => void;
  /**
   * Called once when the win finale has completed or was skipped (never for a loss). The integrated
   * host waits for this before it reports the victory to the application, so the finale is never cut.
   */
  onFinaleComplete?: () => void;
  /** Language of all visible and announced text. Read on every use, so it can change live. Default English. */
  language?: SnakeLanguage;
  /**
   * Starts the run as soon as the view is mounted, as if Enter had been pressed. The integrated game
   * uses it because the cabinet menu START already is the player's start input. Default false.
   */
  autoStart?: boolean;
  /**
   * Integration option. When true the host gives the view container a definite height (it does not depend on the
   * cabinet inside), and the board is sized to fill exactly that height instead of the free viewport height.
   * Falls back to the viewport rule while the container has no height yet. Default false.
   */
  fillContainerHeight?: boolean;
  /** Polite live-region text. Called only when the text changes. */
  onStatusChange?: (text: string) => void;
  /**
   * Shared audio engine owned by the panel. Optional: without it the view makes no sound.
   * One AudioScope is created per mount and disposed on unmount.
   */
  audio?: AudioEngine;
  /**
   * Receives ambient captions for gameplay-relevant sounds. Called whether or not sound is
   * playing (muted play loses no information); the owner decides visibility from settings.
   */
  onCaption?: (line: SubtitleLine) => void;
  /**
   * Seed for this run. When omitted the view draws one from Math.random once per mount
   * (views are not part of the pure module list). Tests and the harness may inject one.
   */
  seed?: number;
  config?: Readonly<SnakeConfig>;
  /**
   * Resolved Hidden_Code for the reveal. Undefined shows "Code unavailable". The view never
   * invents a code.
   */
  hiddenCode?: string | undefined;
  /** True only in Standalone_Mode; lets the reveal label the development placeholder. */
  standalone?: boolean | undefined;
  cellPx?: number;
  /** Receives keydown and keyup. Defaults to the view container (focused on mount). */
  keyTarget?: KeyTargetLike;
  /** Window-like target for `blur` and `focus`. Defaults to the browser window. */
  windowTarget?: SignalTargetLike;
  /** Document-like target for `visibilitychange`. Defaults to the browser document. */
  documentTarget?: VisibilityTargetLike;
  clock?: Clock;
  requestFrame?: (callback: (timestamp: number) => void) => number;
  cancelFrame?: (handle: number) => void;
}

/**
 * Free height for the cabinet when the host sizes the container (`fillContainerHeight`): the container's own
 * height, or null to use the viewport rule (option off, no layout yet, or an invalid value).
 */
export function containerFillHeight(container: Pick<HTMLElement, 'clientHeight'>, fill: boolean): number | null {
  if (!fill) return null;
  const height = container.clientHeight;
  return Number.isFinite(height) && height > 0 ? height : null;
}

function randomSeed(): number {
  return Math.floor(Math.random() * 0x100000000) >>> 0;
}

/** Wraps a DOM element as a key target. */
function elementKeyTarget(el: HTMLElement): KeyTargetLike {
  return {
    addEventListener: (type, listener) =>
      el.addEventListener(type, listener as unknown as (e: KeyboardEvent) => void),
    removeEventListener: (type, listener) =>
      el.removeEventListener(type, listener as unknown as (e: KeyboardEvent) => void),
  };
}

/**
 * SNAKE.EXE view: a thin React wrapper around `createSnakeController` (snakeController.ts),
 * which owns the loop, input, pause rules, audio, captions, finale and the start/win/lost
 * callbacks. This component creates the controller in its mount effect, resolves the browser
 * targets (container, global window and document) and the canvas context, renders the container,
 * the canvas and the Skip button, and disposes the controller on unmount.
 *
 * The engine state (a single SnakeState) lives in a ref; React state is never used for per-tick
 * data. Run flags also live in a ref so a StrictMode effect replay cannot reset them.
 *
 * Seed: one per mount (the panel remounts the view with a new `key` on Retry, which gives a new
 * seed and a fresh `init`, so corruption restarts at 0).
 *
 * Input: arrow keys turn, Enter starts. Key repeat is ignored. Escape is a shell key handled by
 * the panel; this view registers no Escape handler (the keydown bubbles to the panel).
 * The on-screen joystick and START button (task 2.18) call `controller.input(...)`, which runs the
 * same function as the keyboard handler, so the engine's reversal rules and input queue decide.
 *
 * Presentation (task 2.18): the view renders the arcade cabinet (`SnakeCabinet`). The board is a
 * low resolution pixel canvas (10 art pixels per cell, 200 x 200) scaled up by CSS to a square of
 * `--snake-board-px`, measured here from the container width and the free viewport height. The HUD
 * is a separate canvas above the board, so no screen effect ever covers it.
 *
 * Pause (Req 3.4): window blur, hidden document, or focus leaving the view container pauses a
 * 'playing' run: no ticks, "Paused" drawn by the renderer, stepper reset and the next frame
 * delta discarded on resume so there is no catch-up. Held keys are cleared by the input capture.
 *
 * Cleanup (Property 4): on unmount the controller stops the loop (pending frame cancelled),
 * disposes the input capture and removes the blur, focus and visibility listeners.
 */
export function SnakeView(props: SnakeViewProps) {
  const config = props.config ?? DEFAULT_SNAKE_CONFIG;
  const cellPx = props.cellPx ?? DEFAULT_CELL_PX;
  const [initialState] = useState<SnakeState>(() => init(props.seed ?? randomSeed(), config));

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const textCanvasRef = useRef<HTMLCanvasElement | null>(null);
  // Held direction keys, only to show the joystick tilt. It never feeds the game input.
  const heldRef = useRef<HeldKeys>(EMPTY_HELD);
  const [keyTilt, setKeyTilt] = useState<StickTilt>('neutral');
  const stateRef = useRef<SnakeState>(initialState);
  const flagsRef = useRef<RunFlags>({ startNotified: false, endNotified: false });
  const controlRef = useRef<SnakeController | null>(null);
  const propsRef = useRef<SnakeViewProps>(props);
  // True only while the finale runs (drives the Skip button). Two changes per run, never per tick.
  const [finaleRunning, setFinaleRunning] = useState(false);

  // Declared before the main effect so the latest props are in place when it runs.
  useEffect(() => {
    propsRef.current = props;
  });

  // Board size: the free container width and the free viewport height, measured before paint and
  // again on resize and on container width changes. The result goes straight to the container as
  // `--snake-board-px` (React never renders that property, so it is not overwritten). Without it the
  // CSS falls back to a viewport estimate. Presentation only.
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (container === null || typeof window === 'undefined') return undefined;
    const measure = (): void => {
      const available = snakeAvailableHeight({
        viewportHeight: window.innerHeight,
        containerTop: container.getBoundingClientRect().top,
        scrollY: window.scrollY,
      });
      const board = snakeBoardSizePx({
        containerWidthPx: container.clientWidth,
        availableHeightPx: containerFillHeight(container, propsRef.current.fillContainerHeight === true) ?? available,
      });
      container.style.setProperty('--snake-board-px', `${board}px`);

      // The HUD and the overlay text are drawn at the displayed size in device pixels, so they
      // are shown 1:1 and stay crisp (the 200 x 200 board is the only upscaled surface). Resizing
      // a canvas clears it; the next frame of the loop draws it again.
      const dpr = Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
      const devicePx = Math.max(1, Math.round(board * dpr));
      const hud = hudCanvasRef.current;
      if (hud !== null && (hud.width !== devicePx || hud.height !== hudCanvasHeightPx(devicePx))) {
        hud.width = devicePx;
        hud.height = hudCanvasHeightPx(devicePx);
      }
      const text = textCanvasRef.current;
      if (text !== null && (text.width !== devicePx || text.height !== devicePx)) {
        text.width = devicePx;
        text.height = devicePx;
      }
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(container);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const hudCanvas = hudCanvasRef.current;
    const textCanvas = textCanvasRef.current;
    if (container === null || canvas === null || hudCanvas === null || textCanvas === null) return undefined;

    const initial = propsRef.current;
    const cfg = initial.config ?? DEFAULT_SNAKE_CONFIG;
    const realCtx = canvas.getContext('2d');
    const realHudCtx = hudCanvas.getContext('2d');
    // Hard pixel edges: nothing is smoothed when the low resolution canvas is drawn or scaled.
    if (realCtx !== null) realCtx.imageSmoothingEnabled = false;
    if (realHudCtx !== null) realHudCtx.imageSmoothingEnabled = false;
    const ctx = realCtx as Canvas2DLike | null;
    const hudCtx = realHudCtx as Canvas2DLike | null;
    const realTextCtx = textCanvas.getContext('2d');

    // Browser fallbacks live here, not in the controller.
    const globals = globalThis as unknown as {
      window?: SignalTargetLike;
      document?: VisibilityTargetLike;
    };

    const controller = createSnakeController({
      keyTarget: initial.keyTarget ?? elementKeyTarget(container),
      windowTarget: initial.windowTarget ?? globals.window,
      documentTarget: initial.documentTarget ?? globals.document,
      // Only injected targets also clear held keys on blur and visibility changes.
      inputWindowTarget: initial.windowTarget,
      inputDocumentTarget: initial.documentTarget,
      clock: initial.clock ?? createRealClock(),
      requestFrame: initial.requestFrame,
      cancelFrame: initial.cancelFrame,
      audio: initial.audio,
      draw: (state, view) => {
        if (ctx !== null) renderSnake(ctx, state, { ...view, boardOnly: true }, cfg);
        // The HUD and the overlay text use the current canvas width, which the measure effect sets.
        if (hudCtx !== null) renderSnakeHud(hudCtx, state, view, hudCanvas.width, cfg);
        if (realTextCtx !== null) {
          realTextCtx.clearRect(0, 0, textCanvas.width, textCanvas.height);
          renderSnakeOverlayText(realTextCtx as Canvas2DLike, state, view, textCanvas.width);
        }
      },
      cellPx: initial.cellPx ?? DEFAULT_CELL_PX,
      seed: stateRef.current.rngSeed,
      config: cfg,
      stateRef,
      runFlags: flagsRef.current,
      getSettings: () => propsRef.current.settings,
      getHiddenCode: () => propsRef.current.hiddenCode,
      getStandalone: () => propsRef.current.standalone,
      onStart: () => propsRef.current.onStart(),
      onWin: (score) => propsRef.current.onWin(score),
      onLost: () => propsRef.current.onLost?.(),
      onStatusChange: (text) => propsRef.current.onStatusChange?.(text),
      onCaption: (line) => propsRef.current.onCaption?.(line),
      onFinaleRunningChange: setFinaleRunning,
      onFinaleComplete: () => propsRef.current.onFinaleComplete?.(),
      getLanguage: () => propsRef.current.language ?? 'en',
      focusView: () => container.focus({ preventScroll: true }),
    });

    controlRef.current = controller;
    controller.start();
    // The same path as an Enter key press. Does nothing when the run already started (StrictMode replay).
    if (initial.autoStart === true) controller.input('start');

    return () => {
      controller.dispose();
      controlRef.current = null;
    };
  }, []);

  // Board canvas: exactly the square grid, `cellPx` art pixels per cell (200 x 200 by default).
  const { width, height } = canvasSizePx(cellPx, config, true);

  const updateKeyTilt = (code: string, down: boolean): void => {
    const next = heldAfterKey(heldRef.current, code, down);
    if (next === heldRef.current) return;
    heldRef.current = next;
    setKeyTilt(tiltFromHeld(next));
  };
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    updateKeyTilt(event.code, true);
  };
  const handleKeyUp = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    updateKeyTilt(event.code, false);
  };
  const text = snakeTextFor(props.language).cabinet;

  const handleBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const next = event.relatedTarget as Node | null;
    if (next !== null && event.currentTarget.contains(next)) return;
    if (heldRef.current !== EMPTY_HELD) {
      heldRef.current = EMPTY_HELD;
      setKeyTilt('neutral');
    }
    controlRef.current?.setFocusOut(true);
  };
  const handleFocus = (): void => {
    controlRef.current?.setFocusOut(false);
  };

  // On-screen controls call the controller's `input`, the same function the keyboard handler runs.
  const handleTurn = useCallback((dir: Dir): void => {
    controlRef.current?.input(dir);
  }, []);
  const handleStartButton = useCallback((): void => {
    controlRef.current?.input('start');
  }, []);
  const refocus = useCallback((): void => {
    containerRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      ref={containerRef}
      className="arcade-snake"
      tabIndex={0}
      role="group"
      aria-label={text.groupLabel}
      data-run-id={props.runId}
      onBlur={handleBlur}
      onFocus={handleFocus}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
    >
      <SnakeCabinet
        language={props.language}
        settings={props.settings}
        hud={
          <canvas
            ref={hudCanvasRef}
            className="snake-cabinet__hud"
            width={HUD_CANVAS_WIDTH_PX}
            height={HUD_COMPACT_BAND_PX}
            aria-hidden="true"
          />
        }
        text={
          <canvas
            ref={textCanvasRef}
            className="snake-cabinet__text"
            width={HUD_CANVAS_WIDTH_PX}
            height={HUD_CANVAS_WIDTH_PX}
            aria-hidden="true"
          />
        }
        board={
          <canvas
            ref={canvasRef}
            className="snake-cabinet__canvas"
            width={width}
            height={height}
            role="img"
            aria-label={text.boardLabel}
          />
        }
        panel={
          <SnakeControlPanel
            language={props.language}
            // With autoStart the host menu already started the run: the cabinet START button would do nothing.
            showStart={props.autoStart !== true}
            keyTilt={keyTilt}
            onTurn={handleTurn}
            onStart={handleStartButton}
            refocus={refocus}
            extra={
              finaleRunning ? (
                <button
                  type="button"
                  className="arcade-snake__skip"
                  onClick={() => controlRef.current?.skipFinale()}
                  aria-keyshortcuts="Enter Space"
                  title={text.skipTitle}
                >
                  {text.skip}
                </button>
              ) : null
            }
          />
        }
      />
    </div>
  );
}
