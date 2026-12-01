import { useState } from 'react';
import type { WorldHudStrings } from './WorldOverlay';

export interface ControlsHintProps {
  strings: WorldHudStrings;
}

export function ControlsHint({ strings }: ControlsHintProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="world-controls" lang={strings.language}>
      <button
        type="button"
        className="world-button world-controls-toggle"
        aria-expanded={open}
        aria-controls="world-controls-body"
        onClick={() => setOpen((v) => !v)}
      >
        {open ? strings.controlsHide : strings.controlsShow}
      </button>
      <div id="world-controls-body" className="world-chip world-controls-body" hidden={!open}>
        <ul>
          {strings.controlsLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p>{strings.controlsStatus}</p>
      </div>
    </div>
  );
}
