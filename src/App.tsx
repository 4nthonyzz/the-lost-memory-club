import { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  FIRST_CLUE_ID,
  FIRST_TAPE_ID,
  DEAD_FREQUENCY_GAME_ID,
  SHADOW_FIGHT_GAME_ID,
  SNAKE_GAME_ID,
  SECOND_TAPE_ID,
  THIRD_TAPE_ID,
  MEMORY_ID,
  SAVE_KEY,
  SECRET_BOX_ID,
  type EndingId,
  type StationId,
} from './core/contracts';
import { cabinetStatuses } from './core/cabinetStatus';
import { gameReducer, loadGameState, saveGameState } from './core/gameReducer';
import {
  ACT_LINKS,
  canChooseEnding,
  canCollectSecretBox,
  canCollectTape,
  canUnlockArcade,
  isSecretEndingEligible,
  isTapePhotoCaptured,
  memberTitleKey,
  runSeconds,
  secretRequirementsMissing,
  unlockedEndingIds,
} from './core/progression';
import { buildJournalModel } from './memories/fragments/journalView';
import { ARCHIVE_TAPE, ACTS } from './memories/fragments/memoryCatalog';
import { localizeEndings } from './memories/fragments/narrativeText';
import { createIntroAudio, type IntroAudio, type IntroCue } from './memories/audio/introAudio';
import { createActionAudio } from './memories/audio/actionAudio';
import {
  clueEventFor,
  DEMO_ARCADE_SCORE,
  EMPTY_SESSION,
  isArchiveRestored,
  isPerfectTrackingDetection,
  progressFor,
  recordPerfectTracking,
  toggleMinigameSecret,
  type SessionProgress,
} from './memories/session';
import {
  deckOptions,
  objectiveLine,
  tapeById,
  type DeckOption,
} from './memories/storyFlow';
import type { ClueDetection, TapeDefinition } from './memories/restoration/types';
import { captureOutlook } from './memories/captureOutlook';
import { VhsPlayerBoundary } from './memories/VhsPlayerBoundary';
import { AccessibilitySettings } from './ui/AccessibilitySettings';
import { ArcadeCabinets } from './ui/ArcadeCabinets';
import { CabinetMenu } from './ui/CabinetMenu';
import { CrtShutdown } from './ui/CrtShutdown';
import { EndingScreen } from './ui/EndingScreen';
import { derivePolaroidSlots } from './ui/polaroidSlots';
import { getActiveTapeId } from './ui/activeTape';
import { arcadeAwakenedNotice, arcadeKindForGame, friendForGame, cabinetLabel, cabinetName, cabinetStatusLabel, formatSecretRequirement, getFlowStrings } from './ui/flowStrings';
import { IntroSequence, type IntroPhaseIndex } from './ui/IntroSequence';
import { InventoryStrip } from './ui/InventoryStrip';
import { formatObjective } from './ui/objectiveFormat';
import { MemberCard } from './ui/MemberCard';
import { MemoryJournal } from './ui/MemoryJournal';
import { MemoryUnlockedCard } from './ui/MemoryUnlockedCard';
import { PlayScreen } from './ui/PlayScreen';
import { SaveIndicator } from './ui/SaveIndicator';
import { didUnlockSecretBox } from './ui/boxNotice';
import { resolveSaveStatus } from './ui/saveStatus';
import { TapeShelf } from './ui/TapeShelf';
import { getUiStrings, type SaveStatus, type ShellNotice } from './ui/strings';
import { usePreferences } from './ui/usePreferences';
import type { EndingSceneId } from './ui/viewModels';
import type { ZoomTransitionPhase } from './ui/ZoomTransition';
import { deriveRescuedFlags } from './rescuedFriends';

/**
 * The world (three.js, react-three-fiber, models) is a separate chunk. It is loaded on demand so the play screen
 * and the opening never wait for it. Keep this the only value import of `./world/WorldScene` in this file.
 */
const loadWorldScene = () => import('./world/WorldScene');
const WorldScene = lazy(() => loadWorldScene().then((module) => ({ default: module.WorldScene })));

type Panel = StationId | 'ending' | 'memory' | 'member' | null;
type ViewZoomPhase = ZoomTransitionPhase | 'held' | null;
type WorldHandAction = 'idle' | 'search' | 'tape-pickup' | 'token-pickup' | 'vcr' | 'vcr-eject' | 'coin';

/** -1 play screen, 0 to 2 opening sequence, 3 the world is running. */
type IntroPhase = -1 | IntroPhaseIndex | 3;

/** How long each opening phase lasts, in milliseconds. */
const INTRO_PHASE_MS: Record<IntroPhaseIndex, number> = { 0: 4000, 1: 2200, 2: 3800 };

/** Procedural sounds played when a phase starts. */
const INTRO_CUES: Record<IntroPhaseIndex, readonly IntroCue[]> = {
  0: ['cassette-click'],
  1: ['static-burst', 'soft-thunder'],
  2: [],
};

/** How long a transient bottom notice stays visible, in milliseconds. */
const NOTICE_MS = 3500;

/** Quick wins and the demo panel require an explicit developer query flag. */
const SHOW_DEV_TOOLS = import.meta.env.DEV && typeof window !== 'undefined' && window.location.search.includes('dev=1');

interface DemoControlsProps {
  language: 'en' | 'es';
  session: SessionProgress;
  nextGameId: string | null;
  onWinNext: () => void;
  onToggleSecret: (secretId: string) => void;
  onResetSession: () => void;
}

