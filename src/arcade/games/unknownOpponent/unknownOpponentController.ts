/**
 * Framework-free UNKNOWN OPPONENT run controller (task 4.12, pattern of snakeController; Batch 08-B wiring, task 4.31).
 *
 * Owns the 60 Hz fixed-step loop, input capture, pause rules, sound, music, narrative delivery and caption mapping,
 * the presentation clock, the start/win/lost callbacks and status text. No React, no DOM access and no timers of its
 * own: every browser target is injected. The engine (engine.ts) stays the only rule owner.
 *
 * Input: A/D or arrows move, W or ArrowUp jump, J/Z/1 quick, K/X/2 heavy, L/C/3 block (Digit and Numpad), Enter starts (only while `ready`). One `createControlInput()`
 * merges two sources by logical OR: the keyboard handlers below call `setAction('keyboard', ...)` and the control
 * panel (through `setPointerAction`) calls `setAction('pointer', ...)`. The engine receives `controlInput.snapshot()`
 * on every fixed step, which is the single input path, so pointer input cannot bypass a combat rule. Attacks and
 * jumps are edge-triggered inside the engine (`prevQuick`, `prevHeavy`, `prevJump`) from the merged snapshot, so
 * auto-repeat keydowns, a held W and a pointer press while the same key is held never create a second press. The
 * controller never synthesizes a release except when it clears every held action (pause, blur, hidden document,
 * focus loss, dispose). Auto-repeat keydowns of a key that was cleared are ignored until a fresh press. Escape is NOT
 * bound: it is the shell exit key and is never prevented or consumed here. preventDefault is called only for bound
 * keys, and never with Ctrl, Alt or Meta held. No global keyboard event is dispatched.
 *
 * Pause (window blur, hidden document, focus leaving the view): no ticks, every held action (both sources, W
 * included) cleared, the stepper reset, the first frame delta after the resume discarded (no catch-up), speech
 * cancelled and the music stopped. The music resumes after the pause only when the run was started by the start
 * gesture before (the audio context is already unlocked then).
 *
 * Presentation (Batch 08-B): the presentation clock is the loop clock. It only feeds the renderer (`UoFrame`),
 * never the engine. The victory and defeat timelines start on the first frame that shows `won` or `lost`. A skip
 * (Enter or Space during `won`, or `skipPresentation()` from a canvas click) only changes the presentation, never
 * the registered win. `heavyImpactAtMs` is the presentation time of the latest unblocked heavy hit.
 *
 * Audio, music, speech and captions are presentation only: every call is wrapped and a missing, muted,
 * unavailable or throwing audio engine never changes the engine state or the callbacks. Music starts only inside
 * the start gesture (Enter). Narrative lines are delivered through `createNarrativeDelivery` (Subtitle first, voice
 * optional, never awaited) at most once per phase per run.
 *
 * Retry is a remount: the panel disposes this controller and creates a new one, whose `init(seed)` resets history,
 * stats, Counter_Window, vertical state, transitions and the reveal, with a new dialogue tracker, a new presentation
 * timeline, no held action and no audio state carried over. Accessibility settings are read from `getSettings` and
 * are never stored here. The only timer is the optional music segment timer inside `uoMusic.ts`, which `dispose`
 * clears. Exit is the shell shortcut (createExitShortcut in ArcadePanel); this controller never closes the arcade.
 *
 * Audio is hybrid (Block 09-A): every cue and the music are procedural and always available, and they pass through
 * the arcade speaker band of the current phase. When `deps.recordedAudio.enabled` is true and the manifest enables
 * at least one recording, the start gesture creates one sample context and the original 08-B.1 sample director
 * (`uoSamples.ts`). The director is driven by the same tick transitions: a recording replaces its procedural cue
 * only when it actually starts, so the two never play together. Pause stops the samples, dispose releases them.
 * Synthetic speech is off unless `deps.syntheticSpeech` is true, and the integrated game never supplies a voice
 * player.
 *
 * LAST EXIT host additions: `autoStart` starts the run without the ready screen (the host menu is the start input),
 * and `onFinaleComplete` fires once when the victory timeline may be dismissed (or was skipped), so the host can
 * report the earned victory after the original finale. Escape is handled by the host (ArcadeCabinets).
 */

