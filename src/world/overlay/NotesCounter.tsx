import type { WorldHudStrings } from './WorldOverlay';
import { READABLE_COUNT } from '../logic/archiveDocuments';

export interface NotesCounterProps {
  read: number;
  total?: number;
  strings: WorldHudStrings;
}

export function NotesCounter({ read, total = READABLE_COUNT, strings }: NotesCounterProps) {
  return (
    <div className="world-notes" role="group" aria-label={strings.notesRead(read, total)} lang={strings.language}>
      <span className="world-chip">{strings.notesRead(read, total)}</span>
    </div>
  );
}
