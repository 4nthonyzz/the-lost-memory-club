import { useEffect, useRef } from 'react';
import './ui.css';
import { createIntroAudio } from '../memories/audio/introAudio';
import { getFlowStrings, type ArcadeKind } from './flowStrings';
import type { Language } from './preferences';

export interface MemoryUnlockedCardProps {
  language: Language;
  machine: string;
  reducedDistortion: boolean;
  muted?: boolean;
  onClose: () => void;
}

function sceneKindForMachine(machine: string): ArcadeKind {
  if (machine.includes('SNAKE')) return 'snake';
  if (machine.includes('LAST EXIT') || machine.includes('SHADOW')) return 'shadow';
  return 'dead';
}

function MemoryScene({ kind }: { kind: ArcadeKind }) {
  if (kind === 'snake') {
    return (
      <div className="memory-scene memory-scene--snake">
        <div className="memory-scene__window memory-scene__window--one"><i /><i /><i /></div>
        <div className="memory-scene__window memory-scene__window--two"><i /><i /><i /></div>
        <div className="memory-scene__tape-reel memory-scene__tape-reel--left" />
        <div className="memory-scene__tape-reel memory-scene__tape-reel--right" />
        <div className="memory-scene__tape-strip">REWIND // CUT 1997</div>
        <div className="memory-scene__edit-mark">JULIAN // OLD FOOTAGE</div>
      </div>
    );
  }

  if (kind === 'shadow') {
    return (
      <div className="memory-scene memory-scene--shadow">
        <div className="memory-scene__corridor-line memory-scene__corridor-line--left" />
        <div className="memory-scene__corridor-line memory-scene__corridor-line--right" />
        <div className="memory-scene__back-door">EXIT</div>
        <div className="memory-scene__generator"><span /><span /><span /></div>
        <div className="memory-scene__sparks"><i /><i /><i /><i /></div>
        <div className="memory-scene__silhouette">LEO</div>
        <div className="memory-scene__warning">DON&apos;T TOUCH THE CABLE</div>
      </div>
    );
  }

  return (
    <div className="memory-scene memory-scene--dead">
      <div className="memory-scene__smoke memory-scene__smoke--one" />
      <div className="memory-scene__smoke memory-scene__smoke--two" />
      <div className="memory-scene__radio">
        <span className="memory-scene__radio-light memory-scene__radio-light--red" />
        <span className="memory-scene__radio-light memory-scene__radio-light--green" />
        <span className="memory-scene__radio-needle" />
      </div>
      <div className="memory-scene__call">SAM // HELP</div>
      <div className="memory-scene__archive-pulse">ARCHIVE-09 ACTIVE</div>
    </div>
  );
}

/** Evidence card shown after a cabinet win. Each chapter has its own visual evidence scene. */
export function MemoryUnlockedCard({ language, machine, reducedDistortion, muted = false, onClose }: MemoryUnlockedCardProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const strings = getFlowStrings(language);
  const kind = sceneKindForMachine(machine);
  const scene = strings.memory.scene[kind];
  useEffect(() => {
    closeRef.current?.focus();
    const audio = createIntroAudio();
    if (!muted) audio.play('memory-reveal', reducedDistortion);
    return () => audio.close();
  }, [muted, reducedDistortion]);
  const spanish = language === 'es';
  return (
    <section className={`memory-unlocked memory-unlocked--impact memory-unlocked--${kind}${reducedDistortion ? ' memory-unlocked--calm' : ''}`} role="dialog" aria-modal="true" aria-label={spanish ? 'Memoria recuperada' : 'Recovered memory'} lang={language}>
      <p className="memory-unlocked__stamp" translate="no">{strings.memory.recoveredStamp}</p>
      <p className="memory-unlocked__eyebrow">{spanish ? 'EXPEDIENTE DE EVIDENCIA ANALÓGICA' : 'ANALOG EVIDENCE FILE'}</p>
      <div className="memory-unlocked__stage" aria-label={scene.title} role="img">
        <MemoryScene kind={kind} />
      </div>
      <p className="memory-unlocked__scene-title">{scene.title}</p>
      <p className="memory-unlocked__evidence">{strings.memory.evidence(machine)}</p>
      <p className="memory-unlocked__scene-caption">{scene.caption}</p>
      <p className="memory-unlocked__lore">{strings.memory.lore(machine)}</p>
      <button ref={closeRef} type="button" className="memory-unlocked__button memory-unlocked__button--neon" onClick={onClose}>
        {spanish ? 'Continuar' : 'Continue'}
      </button>
    </section>
  );
}
