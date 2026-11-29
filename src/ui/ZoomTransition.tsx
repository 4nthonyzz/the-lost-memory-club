import { useEffect, useRef } from 'react';
import './ui.css';
import { createActionAudio } from '../memories/audio/actionAudio';

export type ZoomTransitionPhase = 'entering' | 'exiting';

export interface ZoomTransitionProps {
  phase: ZoomTransitionPhase;
  reducedDistortion: boolean;
  muted?: boolean;
  onDone: () => void;
}

const ENTER_MS = 650;
const EXIT_MS = 450;
const REDUCED_MS = 250;

/** A diegetic CRT veil for the real 3D viewport zoom. It contains no hand or object animation. */
export function ZoomTransition({ phase, reducedDistortion, muted = false, onDone }: ZoomTransitionProps) {
  const doneRef = useRef(onDone);
  const completedRef = useRef(false);
  doneRef.current = onDone;

  useEffect(() => {
    completedRef.current = false;
    const finish = () => {
      if (completedRef.current) return;
      completedRef.current = true;
      doneRef.current();
    };
    const audio = createActionAudio();
    if (!muted) audio.play('vcr');
    const duration = reducedDistortion ? REDUCED_MS : phase === 'entering' ? ENTER_MS : EXIT_MS;
    const timer = window.setTimeout(finish, duration);
    return () => {
      window.clearTimeout(timer);
      audio.close();
    };
  }, [muted, phase, reducedDistortion]);

  function skip(): void {
    if (completedRef.current) return;
    completedRef.current = true;
    doneRef.current();
  }

  return (
    <div
      className={`crt-transition crt-transition--${phase}${reducedDistortion ? ' crt-transition--reduced' : ''}`}
      aria-hidden="true"
      onClick={skip}
    />
  );
}

export const ZOOM_IN_MS = ENTER_MS;
export const ZOOM_OUT_MS = EXIT_MS;
export const ZOOM_REDUCED_MS = REDUCED_MS;
