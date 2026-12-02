import type { Language } from './i18n';

/** On-canvas text used by the VHS scene beats, keyed for en/es lookup. */
export type SceneStringKey =
  | 'noStation'
  | 'clueRecorded'
  | 'archiveLive'
  | 'perfectSignal'
  | 'snakeExe'
  | 'lastExit'
  | 'deadFrequency'
  | 'forJ';

export const SCENE_STRINGS: Readonly<Record<Language, Readonly<Record<SceneStringKey, string>>>> = {
  en: {
    noStation: 'NO STATION',
    clueRecorded: 'CLUE RECORDED',
    archiveLive: 'ARCHIVE-09 REC LIVE',
    perfectSignal: '100% TRACKING // PERFECT SIGNAL',
    snakeExe: 'SNAKE.EXE',
    lastExit: 'LAST EXIT',
    deadFrequency: 'DEAD FREQUENCY',
    forJ: 'FOR J.',
  },
  es: {
    noStation: 'SIN SE\u00d1AL',
    clueRecorded: 'PISTA REGISTRADA',
    archiveLive: 'ARCHIVE-09 REC LIVE',
    perfectSignal: '100% TRACKING // SE\u00d1AL PERFECTA',
    snakeExe: 'SNAKE.EXE',
    lastExit: 'LAST EXIT',
    deadFrequency: 'DEAD FREQUENCY',
    forJ: 'FOR J.',
  },
};

export function sceneString(key: SceneStringKey, language: Language): string {
  return (SCENE_STRINGS[language] ?? SCENE_STRINGS.en)[key];
}
