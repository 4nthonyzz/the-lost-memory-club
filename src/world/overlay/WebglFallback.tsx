import type { StationId } from '../../core/contracts';
import { localizeWebglFallback, type WorldLanguage } from '../logic/worldStrings';
import './world.css';

export interface WebglFallbackProps {
  onInspect: (id: StationId) => void;
  language?: WorldLanguage;
}

export function WebglFallback({ onInspect, language = 'en' }: WebglFallbackProps) {
  const text = localizeWebglFallback(language);
  return (
    <div className="world-fallback" role="group" aria-label={text.groupLabel} lang={language}>
      <p>{text.body}</p>
      <div className="world-fallback-actions">
        <button type="button" className="world-button" onClick={() => onInspect('vhs')}>
          {text.inspectTv}
        </button>
        <button type="button" className="world-button" onClick={() => onInspect('arcade')}>
          {text.useArcade}
        </button>
      </div>
    </div>
  );
}
