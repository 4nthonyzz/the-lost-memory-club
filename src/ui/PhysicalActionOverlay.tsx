import { useEffect, useRef } from 'react';
import './ui.css';
import { createActionAudio, type ActionCue } from '../memories/audio/actionAudio';
import type { Language } from './preferences';

export type PhysicalActionKind = 'insert-tape' | 'eject-tape' | 'insert-coin';

export interface PhysicalActionOverlayProps {
  kind: PhysicalActionKind;
  language: Language;
  reducedDistortion: boolean;
  muted?: boolean;
  skipAnimation?: boolean;
  label?: string;
  machine?: string;
  onDone: () => void;
}

const DURATIONS: Record<PhysicalActionKind, number> = {
  'insert-tape': 1100,
  'eject-tape': 850,
  'insert-coin': 950,
};

const CUES: Record<PhysicalActionKind, ActionCue> = {
  'insert-tape': 'clunk',
  'eject-tape': 'clunk',
  'insert-coin': 'coin',
};

const COPY = {
  es: {
    'insert-tape': 'La cinta entra en la videograbadora',
    'eject-tape': 'La cinta sale de la videograbadora',
    'insert-coin': 'La ficha cae dentro de la cabina',
    skip: 'Saltar',
    ready: 'SEÑAL CRT',
  },
  en: {
    'insert-tape': 'The tape slides into the VCR',
    'eject-tape': 'The tape ejects from the VCR',
    'insert-coin': 'The token drops into the cabinet',
    skip: 'Skip',
    ready: 'CRT SIGNAL',
  },
} as const;

/** Automatic first-person physical action. It is a filmic veil, not an interactive step sequence. */
export function PhysicalActionOverlay({ kind, language, reducedDistortion, muted = false, skipAnimation = false, label = '', machine = '', onDone }: PhysicalActionOverlayProps) {
  const doneRef = useRef(onDone);
  const audioRef = useRef<ReturnType<typeof createActionAudio> | null>(null);
  doneRef.current = onDone;
  const copy = COPY[language];

  useEffect(() => {
    if (skipAnimation || reducedDistortion) {
      doneRef.current();
      return undefined;
    }
    audioRef.current = createActionAudio();
    if (!muted) audioRef.current.play(CUES[kind]);
    const timer = window.setTimeout(() => doneRef.current(), DURATIONS[kind]);
    return () => {
      window.clearTimeout(timer);
      audioRef.current?.close();
      audioRef.current = null;
    };
  }, [kind, muted, reducedDistortion, skipAnimation]);

  useEffect(() => {
    function onEscape(event: globalThis.KeyboardEvent): void {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      doneRef.current();
    }
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, []);

  if (skipAnimation || reducedDistortion) return null;

  return (
    <div className={`physical-action physical-action--${kind}`} role="status" aria-live="polite" lang={language} onClick={() => doneRef.current()}>
      <div className="physical-action__scene" aria-hidden="true">
        <div className="physical-action__crt-static" />
        <div className="physical-action__tv-base">KV-1996</div>
        {kind !== 'insert-coin' ? (
          <div className="physical-action__vcr">
            <span className="physical-action__vcr-label">VHS</span>
            <span className="physical-action__vcr-slot" />
            <span className="physical-action__vcr-led">{kind === 'insert-tape' ? 'PLAY' : 'EJECT'}</span>
            <span className={`physical-action__cassette physical-action__cassette--${kind}`}>
              {label}
            </span>
            <span className={`physical-action__hand physical-action__hand--${kind}`} />
          </div>
        ) : (
          <div className="physical-action__arcade">
            <span className="physical-action__arcade-screen">{machine}</span>
            <span className="physical-action__coin-slot">25¢ / INSERT COIN</span>
            <span className="physical-action__coin" />
            <span className="physical-action__hand physical-action__hand--coin" />
          </div>
        )}
      </div>
      <p className="physical-action__copy">{copy[kind]}</p>
      <p className="physical-action__meta">{kind === 'insert-coin' ? machine : label || copy.ready}</p>
      <button type="button" className="physical-action__skip" onClick={(event) => { event.stopPropagation(); doneRef.current(); }}>
        {copy.skip} · Esc
      </button>
    </div>
  );
}

export const PHYSICAL_ACTION_DURATIONS = DURATIONS;
