import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type FocusEvent,
} from 'react';
import { createRealClock, type Clock } from '../../shared/clock';
import type { KeyEventLike, KeyTargetLike, SignalTargetLike } from '../../shared/input';
import type { ArcadeSettings } from '../../shared/settings';
import type { AudioEngine } from '../../shared/audio/audioEngine';
import type { SubtitleLine } from '../../shared/subtitles';
import './unknownOpponent.css';
import { ArcadeCabinet } from './ArcadeCabinet';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG, type UnknownOpponentConfig } from './config';
import { ControlPanel } from './ControlPanel';
import type { ControlAction } from './controlInput';
import {
  getLanguage,
  isUoLanguage,
  setLanguage,
  subscribe as subscribeLanguage,
  type UoLanguage,
} from './languagePreference';
import { uoText } from './uoText';
import { rewardPresentation, type RewardInput } from './narrative';
import { renderUnknownOpponent, type Canvas2DLike } from './renderer';
import {
  createUnknownOpponentController,
  type PressedState,
  type UnknownOpponentController,
  type VisibilityTargetLike,
} from './unknownOpponentController';

/** Canvas size in px: the arena (600 world units, 1:1) plus the HUD band. */
export const UO_CANVAS_WIDTH = 600;
export const UO_CANVAS_HEIGHT = 360;

/** Largest integer multiple of the logical canvas used as the backing store (4 * 600 = 2400px wide). */
export const UO_MAX_BACKING_SCALE = 4;

/**
 * Integer backing-store multiple for a canvas shown `cssWidthPx` wide on a screen with `devicePixelRatio`.
 * Presentation only: the logical size (600x360) and every game coordinate stay the same, and the context is drawn
 * through a uniform scale transform. Unknown or invalid sizes give 1.
 */
export function uoBackingScale(cssWidthPx: number, devicePixelRatio: number): number {
  if (!(cssWidthPx > 0) || !(devicePixelRatio > 0)) return 1;
  const k = Math.round((cssWidthPx * devicePixelRatio) / UO_CANVAS_WIDTH);
  return Math.max(1, Math.min(UO_MAX_BACKING_SCALE, k));
}

/** Cabinet layouts: controls below the screen, or joystick and buttons in side wings beside it. */
export type UoLayoutMode = 'stacked' | 'wings';

/** Reserve (px) kept below the cabinet for the shell controls row (Retry, Exit, settings) and the subtitle bar. */
export const UO_SHELL_RESERVE_PX = 80;
/** Smallest free height (px) the sizing ever assumes, so a tiny or odd viewport cannot collapse the cabinet. */
export const UO_MIN_AVAIL_PX = 320;
/** The wings layout is used when the container is wider than this multiple of the free height. */
export const UO_WINGS_ASPECT = 1.9;
/** The wings layout needs at least this container width (px), so the em size stays at its 16px cap. */
export const UO_WINGS_MIN_WIDTH_PX = 900;

/**
 * Free height (px) for the cabinet. Not expanded: the viewport height minus the distance from the top of the page
 * to the container (measured as if the page were scrolled to the top, so scrolling never changes the size) minus
 * `UO_SHELL_RESERVE_PX`, never below `UO_MIN_AVAIL_PX` and never above the viewport. Expanded: the whole viewport.
 * Presentation only. Invalid input gives the viewport height clamped the same way.
 */
export function uoAvailableHeight(input: {
  viewportHeight: number;
  containerTop: number;
  scrollY: number;
  expanded: boolean;
}): number {
  const vh = input.viewportHeight > 0 ? input.viewportHeight : UO_MIN_AVAIL_PX;
  if (input.expanded) return vh;
  const top = Math.max(0, (Number.isFinite(input.containerTop) ? input.containerTop : 0) + (Number.isFinite(input.scrollY) ? input.scrollY : 0));
  return Math.min(vh, Math.max(UO_MIN_AVAIL_PX, vh - top - UO_SHELL_RESERVE_PX));
}

/**
 * Chooses the layout. The wings layout wins when the container is both wide enough and wider than
 * `UO_WINGS_ASPECT` times the free height: from that point its screen is larger than the stacked screen
 * (stacked screen is about 1.6 * (avail - 160) - 32, wings screen is about min(width - 272, 5/3 * (avail - 72))).
 */