import { createFixedStepper, type Clock } from '../../shared/clock';
import type { KeyEventLike, KeyTargetLike, SignalTargetLike } from '../../shared/input';
import { createLoopDriver } from '../../shared/loop';
import type { ArcadeSettings } from '../../shared/settings';
import type { AudioEngine, AudioScope } from '../../shared/audio/audioEngine';
import type { VoicePlayer } from './voiceTypes';
import type { SubtitleLine } from '../../shared/subtitles';
import { UO_CAPTION_MS, applySpeakerProfile, recipeFor, unknownOpponentCuesFor } from './audioCues';
import type { UoRecipeId } from './audioCues';
import { DEFAULT_UNKNOWN_OPPONENT_CONFIG } from './config';
import type { UnknownOpponentConfig, UnknownOpponentState } from './config';
import { CONTROL_ACTIONS, createControlInput } from './controlInput';
import type { ControlAction } from './controlInput';
import { unknownOpponentCorruptionLevel } from './corruptionLevel';
import { init, isRevealActive, step } from './engine';
import type { UoLanguage } from './languagePreference';
import { createPhaseDialogueTracker, phaseLineFor } from './narrative';
import { createNarrativeDelivery } from './narrativeDelivery';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';
import { localizedPhaseName } from './renderer';
import type { UoRenderView } from './renderer';
import { createUoMusic, musicPlanFor } from './uoMusic';
import { uoText } from './uoText';
import { victoryTimeline } from './victoryPresentation';
import type { UoMusic, UoMusicTimers } from './uoMusic';
import { anyUoRecordingEnabled, UO_AUDIO_MANIFEST } from './uoAudioManifest';
import type { UoSampleId, UoSampleSpec } from './uoAudioManifest';
import { createUoSampleDirector, createUoSamples, defaultSampleContext, defaultSampleFetch } from './uoSamples';
import type { UoFetch, UoSampleContext, UoSampleDirector, UoSamples } from './uoSamples';

/** Small catch-up bound per animation frame. The focus-loss pause prevents long gaps. */
export const MAX_STEPS_PER_FRAME = 4;
/** How long the phase narrative line stays on the canvas, by the loop clock. */
export const NARRATIVE_LINE_MS = 4000;

/** Document-like target. `visibilityState` is read on `visibilitychange`. */
export type VisibilityTargetLike = SignalTargetLike & { readonly visibilityState?: string };

/** What the controller passes to the draw sink. The view adds the canvas size and the reward inputs. */
export type UoFrame = Omit<UoRenderView, 'widthPx' | 'heightPx' | 'reward'>;

/**
 * Optional recorded samples (Block 09-A, recovered from Batch 08-B.1). `enabled` lets the controller use the
 * recordings ENABLED in `uoAudioManifest.ts`; with none enabled, no sample context is created and nothing is
 * requested. Everything else is injectable for tests.
 */
export interface UoControllerRecordedAudioDeps {
  enabled: boolean;
  /** Creates the sample context inside the start gesture. Default: the browser context (lazy). */
  createContext?: (() => UoSampleContext | null) | undefined;
  /** Default: the global fetch (lazy). `null` makes every sample unavailable. */
  fetch?: UoFetch | null | undefined;
  /** Recording table. Default: `UO_AUDIO_MANIFEST`. */
  manifest?: Readonly<Record<UoSampleId, UoSampleSpec>> | undefined;
  /** Site base URL. Default: `import.meta.env.BASE_URL`. */
  baseUrl?: string | undefined;
}

/** Settings the controller reads on every use. Mute and volume are applied by the shared audio engine. */
export type UoControllerSettings = Pick<ArcadeSettings, 'reducedMotion' | 'reducedDistortion'> &
  Partial<Pick<ArcadeSettings, 'muted' | 'masterVolume'>>;

