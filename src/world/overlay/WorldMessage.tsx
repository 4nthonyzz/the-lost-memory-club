import { isLampId, type WorldMessage as WorldMessageData } from '../logic/propState';
import type { LampId } from '../worldTypes';

const LAMP_MESSAGES: Readonly<Record<'en' | 'es', Record<LampId, { on: string; off: string }>>> = {
  en: {
    'desk-lamp-left': { on: "Banker's lamp switched ON", off: "Banker's lamp switched OFF" },
    'desk-lamp-right': { on: 'Table lamp switched ON', off: 'Table lamp switched OFF' },
  },
  es: {
    'desk-lamp-left': { on: 'Lámpara de escritorio ENCENDIDA', off: 'Lámpara de escritorio APAGADA' },
    'desk-lamp-right': { on: 'Lámpara de mesa ENCENDIDA', off: 'Lámpara de mesa APAGADA' },
  },
};

export interface WorldMessageProps {
  message?: WorldMessageData | null;
  language?: 'en' | 'es';
}

export function WorldMessage({ message, language = 'en' }: WorldMessageProps) {
  const text = message && isLampId(message.id)
    ? LAMP_MESSAGES[language][message.id].on === message.text ? LAMP_MESSAGES[language][message.id].on : LAMP_MESSAGES[language][message.id].off
    : message?.text;
  return (
    <div className="world-message-region" role="status" aria-live="polite" aria-atomic="true" lang={language}>
      {text ? <span className="world-chip world-message">{text}</span> : null}
    </div>
  );
}
