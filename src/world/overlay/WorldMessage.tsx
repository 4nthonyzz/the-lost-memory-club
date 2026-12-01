import { LAMP_MESSAGES as EN_LAMP_MESSAGES, isFriendId, isLampId, type WorldMessage as WorldMessageData } from '../logic/propState';
import { friendLine } from '../logic/worldStrings';
import type { LampId } from '../worldTypes';

const LAMP_MESSAGES: Readonly<Record<'en' | 'es', Record<LampId, { on: string; off: string }>>> = {
  en: EN_LAMP_MESSAGES,
  es: {
    'desk-lamp-left': { on: 'L\u00e1mpara de escritorio ENCENDIDA', off: 'L\u00e1mpara de escritorio APAGADA' },
    'desk-lamp-right': { on: 'L\u00e1mpara de mesa ENCENDIDA', off: 'L\u00e1mpara de mesa APAGADA' },
  },
};

export interface WorldMessageProps {
  message?: WorldMessageData | null;
  language?: 'en' | 'es';
  /**
   * Current lamp states. A lamp message is shown as ON or OFF according to the real lamp state, never by comparing
   * message.text (which is always English). When absent, the English message text decides.
   */
  lampOn?: Readonly<Record<LampId, boolean>>;
}

/** Text of a lamp message in the given language. */
export function lampMessageText(id: LampId, on: boolean, language: 'en' | 'es'): string {
  const table = LAMP_MESSAGES[language === 'es' ? 'es' : 'en'][id];
  return on ? table.on : table.off;
}

export function WorldMessage({ message, language = 'en', lampOn }: WorldMessageProps) {
  let text = message?.text;
  if (message && isFriendId(message.id)) {
    text = friendLine(message.id, language);
  } else if (message && !isFriendId(message.id) && isLampId(message.id)) {
    const on = lampOn ? lampOn[message.id] : message.text === EN_LAMP_MESSAGES[message.id].on;
    text = lampMessageText(message.id, on, language);
  }
  return (
    <div className="world-message-region" role="status" aria-live="polite" aria-atomic="true" lang={language}>
      {text ? <span className="world-chip world-message">{text}</span> : null}
    </div>
  );
}