function DemoControls({ language, session, nextGameId, onWinNext, onToggleSecret, onResetSession }: DemoControlsProps) {
  const es = language === 'es';
  return (
    <section className="info-card dev-panel" aria-label={es ? 'Controles de desarrollo y demo' : 'Dev and demo controls'}>
      <p className="eyebrow">{es ? 'CONTROLES DEV / DEMO' : 'DEV / DEMO CONTROLS'}</p>
      <p className="fineprint">{es ? 'Solo aparece en desarrollo. Estas banderas no se guardan.' : 'Shown only in development builds. Session flags are not saved.'}</p>
      <button type="button" className="secondary" disabled={nextGameId === null} onClick={onWinNext}>
        {nextGameId ? `${es ? 'Simular victoria' : 'Simulate win'}: ${cabinetName(nextGameId)}` : es ? 'No hay cabina abierta' : 'No cabinet open'}
      </button>
      <fieldset className="dev-panel__secrets">
        <legend>{es ? 'Secretos de minijuego' : 'Minigame secrets'}</legend>
        {ACTS.map((act) => (
          <label key={act.secret.id} className="dev-panel__check">
            <input type="checkbox" checked={session.minigameSecrets.includes(act.secret.id)} onChange={() => onToggleSecret(act.secret.id)} />
            <span>{`${act.gameName}: ${act.secret.label}`}</span>
          </label>
        ))}
      </fieldset>
      <button type="button" className="secondary" onClick={onResetSession}>
        {es ? 'Reiniciar banderas de sesión' : 'Reset session flags'}
      </button>
    </section>
  );
}

