import { describe, expect, it } from 'vitest';
import { getFlowStrings } from '../../ui/flowStrings';
import { DEFAULT_WORLD_HUD, DEFAULT_WORLD_HUD_ES } from './WorldOverlay';

const ENGLISH_WORDS = /\b(move|look|mouse|interact|pick up|jump|release|toggle|arrow keys|capture|audio on|muted|show controls|hide controls|read)\b/i;

describe('default world HUD strings', () => {
  it('start the controls list with Enter, then movement, and include E', () => {
    for (const hud of [DEFAULT_WORLD_HUD, DEFAULT_WORLD_HUD_ES]) {
      expect(hud.controlsLines[0].startsWith('Enter:')).toBe(true);
      expect(hud.controlsLines.some((line) => line.startsWith('E:'))).toBe(true);
    }
  });

  it('have the same number of control lines as each other and as the real app strings', () => {
    expect(DEFAULT_WORLD_HUD.controlsLines).toHaveLength(getFlowStrings('en').hud.controlsLines.length);
    expect(DEFAULT_WORLD_HUD_ES.controlsLines).toHaveLength(getFlowStrings('es').hud.controlsLines.length);
    expect(DEFAULT_WORLD_HUD_ES.controlsLines).toHaveLength(DEFAULT_WORLD_HUD.controlsLines.length);
  });

  it('keep the Spanish default free of English control words', () => {
    const es = DEFAULT_WORLD_HUD_ES;
    const texts = [...es.controlsLines, es.controlsShow, es.controlsHide, es.controlsStatus, es.audioOn, es.audioMuted, es.audioLabel, es.keyboardLookHint, es.notesRead(1, 2)];
    for (const text of texts) expect(text).not.toMatch(ENGLISH_WORDS);
    expect(es.language).toBe('es');
  });

  it('match the real Spanish app strings for the shared labels', () => {
    const real = getFlowStrings('es').hud;
    const es = DEFAULT_WORLD_HUD_ES;
    expect(es.controlsShow).toBe(real.controlsShow);
    expect(es.audioOn).toBe(real.audioOn);
    expect(es.audioMuted).toBe(real.audioMuted);
    expect(es.keyboardLookHint).toBe(real.keyboardLookHint);
  });
});
