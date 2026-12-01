import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import './ui.css';
import type { MemberTitleKey } from '../core/progression';
import { createActionAudio } from '../memories/audio/actionAudio';
import { CrtCorruptionOverlay } from './CrtCorruptionOverlay';
import { drawEnding, ENDING_HEIGHT, ENDING_WIDTH } from './endingScenes';
import { getFlowStrings } from './flowStrings';
import { MemberCard } from './MemberCard';
import type { PolaroidSlot } from './polaroidSlots';
import type { Language } from './preferences';
import { getUiStrings, type UiStrings } from './strings';
import type { EndingSceneId, EndingView } from './viewModels';

export interface EndingScreenProps {
  language: Language;
  reducedDistortion: boolean;
  muted?: boolean;
  endings: readonly EndingView[];
  /** The ending the player already chose. When set, its scene replaces the choice list. */
  chosenId: EndingSceneId | null;
  /** Readable descriptions of what the secret ending still needs. Empty when all is done. */
  secretMissing?: readonly string[];
  onChosen: (id: EndingSceneId) => void;
  /**
   * Task 42.2: the operator/member card is shown inline, inside this same full-screen cinematic, right
   * after the CRT route finishes (routeComplete). These four values are exactly MemberCardProps minus
   * `onPower`, `onClose` and `language` (already a prop here).
   */
  memberTitleKey: MemberTitleKey | null;
  polaroidCount: number;
  arcadeCount: number;
  /** Per-slot Polaroid state for the inline member card. Omitted keeps the legacy amber boxes. */
  polaroidSlots?: readonly PolaroidSlot[];
  playSeconds: number | null;
  /** Powers off the TV from the inline member card (the usual path into a reset). */
  onPower: () => void;
  /** Starts a brand new run directly from the epilogue. Omitted hides the restart button. */
  onRestart?: () => void;
}

export const ENDING_ROUTE_MS = 1800;
export const ENDING_ROUTE_REDUCED_MS = 400;

const CORRUPTION_BY_ENDING: Record<EndingSceneId, number> = {
  'bittersweet-dawn': 0,
  'forever-1998': 0.85,
  'archivists-truth': 0,
};

function captionFor(id: EndingSceneId, strings: UiStrings['endings']): string {
  switch (id) {
    case 'bittersweet-dawn':
      return strings.dawnStamp;
    case 'forever-1998':
      return strings.frozenStamp;
    case 'archivists-truth':
      return strings.archiveReady;
  }
}

interface EndingCanvasProps {
  id: EndingSceneId;
  caption: string;
  reducedDistortion: boolean;
}

function EndingCanvas({ id, caption, reducedDistortion }: EndingCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d');
    if (!context) return undefined;
    if (reducedDistortion) {
      drawEnding(context, id, 0, true, caption);
      return undefined;
    }
    const start = performance.now();
    let frameId = 0;
    const loop = (now: number) => {
      drawEnding(context, id, (now - start) / 1000, false, caption);
      frameId = requestAnimationFrame(loop);
    };
    frameId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frameId);
  }, [id, caption, reducedDistortion]);

  return <canvas ref={canvasRef} className="ending__canvas" width={ENDING_WIDTH} height={ENDING_HEIGHT} aria-hidden="true" />;
}

function routeCue(id: EndingSceneId): 'crt-pop' | 'crt-overload' | 'crt-tune' {
  if (id === 'bittersweet-dawn') return 'crt-pop';
  if (id === 'forever-1998') return 'crt-overload';
  return 'crt-tune';
}

