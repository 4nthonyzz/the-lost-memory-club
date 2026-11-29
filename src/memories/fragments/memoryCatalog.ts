import { FIRST_CLUE_ID, FIRST_TAPE_ID, MEMORY_ID, SNAKE_GAME_ID } from '../../core/contracts';
import { TRANSPORT_FPS, type TapeDefinition } from '../restoration/types';

export const CLUB_NAME = 'Midnight Rentals';
export const SECOND_TAPE_ID = 'tape-002';
export const SECOND_CLUE_ID = 'mirror-stance';
export const SHADOW_FIGHT_GAME_ID = 'shadow-fight-001';
export const THIRD_TAPE_ID = 'tape-003';
export const THIRD_CLUE_ID = 'dead-channel';
export const DEAD_FREQUENCY_GAME_ID = 'dead-frequency-001';
export const PERFECT_TRACKING_CLUE_ID = 'perfect-tracking';

export type ActNumber = 1 | 2 | 3;
export type EndingId = 'bittersweet-dawn' | 'forever-1998' | 'archivists-truth';

export interface MinigameSecret {
  id: string;
  label: string;
}

export interface ActDefinition {
  act: ActNumber;
  tape: TapeDefinition;
  clueId: string;
  gameId: string;
  gameName: string;
  secret: MinigameSecret;
  memoryText: string;
  clueText: string;
}

export interface EndingDefinition {
  id: EndingId;
  title: string;
  choiceLabel: string;
  text: string;
}

const at = (seconds: number): number => Math.round(seconds * TRANSPORT_FPS);

export const ACTS: readonly ActDefinition[] = [
  {
    act: 1,
    tape: {
      id: FIRST_TAPE_ID,
      title: '23:14 \u2014 The Party That Never Existed',
      duration: 84,
      idealTracking: 62,
      initialTracking: 50,
      clueWindows: [{ clueId: FIRST_CLUE_ID, startFrame: at(41), endFrame: at(43.5), trackingMin: 54, trackingMax: 70 }],
    },
    clueId: FIRST_CLUE_ID,
    gameId: SNAKE_GAME_ID,
    gameName: 'SNAKE.EXE',
    secret: { id: 'secret-snake-093198', label: 'The sentence under the score: NO ONE LEAVES CLEAN' },
    memoryText:
      'The tape insists it is 23:14. Maya, Leo and Sam celebrate in front of SNAKE.EXE while Julian laughs behind the camera. The picture is warm, the music is bright, and everyone looks exactly where they should. Then the first Polaroid develops: every window is boarded shut, every glass is furred with dust, and the three friends are only old 1997 footage Julian edited together to make the club feel occupied.',
    clueText:
      'The score rolls backward. Each point SNAKE.EXE devours removes a detail from the room. The screen prints: NO PUEDES GUARDAR A ALGUIEN EN UNA CINTA. Under the static, the date 31-09-98 appears for one frame. The cabinet wakes as if it heard you remember it.',
  },
  {
    act: 2,
    tape: {
      id: SECOND_TAPE_ID,
      title: '23:41 \u2014 The Key on the Counter',
      duration: 60,
      idealTracking: 38,
      initialTracking: 50,
      clueWindows: [{ clueId: SECOND_CLUE_ID, startFrame: at(41), endFrame: at(44), trackingMin: 30, trackingMax: 46 }],
    },
    clueId: SECOND_CLUE_ID,
    gameId: SHADOW_FIGHT_GAME_ID,
    gameName: 'SHADOW FIGHT',
    secret: { id: 'secret-shadow-self', label: 'FOR J. / The key left under the counter' },
    memoryText:
      'At 23:41, Maya comes in through the storm to return her employee key. She tells Julian the club is closed, the others are gone, and they have to stop pretending. She leaves a tape marked FOR J. on the counter. The door reflection shows headlights in the rain before the image cuts to a wall of static.',
    clueText:
      'LAST EXIT is corrupt. It projects a silhouette that repeats your movements one beat too late. The cabinet asks: WHY DO YOU KEEP FIGHTING THE ONLY ONE WHO SURVIVED? The shadow wins when you stop looking at it.',
  },
  {
    act: 3,
    tape: {
      id: THIRD_TAPE_ID,
      title: '23:58 \u2014 The Sabotage',
      duration: 60,
      idealTracking: 81,
      initialTracking: 50,
      clueWindows: [{ clueId: THIRD_CLUE_ID, startFrame: at(50), endFrame: at(54), trackingMin: 74, trackingMax: 88 }],
    },
    clueId: THIRD_CLUE_ID,
    gameId: DEAD_FREQUENCY_GAME_ID,
    gameName: 'DEAD FREQUENCY',
    secret: { id: 'secret-dead-frequency', label: 'Emergency radio / Get out before the smoke reaches you' },
    memoryText:
      'At 23:58, Julian tears the cables from the digital clock and bridges the generator. He cannot let the calendar reach 01-10-98. The lights become a white wound. The archive camera falls sideways. Smoke crawls under the door while the clock keeps trying to become tomorrow.',
    clueText:
      'DEAD FREQUENCY catches an emergency transmission dated September 30. Maya is shouting from the opposite cabinet: GET OUT. THE SMOKE IS ALREADY INSIDE. The channel collapses before she can say whether she is outside the room or trapped in the recording.',
  },
];

export const ARCHIVE_TAPE: TapeDefinition = {
  id: MEMORY_ID,
  title: 'Archive 09 \u2014 REC \u25cf LIVE',
  duration: 60,
  idealTracking: 100,
  initialTracking: 50,
  clueWindows: [{ clueId: PERFECT_TRACKING_CLUE_ID, startFrame: at(50), endFrame: at(55), trackingMin: 100, trackingMax: 100 }],
};

export const ARCHIVE_MEMORY_TEXT =
  'ARCHIVE 09 is not a master reel. It is the television recording you now, in real time. The clock behind you says 23:59. The camera angle is yours. You survived the fire in 1998, but every year you return to this ruin and invent a 31st of September so you never have to face October.';

export const ARCHIVE_TRUTH_TEXT =
  'The final Polaroid contains the message Maya hid in the tape marked FOR J. She never blamed you. She knew the fire was an accident, knew you were alive, and left one sentence where you would eventually find it: forgive yourself, then leave. The label on the box reads ARCHIVE-10: MAYA.';

export const ENDINGS: readonly EndingDefinition[] = [
  {
    id: 'bittersweet-dawn',
    title: 'October 1st',
    choiceLabel: 'Turn off the television and open the door',
    text: 'You press POWER. The CRT goes dark. When you open the front door, the dawn outside is real: October 1st, 1998, cold air, no neon, no voices calling your name. You step over the threshold before the clock can invent another day.',
  },
  {
    id: 'forever-1998',
    title: '31-09-98 Eternal',
    choiceLabel: 'Press PLAY again',
    text: 'You press PLAY. The neon returns, but your friends are only silhouettes of static now, their smiles frozen between frames. They stay with you because the tape has nowhere else to put them. Neither do you.',
  },
  {
    id: 'archivists-truth',
    title: 'What FOR J. Said',
    choiceLabel: 'Listen to the FOR J. message',
    text: 'Maya never blamed you. Her voice comes through the final tape without distortion: leave the club, forgive yourself, live somewhere the calendar moves forward. On the box, a last label waits: ARCHIVE-10: MAYA.',
  },
];

export const TAPES: readonly TapeDefinition[] = [...ACTS.map((entry) => entry.tape), ARCHIVE_TAPE];
