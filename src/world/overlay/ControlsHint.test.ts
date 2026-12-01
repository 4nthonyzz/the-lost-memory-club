// @vitest-environment jsdom
// Gameplay polish task 6.4: the controls hint starts collapsed and is a keyboard-operable toggle.
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ControlsHint } from './ControlsHint';
import type { WorldHudStrings } from './WorldOverlay';

const strings: WorldHudStrings = {
  language: 'en',
  controlsShow: 'Show controls',
  controlsHide: 'Hide controls',
  controlsLines: ['W A S D: move', 'Mouse: look', 'M: toggle audio'],
  controlsStatus: 'Status line note.',
  audioOn: 'AUDIO: ON [M]',
  audioMuted: 'AUDIO: MUTED [M]',
  audioLabel: 'Toggle audio (M)',
  notesRead: (r, t) => `${r}/${t}`,
  panelNoticeActive: 'a',
  panelNoticePassive: 'p',
  keyboardLookHint: 'k',
};

afterEach(cleanup);

describe('ControlsHint', () => {
  it('starts collapsed with a real <button> toggle', () => {
    const { container } = render(createElement(ControlsHint, { strings }));
    const toggle = screen.getByRole('button', { name: 'Show controls' });
    expect(toggle.tagName).toBe('BUTTON');
    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    const body = container.querySelector('#world-controls-body') as HTMLElement;
    expect(body.hidden).toBe(true);
  });

  it('activating the toggle reveals the unmodified controlsLines, and again hides them', () => {
    const { container } = render(createElement(ControlsHint, { strings }));
    fireEvent.click(screen.getByRole('button', { name: 'Show controls' }));
    const body = container.querySelector('#world-controls-body') as HTMLElement;
    expect(body.hidden).toBe(false);
    expect([...body.querySelectorAll('li')].map((li) => li.textContent)).toEqual([...strings.controlsLines]);
    expect(body.querySelector('p')?.textContent).toBe(strings.controlsStatus);
    const toggle = screen.getByRole('button', { name: 'Hide controls' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(body.hidden).toBe(true);
  });
});
