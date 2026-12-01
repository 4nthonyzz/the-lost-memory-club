// @vitest-environment jsdom
// rescued-friends task 3.1: the friend chip is bilingual, exact and carries no key hint.
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { FRIEND_IDS, friendTargets } from '../layout/friends';
import { InteractionPrompt } from './InteractionPrompt';

afterEach(cleanup);

const EXPECTED = {
  en: { maya: 'Maya \u2014 Rescued', leo: 'Leo \u2014 Rescued', sam: 'Sam \u2014 Rescued' },
  es: { maya: 'Maya \u2014 Rescatada', leo: 'Leo \u2014 Rescatado', sam: 'Sam \u2014 Rescatado' },
} as const;

describe('friend prompt chip', () => {
  it('shows the exact bilingual label with no [E] / [F] key hint', () => {
    const all = friendTargets({ maya: true, leo: true, sam: true });
    for (const language of ['en', 'es'] as const) {
      for (const id of FRIEND_IDS) {
        const friend = all.find((f) => f.id === id)!;
        const { container, unmount } = render(createElement(InteractionPrompt, { target: { type: 'friend', friend }, language }));
        const text = container.querySelector('.world-prompt')?.textContent;
        expect(text).toBe(EXPECTED[language][id]);
        expect(text).not.toMatch(/\[[EF]\]|Press|Pulsa/);
        unmount();
      }
    }
  });

  it('shows nothing without a target', () => {
    const { container } = render(createElement(InteractionPrompt, { target: null, language: 'en' }));
    expect(container.querySelector('.world-prompt')).toBeNull();
  });
});
