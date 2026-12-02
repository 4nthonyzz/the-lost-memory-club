import { describe, expect, it } from 'vitest';
import { DEFAULT_SHARED_LIMITS } from './limits';
import { nextInt } from './rng';
import {
  DEFAULT_SETTINGS,
  areAmbientCaptionsVisible,
  areNarrativeSubtitlesVisible,
  clampVolume,
  mergeInitialSettings,
  normalizeSettings,
  settingsReducer,
  type ArcadeSettings,
  type SettingsAction,
  type ShellAction,
} from './settings';

const ITERATIONS = DEFAULT_SHARED_LIMITS.propertyIterations;

function seedFor(i: number): number {
  return Math.imul(i + 1, 2654435761) | 0;
}

describe('shared limits', () => {
  it('has the provisional defaults and is frozen', () => {
    expect(DEFAULT_SHARED_LIMITS).toEqual({
      maxGain: 0.3,
      minRampMs: 50,
      maxFlashesPerSecond: 3,
      maxDisplacementPx: 4,
      maxShutdownMs: 500,
      propertyIterations: 100,
    });
    expect(Object.isFrozen(DEFAULT_SHARED_LIMITS)).toBe(true);
  });
});

describe('defaults and normalization', () => {
  it('has the design defaults', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      masterVolume: 0.7,
      muted: false,
      reducedMotion: false,
      reducedDistortion: false,
      ambientCaptions: true,
    });
  });

  it('clamps volume and replaces NaN and non-numbers with the default', () => {
    expect(clampVolume(-1)).toBe(0);
    expect(clampVolume(2)).toBe(1);
    expect(clampVolume(0.25)).toBe(0.25);
    expect(clampVolume(Number.NaN)).toBe(0.7);
    expect(clampVolume('0.5' as unknown as number)).toBe(0.7);
    expect(clampVolume(Infinity)).toBe(1);
    expect(clampVolume(-Infinity)).toBe(0);
  });

  it('normalizes untrusted input, ignores unknown fields, and rejects non-booleans', () => {
    const out = normalizeSettings({
      masterVolume: 5,
      muted: 'yes',
      reducedMotion: true,
      reducedDistortion: 1,
      ambientCaptions: false,
      extra: 'ignored',
    });
    expect(out).toEqual({
      masterVolume: 1,
      muted: false,
      reducedMotion: true,
      reducedDistortion: false,
      ambientCaptions: false,
    });
    expect('extra' in out).toBe(false);
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings('junk')).toEqual(DEFAULT_SETTINGS);
  });
});

describe('mergeInitialSettings with injected prefers-reduced-motion', () => {
  it('turns both reduced modes on when the preference is true', () => {
    for (const input of [true, { matches: true }, () => true, () => ({ matches: true })]) {
      const s = mergeInitialSettings(undefined, input);
      expect(s.reducedMotion).toBe(true);
      expect(s.reducedDistortion).toBe(true);
    }
  });

  it('leaves both off for false, undefined, or failing input', () => {
    for (const input of [false, undefined, { matches: false }, () => false, () => undefined]) {
      const s = mergeInitialSettings(undefined, input);
      expect(s).toEqual(DEFAULT_SETTINGS);
    }
    const throwing = () => {
      throw new Error('no matchMedia');
    };
    expect(mergeInitialSettings(undefined, throwing)).toEqual(DEFAULT_SETTINGS);
  });

  it('lets explicit initial values override the derived defaults', () => {
    const s = mergeInitialSettings({ reducedDistortion: false, masterVolume: 0.2 }, true);
    expect(s.reducedMotion).toBe(true);
    expect(s.reducedDistortion).toBe(false);
    expect(s.masterVolume).toBe(0.2);
  });

  it('sanitizes bad initial values', () => {
    const s = mergeInitialSettings({ masterVolume: Number.NaN, muted: true }, false);
    expect(s.masterVolume).toBe(0.7);
    expect(s.muted).toBe(true);
  });
});

