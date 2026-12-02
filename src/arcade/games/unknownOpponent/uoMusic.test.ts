import { describe, expect, it } from 'vitest';

import { envelopePoints } from '../../shared/audio/cues';
import type { CueRecipe } from '../../shared/audio/cues';
import type { PlayOptions } from '../../shared/audio/audioEngine';
import { ENEMY_PHASES } from './config';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';
import { UO_MUSIC_SEGMENT_MS, createUoMusic, musicPlanFor, musicRecipeFor } from './uoMusic';
import type { UoMusicEngine, UoMusicTimers } from './uoMusic';

const FULL = { reducedDistortion: false } as const;
const REDUCED = { reducedDistortion: true } as const;
const MUSIC_GAIN = UO_PRESENTATION_CONFIG.audio.musicGain;
const CUE_GAIN = UO_PRESENTATION_CONFIG.audio.cueGain;

describe('musicPlanFor', () => {
  it('keeps every plan below the music gain, which is below the cue gain, with layer levels summing to at most 1', () => {
    expect(MUSIC_GAIN).toBeLessThan(CUE_GAIN);
    for (const phase of ENEMY_PHASES) {
      for (const corruption of [0, 25, 50, 75, 100]) {
        for (const flags of [FULL, REDUCED]) {
          const plan = musicPlanFor(phase, false, corruption, flags);
          expect(plan.masterGain).toBeGreaterThan(0);
          expect(plan.masterGain).toBeLessThanOrEqual(MUSIC_GAIN);
          expect(plan.masterGain).toBeLessThan(CUE_GAIN);
          expect(plan.layers.reduce((sum, l) => sum + l.gain, 0)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('The Stranger plays a nostalgic arpeggio of distinct triangle notes in sequence', () => {
    const plan = musicPlanFor('stranger', false, 0, FULL);
    const notes = plan.layers.filter((l) => l.type === 'tone' && l.wave === 'triangle');
    expect(notes.length).toBeGreaterThanOrEqual(3);
    expect(new Set(notes.map((n) => n.startMs)).size).toBe(notes.length);
    expect(new Set(notes.map((n) => n.freq)).size).toBeGreaterThan(2);
    expect(plan.layers.every((l) => l.detuneCents === 0)).toBe(true);
    expect(plan.layers.some((l) => l.type === 'noise')).toBe(false);
  });

  it('The Anomaly is detuned with restrained noise, and reduced distortion removes the noise and shrinks the detune', () => {
    const plan = musicPlanFor('anomaly', false, 50, FULL);
    const detunes = plan.layers.filter((l) => l.type === 'tone').map((l) => l.detuneCents);
    expect(detunes.some((d) => d > 0)).toBe(true);
    expect(detunes.some((d) => d < 0)).toBe(true);
    const noise = plan.layers.filter((l) => l.type === 'noise');
    expect(noise).toHaveLength(1);
    expect(noise[0].gain).toBeLessThanOrEqual(0.15);

    const reduced = musicPlanFor('anomaly', false, 50, REDUCED);
    expect(reduced.layers.some((l) => l.type === 'noise')).toBe(false);
    expect(Math.max(...reduced.layers.map((l) => Math.abs(l.detuneCents)))).toBeLessThan(Math.max(...detunes.map(Math.abs)));
  });

  it('The Entity has low drones and a slow breathing-like swell', () => {
    const plan = musicPlanFor('entity', false, 60, FULL);
    expect(plan.layers.filter((l) => l.type === 'tone' && l.freq < 90).length).toBeGreaterThanOrEqual(2);
    const breathing = plan.layers.filter((l) => l.attackMs >= plan.segmentMs / 2 && l.releaseMs >= plan.segmentMs / 2);
    expect(breathing.length).toBeGreaterThanOrEqual(1);
  });

  it('is silent during the Reveal_Event in every phase', () => {
    for (const phase of ENEMY_PHASES) {
      const plan = musicPlanFor(phase, true, 90, FULL);
      expect(plan.silent).toBe(true);
      expect(plan.masterGain).toBe(0);
      expect(plan.layers).toHaveLength(0);
    }
  });

  it('is strongly reduced after the reveal', () => {
    const after = musicPlanFor('reflection', false, 100, FULL);
    expect(after.silent).toBe(false);
    expect(after.masterGain).toBeLessThanOrEqual(MUSIC_GAIN * 0.3);
    for (const phase of ['stranger', 'anomaly', 'entity'] as const) {
      expect(after.masterGain).toBeLessThan(musicPlanFor(phase, false, 0, FULL).masterGain);
    }
  });

  it('buckets corruption into a stable key and treats invalid values as 0', () => {
    const a = musicPlanFor('anomaly', false, 50, FULL);
    expect(musicPlanFor('anomaly', false, 51, FULL).key).toBe(a.key);
    expect(musicPlanFor('anomaly', false, 90, FULL).key).not.toBe(a.key);
    expect(musicPlanFor('anomaly', false, Number.NaN, FULL).key).toBe(musicPlanFor('anomaly', false, 0, FULL).key);
    expect(musicPlanFor('anomaly', false, 500, FULL).key).toBe(musicPlanFor('anomaly', false, 100, FULL).key);
    expect(musicPlanFor('anomaly', false, 50, REDUCED).key).not.toBe(a.key);
  });

  it('builds a recipe whose envelopes start and end at 0 and stay inside the segment', () => {
    for (const phase of ENEMY_PHASES) {
      const plan = musicPlanFor(phase, false, 80, FULL);
      const recipe = musicRecipeFor(plan);
      expect(recipe.durationMs).toBe(UO_MUSIC_SEGMENT_MS[phase] + plan.overlapMs);
      expect(recipe.layers).toHaveLength(plan.layers.length);
      for (const l of recipe.layers) {
        const pts = envelopePoints(l);
        expect(pts[0].value).toBe(0);
        expect(pts[pts.length - 1].value).toBe(0);
        expect(Math.max(...pts.map((p) => p.value))).toBeLessThanOrEqual(1);
        expect(l.startMs + l.durationMs).toBeLessThanOrEqual(recipe.durationMs);
      }
    }
  });
});

/* ---------- Fake engine and timers ---------- */

function fakeEngine(initial: { canPlay: boolean } = { canPlay: true }) {
  const state = {
    canPlay: initial.canPlay,
    unlocks: 0,
    scopes: 0,
    stopAlls: 0,
    scopeDisposals: 0,
    played: [] as Array<{ recipe: CueRecipe; options: PlayOptions | undefined }>,
    listeners: new Set<() => void>(),
  };
  const engine: UoMusicEngine = {
    status: () => (state.canPlay ? 'running' : 'suspended'),
    unlock() {
      state.unlocks += 1;
    },
    createScope() {
      state.scopes += 1;
      return {
        play(recipe, options) {
          if (!state.canPlay) return null;
          state.played.push({ recipe, options });
          return { stop() {} };
        },
        stopAll() {
          state.stopAlls += 1;
        },
        dispose() {
          state.scopeDisposals += 1;
        },
      };
    },
    onStatusChange(listener) {
      state.listeners.add(listener);
      return () => {
        state.listeners.delete(listener);
      };
    },
  };
  const notify = () => {
    for (const l of [...state.listeners]) l();
  };
  return { engine, state, notify };
}

function fakeTimers() {
  let nextId = 1;
  const pending = new Map<number, { callback: () => void; ms: number }>();
  const timers: UoMusicTimers = {
    setTimeout(callback, ms) {
      const id = nextId;
      nextId += 1;
      pending.set(id, { callback, ms });
      return id;
    },
    clearTimeout(handle) {
      pending.delete(handle as number);
    },
  };
  const fire = () => {
    for (const [id, t] of [...pending]) {
      pending.delete(id);
      t.callback();
    }
  };
  return { timers, pending, fire };
}

function setup(canPlay = true) {
  const e = fakeEngine({ canPlay });
  const t = fakeTimers();
  const music = createUoMusic(e.engine, { timers: t.timers });
  return { ...e, ...t, music };
}

const stranger = musicPlanFor('stranger', false, 0, FULL);
const anomaly = musicPlanFor('anomaly', false, 40, FULL);
const reveal = musicPlanFor('reflection', true, 90, FULL);
const reflection = musicPlanFor('reflection', false, 100, FULL);

describe('createUoMusic', () => {
  it('plays nothing and does not unlock before start (audio only after a user gesture)', () => {
    const s = setup();
    s.music.update(stranger);
    expect(s.state.unlocks).toBe(0);
    expect(s.state.scopes).toBe(0);
    expect(s.state.played).toHaveLength(0);
    expect(s.pending.size).toBe(0);
    expect(s.music.running).toBe(false);
  });

  it('start unlocks once and plays the stored plan at a level below the cue level', () => {
    const s = setup();
    s.music.update(stranger);
    s.music.start();
    s.music.start();
    expect(s.state.unlocks).toBe(1);
    expect(s.state.played).toHaveLength(1);
    const gain = s.state.played[0].options?.gain ?? Number.NaN;
    expect(gain).toBeCloseTo(stranger.masterGain / CUE_GAIN, 10);
    expect(gain).toBeLessThan(1);
    expect(s.music.running).toBe(true);
    expect(s.pending.size).toBe(1);
  });

  it('replays one segment per timer fire without stacking timers', () => {
    const s = setup();
    s.music.update(stranger);
    s.music.start();
    s.fire();
    s.fire();
    expect(s.state.played).toHaveLength(3);
    expect(s.pending.size).toBe(1);
    expect([...s.pending.values()][0].ms).toBe(stranger.segmentMs);
  });

  it('fades out and switches on a new plan, and ignores an unchanged plan', () => {
    const s = setup();
    s.music.start();
    s.music.update(stranger);
    expect(s.state.played).toHaveLength(1);
    s.music.update(stranger);
    expect(s.state.played).toHaveLength(1);
    const stopsBefore = s.state.stopAlls;
    s.music.update(anomaly);
    expect(s.state.stopAlls).toBe(stopsBefore + 1);
    expect(s.state.played).toHaveLength(2);
    expect(s.state.played[1].recipe.id).toBe(musicRecipeFor(anomaly).id);
    expect(s.pending.size).toBe(1);
  });

  it('goes silent for the reveal (no sound, no timer) and returns strongly reduced after it', () => {
    const s = setup();
    s.music.start();
    s.music.update(anomaly);
    s.music.update(reveal);
    expect(s.pending.size).toBe(0);
    const playedAtReveal = s.state.played.length;
    s.fire();
    expect(s.state.played).toHaveLength(playedAtReveal);
    s.music.update(reflection);
    expect(s.state.played).toHaveLength(playedAtReveal + 1);
    expect(s.state.played[playedAtReveal].options?.gain ?? 1).toBeLessThan(anomaly.masterGain / CUE_GAIN);
  });

  it('stop fades out, clears the timer and the listener, and start resumes', () => {
    const s = setup();
    s.music.update(stranger);
    s.music.start();
    expect(s.state.listeners.size).toBe(1);
    s.music.stop();
    expect(s.pending.size).toBe(0);
    expect(s.state.listeners.size).toBe(0);
    expect(s.state.stopAlls).toBeGreaterThan(0);
    expect(s.music.running).toBe(false);
    s.music.update(anomaly);
    expect(s.state.played).toHaveLength(1);
    s.music.start();
    expect(s.state.played).toHaveLength(2);
    expect(s.state.played[1].recipe.id).toBe(musicRecipeFor(anomaly).id);
  });

  it('dispose leaves no timer, listener, or scope, and later calls are inert', () => {
    const s = setup();
    s.music.update(stranger);
    s.music.start();
    s.music.dispose();
    expect(s.pending.size).toBe(0);
    expect(s.state.listeners.size).toBe(0);
    expect(s.state.scopeDisposals).toBe(1);
    const played = s.state.played.length;
    s.music.start();
    s.music.update(anomaly);
    s.fire();
    s.notify();
    expect(s.state.played).toHaveLength(played);
    expect(s.pending.size).toBe(0);
    expect(() => {
      s.music.stop();
      s.music.dispose();
    }).not.toThrow();
    expect(s.state.scopeDisposals).toBe(1);
  });

  it('survives a muted or unavailable engine and retries when the status changes', () => {
    const s = setup(false);
    s.music.update(stranger);
    expect(() => s.music.start()).not.toThrow();
    expect(s.state.played).toHaveLength(0);
    s.state.canPlay = true;
    s.notify();
    expect(s.state.played).toHaveLength(1);
    // A status change while sound plays does not restart it.
    s.notify();
    expect(s.state.played).toHaveLength(1);
    expect(s.pending.size).toBe(1);
  });

  it('works without timers (one segment per plan change) and never throws on an engine that throws', () => {
    const e = fakeEngine();
    const music = createUoMusic(e.engine, { timers: null });
    music.update(stranger);
    music.start();
    expect(e.state.played).toHaveLength(1);
    music.dispose();

    const broken: UoMusicEngine = {
      status: () => 'running',
      unlock() {
        throw new Error('no audio');
      },
      createScope() {
        throw new Error('no audio');
      },
      onStatusChange() {
        throw new Error('no audio');
      },
    };
    const t = fakeTimers();
    const safeMusic = createUoMusic(broken, { timers: t.timers });
    safeMusic.update(stranger);
    expect(() => {
      safeMusic.start();
      safeMusic.update(anomaly);
      safeMusic.stop();
      safeMusic.dispose();
    }).not.toThrow();
    expect(t.pending.size).toBe(0);
  });
});
