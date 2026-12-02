/**
 * Framework-free SNAKE.EXE run controller (task 2.14, behavior-preserving extraction of the
 * body of SnakeView's main effect).
 *
 * The controller owns the loop, the fixed stepper, input capture, the pause listeners, the
 * tick-by-tick transition handling, sound and caption scheduling, the system message timer, the
 * finale run, the start/win/lost callbacks and status publishing. It has no React, no DOM
 * access and no timers: every external thing is injected through `SnakeControllerDeps`
 * (event targets, clock, frame functions, audio engine, draw sink, callbacks). It is a view
 * helper, not a pure engine module; the engine (engine.ts) remains the only rule owner.
 *
 * SnakeView resolves the browser fallbacks (container as key target, global window/document)
 * and passes the targets in, so this module never reads a global target itself.
 *
 * Lifecycle (Property 4): `start()` registers listeners and the loop; `dispose()` stops the
 * loop (cancelling the pending frame), disposes the input capture, removes the blur, focus and
 * visibility listeners and stops and disposes the audio scope. Both are idempotent.
 */

import { createFixedStepper, type Clock } from '../../shared/clock';
import { createInputCapture, type KeyTargetLike, type SignalTargetLike } from '../../shared/input';
import { createLoopDriver } from '../../shared/loop';
import type { ArcadeSettings } from '../../shared/settings';
import type { AudioEngine, AudioScope, CueHandle } from '../../shared/audio/audioEngine';
import { CUE_RECIPES, MUSIC_PATTERNS, type CueRecipe } from '../../shared/audio/cues';
import type { SubtitleLine } from '../../shared/subtitles';
import {
  HEARTBEAT_INTERVAL_MS,
  SNAKE_CAPTION_MS,
  musicNoteMs,
  musicNoteRecipe,
  snakeCuesFor,
  snakeMusicProfile,
  type SnakeAudioPlan,
  type SnakePhase,
} from './audioCues';
import type { SnakeConfig, SnakeState } from './config';
import { snakeCorruptionLevel } from './corruptionLevel';
import { init } from './engine';
import {
  advanceFinale,
  finaleView,
  revealAnnouncement,
  revealVisible,
  skipFinale,
  startSnakeFinale,
  type SnakeFinaleRun,
} from './finale';
import { snakeMessageFromEvents } from './messages';
import type { SnakeRenderView } from './renderer';
import { snakeTextFor, type SnakeLanguage } from './snakeText';
import {
  SNAKE_KEY_BINDINGS,
  applyKeyAction,
  runTicks,
  sessionChange,
  statusText,
  tickIntervalMs,
  type SessionChange,
  type SnakeKeyAction,
} from './snakeSession';

/** Small catch-up bound per animation frame. The focus-loss pause prevents long gaps. */
export const MAX_STEPS_PER_FRAME = 3;
/** How long a milestone system message stays on the HUD, by the loop clock. */
export const SYSTEM_MESSAGE_MS = 3000;

/** Document-like target. `visibilityState` is read on `visibilitychange`. */
export type VisibilityTargetLike = SignalTargetLike & { readonly visibilityState?: string };

/** Per-run emission flags. SnakeView keeps them in a ref so a StrictMode replay cannot reset them. */
export interface RunFlags {
  startNotified: boolean;
  endNotified: boolean;
}

/** Mutable holder for the engine state (a React ref satisfies it). */
export interface SnakeStateHolder {
  current: SnakeState;
}

/** Finale-only key action, added to the Snake bindings. */
type ViewKeyAction = SnakeKeyAction | 'skip';

/** Space skips the finale. Outside the finale it does nothing. */
const VIEW_KEY_BINDINGS: Readonly<Record<string, ViewKeyAction>> = Object.freeze({
  ...SNAKE_KEY_BINDINGS,
  Space: 'skip',
});

/** Pause reasons. The run is paused while any one is set. */
interface PauseFlags {
  windowBlurred: boolean;
  hidden: boolean;
  /** Focus left the view container (for example onto a shell control). */
  focusOut: boolean;
}

interface FinaleHolder {
  run: SnakeFinaleRun;
  /** The frame that started the finale does not advance it. */
  fresh: boolean;
  collapseSoundPlayed: boolean;
}

