// @vitest-environment jsdom

import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAPTURE_LEAD, CAPTURE_TAIL } from './captureState';
import { ACTS, ARCHIVE_TAPE } from './fragments/memoryCatalog';
import { getPlayerStrings } from './i18n';
import { TRANSPORT_FPS, type TapeDefinition } from './restoration/types';
import { VhsPlayerContent, type VhsPlayerProps } from './VhsPlayer';

const strings = getPlayerStrings('en');
const TAPE: TapeDefinition = ACTS[0]!.tape;
const WINDOW = TAPE.clueWindows[0]!;
const WINDOW_START = WINDOW.startFrame / TRANSPORT_FPS;
const WINDOW_END = WINDOW.endFrame / TRANSPORT_FPS;
/** A position inside the open capture window that is still before the clue is reported. */
const IN_WINDOW = WINDOW_START - CAPTURE_LEAD / 2;
const AFTER_WINDOW = WINDOW_END + CAPTURE_TAIL + 0.5;

let clock = 0;
let frameCallback: FrameRequestCallback | null = null;

/** Advances the player loop by one 100 ms frame. */
function tick(): void {
  clock += 100;
  const callback = frameCallback;
  frameCallback = null;
  act(() => callback?.(clock));
}

function renderPlayer(overrides: Partial<VhsPlayerProps> = {}) {
  const props: VhsPlayerProps = {
    tape: TAPE,
    language: 'en',
    reducedDistortion: false,
    muted: true,
    onClueDetected: vi.fn(),
    onPhotoCaptured: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  const view = render(createElement(VhsPlayerContent, props));
  return { props, ...view };
}

function seek(position: number): void {
  fireEvent.change(screen.getByLabelText(strings.timeline), { target: { value: String(position) } });
}

/** Seeks just before the end and ticks once so the transport stops at the end of the tape. */
function playToEnd(tape: TapeDefinition): void {
  seek(tape.duration - 0.05);
  tick();
}

const captureButton = () => document.querySelector<HTMLButtonElement>('.vhs-capture-button');
const hud = () => document.querySelector<HTMLElement>('.vhs-anomaly-hud');
const missed = () => document.querySelector<HTMLElement>('.vhs-missed-message');
const notice = () => document.querySelector<HTMLElement>('.vhs-notice');

beforeEach(() => {
  clock = 0;
  frameCallback = null;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frameCallback = callback;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('VhsPlayerContent capture prompt and button', () => {
  it('shows the HUD and button only while the capture window is open', () => {
    renderPlayer();
    expect(captureButton()).toBeNull();
    expect(hud()).toBeNull();

    seek(IN_WINDOW);
    expect(captureButton()).not.toBeNull();
    expect(captureButton()!.tagName).toBe('BUTTON');
    expect(captureButton()!.textContent).toBe(strings.captureButton);
    expect(hud()).not.toBeNull();

    seek(AFTER_WINDOW);
    expect(captureButton()).toBeNull();
    expect(hud()).toBeNull();
  });

  it('announces the anomaly through an aria-live=polite region', () => {
    renderPlayer();
    seek(IN_WINDOW);
    expect(hud()!.getAttribute('aria-live')).toBe('polite');
    expect(hud()!.textContent).toBe(strings.anomalyHud);
  });

  it('clicking the button captures exactly once and removes the prompt', () => {
    const { props } = renderPlayer();
    seek(IN_WINDOW);
    fireEvent.click(captureButton()!);
    expect(props.onPhotoCaptured).toHaveBeenCalledTimes(1);
    expect(props.onPhotoCaptured).toHaveBeenCalledWith(TAPE.id, `${TAPE.id}-memory`);
    expect(captureButton()).toBeNull();
    expect(hud()).toBeNull();
  });

  it('pressing Space captures exactly once and removes the prompt', () => {
    const { props, container } = renderPlayer();
    seek(IN_WINDOW);
    fireEvent.keyDown(container.querySelector('section')!, { key: ' ' });
    expect(props.onPhotoCaptured).toHaveBeenCalledTimes(1);
    expect(captureButton()).toBeNull();
  });

  it('click followed by Space in the same window does not capture twice', () => {
    const { props, container } = renderPlayer();
    seek(IN_WINDOW);
    fireEvent.click(captureButton()!);
    fireEvent.keyDown(container.querySelector('section')!, { key: ' ' });
    expect(props.onPhotoCaptured).toHaveBeenCalledTimes(1);
  });

  it('keeps keyboard focus on the player after capturing so other controls still work', () => {
    const { container } = renderPlayer();
    seek(IN_WINDOW);
    fireEvent.click(captureButton()!);
    expect(document.activeElement).toBe(container.querySelector('section'));
  });
});

describe('VhsPlayerContent capture confirmation', () => {
  it('reads POLAROID CAPTURED \u2014 ARCADE UNLOCKED when the capture unlocks the cabinet', () => {
    renderPlayer({ willUnlockArcade: true, nextStepHint: 'Find the cabinet' });
    seek(IN_WINDOW);
    fireEvent.click(captureButton()!);
    expect(notice()!.getAttribute('role')).toBe('status');
    expect(notice()!.textContent).toBe('POLAROID CAPTURED \u2014 ARCADE UNLOCKED');
  });

  it('shows the hint and never claims an unlock when the capture does not unlock the cabinet', () => {
    renderPlayer({ willUnlockArcade: false, nextStepHint: 'Find the missing clue' });
    seek(IN_WINDOW);
    fireEvent.click(captureButton()!);
    expect(notice()!.textContent).toBe('POLAROID CAPTURED \u2014 Find the missing clue');
    expect(notice()!.textContent).not.toContain('ARCADE UNLOCKED');
  });

  it('defaults to the conservative message when the props are omitted', () => {
    renderPlayer();
    seek(IN_WINDOW);
    fireEvent.click(captureButton()!);
    expect(notice()!.textContent).toBe('POLAROID CAPTURED');
  });
});

describe('VhsPlayerContent missed message', () => {
  it('appears in its own status element when the tape ends without a capture', () => {
    renderPlayer();
    expect(missed()).toBeNull();
    playToEnd(TAPE);
    expect(missed()).not.toBeNull();
    expect(missed()!.getAttribute('role')).toBe('status');
    expect(missed()!.textContent).toBe(strings.missedAnomaly);
  });

  it('hides when playback restarts', () => {
    const { container } = renderPlayer();
    playToEnd(TAPE);
    expect(missed()).not.toBeNull();
    fireEvent.click(container.querySelector('.vhs-controls__main')!);
    expect(missed()).toBeNull();
  });

  it('never shows once the Polaroid was captured, including after a replay to the end', () => {
    const { container } = renderPlayer();
    seek(IN_WINDOW);
    fireEvent.click(captureButton()!);
    playToEnd(TAPE);
    expect(missed()).toBeNull();
    fireEvent.click(container.querySelector('.vhs-controls__main')!);
    playToEnd(TAPE);
    expect(missed()).toBeNull();
  });

  it('never shows for the Archive tape', () => {
    renderPlayer({ tape: ARCHIVE_TAPE });
    playToEnd(ARCHIVE_TAPE);
    expect(missed()).toBeNull();
  });
});

describe('VhsPlayerContent reduced distortion', () => {
  it('adds the reduced modifier class on the player root', () => {
    const { container } = renderPlayer({ reducedDistortion: true });
    expect(container.querySelector('section')!.classList.contains('vhs-player--reduced')).toBe(true);
    seek(IN_WINDOW);
    expect(container.querySelector('.vhs-player--reduced .vhs-anomaly-hud')).not.toBeNull();
    expect(container.querySelector('.vhs-player--reduced .vhs-capture-button')).not.toBeNull();
  });

  it('does not add the modifier when distortion is full', () => {
    const { container } = renderPlayer();
    expect(container.querySelector('section')!.classList.contains('vhs-player--reduced')).toBe(false);
  });

  it('skips the capture flash when reduced, and shows it otherwise', () => {
    const reduced = renderPlayer({ reducedDistortion: true });
    seek(IN_WINDOW);
    fireEvent.click(captureButton()!);
    expect(document.querySelector('.vhs-flash')).toBeNull();
    reduced.unmount();

    renderPlayer({ reducedDistortion: false });
    seek(IN_WINDOW);
    fireEvent.click(captureButton()!);
    expect(document.querySelector('.vhs-flash')).not.toBeNull();
  });
});
