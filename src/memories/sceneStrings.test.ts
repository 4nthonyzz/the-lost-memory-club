import { describe, expect, it } from 'vitest';
import { getPlayerStrings } from './i18n';
import { SCENE_STRINGS, sceneString, type SceneStringKey } from './sceneStrings';

describe('sceneStrings', () => {
  it('has the exact English values', () => {
    expect(SCENE_STRINGS.en).toEqual({
      noStation: 'NO STATION',
      clueRecorded: 'CLUE RECORDED',
      archiveLive: 'ARCHIVE-09 REC LIVE',
      perfectSignal: '100% TRACKING // PERFECT SIGNAL',
      snakeExe: 'SNAKE.EXE',
      lastExit: 'LAST EXIT',
      deadFrequency: 'DEAD FREQUENCY',
      forJ: 'FOR J.',
    });
  });

  it('has the exact Spanish values', () => {
    expect(SCENE_STRINGS.es).toEqual({
      noStation: 'SIN SE\u00d1AL',
      clueRecorded: 'PISTA REGISTRADA',
      archiveLive: 'ARCHIVE-09 REC LIVE',
      perfectSignal: '100% TRACKING // SE\u00d1AL PERFECTA',
      snakeExe: 'SNAKE.EXE',
      lastExit: 'LAST EXIT',
      deadFrequency: 'DEAD FREQUENCY',
      forJ: 'FOR J.',
    });
  });

  it('has identical key sets in en and es', () => {
    expect(Object.keys(SCENE_STRINGS.es).sort()).toEqual(Object.keys(SCENE_STRINGS.en).sort());
  });

  it('clueRecorded matches the existing i18n pair', () => {
    expect(SCENE_STRINGS.en.clueRecorded).toBe(getPlayerStrings('en').clueRecorded);
    expect(SCENE_STRINGS.es.clueRecorded).toBe(getPlayerStrings('es').clueRecorded);
  });

  it('keeps invariant strings identical across languages', () => {
    const invariant: SceneStringKey[] = ['snakeExe', 'lastExit', 'deadFrequency', 'forJ'];
    for (const key of invariant) {
      expect(SCENE_STRINGS.es[key]).toBe(SCENE_STRINGS.en[key]);
    }
  });

  it('sceneString looks up by language', () => {
    expect(sceneString('noStation', 'en')).toBe('NO STATION');
    expect(sceneString('noStation', 'es')).toBe('SIN SE\u00d1AL');
  });
});
