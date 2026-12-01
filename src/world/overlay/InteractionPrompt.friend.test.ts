// @vitest-environment jsdom
// rescued-friends task 3.1 / friend-dialogue 1.1: the friend chip is bilingual and exact, with an [E] suffix.
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { FRIEND_IDS, friendTargets } from '../layout/friends';
import { InteractionPrompt } from './InteractionPrompt';

afterEach(cleanup);

const EXPECTED = {
  en: { maya: 'Maya \u2014 Rescued [E]', leo: 'Leo \u2014 Rescued [E]', sam: 'Sam \u2014 Rescued [E]' },
  es: { maya: 'Maya \u2014 Rescatada [E]', leo: 'Leo \u2014 Rescatado [E]', sam: 'Sam \u2014 Rescatado [E]' },
} as const;

describe('friend prompt chip', () => {
  it('shows the exact bilingual label with an [E] suffix and no [F] or Press / Pulsa text', () => {
    const all = friendTargets({ maya: true, leo: true, sam: true });
    for (const language of ['en', 'es'] as const) {
      for (const id of FRIEND_IDS) {
        const friend = all.find((f) => f.id === id)!;
        const { container, unmount } = render(createElement(InteractionPrompt, { target: { type: 'friend', friend }, language }));
        const text = container.querySelector('.world-prompt')?.textContent;
        expect(text).toBe(EXPECTED[language][id]);
        expect(text).not.toMatch(/\[F\]|Press|Pulsa/);
        unmount();
      }
    }
  });

  it('shows nothing without a target', () => {
    const { container } = render(createElement(InteractionPrompt, { target: null, language: 'en' }));
    expect(container.querySelector('.world-prompt')).toBeNull();
  });
});
