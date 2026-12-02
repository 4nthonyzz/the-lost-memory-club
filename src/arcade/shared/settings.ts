/**
 * Local arcade settings: a pure model and reducer. The ArcadePanel shell owns
 * the single settings state. Nothing here is persisted and nothing reads the
 * browser: the prefers-reduced-motion value is injected by the caller.
 * Settings never influence gameplay rules or difficulty.
 */

export interface ArcadeSettings {
  /** 0..1 */
  masterVolume: number;
  muted: boolean;
  reducedMotion: boolean;
  reducedDistortion: boolean;
  /** Only affects optional ambient captions. Narrative voice subtitles are always on. */
  ambientCaptions: boolean;
}

export const DEFAULT_MASTER_VOLUME = 0.7;

/** Settings used when no reduced-motion preference is present. */
export const DEFAULT_SETTINGS: Readonly<ArcadeSettings> = Object.freeze({
  masterVolume: DEFAULT_MASTER_VOLUME,
  muted: false,
  reducedMotion: false,
  reducedDistortion: false,
  ambientCaptions: true,
});

/**
 * Injected prefers-reduced-motion input. Accepts a plain boolean, a
 * MediaQueryList-like object, or a function returning either. Anything else
 * (including undefined) means "no preference".
 */
export type PrefersReducedMotionInput =
  | boolean
  | { readonly matches: boolean }
  | (() => boolean | { readonly matches: boolean } | undefined)
  | undefined;

/** Clamps to 0..1. NaN and non-numbers become the default volume. */
export function clampVolume(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return DEFAULT_MASTER_VOLUME;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Builds a valid settings object from untrusted input. Unknown fields are
 * dropped. A wrong-typed field falls back to the matching field of `base`.
 */
export function normalizeSettings(
  input: unknown,
  base: Readonly<ArcadeSettings> = DEFAULT_SETTINGS,
): ArcadeSettings {
  const src: Record<string, unknown> =
    typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  return {
    masterVolume: 'masterVolume' in src ? clampVolume(src.masterVolume) : base.masterVolume,
    muted: bool(src.muted, base.muted),
    reducedMotion: bool(src.reducedMotion, base.reducedMotion),
    reducedDistortion: bool(src.reducedDistortion, base.reducedDistortion),
    ambientCaptions: bool(src.ambientCaptions, base.ambientCaptions),
  };
}

/** Resolves the injected input to a boolean. Never reads window or matchMedia. */
export function resolvePrefersReducedMotion(input: PrefersReducedMotionInput): boolean {
  let value: unknown = input;
  if (typeof value === 'function') {
    try {
      value = (value as () => unknown)();
    } catch {
      return false;
    }
  }
  if (typeof value === 'boolean') return value;
  if (typeof value === 'object' && value !== null) {
    return (value as { matches?: unknown }).matches === true;
  }
  return false;
}

/**
 * Initial settings for a new panel: defaults, with both reduced modes on when
 * the user prefers reduced motion, then explicit initial values merged over
 * that (as in the design: initialSettings override the derived defaults).
 */
export function mergeInitialSettings(
  initial?: Partial<ArcadeSettings> | null,
  prefersReducedMotion?: PrefersReducedMotionInput,
): ArcadeSettings {
  const reduced = resolvePrefersReducedMotion(prefersReducedMotion);
  const derived: ArcadeSettings = {
    ...DEFAULT_SETTINGS,
    reducedMotion: reduced,
    reducedDistortion: reduced,
  };
  return normalizeSettings(initial, derived);
}

/**
 * Narrative subtitles (final transmission, voice lines) are mandatory.
 * No setting can disable them.
 */
export function areNarrativeSubtitlesVisible(_settings?: Readonly<ArcadeSettings>): boolean {
  return true;
}

/** Optional ambient captions follow the captions toggle. */
export function areAmbientCaptionsVisible(settings: Readonly<ArcadeSettings>): boolean {
  return settings.ambientCaptions;
}

export type SettingsAction =
  | { type: 'setVolume'; value: number }
  | { type: 'setMuted'; value: boolean }
  | { type: 'toggleMute' }
  | { type: 'setReducedMotion'; value: boolean }
  | { type: 'setReducedDistortion'; value: boolean }
  | { type: 'setAmbientCaptions'; value: boolean };

/** Shell actions that must never change settings. */
export type ShellAction =
  | { type: 'switchGame'; gameId?: string }
  | { type: 'retry' }
  | { type: 'returnToMenu' };

/**
 * Pure reducer. Returns the same object when nothing changes (including for
 * shell actions, unknown actions, and invalid values such as NaN volume).
 */
export function settingsReducer(
  state: ArcadeSettings,
  action: SettingsAction | ShellAction,
): ArcadeSettings {
  switch (action.type) {
    case 'setVolume': {
      if (typeof action.value !== 'number' || Number.isNaN(action.value)) return state;
      const masterVolume = clampVolume(action.value);
      return masterVolume === state.masterVolume ? state : { ...state, masterVolume };
    }
    case 'setMuted':
      return typeof action.value !== 'boolean' || action.value === state.muted
        ? state
        : { ...state, muted: action.value };
    case 'toggleMute':
      return { ...state, muted: !state.muted };
    case 'setReducedMotion':
      return typeof action.value !== 'boolean' || action.value === state.reducedMotion
        ? state
        : { ...state, reducedMotion: action.value };
    case 'setReducedDistortion':
      return typeof action.value !== 'boolean' || action.value === state.reducedDistortion
        ? state
        : { ...state, reducedDistortion: action.value };
    case 'setAmbientCaptions':
      return typeof action.value !== 'boolean' || action.value === state.ambientCaptions
        ? state
        : { ...state, ambientCaptions: action.value };
    default:
      return state;
  }
}
