// @vitest-environment jsdom
// cabinet-menu-hud 3.1: the world overlay puts its top and bottom centre items in two stacks, either its own
// (no host slots) or the host's (slots given), in a fixed DOM order. The pointer-lock hint exists only while capturing.
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { SNAKE_GAME_ID } from '../../core/contracts';
import { WorldOverlay, type WorldOverlayProps } from './WorldOverlay';

afterEach(cleanup);

const MESSAGE = { id: 'desk-lamp-left', text: 'Desk lamp ON' } as WorldOverlayProps['message'];

function overlay(props: Partial<WorldOverlayProps> = {}) {
  return createElement(WorldOverlay, { mode: 'active', ...props } as WorldOverlayProps);
}

const childClasses = (el: Element | null): string[] => [...(el?.children ?? [])].map((c) => c.className.split(' ')[0]);

describe('WorldOverlay stacks without host slots', () => {
  it('renders the bottom items inside one bottom stack: coin cue, message, then prompt', () => {
    const { container } = render(overlay({ target: 'vhs', message: MESSAGE, handAction: 'coin' }));
    const bottom = container.querySelector('.world-stack--bottom');
    expect(bottom).not.toBeNull();
    expect(childClasses(bottom)).toEqual(['world-hand-cue', 'world-message-region', 'world-prompt-region']);
    expect(bottom?.querySelector('.world-prompt')?.textContent).toContain('Use TV & VCR');
  });

  it('keeps the cabinet status chip inside the prompt region of the bottom stack', () => {
    const { container } = render(
      overlay({
        target: { type: 'station', station: { id: 'arcade', arcadeGame: 'snake' } } as never,
        cabinetStatusLines: { [SNAKE_GAME_ID]: 'Maya status' },
      }),
    );
    const region = container.querySelector('.world-stack--bottom .world-prompt-region');
    expect(region).not.toBeNull();
    expect(region?.querySelector('.world-prompt')).not.toBeNull();
    expect(region?.querySelector('.world-prompt-status')?.textContent).toBe('Maya status');
  });

  it('renders the pointer-lock hint and the keyboard-look hint inside the top stack, hint first', () => {
    const { container } = render(overlay({ mode: 'capturePending', keyboardLookHint: true }));
    const top = container.querySelector('.world-stack--top');
    expect(childClasses(top)).toEqual(['world-capture', 'world-chip']);
    expect(top?.querySelector('.world-keyboard-look')).not.toBeNull();
  });

  it('shows the pointer-lock hint only while capture is pending', () => {
    for (const mode of ['active', 'inspecting'] as const) {
      const { container, unmount } = render(overlay({ mode }));
      expect(container.querySelector('.world-capture')).toBeNull();
      unmount();
    }
    const { container } = render(overlay({ mode: 'capturePending' }));
    expect(container.querySelector('.world-stack--top .world-capture')).not.toBeNull();
  });

  it('replaces the hint with the panel notice, inside the top stack, while a panel is open', () => {
    const { container } = render(overlay({ mode: 'inspecting', keyboardLookHint: true }));
    const top = container.querySelector('.world-stack--top');
    expect(top?.querySelector('.world-capture')).toBeNull();
    expect(top?.querySelector('.world-keyboard-look')).toBeNull();
    expect(top?.querySelector('.world-panel-notice')).not.toBeNull();
  });

  it('hides the prompt and the message while a panel is open', () => {
    const { container } = render(overlay({ mode: 'inspecting', target: 'vhs', message: MESSAGE }));
    expect(container.querySelector('.world-prompt')).toBeNull();
    expect(container.querySelector('.world-message')).toBeNull();
  });

  it('keeps the corner elements outside both stacks', () => {
    const { container } = render(overlay({ notesRead: 2, onToggleAudio: () => undefined }));
    for (const selector of ['.world-notes', '.world-audio', '.world-controls']) {
      const el = container.querySelector(selector);
      expect(el).not.toBeNull();
      expect(el?.closest('.world-stack')).toBeNull();
    }
  });
});

describe('WorldOverlay stacks with host slots', () => {
  function slots() {
    const top = document.createElement('div');
    const bottom = document.createElement('div');
    document.body.append(top, bottom);
    return { top, bottom };
  }

  it('portals the top and bottom items into the host containers, and renders no stack of its own', () => {
    const { top, bottom } = slots();
    const { container } = render(overlay({ mode: 'capturePending', target: 'vhs', message: MESSAGE, handAction: 'coin', topSlot: top, bottomSlot: bottom }));
    expect(container.querySelector('.world-stack')).toBeNull();
    expect(childClasses(top)).toEqual(['world-capture']);
    expect(childClasses(bottom)).toEqual(['world-hand-cue', 'world-message-region', 'world-prompt-region']);
    expect(container.querySelector('.world-prompt-region')).toBeNull();
    top.remove();
    bottom.remove();
  });

  it('puts the panel notice in the host top container while a panel is open', () => {
    const { top, bottom } = slots();
    render(overlay({ mode: 'inspecting', topSlot: top, bottomSlot: bottom }));
    expect(top.querySelector('.world-panel-notice')).not.toBeNull();
    expect(top.querySelector('.world-capture')).toBeNull();
    top.remove();
    bottom.remove();
  });
});
