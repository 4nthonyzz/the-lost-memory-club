import './ui.css';
import { shelfTapeLabel } from '../memories/storyFlow';
import { getFlowStrings } from './flowStrings';
import type { Language } from './preferences';

export interface InventoryStripProps {
  language: Language;
  tapeIds: readonly string[];
  arcadeTokens: number;
  /** True once the FOR J. box is collected. Optional so existing callers keep working. */
  forJBoxCollected?: boolean;
}

/** A small diegetic pocket inventory: the first tape and the easy arcade tokens are always visible. */
export function InventoryStrip({ language, tapeIds, arcadeTokens, forJBoxCollected = false }: InventoryStripProps) {
  const strings = getFlowStrings(language).inventory;
  return (
    <aside className="inventory-strip" aria-label={strings.title} lang={language}>
      <span className="inventory-strip__title">{strings.title}</span>
      <span className="inventory-strip__group">
        <span className="inventory-strip__label">{strings.tapes}</span>
        {tapeIds.length === 0 ? (
          <span className="inventory-strip__empty">—</span>
        ) : (
          tapeIds.map((tapeId) => (
            <span key={tapeId} className="inventory-strip__item" title={shelfTapeLabel(tapeId, language)}>
              {shelfTapeLabel(tapeId, language).split(' · ')[0]}
            </span>
          ))
        )}
      </span>
      <span className="inventory-strip__tokens" title={strings.foundTokens}>◉ {strings.tokens(arcadeTokens)}</span>
      {forJBoxCollected && <span className="inventory-strip__item inventory-strip__box">{strings.forJBox}</span>}
    </aside>
  );
}
