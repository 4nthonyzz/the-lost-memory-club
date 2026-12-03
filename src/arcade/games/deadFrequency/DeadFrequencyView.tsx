import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type FocusEvent,
  type MouseEvent,
} from 'react';
import { createRealClock, type Clock } from '../../shared/clock';
import type { KeyEventLike, KeyTargetLike, SignalTargetLike } from '../../shared/input';
import type { ArcadeSettings } from '../../shared/settings';
import type { AudioEngine } from '../../shared/audio/audioEngine';
import type { VoicePlayer } from './voiceTypes';
import type { SubtitleLine } from '../../shared/subtitles';
import './deadFrequencyRadio.css';
import './deadFrequencyView.css';
import { DEFAULT_DEAD_FREQUENCY_CONFIG, SIGNAL_IDS, type DeadFrequencyConfig, type DeadFrequencyState } from './config';
import {
  createDeadFrequencyController,
  narrativeVisible,
  type DeadFrequencyController,
  type DfFinaleView,
  type DfRenderSnapshot,
  type RunFlags,
  type VisibilityTargetLike,
} from './deadFrequencyController';
import { CrtScreen } from './CrtScreen';
import { createDfSamples, dfSampleConfigured, type DfSamples } from './dfSamples';
import { getLanguage, isLanguage, type Language } from './dialogue';
import { clarityOf, init } from './engine';
import { containerHandlesKey } from './keyRouting';
import { PatternButtons } from './PatternButtons';
import { patternStatesFor } from './patternStates';
import { DF_PRESENTATION_CONFIG, type DfRound } from './presentationConfig';
import { RadioCase } from './RadioCase';
import { ledStateFor, radioModelFor } from './radioModel';
import { getSubtitlesEnabled } from './subtitlePreference';
import { TuningKnob } from './TuningKnob';
import { DF_UI_TEXT, type DfUiText } from './dfText';
import { setLanguage as setSessionLanguage } from './dialogue';

export type { VisibilityTargetLike };

/** Settings the view reads: the two accessibility flags, plus the master volume and mute when given. */
export type DeadFrequencyViewSettings = Pick<ArcadeSettings, 'reducedMotion' | 'reducedDistortion'> &
  Partial<Pick<ArcadeSettings, 'masterVolume' | 'muted'>>;

export interface DeadFrequencyViewProps {
  /**
   * The panel's run counter for this mount. It is only echoed as a data attribute; the
   * shell's run guard id is owned by the panel, which decides emissions in the callbacks.
   */
  runId: number;
  /**
   * Current shared settings. Reduced motion stops the wave animation and the case fade; reduced
   * distortion removes the screen noise, the corruption overlay and the wave distortion. The
   * master volume and mute are mirrored to the sample player; a mute also forces the narrative
   * text on screen.
   */
  settings: DeadFrequencyViewSettings;
  /** Called once when the run goes ready -> playing (Enter or the Start button). */
  onStart: () => void;
  /** Called once when the engine reports 'won', before any presentation. */
  onWin: (score: number) => void;
  /** Called once when the engine reports 'lost'. The shell emits no event for a loss. */
  onLost?: () => void;
  /** Polite live-region text. Called only when the text changes. */
  onStatusChange?: (text: string) => void;
  /** Shared audio engine owned by the panel (procedural cues). Without it the view makes no procedural sound. */
  audio?: AudioEngine;
  /** Voice player owned by the panel. Only cancelled on pause and exit; narrative uses the recordings. */
  voice?: VoicePlayer | null;
  /** Receives ambient captions. Called whether or not sound is playing. */
  onCaption?: (line: SubtitleLine) => void;
  /** Narrative tuning target (Req 27.2). Invalid values fall back to the default. */
  tuningTarget?: number;
  /**
   * Integration lines of the superseded English three-line transmission. Accepted for
   * compatibility with the panel and ignored (the Lost Signal finale uses the timelines).
   */
  transmissionLines?: readonly string[];
  /** The shared exit, used by the finale and defeat controls. */
  onExit?: () => void;
  /** Optional retry for the defeat screen. Without it the screen points to the shell Retry control. */
  onRetry?: () => void;
  /** Seed for this run. When omitted one is drawn from Math.random once per mount. */
  seed?: number;
  config?: Readonly<DeadFrequencyConfig>;
  /** Receives keydown and keyup. Defaults to the view container (focused on mount). */
  keyTarget?: KeyTargetLike;
  /** Window-like target for `blur` and `focus`. Defaults to the browser window. */
  windowTarget?: SignalTargetLike;
  /** Document-like target for `visibilitychange`. Defaults to the browser document. */
  documentTarget?: VisibilityTargetLike;
  clock?: Clock;
  requestFrame?: (callback: (timestamp: number) => void) => number;
  cancelFrame?: (handle: number) => void;
  /**
   * Host language (integrated cabinet). When given it drives the session language, the in-game language
   * selector is hidden, every label follows it and the live region is localized.
   */
  language?: Language;
  /**
   * Starts the run right after mount (the host's START is the start input), so no second START screen is shown.
   * The original ready screen stays only as a fallback if the start is refused (for example while paused).
   */
  autoStart?: boolean;
  /** Called once when the victory or defeat presentation reaches its final screen. */
  onFinaleComplete?: (kind: 'victory' | 'defeat') => void;
  /** Shows one compact, localized line of control help under the radio (integrated cabinet). Default false. */
  showCompactHelp?: boolean;
}

