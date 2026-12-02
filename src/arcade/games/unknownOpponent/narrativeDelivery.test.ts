import { describe, expect, it, vi } from 'vitest';

import type { VoiceLine, VoicePlayer, VoicePlayerStatus } from './voiceTypes';
import { createSubtitleQueue } from '../../shared/subtitles';
import type { UoLanguage } from './languagePreference';
import { createPhaseDialogueTracker } from './narrative';
import type { PhaseDialogue } from './narrative';
import { createNarrativeDelivery } from './narrativeDelivery';

/*
 * The integrated LAST EXIT never supplies a voice player (procedural audio only, no speech synthesis). The
 * delivery module keeps its optional voice contract, so it is exercised here with an in-memory fake player.
 */
function fakeVoice(options: { throwOnSpeak?: boolean; muted?: boolean } = {}) {
  const spoken: VoiceLine[] = [];
  let cancels = 0;
  let active = false;
  const player: VoicePlayer = {
    speak(line) {
      if (options.throwOnSpeak === true) throw new Error('voice failed');
      if (options.muted === true) return { id: line.id, mode: 'subtitles', active: false, cancel: () => undefined };
      spoken.push(line);
      active = true;
      return {
        id: line.id,
        mode: 'speech',
        get active() {
          return active;
        },
        cancel: () => {
          active = false;
        },
      };
    },
    cancel() {
      cancels += 1;
      active = false;
    },
    syncSettings: () => undefined,
    dispose() {
      active = false;
    },
    get status(): VoicePlayerStatus {
      return { disposed: false, active, mode: active ? 'speech' : 'none' };
    },
  };
  return { player, spoken, cancels: () => cancels };
}

function dialogue(phase: 'anomaly' | 'entity' | 'reflection' = 'anomaly'): PhaseDialogue {
  const tracker = createPhaseDialogueTracker();
  const d = tracker.accept(phase);
  if (d === null) throw new Error('expected a dialogue');
  return d;
}

function setup(
  over: { lang?: { value: UoLanguage }; voice?: ReturnType<typeof fakeVoice> | null; voiceEnabled?: () => boolean } = {},
) {
  const subtitles = createSubtitleQueue();
  const lang = over.lang ?? { value: 'en' as UoLanguage };
  const fake = over.voice === undefined ? fakeVoice() : over.voice;
  const delivery = createNarrativeDelivery({
    voice: fake === null ? null : fake.player,
    subtitles,
    language: () => lang.value,
    ...(over.voiceEnabled !== undefined ? { voiceEnabled: over.voiceEnabled } : {}),
  });
  return { subtitles, lang, fake, delivery };
}

const visible = (s: ReturnType<typeof createSubtitleQueue>) => s.visible({ ambientCaptions: false });

