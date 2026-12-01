// @vitest-environment jsdom
// friend-art-upgrade 4.1 (Requirements 4.1, 4.2, 4.3), Property 6: slot state matches rescue.
// fast-check is not a dependency, so the 8 rescued subsets x 8 captured subsets x 2 languages are enumerated exhaustively.
import { createElement } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemberCard } from './MemberCard';
import { portraitRuns } from './FriendPortrait';
import { derivePolaroidSlots, POLAROID_FRIEND_IDS, type FriendFlags } from './polaroidSlots';
import type { Language } from './preferences';

afterEach(() => cleanup());

const NAMES = { maya: 'Maya', leo: 'Leo', sam: 'Sam' } as const;

function flagsFromMask(mask: number): FriendFlags {
  return { maya: (mask & 1) !== 0, leo: (mask & 2) !== 0, sam: (mask & 4) !== 0 };
}

function renderCard(language: Language, rescued: FriendFlags, captured: FriendFlags) {
  const photoCount = POLAROID_FRIEND_IDS.filter((id) => captured[id]).length;
  return render(
    createElement(MemberCard, {
      language,
      titleKey: null,
      polaroidCount: photoCount,
      arcadeCount: POLAROID_FRIEND_IDS.filter((id) => rescued[id]).length,
      playSeconds: 60,
      onPower: vi.fn(),
      polaroidSlots: derivePolaroidSlots(rescued, captured),
    }),
  );
}

function captionOf(slot: Element): string {
  return slot.querySelector('.member-card__caption')?.textContent ?? '';
}

describe('Polaroid slots on the member card', () => {
  it('shows portrait, developed photo or empty per slot for every rescued x captured combination, in EN and ES', () => {
    const expected: Record<Language, { rescued: Record<string, string>; developed: string; empty: string }> = {
      en: { rescued: { maya: 'Maya \u00b7 Rescued', leo: 'Leo \u00b7 Rescued', sam: 'Sam \u00b7 Rescued' }, developed: 'Photo taken', empty: 'Empty' },
      es: { rescued: { maya: 'Maya \u00b7 Rescatada', leo: 'Leo \u00b7 Rescatado', sam: 'Sam \u00b7 Rescatado' }, developed: 'Foto hecha', empty: 'Vac\u00eda' },
    };
    for (const language of ['en', 'es'] as const) {
      for (let rescuedMask = 0; rescuedMask < 8; rescuedMask += 1) {
        for (let capturedMask = 0; capturedMask < 8; capturedMask += 1) {
          const rescued = flagsFromMask(rescuedMask);
          const captured = flagsFromMask(capturedMask);
          const { container, unmount } = renderCard(language, rescued, captured);
          const slots = Array.from(container.querySelectorAll('.member-card__polaroid'));
          expect(slots).toHaveLength(3);
          POLAROID_FRIEND_IDS.forEach((id, index) => {
            const slot = slots[index]!;
            const svg = slot.querySelector('svg');
            if (rescued[id]) {
              expect(slot.getAttribute('data-slot-state')).toBe('rescued');
              expect(svg?.classList.contains('friend-portrait--silhouette')).toBe(false);
              expect(captionOf(slot)).toBe(expected[language].rescued[id]);
              expect(captionOf(slot)).toContain(NAMES[id]);
            } else if (captured[id]) {
              expect(slot.getAttribute('data-slot-state')).toBe('developed');
              expect(svg?.classList.contains('friend-portrait--silhouette')).toBe(true);
              expect(captionOf(slot)).toBe(expected[language].developed);
            } else {
              expect(slot.getAttribute('data-slot-state')).toBe('empty');
              expect(svg).toBeNull();
              expect(captionOf(slot)).toBe(expected[language].empty);
            }
          });
          unmount();
        }
      }
    }
  });

  it('keeps portraits decorative: aria-hidden crisp SVG rects, no <img>', () => {
    const { container } = renderCard('en', flagsFromMask(7), flagsFromMask(7));
    const svgs = Array.from(container.querySelectorAll('svg'));
    expect(svgs).toHaveLength(3);
    for (const svg of svgs) {
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('shape-rendering')).toBe('crispEdges');
      expect(svg.querySelectorAll('rect').length).toBeGreaterThan(10);
    }
    expect(container.querySelector('img')).toBeNull();
  });

  it('uses each friend\u2019s signature colour in their portrait', () => {
    const { container } = renderCard('en', flagsFromMask(7), flagsFromMask(7));
    const fills = (cls: string) => Array.from(container.querySelectorAll(`.${cls} rect`)).map((rect) => rect.getAttribute('fill'));
    expect(fills('friend-portrait--maya')).toContain('#ff6b9d');
    expect(fills('friend-portrait--leo')).toContain('#ffb347');
    expect(fills('friend-portrait--sam')).toContain('#38e8ff');
  });

  it('draws only inside the 16x16 grid', () => {
    for (const id of POLAROID_FRIEND_IDS) {
      for (const run of portraitRuns(id)) {
        expect(run.x).toBeGreaterThanOrEqual(0);
        expect(run.x + run.width).toBeLessThanOrEqual(16);
        expect(run.y).toBeLessThan(16);
      }
    }
  });

  it('leaves the Polaroids n/3 counter driven by polaroidCount only', () => {
    // Two photos captured, one friend rescued with no photo of its own: the counter still reads 2/3.
    const { container } = renderCard('en', flagsFromMask(4), flagsFromMask(3));
    expect(container.querySelector('.member-card__stats')?.textContent).toContain('2/3');
  });

  it('keeps the legacy amber boxes when polaroidSlots is omitted', () => {
    const { container } = render(createElement(MemberCard, { language: 'en', titleKey: null, polaroidCount: 2, arcadeCount: 0, playSeconds: null, onPower: vi.fn() }));
    expect(container.querySelectorAll('.member-card__polaroid--filled')).toHaveLength(2);
    expect(container.querySelector('svg')).toBeNull();
  });
});
