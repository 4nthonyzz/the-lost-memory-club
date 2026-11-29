import { FIRST_TAPE_ID, MEMORY_ID } from '../core/contracts';
import type { Language } from './i18n';
import { SECOND_TAPE_ID, THIRD_TAPE_ID } from './fragments/memoryCatalog';

export interface SubtitleCue {
  start: number;
  end: number;
  en: string;
  es: string;
}

export const SUBTITLES: Readonly<Record<string, readonly SubtitleCue[]>> = {
  [FIRST_TAPE_ID]: [
    { start: 0.5, end: 4.3, en: 'Julian: 23:14. They are all here. They have to be here.', es: 'Julian: 23:14. Est\u00e1n todos aqu\u00ed. Tienen que estar aqu\u00ed.' },
    { start: 4.6, end: 8.8, en: 'Maya: You found the high score. Again.', es: 'Maya: Has encontrado el r\u00e9cord. Otra vez.' },
    { start: 9.1, end: 13.3, en: 'Leo: Don\u2019t film the windows, Jules.', es: 'Leo: No grabes las ventanas, Jules.' },
    { start: 13.6, end: 17.8, en: 'Sam: Why is there dust on the glasses?', es: 'Sam: \u00bfPor qu\u00e9 hay polvo en los vasos?' },
    { start: 18.1, end: 22.3, en: 'Julian: It is old footage. It is only old footage.', es: 'Julian: Es una grabaci\u00f3n vieja. Solo es una grabaci\u00f3n vieja.' },
    { start: 22.6, end: 31.3, en: 'All: HIGH SCORE! Don\u2019t let the tape end.', es: 'Todos: \u00a1R\u00c9CORD! No dejes que termine la cinta.' },
    { start: 31.6, end: 35.8, en: 'Maya: The windows are boarded. Who put those there?', es: 'Maya: Las ventanas est\u00e1n tapiadas. \u00bfQui\u00e9n ha puesto eso?' },
    { start: 36.1, end: 40.3, en: 'Julian: Stop looking at the Polaroid.', es: 'Julian: Deja de mirar la Polaroid.' },
    { start: 40.5, end: 45, en: 'The clock reads 31-09-98. The date blinks like a wound.', es: 'El reloj marca 31-09-98. La fecha parpadea como una herida.' },
    { start: 46, end: 60, en: 'The party repeats. The dust does not move.', es: 'La fiesta se repite. El polvo no se mueve.' },
    { start: 62, end: 80, en: 'Julian: If you are watching this, do not trust Tape 01.', es: 'Julian: Si est\u00e1s viendo esto, no conf\u00edes en la Cinta 01.' },
  ],
  [SECOND_TAPE_ID]: [
    { start: 0.5, end: 8.8, en: 'Maya: 23:41. I came to return the key.', es: 'Maya: 23:41. He venido a devolver la llave.' },
    { start: 9.1, end: 17.8, en: 'Maya: The club closed. You have to let them go, Julian.', es: 'Maya: El club cerr\u00f3. Tienes que dejarles ir, Julian.' },
    { start: 18.1, end: 26.8, en: 'Julian: I can keep one more night alive.', es: 'Julian: Puedo mantener viva una noche m\u00e1s.' },
    { start: 27.1, end: 40.3, en: 'Maya: No. You can keep a recording. That is not the same thing.', es: 'Maya: No. Puedes conservar una grabaci\u00f3n. No es lo mismo.' },
    { start: 40.5, end: 45, en: 'Maya: The headlights are here. Leave before the smoke reaches you.', es: 'Maya: Los faros ya est\u00e1n aqu\u00ed. Sal antes de que el humo te alcance.' },
    { start: 49.5, end: 59.5, en: 'FOR J. The tape hits the floor. The door becomes static.', es: 'FOR J. La cinta cae al suelo. La puerta se convierte en est\u00e1tica.' },
  ],
  [THIRD_TAPE_ID]: [
    { start: 0.5, end: 12, en: 'Julian: 23:58. I cut the clock cables.', es: 'Julian: 23:58. He arrancado los cables del reloj.' },
    { start: 13, end: 30, en: 'Julian: It cannot become October. Not yet.', es: 'Julian: No puede convertirse en octubre. Todav\u00eda no.' },
    { start: 31, end: 48, en: 'Julian: I bridged the generator. I made the night stay.', es: 'Julian: Puente\u00e9 el generador. Hice que la noche se quedara.' },
    { start: 49.5, end: 55, en: 'Maya: Get out! The smoke is already inside!', es: 'Maya: \u00a1Sal! \u00a1El humo ya est\u00e1 dentro!' },
  ],
  [MEMORY_ID]: [
    { start: 0.5, end: 12, en: 'Julian: ARCHIVE 09. REC. LIVE.', es: 'Julian: ARCHIVE 09. REC. EN DIRECTO.' },
    { start: 13, end: 30, en: 'Julian: That is not a master reel. That is me.', es: 'Julian: No es una cinta maestra. Soy yo.' },
    { start: 31, end: 48, en: 'Julian: The fire did not take me. I kept coming back.', es: 'Julian: El incendio no me llev\u00f3. Yo segu\u00ed volviendo.' },
    { start: 49.5, end: 56, en: 'Maya: Read the tape marked FOR J. Then leave.', es: 'Maya: Lee la cinta marcada FOR J. Y despu\u00e9s vete.' },
  ],
};

export function subtitleAt(tapeId: string, position: number, language: Language): string | null {
  const cue = SUBTITLES[tapeId]?.find((entry) => position >= entry.start && position < entry.end);
  return cue ? cue[language] : null;
}
