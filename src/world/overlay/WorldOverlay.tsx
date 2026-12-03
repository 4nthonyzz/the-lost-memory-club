import { memo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { StationId } from '../../core/contracts';
import { CaptureOverlay } from './CaptureOverlay';
import { AudioBadge } from './AudioBadge';
import { ControlsHint } from './ControlsHint';
import { Crosshair } from './Crosshair';
import { InteractionPrompt } from './InteractionPrompt';
import { KeyboardLookHint } from './KeyboardLookHint';
import { NotesCounter } from './NotesCounter';
import { PanelOpenNotice } from './PanelOpenNotice';
import { WorldInspectorCard } from './WorldInspectorCard';
import { WorldMessage } from './WorldMessage';
import type { CardPage } from '../logic/archiveDocuments';
import { localizeInsertCoin } from '../logic/worldStrings';
import type { WorldMessage as WorldMessageData } from '../logic/propState';
import type { InteractionTarget, LampId, ReadableId, TurntableId } from '../worldTypes';
import './world.css';

export interface WorldHudStrings {
  language: 'en' | 'es';
  controlsShow: string;
  controlsHide: string;
  controlsLines: readonly string[];
  controlsStatus: string;
  audioOn: string;
  audioMuted: string;
  audioLabel: string;
  notesRead: (read: number, total: number) => string;
  panelNoticeActive: string;
  panelNoticePassive: string;
  keyboardLookHint: string;
}

export const DEFAULT_WORLD_HUD: WorldHudStrings = {
  language: 'en',
  controlsShow: 'Show controls',
  controlsHide: 'Hide controls',
  controlsLines: ['Enter: capture the mouse, then move and look', 'W A S D: move', 'Arrow keys: move', 'Mouse: look (after clicking the view)', 'I J K L: look with the keyboard', 'E: interact with a station', 'F: pick up a nearby tape, token or box', 'Space: jump', 'Esc: release the mouse', 'M: toggle audio'],
  controlsStatus: 'Station messages appear in the status line at the bottom of the screen.',
  audioOn: 'AUDIO: ON [M]',
  audioMuted: 'AUDIO: MUTED [M]',
  audioLabel: 'Toggle audio (M)',
  notesRead: (read, total) => `NOTES READ: ${read} / ${total}`,
  panelNoticeActive: 'Station request sent. Click the view or press Enter to continue exploring. Messages appear at the bottom of the screen.',
  panelNoticePassive: 'Station request sent. The view resumes when the panel closes. Messages appear at the bottom of the screen.',
  keyboardLookHint: 'Mouse capture is unavailable. Use I J K L to look around and W A S D or the arrow keys to move.',
};
/** Stable defaults (a fresh `[]` or `{ ...DEFAULT }` per render would defeat React.memo on the children and on this overlay). */
const NO_LINES: readonly string[] = [];
/** Spanish copy mirrors src/ui/flowStrings.ts (copied, not imported: world must not depend on ui). */
export const DEFAULT_WORLD_HUD_ES: WorldHudStrings = {
  language: 'es',
  controlsShow: 'Mostrar controles',
  controlsHide: 'Ocultar controles',
  controlsLines: ['Enter: capturar el rat\u00f3n, despu\u00e9s moverse y mirar', 'W A S D: moverse', 'Flechas: moverse', 'Rat\u00f3n: mirar (despu\u00e9s de pulsar la vista)', 'I J K L: mirar con teclado', 'E: interactuar con una estaci\u00f3n', 'F: recoger una cinta, ficha o caja cercana', 'Espacio: saltar', 'Esc: liberar el rat\u00f3n', 'M: activar/desactivar audio'],
  controlsStatus: 'Los mensajes de las estaciones aparecen en la l\u00ednea de estado inferior.',
  audioOn: 'AUDIO: S\u00cd [M]',
  audioMuted: 'AUDIO: NO [M]',
  audioLabel: 'Activar o desactivar audio (M)',
  notesRead: (read, total) => `NOTAS LE\u00cdDAS: ${read} / ${total}`,
  panelNoticeActive: 'Solicitud enviada. Pulsa la vista o Enter para seguir explorando. Los mensajes aparecen abajo.',
  panelNoticePassive: 'Solicitud enviada. La vista se reanuda al cerrar el panel. Los mensajes aparecen abajo.',
  keyboardLookHint: 'La captura del rat\u00f3n no est\u00e1 disponible. Usa I J K L para mirar y W A S D o las flechas para moverte.',
};
export type OverlayMode = 'capturePending' | 'active' | 'inspecting';

export interface WorldOverlayProps {
  mode: OverlayMode;
  target?: StationId | InteractionTarget | null;
  /** Lamp states for the lamp prompt text. Absent means both lamps are on. */
  lampOn?: Readonly<Record<LampId, boolean>>;
  /** Message from a world-local prop. Absent means none. */
  message?: WorldMessageData | null;
  /** Prop whose card is open ('record-player' is the turntable catalog card). Absent means none. */
  card?: ReadableId | TurntableId | null;
  /** Visible page of the open card. Absent means page 1. */
  cardPage?: CardPage;
  /** Called by the card's page buttons. Absent leaves the buttons inert. */
  onCardPage?: (page: CardPage) => void;
  /** Turntable: the selected track index (0..4). Absent means 0. */
  track?: number;
  /** Turntable: the index of the track that is really playing, or null/absent when none is (used by the prompt and the card). */
  playingTrack?: number | null;
  /** Turntable: called when a track row is clicked. Absent leaves the rows inert. */
  onTrack?: (index: number) => void;
  /** Distinct readable props read this session. Absent hides the notes counter. */
  notesRead?: number;
  /** True when the notice may name the click/Enter resume action. */
  canResume?: boolean;
  /** True after pointer lock was denied or is unsupported. */
  keyboardLookHint?: boolean;
  /** Audio badge state. The badge is shown only when onToggleAudio is supplied. */
  audioMuted?: boolean;
  onToggleAudio?: () => void;
  language?: 'en' | 'es';
  notebookLines?: readonly string[];
  /** Rescue-status line per arcade game id, shown under the cabinet prompt. Absent shows none. */
  cabinetStatusLines?: Readonly<Record<string, string>>;
  hudStrings?: WorldHudStrings;
  handAction?: 'idle' | 'search' | 'tape-pickup' | 'token-pickup' | 'vcr' | 'vcr-eject' | 'coin';
  /**
   * Optional top-centre stack container owned by the host (the App shell). When given, the overlay portals its top
   * items (panel notice, pointer-lock hint, keyboard-look hint) into it. Absent: they render in the overlay's own stack.
   */
  topSlot?: HTMLElement | null;
  /** Optional bottom-centre stack container owned by the host. Same rule for the prompt, the prop message and the coin cue. */
  bottomSlot?: HTMLElement | null;
}

/** Renders `children` inside the host's stack container, or inside the overlay's own stack when there is none. */
function HudStack({ position, slot, children }: { position: 'top' | 'bottom'; slot?: HTMLElement | null; children: ReactNode }) {
  if (slot) return createPortal(children, slot);
  return <div className={`world-stack world-stack--${position}`}>{children}</div>;
}

/** Rendered inside the World_Wrapper. The top and bottom centre items sit in two flex stacks, so they never overlap. */
export const WorldOverlay = memo(function WorldOverlay({ mode, target = null, lampOn, message = null, card = null, cardPage = 1, onCardPage, track = 0, playingTrack = null, onTrack, notesRead, canResume = true, keyboardLookHint = false, audioMuted = false, onToggleAudio, language = 'en', notebookLines = NO_LINES, cabinetStatusLines, hudStrings, handAction = 'idle', topSlot = null, bottomSlot = null }: WorldOverlayProps) {
  const inspecting = mode === 'inspecting';
  hudStrings ??= language === 'es' ? DEFAULT_WORLD_HUD_ES : DEFAULT_WORLD_HUD;
  return (
    <div className="world-overlay">
      <HudStack position="top" slot={topSlot}>
        {/* The pointer-lock hint exists only while the world waits for capture; any open panel puts the mode in 'inspecting'. */}
        {mode === 'capturePending' ? <CaptureOverlay language={language} /> : null}
        {inspecting ? <PanelOpenNotice canResume={canResume} strings={hudStrings} /> : null}
        {keyboardLookHint && !inspecting ? <KeyboardLookHint strings={hudStrings} /> : null}
      </HudStack>
      <HudStack position="bottom" slot={bottomSlot}>
        {handAction === 'coin' ? <div className="world-hand-cue" role="status" translate="no">{localizeInsertCoin(language)}</div> : null}
        <WorldMessage message={inspecting ? null : message} language={language} lampOn={lampOn} />
        <InteractionPrompt target={inspecting ? null : target} lampOn={lampOn} playingTrack={playingTrack} language={language} cabinetStatusLines={cabinetStatusLines} />
      </HudStack>
      <WorldInspectorCard id={inspecting ? null : card} page={cardPage} onPage={onCardPage} track={track} playingTrack={playingTrack} onTrack={onTrack} notebookLines={notebookLines} language={language} />
      {inspecting ? null : <Crosshair />}
      {notesRead !== undefined && !inspecting ? <NotesCounter read={notesRead} strings={hudStrings} /> : null}
      {onToggleAudio ? <AudioBadge muted={audioMuted} onToggle={onToggleAudio} strings={hudStrings} /> : null}
      <ControlsHint strings={hudStrings} />
    </div>
  );
});