export function uoLayoutMode(containerWidthPx: number, availPx: number): UoLayoutMode {
  if (!(containerWidthPx > 0) || !(availPx > 0)) return 'stacked';
  return containerWidthPx >= UO_WINGS_MIN_WIDTH_PX && containerWidthPx > UO_WINGS_ASPECT * availPx ? 'wings' : 'stacked';
}

/** How the cabinet is expanded: not at all, in the browser fullscreen top layer, or with the CSS `position: fixed` fallback. */
type ExpandMode = 'none' | 'fullscreen' | 'css';

interface FullscreenElementLike {
  requestFullscreen?: () => Promise<void>;
  webkitRequestFullscreen?: () => Promise<void> | void;
}
interface FullscreenDocumentLike {
  fullscreenEnabled?: boolean;
  webkitFullscreenEnabled?: boolean;
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  exitFullscreen?: () => Promise<void>;
  webkitExitFullscreen?: () => Promise<void> | void;
}

function fullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as unknown as FullscreenDocumentLike;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

/** Requests browser fullscreen for `el` (webkit prefix as fallback). True when accepted, false when unsupported or rejected. */
async function enterFullscreen(el: HTMLElement): Promise<boolean> {
  const doc = document as unknown as FullscreenDocumentLike;
  if (doc.fullscreenEnabled === false || (doc.fullscreenEnabled === undefined && doc.webkitFullscreenEnabled === false)) {
    return false;
  }
  const target = el as unknown as FullscreenElementLike;
  try {
    if (typeof target.requestFullscreen === 'function') {
      await target.requestFullscreen();
      return true;
    }
    if (typeof target.webkitRequestFullscreen === 'function') {
      await target.webkitRequestFullscreen();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function leaveFullscreen(): void {
  const doc = document as unknown as FullscreenDocumentLike;
  try {
    const result = typeof doc.exitFullscreen === 'function' ? doc.exitFullscreen() : doc.webkitExitFullscreen?.();
    if (result instanceof Promise) result.catch(() => undefined);
  } catch {
    // Already out of fullscreen: nothing to do.
  }
}

export interface UnknownOpponentViewProps {
  /** The panel's run counter for this mount, echoed as a data attribute only. */
  runId: number;
  /** Current shared settings. Read on every frame, so toggles apply without a remount. */
  settings: Pick<ArcadeSettings, 'reducedMotion' | 'reducedDistortion'> & Partial<Pick<ArcadeSettings, 'muted' | 'masterVolume'>>;
  /** Called once when the run goes ready -> playing (the Enter start input, or utoStart). */
  onStart: () => void;
  /** Start the run at once, with no ready screen (the host menu is the start input). Default false. */
  autoStart?: boolean;
  /**
   * Block 09-A: let the controller use the recordings enabled in `uoAudioManifest.ts` (procedural fallback always
   * kept). Default false: procedural only.
   */
  recordedAudio?: boolean;
  /** Called once when the engine reports 'won', before any presentation. */
  onWin: (score: number) => void;
  /** Called once when the engine reports 'lost'. The shell emits no event for a loss. */
  onLost?: () => void;
  /** Called once per run when the victory finale has completed or was skipped (the host reports the win then). */
  onFinaleComplete?: () => void;
  /**
   * Language of every text. When given (the integrated game), the view keeps no language setting of its own and
   * hides the language selector. When omitted (standalone use), the in-memory language preference is used.
   */
  language?: UoLanguage;
  /** Polite live-region text. Called only when the text changes. */
  onStatusChange?: (text: string) => void;
  /** Shared audio engine owned by the panel. One cue scope and one music scope are created per mount. */
  audio?: AudioEngine;
  /** Receives ambient captions and narrative Subtitles. Called whether or not sound is playing. */
  onCaption?: (line: SubtitleLine) => void;
  /** Removes the narrative Subtitle on retry and exit. Optional. */
  onDismissVoice?: () => void;
  /**
   * Supplied photograph (undefined: the procedural photographic motif is drawn). LAST EXIT passes none: the
   * original photographic finale is a visual motif only, never an inventory item.
   */
  photograph?: RewardInput['photograph'] | undefined;
  /** True only in standalone use; allows the labelled development placeholder. */
  standalone?: boolean | undefined;
  /** Seed for this run. When omitted the view draws one from Math.random once per mount. */
  seed?: number;
  config?: Readonly<UnknownOpponentConfig>;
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

function randomSeed(): number {
  return Math.floor(Math.random() * 0x100000000) >>> 0;
}

const NO_PRESSED: PressedState = Object.freeze({
  left: false,
  right: false,
  jump: false,
  quick: false,
  heavy: false,
  block: false,
});

/**
 * Keys typed in the language selector or on the EXPAND button stay with that control (so Enter or Space on the
 * button never starts the run). The view refocuses the container after each toggle, so game keys keep working.
 */
function isFormField(target: EventTarget | null): boolean {
  const tag = (target as { tagName?: unknown } | null)?.tagName;
  return tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON';
}

/** Wraps a DOM element as a key target. One wrapped handler per listener, shared by keydown and keyup. */
function elementKeyTarget(el: HTMLElement): KeyTargetLike {
  const wrapped = new Map<(event: KeyEventLike) => void, (event: KeyboardEvent) => void>();
  return {
    addEventListener: (type, listener) => {
      let handler = wrapped.get(listener);
      if (handler === undefined) {
        handler = (event: KeyboardEvent): void => {
          if (isFormField(event.target)) return;
          listener(event);
        };
        wrapped.set(listener, handler);
      }
      el.addEventListener(type, handler);
    },
    removeEventListener: (type, listener) => {
      const handler = wrapped.get(listener);
      if (handler !== undefined) el.removeEventListener(type, handler);
    },
  };
}

/**
 * UNKNOWN OPPONENT view: a thin React wrapper around `createUnknownOpponentController`, which owns
 * the loop, input, pause rules, audio, music, narrative delivery and the start/win/lost callbacks. This component
 * creates the controller in its mount effect, resolves the browser targets and the canvas context, draws the arena
 * inside the arcade cabinet (marquee, bezel, control panel, language selector) and disposes the controller on
 * unmount. It holds no game rules and no per-tick React state: the only React state is the merged held-control
 * state (changes on key or pointer presses) and the narrative language.
 *
 * One seed per mount: the panel remounts the view with a new `key` on Retry, which gives a new seed and a fresh run
 * (new timeline, dialogue tracker, music and held controls). Escape is a shell key handled by the panel; the
 * controller does not bind it. Pause (blur, hidden document, focus leaving the container) clears the held controls.
 * A click on the canvas skips the victory timeline (presentation only).
 *
 * Presentation (no game state): a layout effect measures the free height and picks the stacked or wings layout
 * (`uoAvailableHeight`, `uoLayoutMode`). The EXPAND button asks the browser to fullscreen this container (webkit
 * prefix fallback) and uses a CSS `position: fixed` fallback when that is unavailable or rejected. Limitations: the
 * shell's Retry, Exit, settings and Subtitle bar are outside the container, so they are not visible in browser
 * fullscreen. Leave it with Escape (the browser consumes it) or the in-cabinet EXIT button. There is no extra
 * Escape handler here: in the CSS fallback, Escape reaches the shell's own exit shortcut as before.
 */
export function UnknownOpponentView(props: UnknownOpponentViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cabinetRef = useRef<HTMLDivElement | null>(null);
  const controlRef = useRef<UnknownOpponentController | null>(null);
  const propsRef = useRef<UnknownOpponentViewProps>(props);
  const [seed] = useState<number>(() => props.seed ?? randomSeed());
  const [pressed, setPressed] = useState<PressedState>(NO_PRESSED);
  const [expandMode, setExpandMode] = useState<ExpandMode>('none');
  const storedLanguage = useSyncExternalStore(subscribeLanguage, getLanguage, getLanguage);
  const language: UoLanguage = props.language ?? storedLanguage;
  const hostLanguage = props.language !== undefined;
  const tx = uoText(language);

  // Declared before the main effect so the latest props are in place when it runs.
  useEffect(() => {
    propsRef.current = props;
  });

  // Free-height measurement and layout choice. Runs before paint on mount and whenever the expand mode changes, and
  // again on resize and on container width changes. It writes `--uo-avail-px` and `data-layout` straight on the
  // container (React never renders those two, so they are not overwritten). Without it the CSS falls back to its
  // own height estimate and the stacked layout.
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (container === null || typeof window === 'undefined') return undefined;
    const measure = (): void => {
      const avail = uoAvailableHeight({
        viewportHeight: window.innerHeight,
        containerTop: container.getBoundingClientRect().top,
        scrollY: window.scrollY,
        expanded: expandMode !== 'none',
      });
      const layout = uoLayoutMode(container.clientWidth, avail);
      container.style.setProperty('--uo-avail-px', `${Math.round(avail)}px`);
      if (container.dataset.layout !== layout) container.dataset.layout = layout;
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(container);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [expandMode]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (container === null || canvas === null) return undefined;

    const initial = propsRef.current;
    const cfg = initial.config ?? DEFAULT_UNKNOWN_OPPONENT_CONFIG;
    const ctx = canvas.getContext('2d') as Canvas2DLike | null;
    const globals = globalThis as unknown as { window?: SignalTargetLike; document?: VisibilityTargetLike };

    // A configured photograph is decoded once per mount. Until it is ready the renderer shows its fallback.
    let photographImage: HTMLImageElement | undefined;
    let photographLoader: HTMLImageElement | null = null;
    const photographSrc = initial.photograph?.src;
    if (photographSrc !== undefined && photographSrc !== '' && typeof Image === 'function') {
      const loader = new Image();
      photographLoader = loader;
      loader.onload = () => {
        photographImage = loader;
      };
      loader.src = photographSrc;
    }

    let shownCorruption = -1;

    // Backing store: an integer multiple of the logical 600x360 canvas, chosen from the displayed width and the
    // device pixel ratio. Presentation only: the renderer still draws in logical coordinates, and every frame applies
    // the uniform scale transform below (resizing the canvas resets the context state).
    let backingScale = 1;
    const updateBackingScale = (): void => {
      const cssWidth = canvas.getBoundingClientRect().width;
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
      const next = uoBackingScale(cssWidth, dpr);
      if (next === backingScale && canvas.width === UO_CANVAS_WIDTH * next) return;
      backingScale = next;
      canvas.width = UO_CANVAS_WIDTH * next;
      canvas.height = UO_CANVAS_HEIGHT * next;
    };
    updateBackingScale();
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(updateBackingScale) : null;
    resizeObserver?.observe(canvas);
    if (typeof window !== 'undefined') window.addEventListener('resize', updateBackingScale);

    // Expanded view: keeps the React state in step with the browser fullscreen state (Escape or the browser UI can
    // leave fullscreen without going through the toggle). The backing store is also refreshed here, because the
    // canvas box changes size when fullscreen starts or ends.
    const onFullscreenChange = (): void => {
      const active = fullscreenElement() === container;
      setExpandMode((mode) => (active ? 'fullscreen' : mode === 'fullscreen' ? 'none' : mode));
      updateBackingScale();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('fullscreenchange', onFullscreenChange);
      document.addEventListener('webkitfullscreenchange', onFullscreenChange);
    }

    const controller = createUnknownOpponentController({
      keyTarget: initial.keyTarget ?? elementKeyTarget(container),
      windowTarget: initial.windowTarget ?? globals.window,
      documentTarget: initial.documentTarget ?? globals.document,
      clock: initial.clock ?? createRealClock(),
      requestFrame: initial.requestFrame,
      cancelFrame: initial.cancelFrame,
      audio: initial.audio,
      // No voice player is ever supplied. Recordings come only from the explicit manifest (none enabled: procedural).
      ...(initial.recordedAudio === true ? { recordedAudio: { enabled: true } } : {}),
      getLanguage: () => propsRef.current.language ?? getLanguage(),
      draw: (state, frame) => {
        // Corruption only changes the cabinet lighting (a CSS custom property), never an input.
        if (frame.corruptionLevel !== shownCorruption) {
          shownCorruption = frame.corruptionLevel;
          cabinetRef.current?.style.setProperty('--uo-corruption', String(frame.corruptionLevel));
        }
        if (ctx === null) return;
        // Logical 600x360 units -> backing-store pixels (uniform, so worldToPx and all geometry are unchanged).
        const scalable = ctx as unknown as { setTransform?: (a: number, b: number, c: number, d: number, e: number, f: number) => void };
        if (typeof scalable.setTransform === 'function') scalable.setTransform(backingScale, 0, 0, backingScale, 0, 0);
        const p = propsRef.current;
        // The reward exists only on a win (no photograph on a loss).
        const reward =
          state.session === 'won'
            ? rewardPresentation({
                ...(p.photograph !== undefined ? { photograph: p.photograph } : {}),
                standalone: p.standalone === true,
              })
            : undefined;
        renderUnknownOpponent(
          ctx,
          state,
          {
            ...frame,
            language: propsRef.current.language ?? getLanguage(),
            widthPx: UO_CANVAS_WIDTH,
            heightPx: UO_CANVAS_HEIGHT,
            presentation: {
              ...frame.presentation,
              rewardInput: {
                standalone: p.standalone === true,
                devMode: p.standalone === true,
                configuredPhotographSrc: p.photograph?.src ?? null,
              },
              ...(photographImage !== undefined ? { photographImage } : {}),
            },
            ...(reward !== undefined ? { reward } : {}),
          },
          cfg,
        );
      },
      seed,
      config: cfg,
      getSettings: () => propsRef.current.settings,
      autoStart: initial.autoStart === true,
      onStart: () => propsRef.current.onStart(),
      onWin: (score) => propsRef.current.onWin(score),
      onLost: () => propsRef.current.onLost?.(),
      onFinaleComplete: () => propsRef.current.onFinaleComplete?.(),
      onStatusChange: (text) => propsRef.current.onStatusChange?.(text),
      onCaption: (line) => propsRef.current.onCaption?.(line),
      onDismissVoice: () => propsRef.current.onDismissVoice?.(),
      onPressedChange: (next) => setPressed(next),
      focusView: () => container.focus({ preventScroll: true }),
    });

    controlRef.current = controller;
    controller.start();

    return () => {
      controller.dispose();
      resizeObserver?.disconnect();
      if (typeof window !== 'undefined') window.removeEventListener('resize', updateBackingScale);
      if (typeof document !== 'undefined') {
        document.removeEventListener('fullscreenchange', onFullscreenChange);
        document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
        // Retry and exit unmount the view: never leave the browser fullscreen on a removed element.
        if (fullscreenElement() === container) leaveFullscreen();
      }
      controlRef.current = null;
      if (photographLoader !== null) photographLoader.onload = null;
    };
    // The controller is created once per mount; later props are read through propsRef.
  }, []);

  const handleBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const next = event.relatedTarget as Node | null;
    if (next !== null && event.currentTarget.contains(next)) return;
    controlRef.current?.setFocusOut(true);
  };
  const handleFocus = (): void => {
    controlRef.current?.setFocusOut(false);
  };
  const handleLanguage = (event: ChangeEvent<HTMLSelectElement>): void => {
    const value = event.target.value;
    // Applies to the next narrative line. Nothing is stored.
    if (isUoLanguage(value)) setLanguage(value);
    containerRef.current?.focus({ preventScroll: true });
  };
  const handlePointerAction = (action: ControlAction, down: boolean): void => {
    controlRef.current?.setPointerAction(action, down);
  };
  // EXPAND / EXIT. Fullscreen targets the container, so the key target and pointer handlers stay inside it. When the
  // API is missing or the request is rejected, the CSS fallback is used (`data-expanded="css"`). Leaving browser
  // fullscreen is reported by `fullscreenchange`; the CSS fallback is left directly. Focus returns to the container
  // so game keys keep working after a keyboard or mouse activation of the button.
  const handleToggleExpanded = (): void => {
    const container = containerRef.current;
    if (container === null) return;
    if (expandMode === 'none') {
      void enterFullscreen(container).then((accepted) => {
        if (!accepted) setExpandMode((mode) => (mode === 'none' ? 'css' : mode));
      });
    } else if (expandMode === 'fullscreen') {
      leaveFullscreen();
    } else {
      setExpandMode('none');
    }
    container.focus({ preventScroll: true });
  };

  return (
    <div
      ref={containerRef}
      className="arcade-uo"
      tabIndex={0}
      role="group"
      aria-label={tx.groupLabel}
      data-run-id={props.runId}
      data-expanded={expandMode === 'none' ? undefined : expandMode}
      onBlur={handleBlur}
      onFocus={handleFocus}
    >
      <ArcadeCabinet
        rootRef={cabinetRef}
        settings={props.settings}
        language={language}
        {...(hostLanguage ? {} : { onLanguageChange: handleLanguage })}
        expanded={expandMode !== 'none'}
        onToggleExpanded={handleToggleExpanded}
        panel={<ControlPanel pressed={pressed} onAction={handlePointerAction} language={language} />}
      >
        <canvas
          ref={canvasRef}
          className="arcade-uo__canvas"
          width={UO_CANVAS_WIDTH}
          height={UO_CANVAS_HEIGHT}
          role="img"
          aria-label={tx.canvasLabel}
          onClick={() => controlRef.current?.skipPresentation()}
        />
      </ArcadeCabinet>
    </div>
  );
}
