import { useEffect, useId, useRef, useState } from 'react';
import './ui.css';
import { createActionAudio } from '../memories/audio/actionAudio';
import { CrtCorruptionOverlay } from './CrtCorruptionOverlay';
import { drawEnding, ENDING_HEIGHT, ENDING_WIDTH } from './endingScenes';
import { getFlowStrings } from './flowStrings';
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
  /** Called from the scene's button. The member card opens only after this. */
  onFinish: () => void;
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

function EndingRouteEffect({ id, language, reducedDistortion, muted, onComplete }: { id: EndingSceneId; language: Language; reducedDistortion: boolean; muted: boolean; onComplete: () => void }) {
  useEffect(() => {
    const audio = createActionAudio();
    const cueTimer = window.setTimeout(() => {
      if (!muted) audio.play(routeCue(id));
    }, id === 'bittersweet-dawn' && !reducedDistortion ? 520 : 0);
    const doneTimer = window.setTimeout(onComplete, reducedDistortion ? ENDING_ROUTE_REDUCED_MS : ENDING_ROUTE_MS);
    return () => {
      window.clearTimeout(cueTimer);
      window.clearTimeout(doneTimer);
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
      {id === 'bittersweet-dawn' && <span className="ending__dawn-flare" />}
      {id === 'forever-1998' && <span className="ending__overload-label">{spanish ? 'SOBRECARGA // EL BUCLE NO TERMINA' : 'OVERLOAD // THE LOOP WILL NOT END'}</span>}
      {id === 'archivists-truth' && <span className="ending__tuning-label">{spanish ? 'SINTONIZACIÓN LIMPIA // FOR J.' : 'CLEAN TUNING // FOR J.'}</span>}
    </div>
  );
}

export function EndingScreen({ language, reducedDistortion, muted = false, endings, chosenId, secretMissing = [], onChosen, onFinish }: EndingScreenProps) {
  const strings = getUiStrings(language).endings;
  const flow = getFlowStrings(language).endings;
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const chosen = chosenId === null ? null : endings.find((ending) => ending.id === chosenId) ?? null;
  const secretUnlocked = endings.some((ending) => ending.id === 'archivists-truth');
  const [routeComplete, setRouteComplete] = useState(reducedDistortion);

  useEffect(() => {
    headingRef.current?.focus();
  }, [chosen?.id]);

  useEffect(() => {
    setRouteComplete(reducedDistortion);
  }, [chosen?.id, reducedDistortion]);

  if (chosen) {
    return (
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
        <button type="button" className="ending__button" onClick={onFinish} disabled={!routeComplete}>
          {flow.continue}
        </button>
        {!routeComplete && <p className="ending__route-status" role="status">{language === 'es' ? 'La señal se está apagando…' : 'The signal is settling…'}</p>}
      </section>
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
          <ul className="ending__choices">
            {endings.map((ending) => (
              <li key={ending.id}>
                <button type="button" className={`ending__choice ending__choice--${ending.id}`} onClick={() => onChosen(ending.id)}>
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
