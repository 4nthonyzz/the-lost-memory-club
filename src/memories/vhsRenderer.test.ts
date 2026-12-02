import { afterEach, describe, expect, it, vi } from 'vitest';
import { THIRD_TAPE_ID } from '../core/contracts';
import { createVhsRenderer, type RenderInput } from './vhsRenderer';
import { createRecordingContext, fingerprint, textCalls, type RecordedCall } from './sceneTestUtils';
import type { VisualParams } from './vhsVisuals';

const PARAMS: VisualParams = {
  atmosphere: 'cold',
  noise: 0,
  jitter: 0,
  chromatic: 0,
  bandShift: 0,
  flicker: 0,
  reveal: 0,
  reducedDistortion: false,
};

const RECOVERING = 'VHS signal recovering...';

interface Harness {
  renderer: NonNullable<ReturnType<typeof createVhsRenderer>>;
  /** Calls recorded on the visible canvas context. */
  mainCalls: RecordedCall[];
  /** Calls recorded on the offscreen scene layer, where scene text is drawn. */
  sceneCalls: RecordedCall[];
  /** Makes the next scene-layer fillRect throw, so one beat draw fails. */
  failNextSceneDraw(): void;
}

function setup(): Harness {
  const main = createRecordingContext();
  const scene = createRecordingContext();
  const channel = createRecordingContext();
  let failNext = false;

  const sceneCtx = new Proxy(scene.ctx, {
    get(target, prop) {
      if (prop === 'fillRect' && failNext) {
        failNext = false;
        return () => {
          throw new Error('beat draw failed');
        };
      }
      const value = Reflect.get(target, prop) as unknown;
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
    set(target, prop, value) {
      return Reflect.set(target, prop, value);
    },
  });

  const layerContexts = [sceneCtx, channel.ctx];
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => layerContexts.shift() ?? null }),
  });

  const canvas = { getContext: () => main.ctx } as unknown as HTMLCanvasElement;
  const renderer = createVhsRenderer(canvas);
  if (!renderer) throw new Error('renderer was not created');
  return {
    renderer,
    mainCalls: main.calls,
    sceneCalls: scene.calls,
    failNextSceneDraw: () => {
      failNext = true;
    },
  };
}

function frame(overrides: Partial<RenderInput> = {}): RenderInput {
  return { tapeId: THIRD_TAPE_ID, time: 0, position: 1, mode: 'playing', params: PARAMS, ...overrides };
}

function sceneTexts(h: Harness, input: RenderInput): string[] {
  const start = h.sceneCalls.length;
  h.renderer.draw(input);
  return textCalls(h.sceneCalls.slice(start)).map((call) => call.text);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('vhsRenderer language handling', () => {
  it('renders an omitted language the same as en', () => {
    const omitted = setup();
    omitted.renderer.draw(frame());
    const explicit = setup();
    explicit.renderer.draw(frame({ language: 'en' }));
    expect(fingerprint(omitted.sceneCalls)).toBe(fingerprint(explicit.sceneCalls));
    expect(textCalls(omitted.sceneCalls).map((c) => c.text)).toContain('NO STATION');
  });

  it('changes drawn text when language changes between draws, without recreating the renderer', () => {
    const h = setup();
    expect(sceneTexts(h, frame({ language: 'en' }))).toContain('NO STATION');
    const es = sceneTexts(h, frame({ language: 'es' }));
    expect(es).toContain('SIN SE\u00d1AL');
    expect(es).not.toContain('NO STATION');
    expect(sceneTexts(h, frame({ language: 'en' }))).toContain('NO STATION');
  });

  it('localizes the clue badge inside a clue window on the same renderer', () => {
    const h = setup();
    const anomaly = { position: 52 };
    expect(sceneTexts(h, frame({ ...anomaly, language: 'en' }))).toContain('CLUE RECORDED');
    expect(sceneTexts(h, frame({ ...anomaly, language: 'es' }))).toContain('PISTA REGISTRADA');
  });
});

describe('vhsRenderer fallback', () => {
  it('shows the recovering fallback when a beat draw throws, then draws normally', () => {
    const h = setup();
    h.failNextSceneDraw();
    h.renderer.draw(frame());
    expect(textCalls(h.mainCalls).map((c) => c.text)).toContain(RECOVERING);

    const mainBefore = h.mainCalls.length;
    expect(sceneTexts(h, frame())).toContain('NO STATION');
    expect(textCalls(h.mainCalls.slice(mainBefore)).map((c) => c.text)).not.toContain(RECOVERING);
  });
});
