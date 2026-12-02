import { describe, expect, it } from 'vitest';
import { MUSIC_PATTERNS } from '../../shared/audio/cues';
import {
  HEARTBEAT_INTERVAL_MS,
  musicNoteMs,
  musicNoteRecipe,
  snakeCuesFor,
  snakeMusicProfile,
  type SnakeCueContext,
} from './audioCues';
import type { SnakeEvent, SnakeState } from './config';
import { init } from './engine';

const base: SnakeState = init(7);
const NORMAL: SnakeCueContext = { cuePlaying: {}, settings: { reducedDistortion: false } };
const REDUCED: SnakeCueContext = { cuePlaying: {}, settings: { reducedDistortion: true } };

function playing(over: Partial<SnakeState> = {}): SnakeState {
  return { ...base, session: 'playing', ...over };
}

function after(prev: SnakeState, over: Partial<SnakeState>, events: SnakeEvent[] = []): SnakeState {
  return { ...prev, ...over, lastEvents: events };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

describe('snakeCuesFor: events to cues and captions', () => {
  it('maps the start input to music start at phase 1 with no cues', () => {
    const plan = snakeCuesFor(base, playing(), NORMAL);
    expect(plan.music).toEqual({ action: 'start', phase: 1 });
    expect(plan.cues).toEqual([]);
    expect(plan.captions).toEqual([]);
    expect(plan.heartbeat).toBe('none');
  });

  it('returns an empty plan for identical states and for non-playing sessions', () => {
    const s = playing({ lastEvents: [{ kind: 'warning' }] });
    expect(snakeCuesFor(s, s, NORMAL).cues).toEqual([]);
    expect(snakeCuesFor(base, base, NORMAL).music.action).toBe('none');
  });

  it('plays the collect cue when a fragment is collected', () => {
    const prev = playing();
    const plan = snakeCuesFor(prev, after(prev, { fragments: 1 }), NORMAL);
    expect(plan.cues).toEqual(['collect']);
    expect(plan.captions).toEqual([]);
  });

  it('maps the warning event to the warning cue and [ghost warning]', () => {
    const prev = playing({ fragments: 6, phase: 3 });
    const next = after(prev, { fragments: 7, phase: 4 }, [{ kind: 'message', fragment: 7 }, { kind: 'warning' }]);
    const plan = snakeCuesFor(prev, next, NORMAL);
    expect(plan.cues).toContain('warning');
    expect(plan.captions.map((c) => c.text)).toEqual(['[ghost warning]']);
  });

  it('maps message events at 3 and 5 to distortion and static cues with captions', () => {
    const p3 = playing({ fragments: 2 });
    const plan3 = snakeCuesFor(p3, after(p3, { fragments: 3, phase: 2 }, [{ kind: 'message', fragment: 3 }]), NORMAL);
    expect(plan3.cues).toEqual(['collect', 'distortion']);
    expect(plan3.captions.map((c) => c.text)).toEqual(['[distortion]']);

    const p5 = playing({ fragments: 4, phase: 2 });
    const plan5 = snakeCuesFor(p5, after(p5, { fragments: 5, phase: 3 }, [{ kind: 'message', fragment: 5 }]), NORMAL);
    expect(plan5.cues).toEqual(['collect', 'static']);
    expect(plan5.captions.map((c) => c.text)).toEqual(['[static]']);
  });

  it('plays no distortion recipe and no distortion caption with reduced distortion', () => {
    const prev = playing({ fragments: 2 });
    const next = after(prev, { fragments: 3, phase: 2 }, [{ kind: 'message', fragment: 3 }]);
    const plan = snakeCuesFor(prev, next, REDUCED);
    expect(plan.cues).not.toContain('distortion');
    expect(plan.captions).toEqual([]);
  });

  it('stops music and starts the heartbeat with [heartbeat] at fragment 9', () => {
    const prev = playing({ fragments: 8, phase: 4 });
    const next = after(prev, { fragments: 9 }, [
      { kind: 'message', fragment: 9 },
      { kind: 'ghostFrozen' },
      { kind: 'heartbeatStart' },
    ]);
    const plan = snakeCuesFor(prev, next, NORMAL);
    expect(plan.music).toEqual({ action: 'stop' });
    expect(plan.heartbeat).toBe('start');
    expect(plan.captions.map((c) => c.text)).toEqual(['[heartbeat]']);
  });

  it('sets the music phase on every phase change', () => {
    const cases: Array<[number, SnakeState['phase']]> = [[3, 2], [5, 3], [7, 4]];
    for (const [fragments, phase] of cases) {
      const prev = playing({ fragments: fragments - 1, phase: (phase - 1) as SnakeState['phase'] });
      const plan = snakeCuesFor(prev, after(prev, { fragments, phase }), NORMAL);
      expect(plan.music).toEqual({ action: 'setPhase', phase });
    }
  });

  it('stops everything on win and keeps the finale audio out of this plan', () => {
    const prev = playing({ fragments: 9, phase: 4 });
    const next = after(prev, { session: 'won', fragments: 10, score: 100 }, [{ kind: 'message', fragment: 10 }]);
    const plan = snakeCuesFor(prev, next, NORMAL);
    expect(plan.music).toEqual({ action: 'stop' });
    expect(plan.heartbeat).toBe('stop');
    expect(plan.cues).toEqual(['collect']);
  });

  it('stops everything on loss and plays static with [static]', () => {
    const prev = playing({ fragments: 4 });
    const plan = snakeCuesFor(prev, after(prev, { session: 'lost' }), NORMAL);
    expect(plan.music).toEqual({ action: 'stop' });
    expect(plan.heartbeat).toBe('stop');
    expect(plan.cues).toEqual(['static']);
    expect(plan.captions.map((c) => c.text)).toEqual(['[static]']);
  });
});

describe('snakeCuesFor: dematerialization interference', () => {
  const prev = playing({ fragments: 8, phase: 4 });
  const next = after(prev, {}, [{ kind: 'ghostDematerialized' }]);

  it('maps the event to exactly one interference cue and [signal interference]', () => {
    const plan = snakeCuesFor(prev, next, NORMAL);
    expect(plan.cues).toEqual(['interference']);
    expect(plan.captions.map((c) => c.text)).toEqual(['[signal interference]']);
    expect(plan.music.action).toBe('none');
    expect(plan.heartbeat).toBe('none');
  });

  it('ignores the event while an interference cue is playing', () => {
    const plan = snakeCuesFor(prev, next, { ...NORMAL, cuePlaying: { interference: true } });
    expect(plan.cues).toEqual([]);
    expect(plan.captions).toEqual([]);
  });

  it('fires again for a new episode once the previous cue ended', () => {
    const first = snakeCuesFor(prev, next, NORMAL);
    const second = snakeCuesFor(prev, next, { ...NORMAL, cuePlaying: { interference: false } });
    expect(first.cues).toEqual(['interference']);
    expect(second.cues).toEqual(['interference']);
  });

  it('is not suppressed by reduced distortion (it is subtle and gameplay-relevant)', () => {
    expect(snakeCuesFor(prev, next, REDUCED).cues).toEqual(['interference']);
  });
});

describe('snakeCuesFor: purity', () => {
  it('never mutates its inputs', () => {
    const prev = deepFreeze(playing({ fragments: 8, phase: 4 }));
    const next = deepFreeze(
      after(prev, { fragments: 9 }, [
        { kind: 'warning' },
        { kind: 'ghostFrozen' },
        { kind: 'heartbeatStart' },
        { kind: 'ghostDematerialized' },
      ]),
    );
    const ctx = deepFreeze({ cuePlaying: { interference: false }, settings: { reducedDistortion: false } });
    expect(() => snakeCuesFor(prev, next, ctx)).not.toThrow();
    expect(snakeCuesFor(prev, next, ctx)).toEqual(snakeCuesFor(prev, next, ctx));
  });
});

describe('music profile and note recipes', () => {
  it('uses calm music in phases 1 and 2 and tense music in phases 3 and 4', () => {
    expect(snakeMusicProfile(1, NORMAL.settings).pattern).toBe('calm');
    expect(snakeMusicProfile(2, NORMAL.settings).pattern).toBe('calm');
    expect(snakeMusicProfile(3, NORMAL.settings).pattern).toBe('tense');
    expect(snakeMusicProfile(4, NORMAL.settings).pattern).toBe('tense');
  });

  it('adds the detuned voice only in distorting phases and never with reduced distortion', () => {
    const note = MUSIC_PATTERNS.calm.loop[0];
    const plain = musicNoteRecipe(MUSIC_PATTERNS.calm, note, snakeMusicProfile(1, NORMAL.settings));
    const infected = musicNoteRecipe(MUSIC_PATTERNS.calm, note, snakeMusicProfile(2, NORMAL.settings));
    const reduced = musicNoteRecipe(MUSIC_PATTERNS.calm, note, snakeMusicProfile(2, REDUCED.settings));
    expect(plain?.layers).toHaveLength(1);
    expect(infected?.layers).toHaveLength(2);
    expect(reduced?.layers).toHaveLength(1);
  });

  it('returns null for rests and keeps note recipes inside the note length', () => {
    const profile = snakeMusicProfile(1, NORMAL.settings);
    const rest = MUSIC_PATTERNS.calm.loop.find((n) => n.hz === null);
    expect(rest).toBeDefined();
    expect(musicNoteRecipe(MUSIC_PATTERNS.calm, rest!, profile)).toBeNull();
    for (const note of MUSIC_PATTERNS.calm.loop) {
      const recipe = musicNoteRecipe(MUSIC_PATTERNS.calm, note, profile);
      if (recipe !== null) {
        expect(recipe.durationMs).toBeLessThanOrEqual(musicNoteMs(MUSIC_PATTERNS.calm, note));
      }
    }
    expect(HEARTBEAT_INTERVAL_MS).toBeGreaterThan(0);
  });
});