/** Held state of every control action, merged from both sources (what the control panel shows). */
export type PressedState = Readonly<Record<ControlAction, boolean>>;

type KeyAction = ControlAction | 'start';

const KEY_ACTIONS: Readonly<Record<string, KeyAction>> = Object.freeze({
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'jump',
  ArrowUp: 'jump',
  KeyJ: 'quick',
  KeyZ: 'quick',
  Digit1: 'quick',
  Numpad1: 'quick',
  KeyK: 'heavy',
  KeyX: 'heavy',
  Digit2: 'heavy',
  Numpad2: 'heavy',
  KeyL: 'block',
  KeyC: 'block',
  Digit3: 'block',
  Numpad3: 'block',
  Enter: 'start',
});

function actionFor(code: string): KeyAction | undefined {
  return Object.prototype.hasOwnProperty.call(KEY_ACTIONS, code) ? KEY_ACTIONS[code] : undefined;
}

/** Polite live-region text. Contains no per-tick values, so it changes only on meaningful events. */
export function unknownOpponentStatusText(
  state: Readonly<UnknownOpponentState>,
  paused: boolean,
  phaseLine: string | null,
  lang: UoLanguage = 'en',
): string {
  const tx = uoText(lang);
  if (state.session === 'ready') return tx.statusReady;
  if (state.session === 'won') return tx.statusWon(state.score);
  if (state.session === 'lost') return tx.statusLost(state.score);
  if (paused) return tx.statusPaused;
  const parts = [tx.statusFighting(localizedPhaseName(state.enemyPhase, lang))];
  if (state.label === 'YOU') parts.push(tx.statusLabelYou);
  if (phaseLine !== null) parts.push(phaseLine);
  return parts.join(' ');
}

export interface UnknownOpponentControllerDeps {
  /** Receives keydown and keyup. */
  keyTarget: KeyTargetLike;
  /** Window-like target for `blur` and `focus` (pause). Already resolved by the caller. */
  windowTarget?: SignalTargetLike | undefined;
  /** Document-like target for `visibilitychange` (pause). Already resolved by the caller. */
  documentTarget?: VisibilityTargetLike | undefined;
  clock: Clock;
  requestFrame?: ((callback: (timestamp: number) => void) => number) | undefined;
  cancelFrame?: ((handle: number) => void) | undefined;
  /** Optional audio engine. One AudioScope (cues) and one music scope are created per controller and disposed with it. */
  audio?: AudioEngine | undefined;
  /** Optional shared voice player. Without it, or when it fails, a narrative line stays a Subtitle only. */
  voice?: VoicePlayer | null | undefined;
  /** Narrative language, read at every delivery and phase change. Default: English. */
  getLanguage?: (() => UoLanguage) | undefined;
  /** Injected music segment timers. `undefined` uses the host timers, `null` disables the segment loop. */
  musicTimers?: UoMusicTimers | null | undefined;
  /** Draw sink, called with the engine state and the frame data on every frame. */
  draw?: ((state: Readonly<UnknownOpponentState>, frame: UoFrame) => void) | undefined;
  seed: number;
  config?: Readonly<UnknownOpponentConfig> | undefined;
  /** Test hook: a constructed state to start from instead of `init(seed, config)`. */
  initialState?: UnknownOpponentState | undefined;
  /**
   * Opt-in for synthetic (browser) narrative speech. Default: `audioSamples.narrative.syntheticSpeechDefault`
   * (false). The caption is shown either way.
   */
  syntheticSpeech?: boolean | undefined;
  /**
   * Optional recorded samples (Block 09-A). Without it, or with no recording enabled in the manifest, only the
   * procedural sound plays (the original fallback).
   */
  recordedAudio?: UoControllerRecordedAudioDeps | undefined;
  /** Read on every use, so settings changes apply without a restart. */
  getSettings: () => UoControllerSettings;
  /** Called once when the run goes ready -> playing (the Enter start input). */
  onStart: () => void;
  /** Called once when the engine reports 'won', before any presentation or status update. */
  onWin: (score: number) => void;
  /** Called once when the engine reports 'lost'. */
  onLost?: (() => void) | undefined;
  /**
   * Called once per run when the victory finale (distortion, photograph motif, hold) has completed or was skipped.
   * The engine win is reported earlier through onWin; the host waits for this before it moves on.
   */
  onFinaleComplete?: (() => void) | undefined;
  /** Polite live-region text. Called only when the text changes. */
  onStatusChange?: ((text: string) => void) | undefined;
  /** Receives ambient captions and narrative Subtitles. Called whether or not sound is playing. */
  onCaption?: ((line: SubtitleLine) => void) | undefined;
  /** Removes the narrative Subtitle (retry and exit). Optional: the shell clears its queue on Retry anyway. */
  onDismissVoice?: (() => void) | undefined;
  /** Called only when the merged held state of the controls changes (keyboard or pointer). */
  onPressedChange?: ((pressed: PressedState) => void) | undefined;
  /** Moves keyboard focus into the view when the controller starts. */
  focusView?: (() => void) | undefined;
  /**
   * Starts the run as soon as the controller starts, as if Enter had been pressed. Used by the integrated game,
   * whose host cabinet menu already is the start input (no second START screen). Default false.
   */
  autoStart?: boolean | undefined;
}