describe('settingsReducer', () => {
  it('sets and clamps volume, ignoring NaN', () => {
    expect(settingsReducer(DEFAULT_SETTINGS, { type: 'setVolume', value: 0.3 }).masterVolume).toBe(0.3);
    expect(settingsReducer(DEFAULT_SETTINGS, { type: 'setVolume', value: 9 }).masterVolume).toBe(1);
    expect(settingsReducer(DEFAULT_SETTINGS, { type: 'setVolume', value: -9 }).masterVolume).toBe(0);
    expect(settingsReducer(DEFAULT_SETTINGS, { type: 'setVolume', value: Number.NaN })).toBe(DEFAULT_SETTINGS);
  });

  it('handles mute, toggle mute, and the boolean setters', () => {
    const muted = settingsReducer(DEFAULT_SETTINGS, { type: 'setMuted', value: true });
    expect(muted.muted).toBe(true);
    expect(settingsReducer(muted, { type: 'toggleMute' }).muted).toBe(false);
    expect(settingsReducer(DEFAULT_SETTINGS, { type: 'toggleMute' }).muted).toBe(true);
    expect(settingsReducer(DEFAULT_SETTINGS, { type: 'setReducedMotion', value: true }).reducedMotion).toBe(true);
    expect(settingsReducer(DEFAULT_SETTINGS, { type: 'setReducedDistortion', value: true }).reducedDistortion).toBe(true);
    expect(settingsReducer(DEFAULT_SETTINGS, { type: 'setAmbientCaptions', value: false }).ambientCaptions).toBe(false);
  });

  it('changes only the targeted field', () => {
    const s = settingsReducer(DEFAULT_SETTINGS, { type: 'setReducedMotion', value: true });
    expect(s).toEqual({ ...DEFAULT_SETTINGS, reducedMotion: true });
  });

  it('is pure: does not mutate input and keeps identity when nothing changes', () => {
    const state: ArcadeSettings = { ...DEFAULT_SETTINGS };
    const snapshot = { ...state };
    const noOps: Array<SettingsAction | ShellAction> = [
      { type: 'setVolume', value: state.masterVolume },
      { type: 'setMuted', value: state.muted },
      { type: 'setReducedMotion', value: state.reducedMotion },
      { type: 'setReducedDistortion', value: state.reducedDistortion },
      { type: 'setAmbientCaptions', value: state.ambientCaptions },
      { type: 'setMuted', value: 'x' as unknown as boolean },
      { type: 'switchGame', gameId: 'snake-001' },
      { type: 'retry' },
      { type: 'returnToMenu' },
      { type: 'unknown' } as unknown as ShellAction,
    ];
    for (const action of noOps) {
      expect(settingsReducer(state, action)).toBe(state);
    }
    const changed = settingsReducer(state, { type: 'toggleMute' });
    expect(changed).not.toBe(state);
    expect(state).toEqual(snapshot);
  });
});

describe('mandatory narrative subtitles', () => {
  it('are visible for every settings combination and after any action sequence', () => {
    const actions: SettingsAction[] = [
      { type: 'setVolume', value: 0 },
      { type: 'setMuted', value: true },
      { type: 'toggleMute' },
      { type: 'setReducedMotion', value: true },
      { type: 'setReducedDistortion', value: true },
      { type: 'setAmbientCaptions', value: false },
    ];
    let s: ArcadeSettings = DEFAULT_SETTINGS;
    for (const a of actions) {
      s = settingsReducer(s, a);
      expect(areNarrativeSubtitlesVisible(s)).toBe(true);
    }
    expect(s.ambientCaptions).toBe(false);
    expect(areAmbientCaptionsVisible(s)).toBe(false);
    expect(areNarrativeSubtitlesVisible()).toBe(true);
  });

  it('has no settings field that can switch them off', () => {
    expect(Object.keys(DEFAULT_SETTINGS).sort()).toEqual(
      ['ambientCaptions', 'masterVolume', 'muted', 'reducedDistortion', 'reducedMotion'],
    );
  });
});

describe('Property 9: settings are preserved across games, retries, and the menu', () => {
  function randomAction(seed: number): { action: SettingsAction | ShellAction; seed: number } {
    const kind = nextInt(seed, 9);
    const val = nextInt(kind.seed, 101);
    const flag = nextInt(val.seed, 2);
    const bool = flag.value === 1;
    const table: Array<SettingsAction | ShellAction> = [
      { type: 'setVolume', value: val.value / 100 },
      { type: 'setMuted', value: bool },
      { type: 'toggleMute' },
      { type: 'setReducedMotion', value: bool },
      { type: 'setReducedDistortion', value: bool },
      { type: 'setAmbientCaptions', value: bool },
      { type: 'switchGame', gameId: 'snake-001' },
      { type: 'retry' },
      { type: 'returnToMenu' },
    ];
    return { action: table[kind.value], seed: flag.seed };
  }

  const SETTINGS_TYPES = new Set([
    'setVolume',
    'setMuted',
    'toggleMute',
    'setReducedMotion',
    'setReducedDistortion',
    'setAmbientCaptions',
  ]);

  it('equals the fold of only the settings actions over 100 seeded sequences', () => {
    for (let i = 0; i < ITERATIONS; i++) {
      let seed = seedFor(i);
      const start = mergeInitialSettings(undefined, i % 2 === 0);
      let actual = start;
      let expected = start;
      const length = nextInt(seed, 30);
      seed = length.seed;
      for (let k = 0; k < length.value + 1; k++) {
        const r = randomAction(seed);
        seed = r.seed;
        actual = settingsReducer(actual, r.action);
        if (SETTINGS_TYPES.has(r.action.type)) {
          expected = settingsReducer(expected, r.action);
        }
        expect(actual).toEqual(expected);
      }
    }
  });
});
