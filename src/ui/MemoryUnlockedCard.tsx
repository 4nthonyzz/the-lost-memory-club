import { useEffect, useRef } from 'react';
import './ui.css';
import { createIntroAudio } from '../memories/audio/introAudio';
import { getFlowStrings } from './flowStrings';
import type { Language } from './preferences';

export interface MemoryUnlockedCardProps {
  language: Language;
  machine: string;
  reducedDistortion: boolean;
  muted?: boolean;
  onClose: () => void;
}

const FRIENDS = [
  { name: 'MAYA', color: '#ff7aa8' },
  { name: 'LEO', color: '#ffc04d' },
  { name: 'SAM', color: '#6fe0a8' },
  { name: 'JULIAN', color: '#7ab8ff' },
] as const;

/** Evidence card shown after a cabinet win. The reveal is the memory, not a generic success modal. */
export function MemoryUnlockedCard({ language, machine, reducedDistortion, muted = false, onClose }: MemoryUnlockedCardProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const strings = getFlowStrings(language);
  useEffect(() => {
    closeRef.current?.focus();
    const audio = createIntroAudio();
    if (!muted) audio.play('memory-reveal', reducedDistortion);
    return () => audio.close();
  }, [muted, reducedDistortion]);
  const spanish = language === 'es';
  return (
    <section className={`memory-unlocked memory-unlocked--impact${reducedDistortion ? ' memory-unlocked--calm' : ''}`} role="dialog" aria-modal="true" aria-label={spanish ? 'Memoria recuperada' : 'Recovered memory'} lang={language}>
      <p className="memory-unlocked__stamp" translate="no">{strings.memory.recoveredStamp}</p>
      <p className="memory-unlocked__eyebrow">{spanish ? 'EXPEDIENTE DE EVIDENCIA ANALÓGICA' : 'ANALOG EVIDENCE FILE'}</p>
      <div className="memory-unlocked__stage" aria-hidden="true">
        <div className="memory-unlocked__flash" />
        <div className="memory-unlocked__cabinet">
          <span className="memory-unlocked__marquee">{machine}</span>
          <span className="memory-unlocked__screen" />
        </div>
        <div className="memory-unlocked__crew">
          {FRIENDS.map((friend, index) => (
            <div key={friend.name} className={`memory-unlocked__friend memory-unlocked__friend--${index}`} style={{ ['--friend' as string]: friend.color }}>
              <span className="memory-unlocked__head" />
              <span className="memory-unlocked__body" />
              <span className="memory-unlocked__arm memory-unlocked__arm--l" />
              <span className="memory-unlocked__arm memory-unlocked__arm--r" />
              <span className="memory-unlocked__name">{friend.name}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="memory-unlocked__evidence">{strings.memory.evidence(machine)}</p>
      <p className="memory-unlocked__text">
        {spanish ? `${machine}: los cuatro gritando el r\u00e9cord, chocando los cinco y abraz\u00e1ndose. Una Polaroid nueva cuelga en el corcho.` : `${machine}: all four shouting the high score, high-fiving and hugging. A new Polaroid is pinned to the cork board.`}
      </p>
      <p className="memory-unlocked__lore">{strings.memory.lore(machine)}</p>
      <button ref={closeRef} type="button" className="memory-unlocked__button memory-unlocked__button--neon" onClick={onClose}>
        {spanish ? 'Continuar' : 'Continue'}
      </button>
    </section>
  );
}
