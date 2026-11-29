import type { WorldHudStrings } from './WorldOverlay';

export interface AudioBadgeProps {
  muted: boolean;
  onToggle: () => void;
  strings: WorldHudStrings;
}

/** Audio toggle in the bottom-right corner, localized with the active HUD language. */
export function AudioBadge({ muted, onToggle, strings }: AudioBadgeProps) {
  return (
    <div className="world-audio" role="status" lang={strings.language}>
      <button
        type="button"
        className="world-button world-audio-button"
        aria-pressed={muted}
        aria-label={strings.audioLabel}
        title={strings.audioLabel}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onToggle}
      >
        {muted ? strings.audioMuted : strings.audioOn}
      </button>
    </div>
  );
}