export interface SnakeControllerDeps {
  /** Receives keydown and keyup. */
  keyTarget: KeyTargetLike;
  /** Window-like target for `blur` and `focus` (pause). Already resolved by the caller. */
  windowTarget?: SignalTargetLike | undefined;
  /** Document-like target for `visibilitychange` (pause). Already resolved by the caller. */
  documentTarget?: VisibilityTargetLike | undefined;
  /**
   * Targets whose blur and visibility changes also clear held keys inside the input capture.
   * SnakeView passes only the explicitly injected targets (never the global fallback), which
   * keeps the behavior it had before this extraction.
   */
  inputWindowTarget?: SignalTargetLike | undefined;
  inputDocumentTarget?: SignalTargetLike | undefined;
  clock: Clock;
  requestFrame?: ((callback: (timestamp: number) => void) => number) | undefined;
  cancelFrame?: ((handle: number) => void) | undefined;
  /** Optional audio engine. One AudioScope is created per controller and disposed with it. */
  audio?: AudioEngine | undefined;
  /** Draw sink, called with the engine state and the full render view on every frame. */
  draw?: ((state: Readonly<SnakeState>, view: SnakeRenderView) => void) | undefined;
  cellPx: number;
  /** Seed for this run. Used only when neither `stateRef` nor `initialState` is given. */
  seed: number;
  config: Readonly<SnakeConfig>;
  /**
   * Test hook: a constructed engine state to start from instead of `init(seed, config)`.
   * Ignored when `stateRef` is supplied. Production code never sets it.
   */
  initialState?: SnakeState | undefined;
  /** Engine state holder. SnakeView supplies its ref so the state survives an effect replay. */
  stateRef?: SnakeStateHolder | undefined;
  /** Run flags holder. SnakeView supplies its ref; defaults to fresh flags. */
  runFlags?: RunFlags | undefined;
  /** Read on every use, so settings changes apply without a restart. */
  getSettings: () => Pick<ArcadeSettings, 'reducedMotion' | 'reducedDistortion'>;
  /** Resolved Hidden_Code read when the finale starts. Undefined means "Code unavailable". */
  getHiddenCode: () => string | undefined;
  /** True only in Standalone_Mode. Read when the finale starts. */
  getStandalone: () => boolean | undefined;
  /** Called once when the run goes ready -> playing (the Enter start input). */
  onStart: () => void;
  /** Called once when the engine reports 'won', before the finale starts. */
  onWin: (score: number) => void;
  /** Called once when the engine reports 'lost'. */
  onLost?: (() => void) | undefined;
  /** Polite live-region text. Called only when the text changes. */
  onStatusChange?: ((text: string) => void) | undefined;
  /** Receives ambient captions. Called whether or not sound is playing. */
  onCaption?: ((line: SubtitleLine) => void) | undefined;
  /** Called with true when the finale starts and false when it ends or is skipped. */
  onFinaleRunningChange?: ((running: boolean) => void) | undefined;
  /**
   * Called exactly once, when the win finale has genuinely completed (its timeline reached the end)
   * or the player skipped it. It is the explicit signal the host waits for before leaving the game;
   * it never fires for a loss and never fires on dispose. It is not a timer: it follows the
   * finale timeline that the loop advances frame by frame.
   */
  onFinaleComplete?: (() => void) | undefined;
  /** Language of every message, caption, status text and canvas text. Read on use. Default English. */
  getLanguage?: (() => SnakeLanguage) | undefined;
  /** Moves keyboard focus back into the view (for example after the Skip button unmounts). */
  focusView?: (() => void) | undefined;
}

export interface SnakeController {
  /** Registers listeners, draws once and starts the loop. Does nothing after dispose. */
  start(): void;
  /** Idempotent. Leaves no frame request, listener or audio node behind. */
  dispose(): void;
  /** Sets the "focus left the view" pause reason. */
  setFocusOut(value: boolean): void;
  /** Skips the running finale. Does nothing when no finale runs. */
  skipFinale(): void;
  /**
   * Feeds one direction or `start` from an on-screen control through the same path as a key
   * press (a single key-down, not a repeat). Does nothing before `start()` or after `dispose()`.
   */
  input(action: SnakeKeyAction): void;
  /** Current engine state, for tests and read-only inspection. */
  getState(): Readonly<SnakeState>;
  isFinaleRunning(): boolean;
}