/** Rewinding timecode for the dawn route effect: counts back from 23:59 to 00:00 as the tape rewinds. */
function rewindTimecode(progress: number): string {
  const totalSeconds = Math.round((1 - progress) * (23 * 60 + 59));
  const hours = Math.floor(totalSeconds / 60) % 24;
  const minutes = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function EndingRouteEffect({ id, language, reducedDistortion, muted, onComplete }: { id: EndingSceneId; language: Language; reducedDistortion: boolean; muted: boolean; onComplete: () => void }) {
  const [progress, setProgress] = useState(reducedDistortion ? 1 : 0);

  useEffect(() => {
    const audio = createActionAudio();
    const cueTimer = window.setTimeout(() => {
      if (!muted) audio.play(routeCue(id));
    }, id === 'bittersweet-dawn' && !reducedDistortion ? 520 : 0);
    const doneTimer = window.setTimeout(onComplete, reducedDistortion ? ENDING_ROUTE_REDUCED_MS : ENDING_ROUTE_MS);
    let frameId = 0;
    if (!reducedDistortion && id === 'bittersweet-dawn') {
      const start = performance.now();
      const tick = () => {
        setProgress(Math.min(1, (performance.now() - start) / ENDING_ROUTE_MS));
        frameId = requestAnimationFrame(tick);
      };
      frameId = requestAnimationFrame(tick);
    }
    return () => {
      window.clearTimeout(cueTimer);
      window.clearTimeout(doneTimer);
      if (frameId) cancelAnimationFrame(frameId);
      audio.close();
    };
  }, [id, muted, onComplete, reducedDistortion]);

  const spanish = language === 'es';
  return (
    <div className={`ending__route-effect ending__route-effect--${id}${reducedDistortion ? ' ending__route-effect--reduced' : ''}`} aria-hidden="true">
      <div className="ending__crt-screen">
        <span className="ending__crt-picture" />
        {id === 'bittersweet-dawn' && <><span className="ending__crt-line" /><span className="ending__crt-dot" /></>}
        {id === 'forever-1998' && <><span className="ending__crt-static" /><span className="ending__crt-specter ending__crt-specter--left" /><span className="ending__crt-specter ending__crt-specter--right" /><span className="ending__crt-clock">31-09-98</span></>}
        {id === 'archivists-truth' && <><span className="ending__crt-tuning" /><span className="ending__crt-serene" /></>}
      </div>
      {id === 'bittersweet-dawn' && (
        <>
          <span className="ending__dawn-flare" />
          <span className="ending__rewind-label">{'\u25c0\u25c0'} {spanish ? 'REBOBINANDO' : 'REWINDING'}</span>
          <span className="ending__rewind-clock">{rewindTimecode(progress)}</span>
        </>
      )}
      {id === 'forever-1998' && <span className="ending__overload-label">{spanish ? 'ESTÁTICA // SOBRESCRIBIENDO' : 'STATIC // OVERWRITE'}</span>}
      {id === 'archivists-truth' && <span className="ending__tuning-label">{spanish ? 'EN EMISIÓN // SEÑAL ENGANCHADA' : 'ON AIR // SIGNAL LOCK'}</span>}
    </div>
  );
}

export function EndingScreen({ language, reducedDistortion, muted = false, endings, chosenId, secretMissing = [], onChosen, memberTitleKey, polaroidCount, arcadeCount, polaroidSlots, playSeconds, onPower, onRestart }: EndingScreenProps) {
  const strings = getUiStrings(language).endings;
  const flow = getFlowStrings(language).endings;
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const chosen = chosenId === null ? null : endings.find((ending) => ending.id === chosenId) ?? null;
  const secretUnlocked = endings.some((ending) => ending.id === 'archivists-truth');
  const [routeComplete, setRouteComplete] = useState(reducedDistortion);
  const choiceRefs = useRef<Array<HTMLButtonElement | null>>([]);

  /**
   * Keyboard navigation for the 3 (or 4) ending cards: 1/2/3 pick that card directly, Up/Down (and
   * Left/Right) move focus between cards, Enter/Space activates the focused one. Mouse clicks keep
   * working as before (each card is a plain button).
   */
  function onChoicesKeyDown(event: ReactKeyboardEvent<HTMLUListElement>) {
    const digit = event.key >= '1' && event.key <= '9' ? Number(event.key) - 1 : null;
    if (digit !== null && digit < endings.length) {
      event.preventDefault();
      onChosen(endings[digit]!.id);
      return;
    }
    const buttons = choiceRefs.current.filter((button): button is HTMLButtonElement => button !== null);
    if (buttons.length === 0) return;
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      event.preventDefault();
      buttons[current < 0 ? 0 : (current + 1) % buttons.length]!.focus();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      event.preventDefault();
      buttons[current < 0 ? buttons.length - 1 : (current - 1 + buttons.length) % buttons.length]!.focus();
    }
  }

  useEffect(() => {
    headingRef.current?.focus();
  }, [chosen?.id]);

  useEffect(() => {
    setRouteComplete(reducedDistortion);
  }, [chosen?.id, reducedDistortion]);

  if (chosen) {
    // Task 41.2: a chosen ending (any of the three: bittersweet-dawn, forever-1998, archivists-truth) is
    // always shown as a full-screen cinematic overlay, covering the 3D television view behind it, instead
    // of sitting inside the regular, size-limited station modal.
    return (
      <div className="ending-cinematic-overlay">
        <section className={`ending ending--${chosen.id}`} aria-labelledby={headingId} lang={language}>
          <div className="ending__stage">
            <EndingCanvas id={chosen.id} caption={captionFor(chosen.id, strings)} reducedDistortion={reducedDistortion} />
            <CrtCorruptionOverlay level={CORRUPTION_BY_ENDING[chosen.id]} reducedDistortion={reducedDistortion} />
            <EndingRouteEffect id={chosen.id} language={language} reducedDistortion={reducedDistortion} muted={muted} onComplete={() => setRouteComplete(true)} />
          </div>
          <h2 id={headingId} ref={headingRef} tabIndex={-1}>
            {chosen.title}
          </h2>
          {chosen.id === 'archivists-truth' && <p className="ending__route-voice" role="status">{flow.voice}</p>}
          <p className="ending__signal">{strings.afterglow}</p>
          <p className="ending__text">{chosen.text}</p>
          {!routeComplete && <p className="ending__route-status" role="status">{language === 'es' ? 'La señal se está apagando…' : 'The signal is settling…'}</p>}
          {routeComplete && (
            // Task 42.1/42.2: the moment the CRT route finishes, the operator card and the restart action
            // appear in this same screen, with no second modal and no extra click to "continue" first.
            <div className="ending__epilogue-card">
              <MemberCard
                language={language}
                titleKey={memberTitleKey}
                polaroidCount={polaroidCount}
                arcadeCount={arcadeCount}
                polaroidSlots={polaroidSlots}
                playSeconds={playSeconds}
                onPower={onPower}
              />
              {onRestart && (
                <div className="ending__epilogue-actions">
                  <button type="button" className="ending__button ending__button--restart" onClick={onRestart}>
                    [ {strings.restartRun} ]
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <section className="ending ending--choice" aria-labelledby={headingId} lang={language}>
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        {strings.heading}
      </h2>
      {endings.length === 0 ? (
        <p className="ending__text">{strings.unavailable}</p>
      ) : (
        <>
          <p className="ending__signal">{strings.signal}</p>
          <p className="ending__text">{strings.intro}</p>
          {secretUnlocked && (
            <p className="ending__secret" role="status">
              {strings.secretUnlocked}
            </p>
          )}
          <ul className="ending__choices" onKeyDown={onChoicesKeyDown}>
            {endings.map((ending, index) => (
              <li key={ending.id}>
                <button
                  ref={(node) => {
                    choiceRefs.current[index] = node;
                  }}
                  type="button"
                  className={`ending__choice ending__choice--${ending.id}`}
                  onClick={() => onChosen(ending.id)}
                >
                  <span className="ending__choice-key" aria-hidden="true">{index + 1}</span>
                  <span className="ending__choice-label">{ending.choiceLabel}</span>
                  <span className="ending__choice-title">{ending.title}</span>
                  {ending.id === 'archivists-truth' && <span className="ending__badge">{strings.newBadge}</span>}
                </button>
              </li>
            ))}
            {secretMissing.length > 0 && (
              <li>
                <div className="ending__choice ending__choice--locked" aria-disabled="true">
                  <span className="ending__choice-label ending__choice-label--locked">{flow.lockedName}</span>
                  <span className="ending__choice-title">
                    {flow.missingPrefix}
                    {secretMissing.join(', ')}
                  </span>
                </div>
              </li>
            )}
          </ul>
        </>
      )}
    </section>
  );
}
