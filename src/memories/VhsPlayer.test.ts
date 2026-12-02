// @vitest-environment jsdom

import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAPTURE_LEAD, CAPTURE_TAIL } from './captureState';
import { ACTS, ARCHIVE_TAPE } from './fragments/memoryCatalog';
import { getPlayerStrings } from './i18n';
import { TRANSPORT_FPS, type TapeDefinition } from './restoration/types';
import { VhsPlayerContent, type VhsPlayerProps } from './VhsPlayer';
import * as rendererModule from './vhsRenderer';
import type { RenderInput } from './vhsRenderer';

// The renderer factory is wrapped so a test can observe draw calls; by default it delegates to the real one.
vi.mock('./vhsRenderer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./vhsRenderer')>();
  return { ...actual, createVhsRenderer: vi.fn(actual.createVhsRenderer) };
});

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

  it('renders a FOR J. pickup hint ending in [F] unchanged and never shows [E] for the pickup', () => {
    const hint = '5. Pick up the FOR J. box on the counter beside the TV [F]';
    renderPlayer({ willUnlockArcade: false, nextStepHint: hint });
    seek(IN_WINDOW);
    fireEvent.click(captureButton()!);
    expect(notice()!.textContent).toBe(`POLAROID CAPTURED \u2014 ${hint}`);
    expect(notice()!.textContent).toContain('[F]');
    expect(notice()!.textContent).not.toContain('[E]');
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

describe('VhsPlayerContent renderer inputs (language and calm distortion)', () => {
  let draws: RenderInput[];

  beforeEach(() => {
    draws = [];
    vi.mocked(rendererModule.createVhsRenderer).mockImplementation(() => ({
      draw: (input: RenderInput) => {
        draws.push(input);
      },
    }));
  });

  afterEach(() => {
    vi.mocked(rendererModule.createVhsRenderer).mockReset();
  });

  it('passes the current language to the renderer on the first draw', () => {
    renderPlayer({ language: 'es' });
    tick();
    expect(draws.length).toBeGreaterThan(0);
    expect(draws[draws.length - 1]!.language).toBe('es');
  });

  it('delivers a language change to the next draw call', () => {
    const { props, rerender } = renderPlayer({ language: 'en' });
    tick();
    expect(draws[draws.length - 1]!.language).toBe('en');

    rerender(createElement(VhsPlayerContent, { ...props, language: 'es' }));
    tick();
    expect(draws[draws.length - 1]!.language).toBe('es');
  });

  it('passes reducedDistortion=true to the renderer params with the calm values', () => {
    renderPlayer({ reducedDistortion: true });
    tick();
    const params = draws[draws.length - 1]!.params;
    expect(params.reducedDistortion).toBe(true);
    expect(params.jitter).toBe(0);
    expect(params.flicker).toBe(0);
  });

  it('delivers a reducedDistortion change to the next draw call', () => {
    const { props, rerender } = renderPlayer({ reducedDistortion: false });
    tick();
    expect(draws[draws.length - 1]!.params.reducedDistortion).toBe(false);

    rerender(createElement(VhsPlayerContent, { ...props, reducedDistortion: true }));
    tick();
    expect(draws[draws.length - 1]!.params.reducedDistortion).toBe(true);
  });
});

/** Deterministic PRNG (mulberry32) so the seeded loops below are reproducible. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const modeText = () => document.querySelector<HTMLElement>('.vhs-osd__mode')!.textContent ?? '';
const isPlaying = () => modeText().startsWith('PLAY');
const mainButton = () => document.querySelector<HTMLButtonElement>('.vhs-controls__main')!;
const ejectButton = () => document.querySelector<HTMLButtonElement>('.vhs-secondary')!;
/** Interior window positions (0.1 s margin keeps the range input's 0.04 s step rounding inside the window). */
const WINDOW_LOW = Math.max(0, WINDOW_START - CAPTURE_LEAD) + 0.1;
const WINDOW_HIGH = WINDOW_END + CAPTURE_TAIL - 0.1;
const BEFORE_WINDOW = Math.max(0, WINDOW_START - CAPTURE_LEAD - 1);

/** Fires Space on an element and returns true when the default action (a native button click) was NOT prevented. */
function pressSpace(target: Element): boolean {
  return fireEvent.keyDown(target, { key: ' ' });
}

describe('Capture window geometry (gameplay-polish 4.1)', () => {
  it('uses the widened lead and tail', () => {
    expect(CAPTURE_LEAD).toBe(1.5);
    expect(CAPTURE_TAIL).toBe(3.5);
  });

  it('keeps an out-of-window position available for the toggle checks', () => {
    expect(WINDOW_START - CAPTURE_LEAD - 0.5).toBeGreaterThan(0);
    expect(WINDOW_LOW).toBeLessThan(WINDOW_HIGH);
  });
});

describe('Property 6: capture possible on every open-window frame regardless of play state', () => {
  it('Space captures exactly once from any open-window position, playing or paused', () => {
    // **Validates: Requirements 4.1, 4.2, 4.5, 4.6**
    const rand = rng(46);
    for (let i = 0; i < 24; i += 1) {
      const position = WINDOW_LOW + rand() * (WINDOW_HIGH - WINDOW_LOW);
      const pauseInside = i % 2 === 1;
      const { props, container, unmount } = renderPlayer();
      seek(position);
      if (pauseInside) {
        fireEvent.click(mainButton());
        expect(isPlaying()).toBe(false);
      }
      expect(captureButton()).not.toBeNull();
      const section = container.querySelector('section')!;
      pressSpace(section);
      pressSpace(section);
      expect(props.onPhotoCaptured).toHaveBeenCalledTimes(1);
      expect(captureButton()).toBeNull();
      unmount();
    }
  });
});

describe('Property 7: Space never toggles playback in-window, always toggles out-of-window', () => {
  const targets: Array<[string, () => Element]> = [
    ['root', () => document.querySelector('section')!],
    ['Play/Pause button', mainButton],
    ['Eject button', ejectButton],
  ];

  it('in-window Space captures without changing the play mode, whichever element has focus', () => {
    // **Validates: Requirements 4.2, 4.4**
    const rand = rng(47);
    for (let i = 0; i < 24; i += 1) {
      const [, getTarget] = targets[i % targets.length]!;
      const { props, unmount } = renderPlayer();
      seek(WINDOW_LOW + rand() * (WINDOW_HIGH - WINDOW_LOW));
      const before = isPlaying();
      const notPrevented = pressSpace(getTarget());
      expect(notPrevented).toBe(false);
      expect(isPlaying()).toBe(before);
      expect(props.onPhotoCaptured).toHaveBeenCalledTimes(1);
      unmount();
    }
  });

  it('a held Space (key repeat) and its keyup never toggle playback after the capture', () => {
    const { props } = renderPlayer();
    seek(IN_WINDOW);
    const button = mainButton();
    expect(fireEvent.keyDown(button, { key: ' ' })).toBe(false);
    expect(fireEvent.keyDown(button, { key: ' ', repeat: true })).toBe(false);
    expect(fireEvent.keyUp(button, { key: ' ' })).toBe(false);
    expect(props.onPhotoCaptured).toHaveBeenCalledTimes(1);
    expect(isPlaying()).toBe(true);
  });

  it('out-of-window Space toggles playback on the player root, never capturing', () => {
    // **Validates: Requirements 4.4**
    const rand = rng(48);
    for (let i = 0; i < 12; i += 1) {
      const position = rand() < 0.5 ? rand() * BEFORE_WINDOW : AFTER_WINDOW + rand() * 2;
      const { props, container, unmount } = renderPlayer();
      seek(Math.min(position, TAPE.duration - 1));
      if (captureButton()) {
        unmount();
        continue;
      }
      const section = container.querySelector('section')!;
      const start = isPlaying();
      pressSpace(section);
      expect(isPlaying()).toBe(!start);
      pressSpace(section);
      expect(isPlaying()).toBe(start);
      expect(props.onPhotoCaptured).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('after the photo is taken Space toggles playback again, even inside the old window', () => {
    const { props, container } = renderPlayer();
    seek(IN_WINDOW);
    pressSpace(container.querySelector('section')!);
    const start = isPlaying();
    pressSpace(container.querySelector('section')!);
    expect(isPlaying()).toBe(!start);
    expect(props.onPhotoCaptured).toHaveBeenCalledTimes(1);
  });
});

describe('Space capture after Replay or a timeline scrub (gameplay-polish 4.4)', () => {
  it('captures on the first press after Replay (focus on the Play button) and a scrub into the window', () => {
    // **Validates: Requirements 4.3, 4.7**
    const { props } = renderPlayer();
    playToEnd(TAPE);
    fireEvent.click(mainButton());
    expect(isPlaying()).toBe(true);
    seek(WINDOW_START - CAPTURE_LEAD + 0.1);
    pressSpace(mainButton());
    expect(props.onPhotoCaptured).toHaveBeenCalledTimes(1);
    expect(isPlaying()).toBe(true);
  });

  it('captures on the first press right after scrubbing into the window while playing', () => {
    const { props, container } = renderPlayer();
    seek(WINDOW_END + CAPTURE_TAIL - 0.1);
    pressSpace(container.querySelector('section')!);
    expect(props.onPhotoCaptured).toHaveBeenCalledTimes(1);
    expect(isPlaying()).toBe(true);
  });

  it('auto-resumes when a paused tape is scrubbed into the window, then captures on the first press', () => {
    const { props, container } = renderPlayer();
    fireEvent.click(mainButton());
    expect(isPlaying()).toBe(false);
    seek(IN_WINDOW);
    expect(isPlaying()).toBe(true);
    pressSpace(container.querySelector('section')!);
    expect(props.onPhotoCaptured).toHaveBeenCalledTimes(1);
    expect(isPlaying()).toBe(true);
  });

  it('does not fight a deliberate pause inside an already-open window, and still captures while paused', () => {
    const { props, container } = renderPlayer();
    seek(IN_WINDOW);
    fireEvent.click(mainButton());
    expect(isPlaying()).toBe(false);
    expect(captureButton()).not.toBeNull();
    pressSpace(container.querySelector('section')!);
    expect(props.onPhotoCaptured).toHaveBeenCalledTimes(1);
    expect(isPlaying()).toBe(false);
  });

  it('does not auto-resume a paused tape that is scrubbed outside the window', () => {
    renderPlayer();
    fireEvent.click(mainButton());
    seek(AFTER_WINDOW);
    expect(isPlaying()).toBe(false);
  });

  it('records no second capture when the window is re-entered after a capture', () => {
    const { props, container } = renderPlayer();
    seek(IN_WINDOW);
    pressSpace(container.querySelector('section')!);
    playToEnd(TAPE);
    fireEvent.click(mainButton());
    seek(IN_WINDOW);
    expect(captureButton()).toBeNull();
    pressSpace(container.querySelector('section')!);
    expect(props.onPhotoCaptured).toHaveBeenCalledTimes(1);
  });
});