function randomSeed(): number {
  return Math.floor(Math.random() * 0x100000000) >>> 0;
}

/**
 * Wraps an element as a key target. Enter or Space pressed while a button has focus is left to the
 * button (its click handler runs), so keyboard users can operate every button; keys typed in the
 * language selector or the subtitles checkbox stay with them. The focused tuning knob handles its
 * own arrow and page keys, so the container does not forward those (no double handling, see
 * keyRouting.ts). Everything else reaches the controller.
 */
function elementKeyTarget(el: HTMLElement): KeyTargetLike {
  // One wrapped handler per listener, shared by keydown and keyup so removal finds the same one.
  const wrapped = new Map<(event: KeyEventLike) => void, (event: KeyboardEvent) => void>();
  return {
    addEventListener: (type, listener) => {
      let handler = wrapped.get(listener);
      if (handler === undefined) {
        handler = (event: KeyboardEvent): void => {
          const target = event.target;
          if (target instanceof HTMLSelectElement || target instanceof HTMLInputElement) return;
          const onButton = target instanceof HTMLButtonElement;
          if (onButton && (event.code === 'Enter' || event.code === 'NumpadEnter' || event.code === 'Space')) return;
          const onKnob = target instanceof HTMLElement && target.getAttribute('role') === 'slider';
          if (!containerHandlesKey(onKnob, event.code)) return;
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

type Click = (action: (c: DeadFrequencyController) => void) => (event: MouseEvent<HTMLElement>) => void;

/** On-device labels of the bar and the finale controls. The texts live in `dfText.ts`. */
const LABELS: Readonly<Record<Language, DfUiText>> = DF_UI_TEXT;

function LanguageSelect(props: { language: Language; onChange: (event: ChangeEvent<HTMLSelectElement>) => void }) {
  return (
    <label className="arcade-radio__lang">
      <span>{props.language === 'es' ? 'Idioma' : 'Language'}</span>
      <select value={props.language} onChange={props.onChange} aria-label="Language">
        <option value="en">English</option>
        <option value="es">Español</option>
      </select>
    </label>
  );
}

function ReadyScreen(props: {
  config: Readonly<DeadFrequencyConfig>;
  language: Language;
  onStart: (event: MouseEvent<HTMLElement>) => void;
}) {
  const holdSeconds = (props.config.lockHoldMs / 1000).toFixed(1);
  const text = LABELS[props.language];
  if (props.language === 'es') {
    return (
      <div className="arcade-df__ready">
        <h2 className="arcade-df__title">DEAD FREQUENCY - The Lost Signal</h2>
        <ul className="arcade-df__howto">
          <li>Gira el dial: arrástralo o usa A/D o las flechas izquierda y derecha (Mayús para pasos grandes). W/S o las flechas arriba y abajo hacen un ajuste fino de 0,1 MHz.</li>
          <li>Escucha la voz. Cuanto más clara, más cerca estás. Mantén la señal {holdSeconds} s.</li>
          <li>Si la señal se desplaza, síguela antes de que falle la conexión.</li>
          <li>Después escucha el patrón. Cada tono enciende su botón.</li>
          <li>Repite los tonos con las teclas 1 a 4 o los botones y transmite. Tres errores terminan la partida.</li>
          <li>Retroceso deshace, C borra, R repite, Intro transmite.</li>
        </ul>
        <p className="arcade-df__prompt">{text.readyPrompt}</p>
        <button type="button" className="arcade-df__btn" onClick={props.onStart}>
          {text.start}
        </button>
      </div>
    );
  }
  return (
    <div className="arcade-df__ready">
      <h2 className="arcade-df__title">DEAD FREQUENCY - The Lost Signal</h2>
      <ul className="arcade-df__howto">
        <li>Turn the knob: drag it, or use A/D or the Left and Right arrow keys (hold Shift for big steps). W/S or the Up and Down arrow keys make a fine 0.1 MHz step.</li>
        <li>Listen to the voice. The clearer it gets, the closer you are. Hold the signal for {holdSeconds} s.</li>
        <li>If the signal drifts, follow it before the connection fails.</li>
        <li>Then listen to the pattern. Each tone lights its button.</li>
        <li>Repeat the tones with keys 1 to 4 or the buttons, then transmit. Three errors end the run.</li>
        <li>Backspace undoes, C clears, R repeats, Enter transmits.</li>
      </ul>
      <p className="arcade-df__prompt">{text.readyPrompt}</p>
      <button type="button" className="arcade-df__btn" onClick={props.onStart}>
        {text.start}
      </button>
    </div>
  );
}

function FinalePanel(props: {
  view: DfFinaleView;
  score: number;
  click: Click;
  onExit: (() => void) | undefined;
  onRetry: (() => void) | undefined;
}) {
  const { view, click } = props;
  if (!view.complete) return null;
  const labels = LABELS[view.lang];
  return (
    <section className="df-view__finale" aria-label={view.title ?? 'Final'} data-kind={view.kind}>
      <h3 className="df-view__finale-title">{view.title}</h3>
      {view.clue !== null ? (
        <p className="df-view__finale-clue" lang={view.lang}>
          {view.clue}
        </p>
      ) : null}
      <p>SCORE {String(props.score).padStart(4, '0')} / 0100</p>
      <div className="df-view__finale-actions">
        {view.actions.includes('retry') && props.onRetry !== undefined ? (
          <button type="button" className="arcade-df__btn" onClick={click(() => props.onRetry?.())}>
            {labels.retry}
          </button>
        ) : null}
        {view.actions.includes('exit') ? (
          <button type="button" className="arcade-df__btn" onClick={click(() => props.onExit?.())}>
            {labels.exit}
          </button>
        ) : null}
        {view.actions.includes('continue') ? (
          <button type="button" className="arcade-df__btn" onClick={click(() => props.onExit?.())}>
            {labels.back}
          </button>
        ) : null}
      </div>
      {view.kind === 'defeat' && props.onRetry === undefined ? (
        <p>{view.lang === 'es' ? 'Usa Reintentar o Salir.' : 'Use Retry or Exit.'}</p>
      ) : null}
    </section>
  );
}

/** Round clamped to 1..5 for the corruption table. */
function roundOf(state: Readonly<DeadFrequencyState>): DfRound {
  return Math.min(5, Math.max(1, state.round)) as DfRound;
}

/**
 * DEAD FREQUENCY view (tasks 3.7, 3.8 and 3.19): a thin React wrapper around
 * `createDeadFrequencyController`, which owns the loop, input, pause rules, procedural and sampled
 * audio, the round flow, the horror scheduler, the finale timelines, the ghost layer and the
 * start/win/lost callbacks. This component creates the controller and the sample player in its
 * mount effect (the controller owns and disposes the player), resolves the browser targets
 * (container, global window and document), renders the radio from the snapshots the controller
 * publishes and the pure `radioModelFor`, and disposes the controller on unmount.
 *
 * Layout: `RadioCase` with `CrtScreen` (one wave, the current MHz, never the target), `TuningKnob`
 * (disabled outside tuning) and `PatternButtons` (four pads, REPETIR, TRANSMITIR, BORRAR, LED). The
 * superseded dual wave, signal meters, permanent dialogue panel and portraits are gone (`RadioDial`
 * stays only for its pure helpers). The narrative line is drawn in the case overlay: when the
 * subtitles toggle is on, and always when no recording is audible (English, missing or blocked
 * sample, mute), so the game is fully readable without sound.
 *
 * The engine state lives in a ref; React state only holds the latest published snapshot, which
 * changes when something visible changes (not on every frame). Run flags also live in a ref so a
 * StrictMode effect replay cannot reset them. The panel remounts the view with a new `key` on
 * Retry, which gives a new seed and a fresh `init`; the language and subtitles preferences live in
 * session holders, so they survive that remount. No Escape listener is registered here: the shell
 * exit shortcut handles it.
 *
 * Focus: game buttons use `aria-disabled` instead of `disabled`, so a focused button never loses
 * focus (which would count as focus leaving the container and pause the run). After a mouse click
 * the container is focused again so the keyboard shortcuts keep working.
 */
export function DeadFrequencyView(props: DeadFrequencyViewProps) {
  const config = props.config ?? DEFAULT_DEAD_FREQUENCY_CONFIG;
  const [initialState] = useState<DeadFrequencyState>(() =>
    init(props.seed ?? randomSeed(), config, props.tuningTarget),
  );
  const [snapshot, setSnapshot] = useState<DfRenderSnapshot | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<DeadFrequencyState>(initialState);
  const flagsRef = useRef<RunFlags>({ startNotified: false, endNotified: false });
  const controlRef = useRef<DeadFrequencyController | null>(null);
  const samplesRef = useRef<DfSamples | null>(null);
  const propsRef = useRef<DeadFrequencyViewProps>(props);

  // Declared before the main effect so the latest props are in place when it runs.
  useEffect(() => {
    propsRef.current = props;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) return undefined;

    const initial = propsRef.current;
    const globals = globalThis as unknown as {
      window?: SignalTargetLike;
      document?: VisibilityTargetLike;
    };

    // The sample player reads the master volume and mute from the latest props. It is unlocked by
    // the controller inside the Start gesture, and disposed by the controller on cleanup.
    // Host language first, so the first status, line and preload use it.
    if (initial.language !== undefined && isLanguage(initial.language)) setSessionLanguage(initial.language);

    const samples = createDfSamples({
      settings: () => ({ volume: propsRef.current.settings.masterVolume, muted: propsRef.current.settings.muted }),
      language: getLanguage,
    });
    samplesRef.current = samples;

    const controller = createDeadFrequencyController({
      localizeStatus: initial.language !== undefined,
      // Each language uses only its own enabled recordings (explicit manifest); nothing else is requested.
      hasRecording: (slot, lang) => dfSampleConfigured(DF_PRESENTATION_CONFIG.audio, slot, lang),
      // No recording ships by default: horror, scene and finale effects fall back to synthesized sound.
      proceduralHorror: true,
      keyTarget: initial.keyTarget ?? elementKeyTarget(container),
      windowTarget: initial.windowTarget ?? globals.window,
      documentTarget: initial.documentTarget ?? globals.document,
      clock: initial.clock ?? createRealClock(),
      requestFrame: initial.requestFrame,
      cancelFrame: initial.cancelFrame,
      audio: initial.audio,
      samples,
      getVoice: () => propsRef.current.voice ?? undefined,
      getSettings: () => propsRef.current.settings,
      seed: stateRef.current.rngSeed,
      config: initial.config,
      tuningTarget: initial.tuningTarget,
      stateRef,
      runFlags: flagsRef.current,
      onStart: () => propsRef.current.onStart(),
      onWin: (score) => propsRef.current.onWin(score),
      onLost: () => propsRef.current.onLost?.(),
      onStatusChange: (text) => propsRef.current.onStatusChange?.(text),
      onCaption: (line) => propsRef.current.onCaption?.(line),
      onRender: setSnapshot,
      focusView: () => container.focus({ preventScroll: true }),
    });

    controlRef.current = controller;
    controller.start();
    // The host START click is the user gesture: the run (and the audio unlock inside `startRun`) begins now.
    if (initial.autoStart === true) controller.startRun();

    return () => {
      controller.dispose();
      controlRef.current = null;
      if (samplesRef.current === samples) samplesRef.current = null;
    };
  }, []);

  /**
   * A later key or pointer press (a user gesture) resumes the sample context if the browser suspended it. Only
   * after the run started (the controller unlocks it first, inside the Start gesture). Idempotent and never throws.
   */
  const resumeSamples = (): void => {
    if (controlRef.current?.getState().session !== 'ready') samplesRef.current?.unlock();
  };

  // Host language changes follow the application preference (the controller stops the current voice).
  useEffect(() => {
    const lang = props.language;
    if (lang !== undefined && isLanguage(lang)) controlRef.current?.setLanguage(lang);
  }, [props.language]);

  // Finale completion, reported once per presentation kind.
  const finaleKind = snapshot?.finale?.complete === true ? snapshot.finale.kind : null;
  const reportedFinaleRef = useRef<'victory' | 'defeat' | null>(null);
  useEffect(() => {
    if (finaleKind === null || reportedFinaleRef.current === finaleKind) return;
    reportedFinaleRef.current = finaleKind;
    propsRef.current.onFinaleComplete?.(finaleKind);
  }, [finaleKind]);

  const handleBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const next = event.relatedTarget as Node | null;
    if (next !== null && event.currentTarget.contains(next)) return;
    controlRef.current?.setFocusOut(true);
  };
  const handleFocus = (): void => {
    controlRef.current?.setFocusOut(false);
  };

  /** Click handler factory. A mouse click returns focus to the container (keyboard clicks do not). */
  const click: Click = (action) => (event) => {
    const controller = controlRef.current;
    if (controller !== null) action(controller);
    if (event.detail > 0) containerRef.current?.focus({ preventScroll: true });
  };

  const handleLanguage = (event: ChangeEvent<HTMLSelectElement>): void => {
    const value = event.target.value;
    if (isLanguage(value)) controlRef.current?.setLanguage(value);
    containerRef.current?.focus({ preventScroll: true });
  };

  const handleSubtitles = (event: ChangeEvent<HTMLInputElement>): void => {
    controlRef.current?.setSubtitles(event.target.checked);
    containerRef.current?.focus({ preventScroll: true });
  };

  const view: DfRenderSnapshot = snapshot ?? {
    state: initialState,
    paused: false,
    language: getLanguage(),
    finale: null,
    dragging: false,
    flow: 'ready',
    clarity: clarityOf(initialState, config),
    narrative: null,
    subtitlesEnabled: getSubtitlesEnabled(),
    flash: null,
  };
  const state = view.state;
  const settings = props.settings;
  const radio = radioModelFor(state, view.language, settings, config);
  const labels = LABELS[view.language];
  const playing = state.session === 'playing';
  const tuningOn = view.flow === 'tuning' && !view.paused;
  const answeringOn = view.flow === 'input' && radio.controls.answerButtonsActive && !view.paused;
  const lit = playing && state.playback !== null ? state.playback.cue : null;
  const states = patternStatesFor({
    playing,
    lit,
    flash: view.flash,
    answeringOn,
  });
  const connected = playing && state.phase !== 'tuning';
  const corruption = DF_PRESENTATION_CONFIG.corruptionByRound[roundOf(state)];
  const effects = DF_PRESENTATION_CONFIG.effects;
  const narrative = view.narrative;
  const showText = narrativeVisible(narrative, view.subtitlesEnabled);
  const subtitle = narrative === null ? null : narrative.speaker !== null ? `${narrative.speaker}: ${narrative.text}` : narrative.text;
  const hosted = props.language !== undefined;
  const autoStarting = props.autoStart === true && state.session === 'ready' && snapshot === null;

  return (
    <div
      ref={containerRef}
      className="arcade-df arcade-radio df-view"
      tabIndex={0}
      role="group"
      aria-label={hosted ? labels.groupAria : 'DEAD FREQUENCY'}
      lang={view.language}
      data-run-id={props.runId}
      data-round={state.round}
      data-flow={view.flow}
      data-reduced-distortion={settings.reducedDistortion}
      data-reduced-motion={settings.reducedMotion}
      data-session={state.session}
      data-finale-step={view.finale?.stepId}
      style={
        {
          '--df-corruption': String(radio.corruptionLevel / 100),
          '--df-text': DF_PRESENTATION_CONFIG.palette.text,
        } as CSSProperties
      }
      onBlur={handleBlur}
      onFocus={handleFocus}
      onKeyDownCapture={resumeSamples}
      onPointerDownCapture={resumeSamples}
    >
      <div className="df-view__bar">
        {hosted ? null : <LanguageSelect language={view.language} onChange={handleLanguage} />}
        <label>
          <input type="checkbox" checked={view.subtitlesEnabled} onChange={handleSubtitles} />
          <span>{labels.subtitles}</span>
        </label>
        {props.showCompactHelp === true ? <p className="df-view__help">{labels.controls}</p> : null}
      </div>
      {state.session === 'ready' && !autoStarting ? (
        <ReadyScreen config={config} language={view.language} onStart={click((c) => c.startRun())} />
      ) : (
        <>
          {view.paused ? (
            <p className="df-view__paused" role="note">
              {labels.paused}
            </p>
          ) : null}
          <RadioCase
            round={state.round}
            score={state.score}
            {...(hosted ? { roundLabel: labels.round, scoreLabel: labels.score } : {})}
            reducedMotion={settings.reducedMotion}
            reducedDistortion={settings.reducedDistortion}
            subtitle={subtitle}
            subtitlesEnabled={showText}
            {...(narrative !== null ? { subtitleLang: narrative.lang } : {})}
            screen={
              <CrtScreen
                clarity={view.clarity}
                tunedMHz={radio.frequencyText}
                corruption={effects.corruption ? corruption.distortion : 0}
                interference={effects.corruption ? corruption.interference : 0}
                jitter={effects.corruption ? corruption.scanlineJitter : 0}
                reducedMotion={settings.reducedMotion}
                reducedDistortion={settings.reducedDistortion}
                {...(hosted ? { description: labels.screenAria(radio.frequencyText) } : {})}
              />
            }
            knobPanel={
              <TuningKnob
                tuned={state.tuner}
                mhzText={radio.frequencyText}
                disabled={!tuningOn}
                onTune={(delta) => controlRef.current?.tune(delta)}
                {...(hosted ? { label: labels.knobLabel, ariaLabel: labels.knobAria } : {})}
              />
            }
            buttonRow={
              <PatternButtons
                states={states}
                led={ledStateFor(state.phase, connected, state.errors)}
                language={view.language}
                reducedMotion={settings.reducedMotion}
                onPress={(index) => controlRef.current?.press(SIGNAL_IDS[index])}
                onRepeat={() => controlRef.current?.replay()}
                onTransmit={() => controlRef.current?.confirm()}
                onClear={() => controlRef.current?.clear()}
                {...(hosted ? { clearLabel: labels.clear } : {})}
                repeatDisabled={!answeringOn}
                transmitDisabled={!answeringOn}
                clearDisabled={!answeringOn}
              />
            }
          />
          {view.finale !== null ? (
            <FinalePanel
              view={view.finale}
              score={state.score}
              click={click}
              onExit={props.onExit}
              onRetry={props.onRetry}
            />
          ) : null}
        </>
      )}
    </div>
  );
}