export function App() {
  const [state, dispatch] = useReducer(gameReducer, undefined, loadGameState);
  const [preferences, updatePreferences] = usePreferences();
  const [session, setSession] = useState<SessionProgress>(EMPTY_SESSION);
  const [station, setStation] = useState<Panel>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [deckTape, setDeckTape] = useState<TapeDefinition | null>(null);
  const [memoryMachine, setMemoryMachine] = useState('SNAKE.EXE');
  const [notice, setNotice] = useState<ShellNotice | null>(null);
  const [noticeDetail, setNoticeDetail] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [devOpen, setDevOpen] = useState(false);
  const [introPhase, setIntroPhase] = useState<IntroPhase>(() => (state.introCompleted ? 3 : -1));
  const [evidence, setEvidence] = useState<Readonly<Record<string, string>>>({});
  const [shutdownActive, setShutdownActive] = useState(false);
  const [resetArmed, setResetArmed] = useState(false);
  const [zoomPhase, setZoomPhase] = useState<ViewZoomPhase>(null);
  const [zoomTarget, setZoomTarget] = useState<'vhs' | 'arcade' | null>(null);
  const [handAction, setHandAction] = useState<WorldHandAction>('idle');
  const [handNonce, setHandNonce] = useState(0);
  const [pendingArcadeGameId, setPendingArcadeGameId] = useState<string | null>(null);
  /** The unlocked cabinet whose pre-game menu is open. Local UI state only; nothing is saved. */
  const [menuGameId, setMenuGameId] = useState<string | null>(null);
  /** True when the open menu follows a lost run: its first button reads RETRY. Local UI state only. */
  const [menuRetry, setMenuRetry] = useState(false);
  // The two HUD stack containers. The world overlay portals its own items into them (see WorldOverlay).
  const [hudTopSlot, setHudTopSlot] = useState<HTMLElement | null>(null);
  const [hudBottomSlot, setHudBottomSlot] = useState<HTMLElement | null>(null);
  const vhsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const arcadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vhsExitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Token ids already picked up this session; guards a same-frame double press against the stale render state. */
  const pickedTokensRef = useRef(new Set<string>());
  const handTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handAudioRef = useRef<ReturnType<typeof createActionAudio> | null>(null);
  const pendingTapeRef = useRef<TapeDefinition | null>(null);
  const exitStationRef = useRef<Panel>(null);
  const shellRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const wasOpen = useRef(false);
  const wasIntro = useRef(false);
  const introAudioRef = useRef<IntroAudio | null>(null);

  const { language, reducedDistortion, muted } = preferences;
  // Read by the intro effect, which should not restart when the preference changes.
  const mutedRef = useRef(muted);
  const reducedRef = useRef(reducedDistortion);
  mutedRef.current = muted;
  reducedRef.current = reducedDistortion;

  const shell = getUiStrings(language).shell;
  const flow = getFlowStrings(language);
  const stationOpen = station !== null;
  const introActive = !state.introCompleted && introPhase >= 0 && introPhase < 3;
  const showPlayScreen = introPhase === -1 && !state.introCompleted;
  /** True while any modal, VHS player, arcade panel, zoom transition or the opening covers the world. Suspends world input and hides the pointer-lock hint. */
  const unlockedGames = ACT_LINKS.filter((link) => canUnlockArcade(state, link.gameId)).map((link) => link.gameId);
  /** The cabinet menu only shows for a cabinet that is still unlocked. */
  const menuOpenGameId = menuGameId !== null && unlockedGames.includes(menuGameId) ? menuGameId : null;
  const panelOpen = stationOpen || introActive || zoomPhase !== null || menuOpenGameId !== null;
  const archiveRestored = isArchiveRestored(state);
  const rescueStatuses = cabinetStatuses(state);
  // Memoized (movement-feel-attract 4.1): a new object each render would defeat React.memo on the world overlay.
  // The dependency is `state` because rescueStatuses is derived from it.
  const cabinetStatusLines = useMemo(() => Object.fromEntries(rescueStatuses.map((rescue) => [rescue.gameId, cabinetStatusLabel(rescue, language)])), [state, language]);
  // Memoized like cabinetStatusLines: derived only from completedArcades, so the object keeps its identity until an arcade is won.
  const rescuedFriends = useMemo(() => deriveRescuedFlags(state.completedArcades), [state.completedArcades]);
  // Slot N = friend N = tape N (ACT_LINKS order): portrait when rescued, developed photo when only the Polaroid exists.
  const polaroidSlots = useMemo(
    () =>
      derivePolaroidSlots(rescuedFriends, {
        maya: isTapePhotoCaptured(state, ACT_LINKS[0]!.tapeId),
        leo: isTapePhotoCaptured(state, ACT_LINKS[1]!.tapeId),
        sam: isTapePhotoCaptured(state, ACT_LINKS[2]!.tapeId),
      }),
    [rescuedFriends, state.capturedPhotos],
  );
  const worldHudStrings = useMemo(() => ({ ...flow.hud, language }), [flow, language]);
  // Keep the array identity while its contents are unchanged: a fresh array each render would defeat the memoized WorldScene.
  const availableWorldTapesNext = ACT_LINKS.filter((link) => canCollectTape(state, link.tapeId)).map((link) => link.tapeId);
  const availableWorldTapesRef = useRef(availableWorldTapesNext);
  if (availableWorldTapesRef.current.join('|') !== availableWorldTapesNext.join('|')) availableWorldTapesRef.current = availableWorldTapesNext;
  const availableWorldTapes = availableWorldTapesRef.current;
  // Beacon target: first collectable tape in ACT_LINKS order. It only depends on collected tapes and won arcades, so it keeps its value between other updates.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const activeTapeId = useMemo(() => getActiveTapeId(state), [state.collectedTapes, state.completedArcades]);
  const availableWorldBox = canCollectSecretBox(state);
  const arcadeDone = state.completedArcades.length > 0;
  const journal = buildJournalModel(state, progressFor(session), language);
  const endings = localizeEndings(unlockedEndingIds(state), language);
  const secretMissing = isSecretEndingEligible(state)
    ? []
    : secretRequirementsMissing(state).map((requirement) => formatSecretRequirement(requirement, language));
  const memberTitle = memberTitleKey(state);
  const playSeconds = runSeconds(state);
  const objective = introActive
    ? language === 'es' ? 'Mira el televisor\u2026' : 'Watch the television\u2026'
    : formatObjective(state, objectiveLine(state, language), language);
  // Memoized like cabinetStatusLines: a fresh array each render would re-render the world overlay.
  // Every input is a field of `state`, `language` or `flow`.
  const notebookLines = useMemo(() => [
    state.collectedTapes.includes(FIRST_TAPE_ID) ? language === 'es' ? 'Maya no fue la última en salir. La cinta dice que fui yo quien cerró la puerta.' : 'Maya was not the last to leave. The tape says I was the one who locked the door.' : null,
    state.capturedPhotos.length > 0 ? language === 'es' ? `Polaroids reveladas: ${state.capturedPhotos.length}/3. Cada foto contradice la anterior.` : `Polaroids developed: ${state.capturedPhotos.length}/3. Each photo contradicts the last.` : null,
    state.searchedWorldProps.length > 0 ? language === 'es' ? `Muebles inspeccionados: ${state.searchedWorldProps.length}. Las notas nombran a Maya, Leo y Sam.` : `Furniture searched: ${state.searchedWorldProps.length}. The notes name Maya, Leo and Sam.` : null,
    ...state.worldTokenLoreSeen.map((tokenId) => flow.world.searchFeedback[tokenId]).filter((line): line is string => Boolean(line)),
  ].filter((line): line is string => line !== null), [state, language, flow]);

  /* ── Opening sequence: each phase owns its timer, so a phase change never cancels another phase ── */
  useEffect(() => {
    if (introPhase < 0 || introPhase >= 3) return undefined;
    const phase = introPhase as IntroPhaseIndex;
    const id = window.setTimeout(() => {
      setIntroPhase((current) => (current === phase ? ((phase + 1) as IntroPhase) : current));
    }, INTRO_PHASE_MS[phase]);
    return () => window.clearTimeout(id);
  }, [introPhase]);

  /* ── Reaching phase 3 saves the intro as complete ── */
  useEffect(() => {
    if (introPhase === 3 && !state.introCompleted) dispatch({ type: 'INTRO_COMPLETED' });
  }, [introPhase, state.introCompleted]);

  /* ── Sound for each opening phase ── */
  useEffect(() => {
    if (introPhase < 0 || introPhase >= 3 || mutedRef.current) return;
    const audio = introAudioRef.current;
    if (!audio) return;
    for (const cue of INTRO_CUES[introPhase as IntroPhaseIndex]) audio.play(cue, reducedRef.current);
  }, [introPhase]);

  /* ── When the opening ends, the world takes focus so WASD works after one Enter ── */
  useEffect(() => {
    if (wasIntro.current && !introActive) focusWorld();
    wasIntro.current = introActive;
  }, [introActive]);

  /* ── Persist the save ── */
  useEffect(() => {
    setSaveStatus('saving');
    saveGameState(state);
    setSaveStatus(resolveSaveStatus(JSON.stringify(state), () => window.localStorage.getItem(SAVE_KEY)));
  }, [state]);

  /* ── Notice auto-clear: every notice expires after NOTICE_MS. The timer restarts when the notice or its detail
        is replaced, and is cleared on replacement and on unmount. ── */
  useEffect(() => {
    if (!notice) {
      setNoticeDetail(null);
      return undefined;
    }
    if (notice !== 'arcadeAwakened' && notice !== 'worldSearch' && notice !== 'needTape' && notice !== 'tapeCollected' && notice !== 'arcadeLocked') setNoticeDetail(null);
    const timer = window.setTimeout(() => {
      setNotice(null);
      setNoticeDetail(null);
    }, NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice, noticeDetail]);

  /* ── FOR J. box notice (friend-dialogue 2.1). The box becomes available when the third arcade is won with all
        three Polaroids (canCollectSecretBox), not when ARCHIVE-09 plays. Only a false-to-true change of that value
        arms the notice, so loading a save where the box is already available never fires it. The notice is held
        until every panel is closed, because the winning arcade opens the memory card and a notice raised behind
        that dimmed modal would expire unseen. Collecting the box or resetting makes the value false and disarms it. ── */
  const boxAvailableRef = useRef(availableWorldBox);
  const [boxNoticePending, setBoxNoticePending] = useState(false);
  useEffect(() => {
    if (didUnlockSecretBox(boxAvailableRef.current, availableWorldBox)) setBoxNoticePending(true);
    if (!availableWorldBox) setBoxNoticePending(false);
    boxAvailableRef.current = availableWorldBox;
  }, [availableWorldBox]);
  useEffect(() => {
    if (!boxNoticePending || panelOpen || showPlayScreen) return;
    setBoxNoticePending(false);
    setNotice('tapeCollected');
    setNoticeDetail(flow.world.boxAppeared);
  }, [boxNoticePending, panelOpen, showPlayScreen, flow]);

  /* ── Space skips the opening ── */
  useEffect(() => {
    if (!introActive) return undefined;
    function skip(event: KeyboardEvent) {
      if (event.code !== 'Space') return;
      event.preventDefault();
      skipIntro();
    }
    window.addEventListener('keydown', skip);
    return () => window.removeEventListener('keydown', skip);
  }, [introActive]);

  /* ── Escape closes panels. The VHS deck handles its own keys once a tape is loaded. ── */
  useEffect(() => {
    if (!stationOpen) return undefined;
    if (station === 'vhs' && deckTape) return undefined;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closePanel();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stationOpen, station, deckTape, archiveRestored]);

  /* ── Focus: dialogs focus their first control, and closing a dialog returns focus to the world ── */
  useEffect(() => {
    if (stationOpen) {
      // The VHS shelf, the deck and the cabinets focus their own controls.
      if (station !== 'vhs' && station !== 'arcade') {
        const first = dialogRef.current?.querySelector<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        (first ?? dialogRef.current)?.focus();
      }
    } else if (wasOpen.current) {
      focusWorld();
    }
    wasOpen.current = stationOpen;
  }, [stationOpen, station]);

  /* ── URL ?reset=1 starts a clean run immediately ── */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('reset') !== '1') return;
    doReset();
    window.history.replaceState({}, document.title, window.location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ─────────── actions ─────────── */

  function focusWorld() {
    shellRef.current?.querySelector<HTMLElement>('.world-wrapper')?.focus({ preventScroll: true });
  }

  /**
   * Cancels any pending hand-gesture timer and closes its AudioContext. Every path that forces `handAction`
   * back to 'idle' outside of `triggerHand`'s own timeout (closing a panel, an arcade win/loss, a reset)
   * calls this first, so a still-running pickup/search/VCR gesture can never fire its own stale 'idle' reset
   * later and fight the next interaction's animation or audio.
   */
  function clearHandTimer(): void {
    if (handTimerRef.current) {
      window.clearTimeout(handTimerRef.current);
      handTimerRef.current = null;
    }
    if (handAudioRef.current) {
      handAudioRef.current.close();
      handAudioRef.current = null;
    }
  }

  function triggerHand(action: Exclude<WorldHandAction, 'idle'>, duration = 450): void {
    // Clear any pending hand timer first: rapid pickups (e.g. two tokens in a row) must not stack timers,
    // keep old AudioContexts alive, or fight over `handAction`/`idle` resets on the main thread.
    clearHandTimer();
    setHandAction(action);
    setHandNonce((value) => value + 1);
    const audio = createActionAudio();
    handAudioRef.current = audio;
    if (!muted) {
      audio.play(
        action === 'coin' ? 'coin'
        : action === 'search' ? 'clunk'
        : action === 'tape-pickup' ? 'tape-pickup'
        : action === 'token-pickup' ? 'tape-pickup'
        : 'vcr',
      );
    }
    const coinDropTimer = action === 'coin' && !muted && !reducedDistortion
      ? window.setTimeout(() => audio.play('coin-drop'), 420)
      : null;
    handTimerRef.current = window.setTimeout(() => {
      if (coinDropTimer !== null) window.clearTimeout(coinDropTimer);
      audio.close();
      if (handAudioRef.current === audio) handAudioRef.current = null;
      handTimerRef.current = null;
      setHandAction('idle');
    }, reducedDistortion ? 0 : duration);
  }

  useEffect(() => clearHandTimer, []);

  function skipIntro() {
    dispatch({ type: 'INTRO_COMPLETED' });
    setIntroPhase(3);
    window.setTimeout(focusWorld, 0);
  }

  /** The PLAY click is a user gesture, so the audio context can start here. */
  function handlePlayScreen() {
    updatePreferences({ muted: false });
    const audio = introAudioRef.current ?? createIntroAudio();
    introAudioRef.current = audio;
    audio.unlock();
    // Start downloading the world chunk now; it loads while the opening plays. Failures surface through React.lazy later.
    void loadWorldScene().catch(() => undefined);
    dispatch({ type: 'RUN_STARTED', at: Date.now() });
    setIntroPhase(0);
  }

  /** Forces every VHS/VCR and zoom flag back to a safe, closed state. Used by the entry/exit guards below. */
  function resetVhsFlow(): void {
    clearHandTimer();
    setHandAction('idle');
    setZoomPhase(null);
    setZoomTarget(null);
    setDeckTape(null);
    setStation(null);
    pendingTapeRef.current = null;
    exitStationRef.current = null;
    window.setTimeout(focusWorld, 0);
  }

  function beginVhsEntry(tape: TapeDefinition | null): void {
    if (!tape) return;
    try {
      pendingTapeRef.current = tape;
      setDeckTape(null);
      setStation(null);
      triggerHand('vcr', 650);
      setZoomTarget('vhs');
      setZoomPhase('entering');
      if (vhsTimerRef.current) clearTimeout(vhsTimerRef.current);
      vhsTimerRef.current = window.setTimeout(completeVhsEntry, reducedDistortion ? 250 : 650);
    } catch (error) {
      console.error('Opening the VCR failed; closing it instead of leaving the view stuck mid-zoom.', error);
      resetVhsFlow();
    }
  }

  function completeVhsEntry(): void {
    try {
      if (vhsTimerRef.current) {
        clearTimeout(vhsTimerRef.current);
        vhsTimerRef.current = null;
      }
      const tape = pendingTapeRef.current;
      pendingTapeRef.current = null;
      if (!tape) return;
      setDeckTape(tape);
      setStation('vhs');
      setZoomPhase('held');
    } catch (error) {
      console.error('Finishing the VCR zoom failed; closing it instead of leaving the view stuck.', error);
      resetVhsFlow();
    }
  }

  function beginVhsExit(nextStation: Panel = null): void {
    exitStationRef.current = nextStation;
    setDeckTape(null);
    setStation(null);
    setZoomPhase('exiting');
    if (vhsExitTimerRef.current) clearTimeout(vhsExitTimerRef.current);
    vhsExitTimerRef.current = window.setTimeout(completeVhsExit, reducedDistortion ? 250 : 750);
  }

  function completeVhsExit(): void {
    if (vhsExitTimerRef.current) {
      clearTimeout(vhsExitTimerRef.current);
      vhsExitTimerRef.current = null;
    }
    const nextStation = exitStationRef.current;
    exitStationRef.current = null;
    setZoomPhase(null);
    setZoomTarget(null);
    setStation(nextStation);
    window.setTimeout(focusWorld, 0);
  }

  function closePanel() {
    // Closing a panel (Escape or any [Close] button) must always end with station = null, handAction =
    // 'idle' and focus back on the world. If anything above throws, the catch below forces exactly that
    // instead of leaving the modal, the zoom or the hand gesture stuck.
    try {
      if (station === 'vhs' && zoomPhase === 'held') {
        const nextStation = deckTape?.id === MEMORY_ID && archiveRestored ? 'ending' : null;
        triggerHand('vcr-eject', 650);
        setZoomTarget('vhs');
        beginVhsExit(nextStation);
        return;
      }
      setZoomPhase(null);
      setZoomTarget(null);
      setPendingArcadeGameId(null);
      clearHandTimer();
      setHandAction('idle');
      setStation(null);
      focusWorld();
      window.setTimeout(focusWorld, 0);
    } catch (error) {
      console.error('Closing the panel failed; forcing the world back to capturePending anyway.', error);
      resetVhsFlow();
    }
  }

  /** The TV opens a menu of tapes already collected from the room; collecting always happens in the world. */
  function handleArcadeInspectLatest(kind: 'snake' | 'maze' | 'frequency'): void {
    const gameId = kind === 'snake' ? SNAKE_GAME_ID : kind === 'maze' ? SHADOW_FIGHT_GAME_ID : DEAD_FREQUENCY_GAME_ID;
    const link = ACT_LINKS.find((entry) => entry.gameId === gameId);
    if (!link || !unlockedGames.includes(gameId)) {
      setNotice('arcadeLocked');
      const rescue = rescueStatuses.find((entry) => entry.gameId === gameId);
      setNoticeDetail(rescue?.status === 'locked' ? cabinetStatusLabel(rescue, language) : flow.arcade.lockedBy(link ? link.act : 3));
      window.setTimeout(focusWorld, 0);
      return;
    }
    if (state.arcadeTokens < 1) {
      setNotice('arcadeLocked');
      setNoticeDetail(flow.arcade.noTokens);
      window.setTimeout(focusWorld, 0);
      return;
    }
    // E on an unlocked cabinet with a token opens the pre-game menu. Nothing is spent until Start.
    setMenuRetry(false);
    setMenuGameId(gameId);
  }

  /**
   * A lost run is over (the failure screen finished or its Continue button was pressed). `ARCADE_FAILED` was already
   * dispatched and spent nothing. Close the game and show the cabinet menu in retry mode instead of replaying at once.
   */
  function requestRetry(gameId: string): void {
    if (arcadeTimerRef.current) clearTimeout(arcadeTimerRef.current);
    clearHandTimer();
    setHandAction('idle');
    setPendingArcadeGameId(null);
    setZoomPhase(null);
    setZoomTarget(null);
    setStation(null);
    setMenuRetry(true);
    setMenuGameId(gameId);
  }

  /** START or RETRY in the cabinet menu: the same launch flow (and token spend) that E used to run directly. */
  function startFromMenu(): void {
    const gameId = menuOpenGameId;
    setMenuGameId(null);
    setMenuRetry(false);
    if (gameId === null) return;
    if (state.arcadeTokens < 1) {
      setNotice('arcadeLocked');
      setNoticeDetail(flow.arcade.noTokens);
      window.setTimeout(focusWorld, 0);
      return;
    }
    startArcade(gameId);
  }

  /** Back or Escape in the cabinet menu: nothing is spent, and the world takes input and focus again. */
  function closeCabinetMenu(): void {
    setMenuGameId(null);
    setMenuRetry(false);
    focusWorld();
    window.setTimeout(focusWorld, 0);
  }
  function interactLatest(next: StationId) {
    if (next === 'arcade') {
      if (unlockedGames.length === 0) {
        setNotice('arcadeLocked');
        setNoticeDetail(null);
        return;
      }
      setStation('arcade');
      return;
    }
    if (deckOptions(state).length === 0) {
      setNotice('needTape');
      const nextTape = ACT_LINKS.find((link) => canCollectTape(state, link.tapeId));
      setNoticeDetail(nextTape ? flow.shelf.tapeLocation(nextTape.act) : flow.shelf.noTapeReady);
      return;
    }
    setDeckTape(null);
    setStation('vhs');
  }

  function pickDeckOption(option: DeckOption) {
    switch (option.kind) {
      case 'archive':
        dispatch({ type: 'MEMORY_RESTORED', memoryId: MEMORY_ID });
        setNotice('archiveLoaded');
        beginVhsEntry(ARCHIVE_TAPE);
        return;
      case 'insert':
      case 'replay':
        beginVhsEntry(tapeById(option.tapeId));
        return;
    }
  }

  function handleDetection(detection: ClueDetection) {
    if (isPerfectTrackingDetection(detection)) {
      setSession(recordPerfectTracking);
      return;
    }
    const clueEvent = clueEventFor(detection);
    dispatch(clueEvent);
    const linkedGameId = ACT_LINKS.find((link) => link.tapeId === detection.tapeId)?.gameId;
    const unlockedByClue = linkedGameId !== undefined && !canUnlockArcade(state, linkedGameId) && canUnlockArcade(gameReducer(state, clueEvent), linkedGameId);
    if (detection.tapeId === FIRST_TAPE_ID && detection.clueId === FIRST_CLUE_ID) {
      dispatch({ type: 'CALENDAR_SHIFTED', date: '31-09-98' });
      setNotice('calendarShifted');
    } else {
      setNotice('clueConfirmed');
    }
    // Polaroid already stored: this clue is the second half, so tell the player the cabinet is open now.
    if (unlockedByClue && linkedGameId) {
      setNotice('arcadeAwakened');
      setNoticeDetail(arcadeAwakenedNotice(linkedGameId, language));
    }
  }

  function handlePhotoCaptured(tapeId: string, photoId: string) {
    const gameId = ACT_LINKS.find((link) => link.tapeId === tapeId)?.gameId;
    const event = { type: 'PHOTO_CAPTURED' as const, tapeId, photoId };
    dispatch(event);
    // Only claim the cabinet woke up when the unlock is real. A Polaroid taken before the clue stays pending
    // until handleDetection records the clue, which announces the unlock.
    if (gameId && canUnlockArcade(gameReducer(state, event), gameId)) {
      setNotice('arcadeAwakened');
      setNoticeDetail(arcadeAwakenedNotice(gameId, language));
    }
  }

  function handleWorldPropInteractLatest(propId: string) {
    // Defense in depth (task 39.1): a token pickup, a tape pickup or the FOR J. box must never leave the
    // hand gesture, the save dispatch or the notice half-applied. Any unexpected throw here (a malformed
    // save, a reducer edge case) is caught, the hand/notice state is forced back to idle, and the world
    // stays fully playable instead of freezing mid-interaction.
    try {
      const physicalTapeIds: readonly string[] = [FIRST_TAPE_ID, SECOND_TAPE_ID, THIRD_TAPE_ID];
      if (physicalTapeIds.includes(propId)) {
        const event = { type: 'TAPE_COLLECTED' as const, tapeId: propId };
        if (gameReducer(state, event) === state) return;
        dispatch(event);
        triggerHand('tape-pickup', 450);
        setNotice('tapeCollected');
        setNoticeDetail(flow.world.tapePickup[propId] ?? (language === 'es' ? 'Cinta recuperada del estante.' : 'Tape picked up from the shelf.'));
        return;
      }
      if (propId === SECRET_BOX_ID) {
        const event = { type: 'SECRET_BOX_COLLECTED' as const, boxId: SECRET_BOX_ID };
        if (gameReducer(state, event) === state) return;
        dispatch(event);
        triggerHand('tape-pickup', 450);
        setNotice('boxCollected');
        return;
      }
      const isToken = propId.startsWith('token-');
      const event = isToken
        ? { type: 'WORLD_TOKEN_COLLECTED' as const, tokenId: propId }
        : { type: 'WORLD_PROP_SEARCHED' as const, propId };
      if (isToken && (pickedTokensRef.current.has(propId) || state.collectedWorldTokens.includes(propId))) return;
      if (gameReducer(state, event) === state) return;
      // A second F press in the same frame still sees the pre-dispatch `state`; the ref makes it a no-op (no second hand gesture or notice).
      if (isToken) pickedTokensRef.current.add(propId);
      dispatch(event);
      // Picking up a brass token is a fast, non-blocking gesture: it never touches pointer lock, zoom or focus.
      triggerHand(isToken ? 'token-pickup' : 'search', isToken ? 400 : 450);
      setNotice('worldSearch');
      const key = propId;
      setNoticeDetail(flow.world.searchFeedback[key] ?? (language === 'es' ? 'Encontraste algo bajo el polvo.' : 'You found something under the dust.'));
    } catch (error) {
      console.error('World prop interaction failed; resetting the hand gesture so input stays responsive.', error);
      clearHandTimer();
      setHandAction('idle');
    }
  }

  /* ── Stable world callbacks (arcade-input-and-frame-pacing 12.1). The three handlers above read many values that
        change every render (state, language, derived lists, timers), so each is reached through a ref that always
        holds the handler from the latest render. The useCallback wrappers never change identity, which lets the
        memoized WorldScene skip renders, and a call always runs the newest closure, so nothing is stale. ── */
  const interactRef = useRef(interactLatest);
  const arcadeInspectRef = useRef(handleArcadeInspectLatest);
  const worldPropInteractRef = useRef(handleWorldPropInteractLatest);
  interactRef.current = interactLatest;
  arcadeInspectRef.current = handleArcadeInspectLatest;
  worldPropInteractRef.current = handleWorldPropInteractLatest;
  const interact = useCallback((next: StationId) => interactRef.current(next), []);
  const handleArcadeInspect = useCallback((kind: 'snake' | 'maze' | 'frequency'): void => arcadeInspectRef.current(kind), []);
  const handleWorldPropInteract = useCallback((propId: string) => worldPropInteractRef.current(propId), []);

  function captureEvidence(detection: ClueDetection, image: string) {
    setEvidence((current) => ({ ...current, [`${detection.tapeId}:${detection.clueId}`]: image }));
  }

  function startArcade(gameId: string) {
    setPendingArcadeGameId(gameId);
    setStation(null);
    setZoomTarget('arcade');
    setZoomPhase('entering');
    triggerHand('coin', 650);
    dispatch({ type: 'ARCADE_STARTED', gameId });
    if (arcadeTimerRef.current) clearTimeout(arcadeTimerRef.current);
    arcadeTimerRef.current = window.setTimeout(() => {
      clearHandTimer();
      setHandAction('idle');
      setZoomPhase('held');
      setStation('arcade');
    }, reducedDistortion ? 250 : 650);
  }

  function loseArcade(gameId: string) {
    dispatch({ type: 'ARCADE_FAILED', gameId });
    setNotice('arcadeFailed');
  }

  function winArcade(gameId: string, score: number) {
    const firstWin = !state.completedArcades.includes(gameId);
    dispatch({ type: 'ARCADE_WON', gameId, score });
    // A win clears whatever transient notice is showing (for example "switched on by itself"); the win's own
    // feedback is the memory card below, so no new notice is raised here.
    setNotice(null);
    setNoticeDetail(null);
    if (!firstWin) {
      setPendingArcadeGameId(null);
      setZoomPhase(null);
      setZoomTarget(null);
      clearHandTimer();
      setHandAction('idle');
      setStation(null);
      window.setTimeout(focusWorld, 0);
      return;
    }
    setMemoryMachine(cabinetLabel(gameId, language));
    setPendingArcadeGameId(null);
    setZoomPhase(null);
    setZoomTarget(null);
    clearHandTimer();
    setHandAction('idle');
    setStation('memory');
  }

  /**
   * Records the choice and the run's end time. Task 42.1: the chosen ending's full-screen CRT cinematic
   * starts the instant this dispatches (chosenId !== null is enough for EndingScreen to switch away from
   * the choice list on its own), with no separate in-room 3D beat and no extra step to replay a tape.
   */
  function chooseEnding(id: EndingSceneId) {
    const endingId: EndingId = id;
    if (!canChooseEnding(state, endingId)) return;
    dispatch({ type: 'RUN_FINISHED', at: Date.now() });
    dispatch({ type: 'ENDING_CHOSEN', endingId });
  }

  function openEnding() {
    if (!archiveRestored) {
      setNotice('endingLocked');
      return;
    }
    setDrawerOpen(false);
    setStation('ending');
  }

  function openCredential() {
    if (state.chosenEnding !== null) setStation('member');
  }

  function handlePowerOff() {
    setShutdownActive(true);
  }

  function onShutdownDone() {
    setShutdownActive(false);
    doReset();
  }

  function doReset() {
    try {
      window.localStorage.removeItem(SAVE_KEY);
    } catch {
      // Storage may be unavailable.
    }
    introAudioRef.current?.close();
    introAudioRef.current = null;
    dispatch({ type: 'RESET_DEMO' });
    setSession(EMPTY_SESSION);
    setEvidence({});
    setDeckTape(null);
    setStation(null);
    setDrawerOpen(false);
    setIntroPhase(-1);
    setResetArmed(false);
    if (vhsTimerRef.current) clearTimeout(vhsTimerRef.current);
    if (vhsExitTimerRef.current) clearTimeout(vhsExitTimerRef.current);
    if (arcadeTimerRef.current) clearTimeout(arcadeTimerRef.current);
    clearHandTimer();
    pickedTokensRef.current.clear();
    setZoomTarget(null);
    setHandAction('idle');
    setPendingArcadeGameId(null);
    setMenuGameId(null);
    setMenuRetry(false);
    pendingTapeRef.current = null;
    exitStationRef.current = null;
    setNotice('reset');
  }

  const dialogTitle =
    station === 'vhs' ? shell.deck.title
    // Pressing E on one specific cabinet (pendingArcadeGameId) opens that game directly: the dialog
    // name follows it, so it never reads the generic picker heading while no picker is shown.
    : station === 'arcade' ? (pendingArcadeGameId ? cabinetLabel(pendingArcadeGameId, language) : flow.arcade.heading)
    : station === 'memory' ? (language === 'es' ? 'Recuerdo desbloqueado' : 'Memory unlocked')
    : station === 'member' ? (language === 'es' ? 'Credencial de socio' : 'Member card')
    : shell.progress.openEnding;

  return (
    <main className="game-shell" ref={shellRef}>
      {showPlayScreen && (
        <PlayScreen
          language={language}
          reducedDistortion={reducedDistortion}
          onPlay={handlePlayScreen}
          onLanguageChange={(nextLanguage) => updatePreferences({ language: nextLanguage, languageExplicit: true })}
        />
      )}

      {!showPlayScreen && (
        <div className={`world-viewport${zoomPhase ? ` world-viewport--${zoomPhase}` : ''}${zoomTarget ? ` world-viewport--target-${zoomTarget}` : ''}${reducedDistortion ? ' world-viewport--reduced' : ''}`}>
          <Suspense fallback={<div className="world-loading" data-testid="world-loading" aria-busy="true" />}>
          <WorldScene inputEnabled={!panelOpen} hudTopSlot={hudTopSlot} hudBottomSlot={hudBottomSlot} memoryShifted={arcadeDone} onInspect={interact} onArcadeInspect={handleArcadeInspect} onWorldPropInteract={handleWorldPropInteract} collectedWorldTokens={state.collectedWorldTokens} availableWorldTapes={availableWorldTapes} availableWorldBox={availableWorldBox} activeTapeId={activeTapeId} handAction={handAction} handNonce={handNonce} reducedDistortion={reducedDistortion} language={language} hudStrings={worldHudStrings} notebookLines={notebookLines} cabinetStatusLines={cabinetStatusLines} rescuedFriends={rescuedFriends} />
          </Suspense>
        </div>
      )}

      {introActive && !showPlayScreen && (
        <IntroSequence phase={introPhase as IntroPhaseIndex} language={language} reducedDistortion={reducedDistortion} onSkip={skipIntro} />
      )}

      {!showPlayScreen && (
        <div className="hud-top-left">
          <InventoryStrip language={language} tapeIds={state.collectedTapes.filter((id) => id !== MEMORY_ID)} arcadeTokens={state.arcadeTokens} forJBoxCollected={state.collectedSecrets.includes(SECRET_BOX_ID)} />
          <div className="operator-badge" aria-label={flow.operator.cover}>
            <span>{flow.operator.cover}</span>
            <small>{flow.operator.role}</small>
          </div>
        </div>
      )}

      {!showPlayScreen && (
        <div className="run-actions" translate="no">
          {archiveRestored && (
            <button type="button" className="run-actions__endings" onClick={openEnding}>
              {flow.hud.endings}
            </button>
          )}
          {state.chosenEnding !== null && station === null && (
            <>
              <button type="button" onClick={openCredential}>
                {flow.hud.credential}
              </button>
              <button type="button" onClick={handlePowerOff}>
                {flow.hud.power}
              </button>
            </>
          )}
          {resetArmed ? (
            <div className="run-actions__confirm">
              <span>{flow.hud.resetAsk}</span>
              <button type="button" onClick={doReset}>
                {flow.hud.resetYes}
              </button>
              <button type="button" className="secondary" onClick={() => setResetArmed(false)}>
                {flow.hud.resetNo}
              </button>
            </div>
          ) : (
            <button type="button" className="run-actions__reset" onClick={() => setResetArmed(true)}>
              {flow.hud.reset}
            </button>
          )}
        </div>
      )}

      {!showPlayScreen && (
        <div className="hud-stack hud-stack--top" data-hud-stack="top" ref={setHudTopSlot}>
          <div className="hud-objective" role="status" translate="no">
            {objective}
          </div>
        </div>
      )}

      {(!showPlayScreen || notice) && (
        <div className="hud-stack hud-stack--bottom" data-hud-stack="bottom" ref={setHudBottomSlot}>
          {notice && (
            <div className="hud-status" role="status">
              {noticeDetail ?? shell.notices[notice]}
            </div>
          )}
        </div>
      )}

      {!showPlayScreen && (
        <div className="hud-drawer">
          <button
            type="button"
            className="secondary"
            aria-expanded={drawerOpen}
            aria-controls="hud-drawer-body"
            onClick={() => setDrawerOpen((open) => !open)}
          >
            {drawerOpen ? (language === 'es' ? 'Cerrar men\u00fa' : 'Close menu') : language === 'es' ? 'Men\u00fa' : 'Menu'}
          </button>
          <div id="hud-drawer-body" className="hud-drawer-body" hidden={!drawerOpen}>
            <SaveIndicator status={saveStatus} language={language} />
            <AccessibilitySettings preferences={preferences} onChange={updatePreferences} />
            <button type="button" className="secondary" onClick={openEnding}>
              {shell.progress.openEnding}
            </button>
            <button type="button" className="secondary" onClick={() => setResetArmed(true)}>
              {shell.progress.reset}
            </button>
            <MemoryJournal
              language={language}
              entries={journal.entries}
              totalEntries={journal.totalEntries}
              atmosphere={journal.atmosphere}
              evidence={evidence}
            />
          </div>
        </div>
      )}

      {stationOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closePanel();
          }}
        >
          <div className="modal-dialog" role="dialog" aria-modal="true" aria-label={dialogTitle} ref={dialogRef} tabIndex={-1} translate="no">
            {station === 'vhs' && deckTape && (
              <VhsPlayerBoundary
                key={deckTape.id}
                tape={deckTape}
                language={language}
                reducedDistortion={reducedDistortion}
                muted={muted}
                onMutedChange={(value) => updatePreferences({ muted: value })}
                onClueDetected={handleDetection}
                onEvidenceCaptured={captureEvidence}
                onPhotoCaptured={handlePhotoCaptured}
                {...captureOutlook(state, deckTape.id, language)}
                onClose={closePanel}
              />
            )}
            {station === 'vhs' && !deckTape && (
              <TapeShelf
                language={language}
                options={deckOptions(state)}
                capturedPhotos={state.capturedPhotos}
                onPick={pickDeckOption}
                onClose={closePanel}
              />
            )}
            {station === 'arcade' && (
              <ArcadeCabinets
                language={language}
                unlocked={unlockedGames}
                completed={state.completedArcades}
                statuses={rescueStatuses}
                arcadeTokens={state.arcadeTokens}
                arcadeFailures={state.arcadeFailures}
                autoStartGameId={pendingArcadeGameId}
                onStart={startArcade}
                allowSimulation={SHOW_DEV_TOOLS}
                reducedDistortion={reducedDistortion}
                muted={muted}
                onWin={winArcade}
                onLose={loseArcade}
                onRetryRequested={requestRetry}
                onClose={closePanel}
              />
            )}
            {station === 'memory' && (
              <MemoryUnlockedCard language={language} machine={memoryMachine} reducedDistortion={reducedDistortion} muted={muted} onClose={closePanel} />
            )}
            {station === 'ending' && archiveRestored && state.chosenEnding === null && (
              <EndingScreen
                language={language}
                reducedDistortion={reducedDistortion}
                muted={muted}
                endings={endings}
                chosenId={state.chosenEnding}
                secretMissing={secretMissing}
                onChosen={chooseEnding}
                memberTitleKey={memberTitle}
                polaroidCount={state.capturedPhotos.length}
                arcadeCount={state.completedArcades.length}
                polaroidSlots={polaroidSlots}
                playSeconds={playSeconds}
                onPower={handlePowerOff}
                onRestart={() => {
                  closePanel();
                  setResetArmed(true);
                }}
              />
            )}
            {station === 'member' && state.chosenEnding !== null && (
              <MemberCard
                language={language}
                titleKey={memberTitle}
                polaroidCount={state.capturedPhotos.length}
                arcadeCount={state.completedArcades.length}
                polaroidSlots={polaroidSlots}
                playSeconds={playSeconds}
                onPower={handlePowerOff}
                onClose={closePanel}
              />
            )}
          </div>
        </div>
      )}

      {station === 'ending' && archiveRestored && state.chosenEnding !== null && (
        // Task 42.1/42.2: the moment a final is chosen, its CRT cinematic takes the whole screen (instead
        // of sitting inside the size-limited station modal, and with no separate in-room 3D beat first),
        // then chains straight into the operator/member card and the restart button in that same screen.
        <EndingScreen
          language={language}
          reducedDistortion={reducedDistortion}
          muted={muted}
          endings={endings}
          chosenId={state.chosenEnding}
          secretMissing={secretMissing}
          onChosen={chooseEnding}
          memberTitleKey={memberTitle}
          polaroidCount={state.capturedPhotos.length}
          arcadeCount={state.completedArcades.length}
          polaroidSlots={polaroidSlots}
          playSeconds={playSeconds}
          onPower={handlePowerOff}
          onRestart={() => {
            closePanel();
            setResetArmed(true);
          }}
        />
      )}

      {menuOpenGameId !== null && !stationOpen && (
        <CabinetMenu
          key={menuOpenGameId}
          language={language}
          kind={arcadeKindForGame(menuOpenGameId)}
          title={cabinetLabel(menuOpenGameId, language)}
          friend={friendForGame(menuOpenGameId) ?? ''}
          statusLabel={cabinetStatusLines[menuOpenGameId] ?? ''}
          tokens={state.arcadeTokens}
          retry={menuRetry}
          reducedDistortion={reducedDistortion}
          onStart={startFromMenu}
          onBack={closeCabinetMenu}
        />
      )}

      {shutdownActive && <CrtShutdown reducedDistortion={reducedDistortion} onDone={onShutdownDone} />}

      {SHOW_DEV_TOOLS && (
        <>
          <button type="button" className="dev-toggle" aria-expanded={devOpen} onClick={() => setDevOpen((open) => !open)}>
            {'\u2699 Dev'}
          </button>
          {devOpen && (
            <div className="dev-drawer">
              <DemoControls
                language={language}
                session={session}
                nextGameId={unlockedGames.find((id) => !state.completedArcades.includes(id)) ?? null}
                onWinNext={() => {
                  const next = unlockedGames.find((id) => !state.completedArcades.includes(id));
                  if (next) winArcade(next, DEMO_ARCADE_SCORE);
                }}
                onToggleSecret={(secretId) => setSession((current) => toggleMinigameSecret(current, secretId))}
                onResetSession={() => setSession(EMPTY_SESSION)}
              />
            </div>
          )}
        </>
      )}
    </main>
  );
}