export interface UnknownOpponentController {
  /** Registers listeners, draws once and starts the loop. Does nothing after dispose. */
  start(): void;
  /** Idempotent. Clears held actions and leaves no frame request, listener, timer or audio node behind. */
  dispose(): void;
  /** Sets the "focus left the view" pause reason. */
  setFocusOut(value: boolean): void;
  /**
   * Sets one action of the pointer source (the control panel). A press is ignored while paused or after dispose.
   * It goes through the same merged snapshot as the keyboard and never dispatches a keyboard event.
   */
  setPointerAction(action: ControlAction, down: boolean): void;
  /** Releases every action of the pointer source (the keyboard source is untouched). */
  releasePointer(): void;
  /** Merged held state of every control action (stable object until it changes). */
  getPressed(): PressedState;
  /** Skips the victory timeline to its final hold. Presentation only: the registered win is unchanged. */
  skipPresentation(): void;
  /** Current engine state, for tests and read-only inspection. */
  getState(): Readonly<UnknownOpponentState>;
}

function swallow(fn: () => void): void {
  try {
    fn();
  } catch {
    // Presentation never affects gameplay.
  }
}

export function createUnknownOpponentController(deps: UnknownOpponentControllerDeps): UnknownOpponentController {
  const cfg = deps.config ?? DEFAULT_UNKNOWN_OPPONENT_CONFIG;
  const clock = deps.clock;
  let state: UnknownOpponentState = deps.initialState ?? init(deps.seed, cfg);
  let started = false;
  let disposed = false;
  let teardown: (() => void) | null = null;
  let pauseControl: ((value: boolean) => void) | null = null;
  let pointerControl: ((action: ControlAction, down: boolean) => void) | null = null;
  let skipControl: (() => void) | null = null;

  // One merged input for the whole controller lifetime. The panel reads `getPressed()`.
  const controlInput = createControlInput();
  let lastPressed: PressedState = controlInput.pressed();
  const publishPressed = (): void => {
    const next = controlInput.pressed();
    if (CONTROL_ACTIONS.every((a) => next[a] === lastPressed[a])) return;
    lastPressed = next;
    swallow(() => deps.onPressedChange?.(next));
  };
  // Physical key codes currently holding each action from the keyboard source (several keys can share one action).
  const keyboardHeldCodes = new Map<ControlAction, Set<string>>();
  const pressKeyboard = (action: ControlAction, code: string): void => {
    let held = keyboardHeldCodes.get(action);
    if (held === undefined) {
      held = new Set<string>();
      keyboardHeldCodes.set(action, held);
    }
    held.add(code);
    controlInput.setAction('keyboard', action, true);
  };
  const releaseKeyboard = (action: ControlAction, code: string): void => {
    const held = keyboardHeldCodes.get(action);
    held?.delete(code);
    if (held === undefined || held.size === 0) controlInput.setAction('keyboard', action, false);
  };
  const releaseAll = (): void => {
    keyboardHeldCodes.clear();
    controlInput.releaseAll();
    publishPressed();
  };

  const language = (): UoLanguage => (deps.getLanguage?.() === 'es' ? 'es' : 'en');

  function start(): void {
    if (started || disposed) return;
    started = true;

    const stepper = createFixedStepper({ stepMs: 1000 / cfg.tickRate, maxStepsPerFrame: MAX_STEPS_PER_FRAME });
    const flags = { windowBlurred: false, hidden: false, focusOut: false };
    let paused = false;
    let discardDelta = true;
    let startNotified = false;
    let endNotified = false;
    let lastStatus: string | null = null;
    /** Phase line of the current phase (status text) and its on-canvas expiry. */
    let phaseLine: string | null = null;
    let lineUntilMs = Number.NEGATIVE_INFINITY;
    /** Presentation timeline (never read by the engine). */
    let victoryStartMs: number | null = null;
    let defeatStartMs: number | null = null;
    let skipped = false;
    let heavyImpactAtMs: number | undefined;
    let finaleNotified = false;

    const isPausedNow = (): boolean => paused && state.session === 'playing';

    // ---- Sound: presentation only, every call is wrapped. ----
    const guarded = swallow;
    let audioScope: AudioScope | null = null;
    if (deps.audio !== undefined) {
      try {
        audioScope = deps.audio.createScope();
      } catch {
        audioScope = null;
      }
    }
    // Arcade speaker band per phase: shapes the procedural cues and the music (task 4.34).
    const speakerBands = UO_PRESENTATION_CONFIG.audioSamples.speaker.phases;
    const playCue = (cue: UoRecipeId, phase: UnknownOpponentState['enemyPhase']): void =>
      guarded(() => {
        const recipe = applySpeakerProfile(recipeFor(cue, deps.getSettings()), speakerBands[phase], 'cue');
        audioScope?.play(recipe);
      });
    /** `suppressed`: procedural recipes that a local sample replaced for this transition. */
    const audioTransition = (
      before: UnknownOpponentState,
      after: UnknownOpponentState,
      suppressed: readonly UoRecipeId[] = [],
    ): void =>
      guarded(() => {
        const plan = unknownOpponentCuesFor(before, after);
        for (const cue of plan.cues) {
          if (!suppressed.includes(cue)) playCue(cue, after.enemyPhase);
        }
        for (const caption of plan.captions) {
          guarded(() =>
            deps.onCaption?.({ id: caption.id, text: caption.text, kind: 'ambient', minDurationMs: UO_CAPTION_MS }),
          );
        }
      });

    // ---- Optional recorded samples (Block 09-A): created inside the start gesture, never before. ----
    let samples: UoSamples | null = null;
    let director: UoSampleDirector | null = null;
    let lastMaster = '';
    const syncSamplesMaster = (): void => {
      const current = samples;
      if (current === null) return;
      guarded(() => {
        const s = deps.getSettings();
        const volume = typeof s.masterVolume === 'number' ? s.masterVolume : 1;
        const muted = s.muted === true;
        const signature = `${volume}|${muted}`;
        if (signature === lastMaster) return;
        lastMaster = signature;
        current.setMaster(volume, muted);
      });
    };
    const startSamples = (): void => {
      const wanted = deps.recordedAudio;
      if (samples !== null || disposed || wanted === undefined || wanted.enabled !== true) return;
      const manifest = wanted.manifest ?? UO_AUDIO_MANIFEST;
      // Nothing enabled: stay fully procedural, with no extra audio context and no request.
      if (!anyUoRecordingEnabled(manifest)) return;
      const engine = deps.audio;
      if (engine === undefined) return;
      guarded(() => {
        if (engine.status() === 'unavailable') return;
        const context = (wanted.createContext ?? defaultSampleContext)();
        const created = createUoSamples({
          context,
          fetch: wanted.fetch !== undefined ? wanted.fetch : defaultSampleFetch(),
          enabled: true,
          manifest,
          ...(wanted.baseUrl !== undefined ? { baseUrl: wanted.baseUrl } : {}),
          closeContextOnDispose: true,
        });
        samples = created;
        created.unlock();
        syncSamplesMaster();
        director = createUoSampleDirector({
          samples: created,
          game: cfg,
          onCaption: (caption) =>
            guarded(() =>
              deps.onCaption?.({ id: caption.id, text: caption.text, kind: 'ambient', minDurationMs: UO_CAPTION_MS }),
            ),
          fallbackCue: (recipe) => playCue(recipe, state.enemyPhase),
        });
        director.sync(state);
      });
    };

    // ---- Music: starts only inside the start gesture, stops on pause, win and loss. ----
    let music: UoMusic | null = null;
    if (deps.audio !== undefined) {
      const audio = deps.audio;
      guarded(() => {
        music = createUoMusic(audio, {
          ...(deps.musicTimers !== undefined ? { timers: deps.musicTimers } : {}),
          speaker: speakerBands,
        });
      });
    }

    let musicArmed = false;
    let lastMusicSignature = '';
    const syncMusic = (): void => {
      const current = music;
      if (current === null) return;
      guarded(() => {
        const reducedDistortion = deps.getSettings().reducedDistortion === true;
        const corruption = unknownOpponentCorruptionLevel(state);
        const revealActive = isRevealActive(state);
        const signature = `${state.enemyPhase}|${revealActive}|${corruption}|${reducedDistortion}`;
        if (signature === lastMusicSignature) return;
        lastMusicSignature = signature;
        current.update(musicPlanFor(state.enemyPhase, revealActive, corruption, { reducedDistortion }));
      });
    };
    const stopMusic = (): void => guarded(() => music?.stop());

    // ---- Narrative: Subtitle first, voice optional, never awaited, once per phase per run. ----
    const tracker = createPhaseDialogueTracker();
    const delivery = createNarrativeDelivery({
      voice: deps.voice ?? null,
      // Synthetic speech is off by default (task 4.34). The caption is enqueued first and always shown.
      voiceEnabled: () => deps.syntheticSpeech ?? UO_PRESENTATION_CONFIG.audioSamples.narrative.syntheticSpeechDefault,
      subtitles: {
        enqueue: (line) => guarded(() => deps.onCaption?.(line)),
        dismissVoice: () => {
          guarded(() => deps.onDismissVoice?.());
          return 0;
        },
      },
      language,
    });
    const deliverNarrative = (): void => {
      guarded(() => {
        const dialogue = tracker.next(state);
        if (dialogue !== null) delivery.deliver(dialogue);
      });
    };

    const publishStatus = (): void => {
      const text = unknownOpponentStatusText(state, isPausedNow(), phaseLine, language());
      if (text === lastStatus) return;
      lastStatus = text;
      deps.onStatusChange?.(text);
    };

    const draw = (nowMs: number): void => {
      if (state.session === 'won' && victoryStartMs === null) victoryStartMs = nowMs;
      if (state.session === 'lost' && defeatStartMs === null) defeatStartMs = nowMs;
      const settings = deps.getSettings();
      // The finale is complete once the timeline reaches its hold stage (or it was skipped). Once per run.
      if (state.session === 'won' && !finaleNotified && victoryStartMs !== null) {
        const tl = victoryTimeline(Math.max(0, nowMs - victoryStartMs), {
          skipped,
          reducedMotion: settings.reducedMotion,
          reducedDistortion: settings.reducedDistortion,
        });
        if (tl.canDismiss) {
          finaleNotified = true;
          guarded(() => deps.onFinaleComplete?.());
        }
      }
      if (deps.draw === undefined) return;
      deps.draw(state, {
        timeMs: nowMs,
        language: language(),
        settings: { reducedMotion: settings.reducedMotion, reducedDistortion: settings.reducedDistortion },
        corruptionLevel: unknownOpponentCorruptionLevel(state),
        paused: isPausedNow(),
        showControlsHint: false,
        presentation: {
          skipped,
          ...(victoryStartMs !== null ? { victoryElapsedMs: Math.max(0, nowMs - victoryStartMs) } : {}),
          ...(defeatStartMs !== null ? { defeatElapsedMs: Math.max(0, nowMs - defeatStartMs) } : {}),
        },
        ...(heavyImpactAtMs !== undefined ? { heavyImpactAtMs } : {}),
        ...(phaseLine !== null && nowMs < lineUntilMs ? { narrativeLine: phaseLine } : {}),
      });
    };

    /** Start and end callbacks, at most once per controller. The win runs before any status update. */
    const afterTransition = (before: UnknownOpponentState, after: UnknownOpponentState): void => {
      if (after.enemyPhase !== before.enemyPhase) {
        phaseLine = phaseLineFor(after.enemyPhase, language());
        lineUntilMs = clock.now() + NARRATIVE_LINE_MS;
      }
      if (
        after.tick > before.tick &&
        after.lastHitEvents.some((ev) => ev.kind === 'heavy' && !ev.blocked)
      ) {
        heavyImpactAtMs = clock.now();
      }
      if (before.session === 'playing' && after.session === 'won' && !endNotified) {
        endNotified = true;
        deps.onWin(after.score);
        stopMusic();
      } else if (before.session === 'playing' && after.session === 'lost' && !endNotified) {
        endNotified = true;
        deps.onLost?.();
        stopMusic();
      }
      deliverNarrative();
    };

    const startRun = (): void => {
      if (state.session !== 'ready') return;
      state = step(state, { kind: 'start' }, cfg);
      stepper.reset();
      discardDelta = true;
      // The start gesture: the only place where the music is started.
      musicArmed = true;
      syncMusic();
      guarded(() => music?.start());
      startSamples();
      if (!startNotified) {
        startNotified = true;
        deps.onStart();
      }
      publishStatus();
    };

    const updatePause = (): void => {
      const next = flags.windowBlurred || flags.hidden || flags.focusOut;
      if (next === paused) return;
      paused = next;
      stepper.reset();
      discardDelta = true;
      if (paused) {
        releaseAll();
        guarded(() => audioScope?.stopAll());
        guarded(() => director?.pause());
        stopMusic();
        guarded(() => delivery.cancel());
      } else if (musicArmed && state.session === 'playing') {
        // The audio context was unlocked by the start gesture, so the music may resume here.
        guarded(() => music?.start());
        // The loops come back on the next frame from the current phase (deterministic, nothing was queued).
        guarded(() => director?.resume());
      }
      publishStatus();
    };

    // ---- Input: held-state recorder. Escape is not bound and is never touched. ----
    const hasModifier = (e: KeyEventLike): boolean => e.ctrlKey === true || e.altKey === true || e.metaKey === true;
    const skipVictory = (): void => {
      if (state.session === 'won') skipped = true;
    };
    const onKeyDown = (e: KeyEventLike): void => {
      if (disposed || hasModifier(e)) return;
      // Space skips the victory timeline only while it is shown; elsewhere Space is left alone.
      if (e.code === 'Space') {
        if (state.session !== 'won') return;
        e.preventDefault();
        if (e.repeat !== true) skipVictory();
        return;
      }
      const action = actionFor(e.code);
      if (action === undefined) return;
      e.preventDefault();
      if (paused) return;
      if (action === 'start') {
        if (e.repeat === true) return;
        if (state.session === 'won') skipVictory();
        else startRun();
        return;
      }
      // Auto-repeat never creates a press, and never re-holds a key that was cleared.
      if (e.repeat === true && keyboardHeldCodes.get(action)?.has(e.code) !== true) return;
      pressKeyboard(action, e.code);
      publishPressed();
    };
    const onKeyUp = (e: KeyEventLike): void => {
      if (disposed) return;
      const action = actionFor(e.code);
      if (action === undefined) return;
      if (action !== 'start') {
        releaseKeyboard(action, e.code);
        publishPressed();
      }
      if (!hasModifier(e)) e.preventDefault();
    };
    deps.keyTarget.addEventListener('keydown', onKeyDown);
    deps.keyTarget.addEventListener('keyup', onKeyUp);

    const win = deps.windowTarget;
    const doc = deps.documentTarget;
    const onWindowBlur = (): void => {
      flags.windowBlurred = true;
      updatePause();
      releaseAll();
    };
    const onWindowFocus = (): void => {
      flags.windowBlurred = false;
      updatePause();
    };
    const onVisibility = (): void => {
      flags.hidden = doc?.visibilityState === 'hidden';
      updatePause();
      if (flags.hidden) releaseAll();
    };
    win?.addEventListener('blur', onWindowBlur);
    win?.addEventListener('focus', onWindowFocus);
    doc?.addEventListener('visibilitychange', onVisibility);
    pauseControl = (value) => {
      flags.focusOut = value;
      updatePause();
      if (value) releaseAll();
    };
    pointerControl = (action, down) => {
      if (disposed) return;
      if (down && paused) return;
      controlInput.setAction('pointer', action, down);
      publishPressed();
    };
    skipControl = skipVictory;

    const loop = createLoopDriver({
      clock,
      ...(deps.requestFrame !== undefined ? { requestFrame: deps.requestFrame } : {}),
      ...(deps.cancelFrame !== undefined ? { cancelFrame: deps.cancelFrame } : {}),
      onFrame: ({ nowMs, deltaMs }) => {
        const delta = discardDelta ? 0 : deltaMs;
        discardDelta = false;
        if (state.session === 'playing' && !paused) {
          const owed = stepper.advance(delta);
          for (let i = 0; i < owed && state.session === 'playing'; i += 1) {
            const before = state;
            // The single input path: the merged keyboard and pointer snapshot.
            const after = step(before, { kind: 'tick', keys: controlInput.snapshot() }, cfg);
            // A recording that started for this tick replaces its procedural cue (never both).
            let replaced: readonly UoRecipeId[] = [];
            guarded(() => {
              replaced = director?.onTick(before, after) ?? [];
            });
            audioTransition(before, after, replaced);
            state = after;
            afterTransition(before, after);
          }
          syncMusic();
        } else {
          stepper.reset();
        }
        // Loops follow the current phase; a finished run (won or lost) stops them. A no-op while paused.
        guarded(() => director?.sync(state));
        syncSamplesMaster();
        draw(nowMs);
        publishStatus();
      },
    });

    deps.focusView?.();
    draw(clock.now());
    publishStatus();
    loop.start();
    if (deps.autoStart === true) startRun();

    teardown = () => {
      loop.stop();
      deps.keyTarget.removeEventListener('keydown', onKeyDown);
      deps.keyTarget.removeEventListener('keyup', onKeyUp);
      win?.removeEventListener('blur', onWindowBlur);
      win?.removeEventListener('focus', onWindowFocus);
      doc?.removeEventListener('visibilitychange', onVisibility);
      pauseControl = null;
      pointerControl = null;
      skipControl = null;
      releaseAll();
      guarded(() => audioScope?.stopAll());
      guarded(() => audioScope?.dispose());
      guarded(() => music?.dispose());
      guarded(() => director?.dispose());
      guarded(() => samples?.dispose());
      director = null;
      samples = null;
      guarded(() => delivery.cancel({ dismissSubtitle: true }));
      guarded(() => delivery.dispose());
      tracker.reset();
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
      releaseAll();
    },
    setFocusOut(value) {
      pauseControl?.(value);
    },
    setPointerAction(action, down) {
      pointerControl?.(action, down);
    },
    releasePointer() {
      if (disposed) return;
      controlInput.releaseSource('pointer');
      publishPressed();
    },
    getPressed: () => lastPressed,
    skipPresentation() {
      skipControl?.();
    },
    getState: () => state,
  };
}
