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

const DEFAULT_WORLD_HUD: WorldHudStrings = {
  language: 'en',
  controlsShow: 'Show controls',
  controlsHide: 'Hide controls',
  controlsLines: ['W A S D: move', 'Arrow keys: move', 'Mouse: look (after clicking the view)', 'I J K L: look with the keyboard', 'E: interact with a station', 'F: pick up a nearby tape, token or box', 'Space: jump', 'Esc: release the mouse', 'M: toggle audio'],
  controlsStatus: 'Station messages appear in the status line at the bottom of the screen.',
  audioOn: 'AUDIO: ON [M]',
  audioMuted: 'AUDIO: MUTED [M]',
  audioLabel: 'Toggle audio (M)',
  notesRead: (read, total) => `NOTES READ: ${read} / ${total}`,
  panelNoticeActive: 'Station request sent. Click the view or press Enter to continue exploring. Messages appear at the bottom of the screen.',
  panelNoticePassive: 'Station request sent. The view resumes when the panel closes. Messages appear at the bottom of the screen.',
  keyboardLookHint: 'Mouse capture is unavailable. Use I J K L to look around and W A S D or the arrow keys to move.',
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
}

/** Rendered inside the World_Wrapper; never covers the App status line. */
export function WorldOverlay({ mode, target = null, lampOn, message = null, card = null, cardPage = 1, onCardPage, track = 0, playingTrack = null, onTrack, notesRead, canResume = true, keyboardLookHint = false, audioMuted = false, onToggleAudio, language = 'en', notebookLines = [], cabinetStatusLines, hudStrings = { ...DEFAULT_WORLD_HUD, language }, handAction = 'idle' }: WorldOverlayProps) {
  const inspecting = mode === 'inspecting';
  return (
    <div className="world-overlay">
      <WorldMessage message={inspecting ? null : message} language={language} lampOn={lampOn} />
      <WorldInspectorCard id={inspecting ? null : card} page={cardPage} onPage={onCardPage} track={track} playingTrack={playingTrack} onTrack={onTrack} notebookLines={notebookLines} language={language} />
      <InteractionPrompt target={inspecting ? null : target} lampOn={lampOn} playingTrack={playingTrack} language={language} cabinetStatusLines={cabinetStatusLines} />
      {inspecting ? null : <Crosshair />}
      {mode === 'capturePending' ? <CaptureOverlay language={language} /> : null}
      {inspecting ? <PanelOpenNotice canResume={canResume} strings={hudStrings} /> : null}
      {keyboardLookHint && !inspecting ? <KeyboardLookHint strings={hudStrings} /> : null}
      {notesRead !== undefined && !inspecting ? <NotesCounter read={notesRead} strings={hudStrings} /> : null}
      {onToggleAudio ? <AudioBadge muted={audioMuted} onToggle={onToggleAudio} strings={hudStrings} /> : null}
      {handAction === 'coin' ? <div className="world-hand-cue" role="status" translate="no">{localizeInsertCoin(language)}</div> : null}
      <ControlsHint strings={hudStrings} />
    </div>
  );
}