describe('createNarrativeDelivery', () => {
  it('shows the Subtitle immediately in English and passes the English line to an optional voice', () => {
    const { subtitles, fake, delivery } = setup();
    const result = delivery.deliver(dialogue('anomaly'));
    expect(result).not.toBeInstanceOf(Promise);
    expect(result?.mode).toBe('speech');
    expect(visible(subtitles)).toEqual([
      { id: 'uo-line-anomaly', text: 'One more night. That\u2019s what you promised.', kind: 'voice', lang: 'en' },
    ]);
    expect(fake?.spoken[0]).toEqual({ id: 'uo-line-anomaly', text: 'One more night. That\u2019s what you promised.', lang: 'en' });
  });

  it('selects Spanish at delivery time', () => {
    const lang = { value: 'en' as UoLanguage };
    const { subtitles, fake, delivery } = setup({ lang });
    lang.value = 'es';
    delivery.deliver(dialogue('entity'));
    expect(visible(subtitles)[0].text).toBe('El espejo recuerda tus movimientos.');
    expect(visible(subtitles)[0].lang).toBe('es');
    expect(fake?.spoken[0].lang).toBe('es');
  });

  it('stays a Subtitle when no voice player exists (the integrated game)', () => {
    const { subtitles, delivery } = setup({ voice: null });
    const result = delivery.deliver(dialogue('reflection'));
    expect(result?.mode).toBe('subtitles');
    expect(visible(subtitles)[0].text).toBe('Why are you fighting yourself?');
  });

  it('falls back to the Subtitle when the voice throws', () => {
    const { subtitles, delivery } = setup({ voice: fakeVoice({ throwOnSpeak: true }) });
    expect(() => delivery.deliver(dialogue('anomaly'))).not.toThrow();
    expect(visible(subtitles)).toHaveLength(1);
  });

  it('works without any voice player and when voice is disabled', () => {
    const subtitles = createSubtitleQueue();
    const bare = createNarrativeDelivery({ subtitles, language: () => 'en' });
    expect(bare.deliver(dialogue('anomaly'))?.mode).toBe('subtitles');
    expect(visible(subtitles)).toHaveLength(1);

    const off = setup({ voiceEnabled: () => false });
    expect(off.delivery.deliver(dialogue('anomaly'))?.mode).toBe('subtitles');
    expect(off.fake?.spoken).toHaveLength(0);
    expect(visible(off.subtitles)).toHaveLength(1);
  });

  it('keeps the Subtitle when the voice is muted', () => {
    const { subtitles, fake, delivery } = setup({ voice: fakeVoice({ muted: true }) });
    expect(delivery.deliver(dialogue('anomaly'))?.mode).toBe('subtitles');
    expect(fake?.spoken).toHaveLength(0);
    expect(visible(subtitles)).toHaveLength(1);
  });

  it('cancel stops the voice and keeps the Subtitle unless asked to dismiss it', () => {
    const { subtitles, fake, delivery } = setup();
    delivery.deliver(dialogue('anomaly'));
    expect(fake?.player.status.active).toBe(true);
    delivery.cancel();
    expect(fake?.player.status.active).toBe(false);
    expect(fake?.cancels()).toBeGreaterThan(0);
    expect(visible(subtitles)).toHaveLength(1);
    delivery.cancel({ dismissSubtitle: true });
    expect(visible(subtitles)).toHaveLength(0);
    expect(() => {
      delivery.cancel();
      delivery.cancel();
    }).not.toThrow();
  });

  it('dispose cancels the voice and makes later calls inert', () => {
    const { subtitles, fake, delivery } = setup();
    delivery.deliver(dialogue('anomaly'));
    delivery.dispose();
    expect(fake?.player.status.active).toBe(false);
    subtitles.clear();
    expect(delivery.deliver(dialogue('entity'))).toBeNull();
    expect(visible(subtitles)).toHaveLength(0);
    expect(() => {
      delivery.cancel();
      delivery.dispose();
    }).not.toThrow();
  });

  it('creates no timer and never delays delivery', () => {
    const timeout = vi.spyOn(globalThis, 'setTimeout');
    const interval = vi.spyOn(globalThis, 'setInterval');
    try {
      const { delivery } = setup();
      delivery.deliver(dialogue('anomaly'));
      delivery.cancel({ dismissSubtitle: true });
      delivery.deliver(dialogue('entity'));
      delivery.dispose();
      expect(timeout).not.toHaveBeenCalled();
      expect(interval).not.toHaveBeenCalled();
    } finally {
      timeout.mockRestore();
      interval.mockRestore();
    }
  });

  it('never mentions The Archivist in any delivered line or language', () => {
    for (const language of ['en', 'es'] as const) {
      const { subtitles, delivery } = setup({ lang: { value: language } });
      for (const phase of ['anomaly', 'entity', 'reflection'] as const) delivery.deliver(dialogue(phase));
      for (const line of subtitles.visible({ ambientCaptions: true })) {
        expect(line.text).not.toMatch(/archivist|archivista/i);
      }
    }
  });
});
