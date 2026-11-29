import type { WorldHudStrings } from './WorldOverlay';

export interface PanelOpenNoticeProps {
  canResume?: boolean;
  strings: WorldHudStrings;
}

export function PanelOpenNotice({ canResume = true, strings }: PanelOpenNoticeProps) {
  return (
    <div className="world-panel-notice" lang={strings.language}>
      <span className="world-chip">{canResume ? strings.panelNoticeActive : strings.panelNoticePassive}</span>
    </div>
  );
}
