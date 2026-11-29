import type { WorldHudStrings } from './WorldOverlay';

/** Static note shown after pointer lock is denied or unsupported. */
export function KeyboardLookHint({ strings }: { strings: WorldHudStrings }) {
  return (
    <div className="world-chip world-keyboard-look" role="note" lang={strings.language}>
      {strings.keyboardLookHint}
    </div>
  );
}