export function createSnakeController(deps: SnakeControllerDeps): SnakeController {
  const cfg = deps.config;
  const clock = deps.clock;
  const holder: SnakeStateHolder = deps.stateRef ?? {
    current: deps.initialState ?? init(deps.seed, cfg),
  };
  const run: RunFlags = deps.runFlags ?? { startNotified: false, endNotified: false };

  let started = false;
  let disposed = false;
  let teardown: (() => void) | null = null;

  /** Per-controller finale state (also visible to `isFinaleRunning`). */
  let finale: FinaleHolder | null = null;
  let pauseControl: ((value: boolean) => void) | null = null;
  let skipControl: (() => void) | null = null;
  let inputControl: ((action: ViewKeyAction) => void) | null = null;

  const finaleActive = (): boolean => finale !== null && !finale.run.timeline.done;
  let finaleCompleteNotified = false;
  const language = (): SnakeLanguage => deps.getLanguage?.() ?? 'en';

  function start(): void {
    if (started || disposed) return;
    started = true;

    const stepper = createFixedStepper({
      stepMs: tickIntervalMs(holder.current, cfg),
      maxStepsPerFrame: MAX_STEPS_PER_FRAME,
    });

    const flags: PauseFlags = { windowBlurred: false, hidden: false, focusOut: false };
    let paused = false;
    let discardDelta = true;
    let lastStatus: string | null = null;

    // Corruption seed: the run's initial engine seed, fixed for this controller. Presentation only.
    const corruptionSeed = holder.current.rngSeed;
    // Milestone system message (fragments 3, 5, 7, 9, 10) and when it stops being shown.
    // Presentation state only: it is never read by the engine.
    let systemMessage: { text: string; untilMs: number } | null = null;
    const activeSystemMessage = (nowMs: number): string | undefined =>
      systemMessage !== null && nowMs < systemMessage.untilMs ? systemMessage.text : undefined;

    const isPausedNow = (): boolean => paused && holder.current.session === 'playing';

    // ---- Sound ----
    // The pure mapping `snakeCuesFor` decides what to do; this block only executes the plan.
    // Music and heartbeat are scheduled from the loop clock (no timers): each frame, a note or
    // beat that is due is played through the scope. Every call is wrapped and every null result
    // (muted, suspended, unavailable) is ignored, so audio can never block ticks or victory.
    const guarded = (fn: () => void): void => {
      try {
        fn();
      } catch {
        // Audio and captions never affect gameplay.
      }
    };
    let audioScope: AudioScope | null = null;
    if (deps.audio !== undefined) {
      try {
        audioScope = deps.audio.createScope();
      } catch {
        audioScope = null;
      }
    }
    const music = {
      active: false,
      phase: 1 as SnakePhase,
      index: 0,
      nextAtMs: 0,
      handle: null as CueHandle | null,
    };
    const beat = { active: false, nextAtMs: 0 };
    // Integration fix: a controller that takes over a run that already started (React StrictMode replays the
    // view's mount effect with the same state and run flags) never sees the ready -> playing transition that
    // starts the music. Resume what that transition and the frozen-ghost event would have started.
    if (run.startNotified && holder.current.session === 'playing') {
      const resumedAt = clock.now();
      if (holder.current.ghost.kind === 'frozen') {
        beat.active = true;
        beat.nextAtMs = resumedAt;
      } else {
        music.active = true;
        music.phase = holder.current.phase as SnakePhase;
        music.nextAtMs = resumedAt;
      }
    }
    /** End time of the last interference cue, set even when muted so there is one per episode. */
    let interferenceUntilMs = Number.NEGATIVE_INFINITY;

    const playRecipe = (recipe: CueRecipe | undefined, gain?: number): CueHandle | null => {
      if (audioScope === null || recipe === undefined) return null;
      try {
        return audioScope.play(recipe, gain === undefined ? undefined : { gain });
      } catch {
        return null;
      }
    };

    const stopMusicNote = (): void => {
      const handle = music.handle;
      music.handle = null;
      if (handle !== null) guarded(() => handle.stop());
    };

    const applyPlan = (plan: SnakeAudioPlan, nowMs: number): void => {
      for (const cue of plan.cues) {
        if (cue === 'interference') {
          interferenceUntilMs = nowMs + (CUE_RECIPES.interference?.durationMs ?? 0);
        }
        playRecipe(CUE_RECIPES[cue]);
      }
      for (const caption of plan.captions) {
        guarded(() =>
          deps.onCaption?.({
            id: caption.id,
            // The pure audio plan carries English text; the table localizes it by caption id.
            text: snakeTextFor(language()).captions[caption.id] ?? caption.text,
            kind: 'ambient',
            minDurationMs: SNAKE_CAPTION_MS,
          }),
        );
      }
      switch (plan.music.action) {
        case 'start':
          music.active = true;
          music.phase = plan.music.phase ?? 1;
          music.index = 0;
          music.nextAtMs = nowMs;
          break;
        case 'setPhase':
          music.phase = plan.music.phase ?? music.phase;
          music.index = 0;
          break;
        case 'stop':
          music.active = false;
          stopMusicNote();
          break;
        default:
          break;
      }
      if (plan.heartbeat === 'start' && !beat.active) {
        beat.active = true;
        beat.nextAtMs = nowMs;
      } else if (plan.heartbeat === 'stop') {
        beat.active = false;
      }
    };

    /** Maps one engine transition to sound and captions. Call once per input or tick. */
    const audioTransition = (before: SnakeState, after: SnakeState): void =>
      guarded(() => {
        const nowMs = clock.now();
        applyPlan(
          snakeCuesFor(before, after, {
            cuePlaying: { interference: nowMs < interferenceUntilMs },
            settings: deps.getSettings(),
          }),
          nowMs,
        );
      });

    /** Plays the music note and heartbeat that are due. Called once per animation frame. */
    const audioFrame = (nowMs: number): void =>
      guarded(() => {
        if (audioScope === null || paused || holder.current.session !== 'playing') return;
        if (music.active && nowMs >= music.nextAtMs) {
          const profile = snakeMusicProfile(music.phase, deps.getSettings());
          const pattern = MUSIC_PATTERNS[profile.pattern];
          const note = pattern.loop[music.index % pattern.loop.length];
          const recipe = musicNoteRecipe(pattern, note, profile);
          if (recipe !== null) {
            stopMusicNote();
            music.handle = playRecipe(recipe, profile.gain);
          }
          music.index = (music.index + 1) % pattern.loop.length;
          // After a long gap (pause, slow frame) resume from now instead of replaying notes.
          const base = nowMs - music.nextAtMs > 250 ? nowMs : music.nextAtMs;
          music.nextAtMs = base + musicNoteMs(pattern, note);
        }
        if (beat.active && nowMs >= beat.nextAtMs) {
          playRecipe(CUE_RECIPES.heartbeat);
          const base = nowMs - beat.nextAtMs > 250 ? nowMs : beat.nextAtMs;
          beat.nextAtMs = base + HEARTBEAT_INTERVAL_MS;
        }
      });

    /** Called after `onWin`. Starts the presentation: a collapse sound and caption, then draw. */
    const startFinale = (): void => {
      if (finale !== null) return;
      const settings = deps.getSettings();
      finale = {
        run: startSnakeFinale({
          reduced: settings.reducedMotion || settings.reducedDistortion,
          config: cfg,
          hiddenCode: deps.getHiddenCode(),
          standalone: deps.getStandalone(),
          language: language(),
        }),
        fresh: true,
        collapseSoundPlayed: false,
      };
      playRecipe(CUE_RECIPES.static); // Respects mute: the scope returns null when muted.
      guarded(() =>
        deps.onCaption?.({
          id: 'snake-finale-collapse',
          text: snakeTextFor(language()).captions['snake-finale-collapse'] ?? '',
          kind: 'ambient',
          minDurationMs: SNAKE_CAPTION_MS,
        }),
      );
      deps.onFinaleRunningChange?.(true);
    };

    const endFinaleControls = (): void => {
      deps.onFinaleRunningChange?.(false);
      // The Skip button is about to unmount; keep keyboard focus inside the view.
      deps.focusView?.();
      // The finale timeline reached its end (or was skipped): tell the host exactly once. The host
      // may leave the game from this callback, so it is the last thing this function does.
      if (!finaleCompleteNotified) {
        finaleCompleteNotified = true;
        deps.onFinaleComplete?.();
      }
    };

    /** Advances the finale by one frame delta. The engine state is not touched. */
    const finaleFrame = (deltaMs: number): void => {
      const f = finale;
      if (f === null || f.run.timeline.done) return;
      if (f.fresh) {
        f.fresh = false;
      } else {
        f.run = advanceFinale(f.run, deltaMs);
      }
      if (!f.collapseSoundPlayed && !f.run.reduced && finaleView(f.run).stage === 'collapse') {
        f.collapseSoundPlayed = true;
        playRecipe(CUE_RECIPES.distortion);
      }
      if (f.run.timeline.done) endFinaleControls();
    };

    const publishStatus = (): void => {
      let text = statusText(holder.current, isPausedNow(), cfg, language());
      // The HUD message is also announced, so it reaches screen reader users and covers the case
      // where a ghost warning has the HUD status line.
      const message = activeSystemMessage(clock.now());
      if (message !== undefined) text = `${text} ${message}`;
      if (finale !== null && revealVisible(finale.run)) {
        // The reveal text is also on the canvas; the live region makes it accessible.
        text = `${text} ${revealAnnouncement(finale.run.revealText, language())}`;
      }
      if (text === lastStatus) return;
      lastStatus = text;
      deps.onStatusChange?.(text);
    };

    const skipFinaleNow = (): void => {
      const f = finale;
      if (f === null || f.run.timeline.done) return;
      f.run = skipFinale(f.run);
      guarded(() => audioScope?.stopAll());
      endFinaleControls();
      publishStatus();
    };

    const handleChange = (change: SessionChange): void => {
      const state = holder.current;
      if (change === 'started') {
        if (run.startNotified) return;
        run.startNotified = true;
        stepper.reset();
        discardDelta = true;
        deps.onStart();
      } else if (change === 'won') {
        if (run.endNotified) return;
        run.endNotified = true;
        // Order matters: the win callback (and so the single ARCADE_WON emission) runs first.
        // The finale starts only afterwards and never touches the engine state or the event.
        deps.onWin(state.score);
        startFinale();
      } else if (change === 'lost') {
        if (run.endNotified) return;
        run.endNotified = true;
        deps.onLost?.();
      }
    };

    const updatePause = (): void => {
      const next = flags.windowBlurred || flags.hidden || flags.focusOut;
      if (next === paused) return;
      paused = next;
      stepper.reset();
      discardDelta = true;
      guarded(() => {
        if (holder.current.session !== 'playing') return;
        if (paused) {
          // Silence music and heartbeat while paused; the loops stay armed.
          music.handle = null;
          audioScope?.stopAll();
        } else {
          // Resume from the current phase with fresh timing.
          const nowMs = clock.now();
          music.nextAtMs = nowMs;
          beat.nextAtMs = nowMs;
        }
      });
      publishStatus();
    };

    const draw = (nowMs: number): void => {
      if (deps.draw === undefined) return;
      const settings = deps.getSettings();
      const message = activeSystemMessage(nowMs);
      deps.draw(holder.current, {
        cellPx: deps.cellPx,
        timeMs: nowMs,
        settings: {
          reducedMotion: settings.reducedMotion,
          reducedDistortion: settings.reducedDistortion,
        },
        corruptionLevel: snakeCorruptionLevel(holder.current),
        seed: corruptionSeed,
        ...(message !== undefined ? { systemMessage: message } : {}),
        paused: isPausedNow(),
        language: language(),
        ...(finale !== null ? { finale: finaleView(finale.run) } : {}),
      });
    };

    /**
     * The one path from an input action to the engine. The keyboard handler below and the
     * on-screen controls (`SnakeController.input`, task 2.18) both call it, so a pointer turn
     * goes through exactly the same finale, pause, `applyKeyAction` (engine `step`, reversal
     * rules and input queue) and emission handling as a key press.
     */
    const dispatchAction = (action: ViewKeyAction): void => {
      // While the finale runs, Enter and Space skip it. Neither reaches the engine.
      if (finaleActive()) {
        if (action === 'start' || action === 'skip') skipFinaleNow();
        return;
      }
      // Space does nothing outside the finale. Input is ignored while paused.
      if (action === 'skip' || paused) return;
      const result = applyKeyAction(holder.current, action, cfg);
      audioTransition(holder.current, result.state);
      holder.current = result.state;
      handleChange(result.change);
      publishStatus();
    };

    const capture = createInputCapture<ViewKeyAction, 'none'>({
      target: deps.keyTarget,
      ...(deps.inputWindowTarget !== undefined ? { windowTarget: deps.inputWindowTarget } : {}),
      ...(deps.inputDocumentTarget !== undefined ? { documentTarget: deps.inputDocumentTarget } : {}),
      bindings: { shell: {}, game: VIEW_KEY_BINDINGS },
      onAction: (action, info) => {
        if (info.phase !== 'down' || info.repeat) return;
        dispatchAction(action);
      },
    });
    inputControl = dispatchAction;

    const win = deps.windowTarget;
    const doc = deps.documentTarget;

    const onWindowBlur = (): void => {
      flags.windowBlurred = true;
      updatePause();
    };
    const onWindowFocus = (): void => {
      flags.windowBlurred = false;
      updatePause();
    };
    const onVisibility = (): void => {
      flags.hidden = doc?.visibilityState === 'hidden';
      updatePause();
    };
    win?.addEventListener('blur', onWindowBlur);
    win?.addEventListener('focus', onWindowFocus);
    doc?.addEventListener('visibilitychange', onVisibility);

    pauseControl = (value) => {
      flags.focusOut = value;
      updatePause();
    };
    skipControl = skipFinaleNow;

    const loop = createLoopDriver({
      clock,
      ...(deps.requestFrame !== undefined ? { requestFrame: deps.requestFrame } : {}),
      ...(deps.cancelFrame !== undefined ? { cancelFrame: deps.cancelFrame } : {}),
      onFrame: ({ nowMs, deltaMs }) => {
        const delta = discardDelta ? 0 : deltaMs;
        discardDelta = false;
        const state = holder.current;
        if (state.session === 'playing' && !paused) {
          stepper.setStepMs(tickIntervalMs(state, cfg));
          const owed = stepper.advance(delta);
          if (owed > 0) {
            // One tick at a time, so the events of every tick reach the audio mapping.
            let current = state;
            for (let i = 0; i < owed && current.session === 'playing'; i += 1) {
              const single = runTicks(current, 1, cfg);
              audioTransition(current, single.state);
              current = single.state;
              const milestone = snakeMessageFromEvents(current.lastEvents, language());
              if (milestone !== undefined) {
                systemMessage = { text: milestone.text, untilMs: nowMs + SYSTEM_MESSAGE_MS };
              }
            }
            holder.current = current;
            // The win or loss callback runs here, before this frame is drawn.
            handleChange(sessionChange(state.session, current.session));
            stepper.setStepMs(tickIntervalMs(current, cfg));
          }
        } else {
          stepper.reset();
        }
        finaleFrame(delta);
        audioFrame(nowMs);
        draw(nowMs);
        publishStatus();
      },
    });

    deps.focusView?.();
    draw(clock.now());
    publishStatus();
    loop.start();

    teardown = () => {
      loop.stop();
      capture.dispose();
      win?.removeEventListener('blur', onWindowBlur);
      win?.removeEventListener('focus', onWindowFocus);
      doc?.removeEventListener('visibilitychange', onVisibility);
      pauseControl = null;
      skipControl = null;
      inputControl = null;
      finale = null; // Loop-driven: nothing else to cancel.
      music.active = false;
      beat.active = false;
      guarded(() => audioScope?.stopAll());
      guarded(() => audioScope?.dispose());
    };
  }

  return {
    start,
    dispose() {
      if (disposed) return;
      disposed = true;
      const release = teardown;
      teardown = null;
      release?.();
    },
    setFocusOut(value) {
      pauseControl?.(value);
    },
    skipFinale() {
      skipControl?.();
    },
    input(action) {
      inputControl?.(action);
    },
    getState: () => holder.current,
    isFinaleRunning: finaleActive,
  };
}
