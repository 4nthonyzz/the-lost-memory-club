import './ui.css';
import { getFlowStrings } from './flowStrings';
import type { Language } from './preferences';
import type { MemberTitleKey } from '../core/progression';
import { FriendPortrait } from './FriendPortrait';
import type { PolaroidFriendId, PolaroidSlot } from './polaroidSlots';

export interface MemberCardProps {
  language: Language;
  /** Title chosen from the ending and the player's actions. Null when no ending was chosen. */
  titleKey: MemberTitleKey | null;
  polaroidCount: number;
  arcadeCount: number;
  /** Seconds from the start of the run to the chosen ending, or null when unknown. */
  playSeconds: number | null;
  onPower: () => void;
  /**
   * Closes the card and returns to the previous panel. Omitted hides the close button (task 42.2: the
   * card is shown inline inside the ending's own cinematic overlay, with nothing separate to return to).
   */
  onClose?: () => void;
  /**
   * Per-slot Polaroid state (see `polaroidSlots.ts`). When omitted, the legacy amber boxes driven by
   * `polaroidCount` are shown. The "Polaroids n/3" counter always uses `polaroidCount`.
   */
  polaroidSlots?: readonly PolaroidSlot[];
}

const FRIEND_NAMES: Readonly<Record<PolaroidFriendId, string>> = { maya: 'Maya', leo: 'Leo', sam: 'Sam' };

function formatTime(seconds: number | null, noTime: string): string {
  if (seconds === null) return noTime;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

export function MemberCard({ language, titleKey, polaroidCount, arcadeCount, playSeconds, onPower, onClose, polaroidSlots }: MemberCardProps) {
  const strings = getFlowStrings(language).member;
  const title = titleKey === null ? '' : strings.titles[titleKey];

  return (
    <section className="member-card" aria-label={language === 'es' ? 'Credencial de socio' : 'Member card'} lang={language}>
      <div className="member-card__band" aria-hidden="true" />
      <div className="member-card__header">
        <span className="member-card__tag" translate="no">MIDNIGHT RENTALS</span>
        <span className="member-card__tag member-card__tag--year" translate="no">1996 {'\u2013'} 1998</span>
      </div>
      <div className="member-card__body">
        {polaroidSlots ? (
          <div className="member-card__polaroid-row">
            {polaroidSlots.map((slot) => {
              const caption =
                slot.state === 'rescued'
                  ? `${FRIEND_NAMES[slot.friend]} \u00b7 ${slot.friend === 'maya' ? strings.slot.rescuedFeminine : strings.slot.rescuedMasculine}`
                  : slot.state === 'developed'
                    ? strings.slot.developed
                    : strings.slot.empty;
              return (
                <figure key={slot.friend} className={`member-card__polaroid member-card__polaroid--${slot.state} member-card__polaroid--${slot.friend}`} data-slot-state={slot.state}>
                  <div className="member-card__photo">
                    {slot.state !== 'empty' && <FriendPortrait friend={slot.friend} silhouette={slot.state === 'developed'} />}
                  </div>
                  <figcaption className="member-card__caption">{caption}</figcaption>
                </figure>
              );
            })}
          </div>
        ) : (
          <div className="member-card__polaroid-row" aria-hidden="true">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className={`member-card__polaroid${index < polaroidCount ? ' member-card__polaroid--filled' : ''}`} />
            ))}
          </div>
        )}
        <dl className="member-card__stats">
          <div>
            <dt>{strings.polaroids}</dt>
            <dd>{`${polaroidCount}/3`}</dd>
          </div>
          <div>
            <dt>{strings.arcades}</dt>
            <dd>{`${arcadeCount}/3`}</dd>
          </div>
          <div>
            <dt>{strings.time}</dt>
            <dd translate="no">{formatTime(playSeconds, strings.noTime)}</dd>
          </div>
        </dl>
        <p className="member-card__title">{title ? `\u{1F3F7} ${title}` : ''}</p>
        {titleKey !== null && <p className="member-card__note">{strings.stamps[titleKey]}</p>}
      </div>
      <div className="member-card__actions">
        {onClose && (
          <button type="button" className="secondary" onClick={onClose}>
            {strings.close}
          </button>
        )}
        <button type="button" className="member-card__power" onClick={onPower} translate="no" aria-label={language === 'es' ? 'Apagar televisor' : 'Power off TV'}>
          {strings.power}
        </button>
      </div>
    </section>
  );
}
