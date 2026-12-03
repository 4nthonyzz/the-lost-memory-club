import { Component, memo, useCallback, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import type { EndingId, StationId, WorldTapeId } from '../core/contracts';
import { createWorldAudio } from './audio/engineFactory';
import { SILENT_TRACK, type WorldAudioEngine } from './audio/worldAudio';
import { FrameSamplerHost } from './controller/useFrameSampler';
import { usePlayerRig } from './controller/usePlayerRig';
import { useWorldInput, type WorldInput } from './controller/useWorldInput';
import { WebglFallback } from './overlay/WebglFallback';
import { WorldOverlay, type WorldHudStrings } from './overlay/WorldOverlay';
import {
  initialPropState,
  reduceCardPage,
  reduceCloseCard,
  reduceFriendInteract,
  reducePropInteract,
  isTurntableCard,
  reduceTargetChange,
  type PropState,
} from './logic/propState';
import type { CardPage } from './logic/archiveDocuments';
import type { CardScroll } from './logic/inputState';
import { localizeWorldLabel } from './logic/worldStrings';
import { INTERACTABLE_DEFS } from './layout/roomLayout';
import { filterVisibleInteractables } from './logic/interactableVisibility';
import type { Aabb, ArcadeGameKind, FriendId, FriendTargetDef, InteractionTarget, InteractableDef, PropInteractableId, RescuedFriends, Vec2 } from './worldTypes';
import { friendColliders, friendTargets } from './layout/friends';
import { Effects } from './scene/Effects';
import { countLampsOn } from './scene/lampCoupling';
import { Lighting } from './scene/Lighting';
import { DESK_LAMPS } from './scene/modelDetail';
import { Props } from './scene/Props';
import { Room } from './scene/Room';
import { Stations } from './scene/Stations';
import { WorldCanvas } from './scene/WorldCanvas';
import { FirstPersonHand, type HandAction } from './scene/FirstPersonHand';
import { EndingCinematic } from './scene/EndingCinematic';

/** Hoisted so the lamp lookup does not allocate a new array every render. */
const DESK_LAMP_IDS = DESK_LAMPS.map((l) => l.id);

export interface WorldSceneProps {
  onInspect: (station: StationId) => void;
  onArcadeInspect?: (game: ArcadeGameKind) => void;
  onWorldPropInteract?: (id: PropInteractableId) => void;
  collectedWorldTokens?: readonly string[];
  availableWorldTapes?: readonly string[];
  availableWorldBox?: boolean;
  /** The tape the beacon points at (first collectable tape in act order), or null for none. Derived by the App. Absent behaves as null. */
  activeTapeId?: WorldTapeId | null;
  handAction?: HandAction;
  handNonce?: number;
  reducedDistortion?: boolean;
  language?: 'en' | 'es';
  hudStrings?: WorldHudStrings;
  notebookLines?: readonly string[];
  /** Rescue-status line per arcade game id, supplied by the App in the active language. Absent shows no line. */
  cabinetStatusLines?: Readonly<Record<string, string>>;
  /** Rescued friends, derived by the App. Absent means nobody is rescued. Shown figures are solid. */
  rescuedFriends?: RescuedFriends;
  endingCinematic?: EndingId;
  onEndingCinematicDone?: () => void;
  memoryShifted: boolean;
  /** Optional. Absent behaves as before. When supplied, false suspends world input. */
  inputEnabled?: boolean;
  /** Optional top-centre HUD stack container owned by the host. The overlay portals its top items into it. */
  hudTopSlot?: HTMLElement | null;
  /** Optional bottom-centre HUD stack container owned by the host. The overlay portals its prompt and messages into it. */
  hudBottomSlot?: HTMLElement | null;
}

/** Delay before a lost WebGL context without restore switches to the fallback. */
const CONTEXT_RESTORE_TIMEOUT_MS = 3000;

/** Pixels per ArrowUp / ArrowDown press while a card is open. */
const CARD_LINE_SCROLL_PX = 48;
/** Overlap kept between pages when PageUp / PageDown scroll the card. */
const CARD_PAGE_OVERLAP_PX = 32;

function hasWebgl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Runs inside the Canvas (R3F context): player rig and WebGL context-loss watch. */
function PlayerRigHost({
  input,
  getTargetRef,
  onTargetChange,
  memoryShifted,
  getCardAnchor,
  onCardAutoClose,
  onContextLost,
  onContextRestored,
  interactables,
  extraColliders,
  friendTargetList,
}: {
  input: WorldInput;
  getTargetRef: { current: () => InteractionTarget | null };
  onTargetChange: (target: InteractionTarget | null) => void;
  memoryShifted: boolean;
  getCardAnchor: () => Vec2 | null;
  onCardAutoClose: () => void;
  onContextLost: () => void;
  onContextRestored: () => void;
  interactables: readonly InteractableDef[];
  extraColliders: readonly Aabb[];
  friendTargetList: readonly FriendTargetDef[];
}) {
  const rig = usePlayerRig({
    heldKeysRef: input.heldKeysRef,
    consumeMouseDelta: input.consumeMouseDelta,
    readMouseDeltaInto: input.readMouseDeltaInto,
    clearEpochRef: input.clearEpochRef,
    getMode: input.getMode,
    onTargetChange,
    memoryShifted,
    getCardAnchor,
    onCardAutoClose,
    interactables,
    extraColliders,
    friendTargets: friendTargetList,
  });
  getTargetRef.current = rig.getTarget;

  const domElement = useThree((s) => s.gl.domElement);
  useEffect(() => {
    const lost = (e: Event) => {
      e.preventDefault(); // allows the browser to restore the context
      onContextLost();
    };
    domElement.addEventListener('webglcontextlost', lost);
    domElement.addEventListener('webglcontextrestored', onContextRestored);
    return () => {
      domElement.removeEventListener('webglcontextlost', lost);
      domElement.removeEventListener('webglcontextrestored', onContextRestored);
    };
  }, [domElement, onContextLost, onContextRestored]);

  return null;
}

type GetAudio = () => WorldAudioEngine;

/**
 * One audio engine per WorldScene mount. It is created lazily (never during render, never before an effect or event
 * handler asks for it) and disposed on unmount. The ref is cleared on cleanup, so React StrictMode's simulated
 * unmount / remount gets a fresh engine instead of a disposed one.
 */
function useWorldAudioEngine(): GetAudio {
  const ref = useRef<WorldAudioEngine | null>(null);
  const get = useCallback<GetAudio>(() => {
    if (ref.current === null) ref.current = createWorldAudio();
    return ref.current;
  }, []);
  useEffect(
    () => () => {
      ref.current?.dispose();
      ref.current = null;
    },
    [],
  );
  return get;
}

/** Plays the SFX of a station request. The arcade coin also sounds when the App then shows its lock message (the coin is rejected). */
function playStationSfx(audio: WorldAudioEngine, id: StationId): void {
  if (id === 'vhs') audio.playVhsInsertSfx();
  else if (id === 'arcade') audio.playArcadeCoinSfx();
}

function WorldInteractive({
  onInspect,
  onArcadeInspect,
  onWorldPropInteract,
  memoryShifted,
  inputEnabled,
  collectedWorldTokens,
  availableWorldTapes,
  availableWorldBox,
  activeTapeId,
  handAction,
  handNonce,
  reducedDistortion,
  language,
  hudStrings,
  notebookLines,
  cabinetStatusLines,
  rescuedFriends,
  endingCinematic,
  onEndingCinematicDone,
  hudTopSlot,
  hudBottomSlot,
  onFail,
  getAudio,
}: WorldSceneProps & { onFail: () => void; getAudio: GetAudio }) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const getTargetRef = useRef<() => InteractionTarget | null>(() => null);
  const [target, setTarget] = useState<InteractionTarget | null>(null);
  // World-local prop state: lamp on/off and the latest prop message. Session-only, never persisted.
  const [propState, setPropState] = useState<PropState>(initialPropState);
  // Audio is a side effect only: it never changes what the world sends to onInspect.
  const [audioMuted, setAudioMuted] = useState(false);
  // React mirror of the audio engine's track selection and playing state, so the card, the prompt and the 3D model re-render.
  // Playing means a music track 0..3 is selected AND the engine is unlocked (engine.isPlaying()); mute does not change it.
  const [audioTrack, setAudioTrack] = useState<{ track: number; playing: boolean }>({ track: 0, playing: false });
  const syncAudioTrack = useCallback(() => {
    const audio = getAudio();
    const next = { track: audio.getTrack(), playing: audio.isPlaying() };
    setAudioTrack((prev) => (prev.track === next.track && prev.playing === next.playing ? prev : next));
  }, [getAudio]);
  const onGesture = useCallback(() => {
    getAudio().unlock();
    syncAudioTrack();
  }, [getAudio, syncAudioTrack]);
  // Initialise the mirror from the engine after mount (never during render, so the engine is not created while rendering).
  useEffect(() => {
    syncAudioTrack();
  }, [syncAudioTrack]);
  const onToggleMute = useCallback(() => {
    const audio = getAudio();
    audio.unlock();
    setAudioMuted(audio.toggleMuted());
    syncAudioTrack();
  }, [getAudio, syncAudioTrack]);
  const cardOpenRef = useRef(false);
  const cardPageRef = useRef<CardPage>(1);
  const turntableOpenRef = useRef(false);
  /**
   * F, the dedicated pickup key (task 40.2 / 41.1): reaches only a collectible target (a tape, a token or
   * the FOR J. box; the mode reducer guarantees this). It never touches the open-card state (unlike a
   * non-collectible E, it must not close a card the player left open while walking up to a nearby
   * collectible) and plays the same pickup rustle cue a non-collectible E would.
   */
  const onCollectNearby = useCallback(
    (id: PropInteractableId) => {
      getAudio().playPageRustleSfx();
      onWorldPropInteract?.(id);
    },
    [getAudio, onWorldPropInteract],
  );
  /**
   * E on a world-local, non-collectible prop (a lamp, a manual, a note, the turntable or a search spot).
   * The mode reducer (task 43) guarantees E never fires for a collectible prop (a tape, a token or the
   * FOR J. box): those reach the world only through F, `onCollectNearby`.
   */
  const onPropInteract = useCallback(
    (id: PropInteractableId) => {
      const audio = getAudio();
      if (cardOpenRef.current) {
        // E closes the open card: silent.
      } else if (id === 'desk-lamp-left' || id === 'desk-lamp-right') {
        audio.playLampSwitchSfx();
      } else if (id === 'record-player') {
        // Opening the turntable catalog card is silent (no page to turn).
      } else {
        audio.playPageRustleSfx();
        cardPageRef.current = 1;
      }
      setPropState((s) => reducePropInteract(s, id));
      onWorldPropInteract?.(id);
    },
    [getAudio, onCollectNearby, onWorldPropInteract],
  );
  /**
   * E on a rescued-friend figure (friend-dialogue 1.1): shows the friend's line through the world message
   * channel. World-local only: no panel, no audio, no card change, no App callback, no persistent state.
   */
  const onFriendInteract = useCallback((id: FriendId) => {
    setPropState((s) => reduceFriendInteract(s, id));
  }, []);
  // Archive Document Card. The anchor and open flag live in refs so the per-frame distance check and the key handler
  // read them without React state churn. Closing is idempotent.
  const cardAnchorRef = useRef<Vec2 | null>(null);
  const closeCard = useCallback(() => {
    cardAnchorRef.current = null;
    cardOpenRef.current = false;
    turntableOpenRef.current = false;
    cardPageRef.current = 1;
    setPropState((s) => reduceCloseCard(s));
  }, []);
  // A page rustle only when the visible page really changes (not for the page that is already shown).
  const onCardPage = useCallback(
    (page: CardPage) => {
      if (cardOpenRef.current && cardPageRef.current !== page) {
        cardPageRef.current = page;
        getAudio().playPageRustleSfx();
      }
      setPropState((s) => reduceCardPage(s, page));
    },
    [getAudio],
  );
  // Selects a turntable track (keys 1 to 5 or a row click). Selecting the active track does nothing (no SFX). The needle-drop
  // SFX plays only when a music track (0..3) starts; STOP (index 4) lifts the needle silently: the engine just fades the music out.
  const selectTrack = useCallback(
    (index: number) => {
      if (!cardOpenRef.current || !turntableOpenRef.current) return;
      const audio = getAudio();
      if (audio.getTrack() === index) return;
      audio.setTrack(index);
      // A row click is a user gesture too (the wrapper skips clicks inside the card); unlock after the selection, so the chosen track starts.
      audio.unlock();
      if (index !== SILENT_TRACK) audio.playVinylNeedleDropSfx();
      syncAudioTrack();
    },
    [getAudio, syncAudioTrack],
  );
  // Digits 1 and 2 switch a document page, or select tracks 1 and 2 on the turntable card.
  const onCardPageOrTrack = useCallback(
    (page: CardPage) => {
      if (turntableOpenRef.current) selectTrack(page - 1);
      else onCardPage(page);
    },
    [onCardPage, selectTrack],
  );
  // Digits 3 to 5 select tracks on the turntable card only; on a document card they do nothing.
  const onCardTrack = useCallback((index: 2 | 3 | 4) => selectTrack(index), [selectTrack]);
  const getCardAnchor = useCallback(() => cardAnchorRef.current, []);
  const isCardOpen = useCallback(() => cardOpenRef.current, []);
  const onCardScroll = useCallback((s: CardScroll) => {
    const el = wrapperRef.current?.querySelector<HTMLElement>('[data-world-card]');
    if (!el) return;
    const px = s.kind === 'line' ? CARD_LINE_SCROLL_PX : Math.max(CARD_LINE_SCROLL_PX, el.clientHeight - CARD_PAGE_OVERLAP_PX);
    el.scrollTop += s.dir * px;
  }, []);
  const inspectStation = useCallback(
    (id: StationId) => {
      const targetAtPress = getTargetRef.current();
      closeCard(); // opening a station closes any open card
      playStationSfx(getAudio(), id);
      if (id === 'arcade' && targetAtPress?.type === 'station' && targetAtPress.station.arcadeGame && onArcadeInspect) {
        onArcadeInspect(targetAtPress.station.arcadeGame);
        return;
      }
      onInspect(id);
    },
    [closeCard, getAudio, onArcadeInspect, onInspect],
  );
  const onTargetChange = useCallback((t: InteractionTarget | null) => {
    setTarget(t);
    setPropState((s) => reduceTargetChange(s, t));
  }, []);
  const restoreTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visibleInteractables = useMemo(() => {
    return filterVisibleInteractables(INTERACTABLE_DEFS, {
      availableTapes: availableWorldTapes,
      boxAvailable: availableWorldBox,
      collectedTokens: collectedWorldTokens,
    });
  }, [availableWorldBox, availableWorldTapes, collectedWorldTokens]);

  // Shown figures are solid; hidden ones never block. Keyed on the three booleans so a fresh flags object with the same values keeps the array.
  const rescuedMaya = rescuedFriends?.maya === true;
  const rescuedLeo = rescuedFriends?.leo === true;
  const rescuedSam = rescuedFriends?.sam === true;
  const extraColliders = useMemo<readonly Aabb[]>(
    () => friendColliders({ maya: rescuedMaya, leo: rescuedLeo, sam: rescuedSam }),
    [rescuedMaya, rescuedLeo, rescuedSam],
  );
  // Targeting candidates of the shown figures only, memoized on the same three booleans.
  const friendTargetList = useMemo<readonly FriendTargetDef[]>(
    () => friendTargets({ maya: rescuedMaya, leo: rescuedLeo, sam: rescuedSam }),
    [rescuedMaya, rescuedLeo, rescuedSam],
  );

  const getTarget = useCallback(() => getTargetRef.current(), []);
  const input = useWorldInput({
    wrapperRef,
    onInspect: inspectStation,
    getTarget,
    onPropInteract,
    onFriendInteract,
    onCollectNearby,
    onCloseCard: closeCard,
    isCardOpen,
    onCardPage: onCardPageOrTrack,
    onCardTrack,
    onCardScroll,
    inputEnabled,
    onGesture,
    onToggleMute,
  });
  // Duck the music while a station panel is open. Driven by the mode, not by the frame loop.
  const inspectingMode = input.mode === 'inspecting';
  useEffect(() => {
    getAudio().setDucked(inspectingMode);
  }, [inspectingMode, getAudio]);
  // Suspend audio while the tab is hidden. Never unlocks.
  useEffect(() => {
    const onVisibility = () => getAudio().setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [getAudio]);
  const onAudioTick = useCallback((elapsed: number) => getAudio().tick(elapsed), [getAudio]);
  // Keep the refs in step with the committed state (the open card id is the single source).
  const openCard = propState.openCard;
  const { releaseCardArrows } = input;
  useEffect(() => {
    cardOpenRef.current = openCard !== null;
    turntableOpenRef.current = isTurntableCard(openCard);
    cardPageRef.current = 1;
    cardAnchorRef.current = openCard === null ? null : (INTERACTABLE_DEFS.find((d) => d.id === openCard)?.anchor ?? null);
    // ArrowUp / ArrowDown scroll the card now, so movement they were driving stops.
    if (openCard !== null) releaseCardArrows();
  }, [openCard, releaseCardArrows]);
  // The station panel opening (inspecting) closes the card.
  useEffect(() => {
    if (input.mode === 'inspecting') closeCard();
  }, [input.mode, closeCard]);

  const clearTimer = useCallback(() => {
    if (restoreTimer.current !== null) {
      clearTimeout(restoreTimer.current);
      restoreTimer.current = null;
    }
  }, []);
  // Error-handling timer only. It never resumes input.
  const handleContextLost = useCallback(() => {
    clearTimer();
    restoreTimer.current = setTimeout(onFail, CONTEXT_RESTORE_TIMEOUT_MS);
  }, [clearTimer, onFail]);
  useEffect(() => clearTimer, [clearTimer]);

  return (
    <div className="world-wrapper" ref={wrapperRef} tabIndex={0} role="group" aria-label={localizeWorldLabel(language ?? 'en')}>
      <WorldCanvas frameloop={input.mode === 'inspecting' ? 'demand' : 'always'}>
        <Lighting memoryShifted={memoryShifted} lampsOn={countLampsOn(propState.lampOn, DESK_LAMP_IDS)} rescuedFriends={rescuedFriends} />
        <Room />
        <Props lampOn={propState.lampOn} turntablePlaying={audioTrack.playing} turntableTrack={audioTrack.track} collectedWorldTokens={collectedWorldTokens} availableWorldTapes={availableWorldTapes} availableWorldBox={availableWorldBox} activeTapeId={activeTapeId ?? null} rescuedFriends={rescuedFriends} reducedDistortion={reducedDistortion} />
        <Stations />
        <Effects active={input.mode !== 'inspecting'} onAudioTick={onAudioTick} rescuedFriends={rescuedFriends} />
        <FrameSamplerHost />
        <PlayerRigHost
          input={input}
          getTargetRef={getTargetRef}
          onTargetChange={onTargetChange}
          memoryShifted={memoryShifted}
          getCardAnchor={getCardAnchor}
          onCardAutoClose={closeCard}
          onContextLost={handleContextLost}
          onContextRestored={clearTimer}
          interactables={visibleInteractables}
          extraColliders={extraColliders}
          friendTargetList={friendTargetList}
        />
        <FirstPersonHand action={handAction ?? 'idle'} nonce={handNonce ?? 0} reducedDistortion={reducedDistortion} />
        {endingCinematic ? <EndingCinematic endingId={endingCinematic} onDone={onEndingCinematicDone!} /> : null}
      </WorldCanvas>
      <WorldOverlay mode={input.mode} target={target} lampOn={propState.lampOn} message={propState.message} card={propState.openCard} cardPage={propState.cardPage} onCardPage={onCardPage} track={audioTrack.track} playingTrack={audioTrack.playing ? audioTrack.track : null} onTrack={selectTrack} notesRead={propState.read.size} canResume={inputEnabled === undefined} keyboardLookHint={input.keyboardLookHint} audioMuted={audioMuted} onToggleAudio={onToggleMute} language={language} notebookLines={notebookLines} cabinetStatusLines={cabinetStatusLines} hudStrings={hudStrings} handAction={handAction} topSlot={hudTopSlot} bottomSlot={hudBottomSlot} />
    </div>
  );
}

function FallbackView({ onInspect, getAudio, language }: { onInspect: (station: StationId) => void; getAudio: GetAudio; language?: 'en' | 'es' }) {
  // The button click is the user gesture: unlock, then play the station SFX, then report the request.
  const inspect = useCallback(
    (id: StationId) => {
      const audio = getAudio();
      audio.unlock();
      playStationSfx(audio, id);
      onInspect(id);
    },
    [getAudio, onInspect],
  );
  return (
    <div className="world-wrapper" tabIndex={-1}>
      <WebglFallback onInspect={inspect} language={language} />
    </div>
  );
}

class WorldErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('World rendering failed', error, info.componentStack);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function WorldSceneView({ onInspect, onArcadeInspect, onWorldPropInteract, memoryShifted, inputEnabled, collectedWorldTokens, availableWorldTapes, availableWorldBox, activeTapeId, handAction, handNonce, reducedDistortion, language, hudStrings, notebookLines, cabinetStatusLines, rescuedFriends, endingCinematic, onEndingCinematicDone, hudTopSlot, hudBottomSlot }: WorldSceneProps) {
  const [webgl] = useState(hasWebgl);
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);

  const getAudio = useWorldAudioEngine();

  const fallback = <FallbackView onInspect={onInspect} getAudio={getAudio} language={language} />;
  if (!webgl || failed) return fallback;
  return (
    <WorldErrorBoundary fallback={fallback}>
      <WorldInteractive onInspect={onInspect} onArcadeInspect={onArcadeInspect} onWorldPropInteract={onWorldPropInteract} memoryShifted={memoryShifted} inputEnabled={inputEnabled} collectedWorldTokens={collectedWorldTokens} availableWorldTapes={availableWorldTapes} availableWorldBox={availableWorldBox} activeTapeId={activeTapeId} handAction={handAction} handNonce={handNonce} reducedDistortion={reducedDistortion} language={language} hudStrings={hudStrings} notebookLines={notebookLines} cabinetStatusLines={cabinetStatusLines} rescuedFriends={rescuedFriends} endingCinematic={endingCinematic} onEndingCinematicDone={onEndingCinematicDone} hudTopSlot={hudTopSlot} hudBottomSlot={hudBottomSlot} onFail={fail} getAudio={getAudio} />
    </WorldErrorBoundary>
  );
}

/** Memoized with the default shallow compare: the App keeps every prop identity-stable between unrelated renders. */
export const WorldScene = memo(WorldSceneView);
