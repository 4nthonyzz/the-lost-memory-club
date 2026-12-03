/** Tests of the DF narrative planner and the voice and static mix (tasks 3.14 and 3.23). Pure, no audio, no timers. */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NARRATIVE_TUNING,
  DEFAULT_VOICE_MIX,
  createNarrativePlanner,
  narrativeTuningFrom,
  narrativeVoiceActive,
  planFragment,
  planNarrative,
  preMessageScene,
  voiceMix,
  voiceMixParamsFrom,
  type NarrativeActionType,
  type NarrativeSegment,
  type VoiceMixParams,
} from './narrativeAudio';
import { DF_PRESENTATION_CONFIG } from './presentationConfig';

const AUDIO = DF_PRESENTATION_CONFIG.audio;
const N = DF_PRESENTATION_CONFIG.narrative;
const CLIP = 5000;

interface SimOptions {
  clip: number | null;
  connectAt: number | null;
  endAt: number;
  seed?: number;
  round?: number;
  sam?: boolean;
  /** Scene events: all started `sceneStartsMs` after `startScenes`, audio sounds until `sceneAudioMs`. */
  sceneStartsMs?: number;
  sceneAudioMs?: number;
  messageMs?: number;
}

interface Logged {
  t: number;
  type: NarrativeActionType;
  segment?: NarrativeSegment;
  voiceActive: boolean;
}

/** Minimal controller stand-in: obeys the planner actions and reports the observed flags back. */
function simulate(opts: SimOptions): Logged[] {
  const stepMs = 50;
  const tuning = DEFAULT_NARRATIVE_TUNING;
  let state = createNarrativePlanner(opts.seed ?? 11, opts.round ?? 1, opts.sam === true);
  let connectedAtMs: number | null = null;
  let sceneAt: number | null = null;
  let messageAt: number | null = null;
  const messageMs = opts.messageMs ?? CLIP;
  const log: Logged[] = [];
  for (let t = 0; t <= opts.endAt; t += stepMs) {
    if (opts.connectAt !== null && t >= opts.connectAt && connectedAtMs === null) connectedAtMs = t;
    for (let guard = 0; guard < 8; guard += 1) {
      const plan = planNarrative(
        state,
        {
          phase: connectedAtMs === null ? 'tuning' : 'stabilized',
          nowMs: t,
          clipDurationMs: opts.clip,
          connectedAtMs,
          messagePlaying: messageAt !== null && t - messageAt < messageMs,
          scenePending: sceneAt !== null && t - sceneAt < (opts.sceneStartsMs ?? 0),
          sceneActive: sceneAt !== null && t - sceneAt < (opts.sceneAudioMs ?? 0),
        },
        tuning,
      );
      state = plan.state;
      if (plan.actions.length === 0) break;
      for (const a of plan.actions) {
        log.push({ t, type: a.type, ...(a.segment !== undefined ? { segment: a.segment } : {}), voiceActive: plan.voiceActive });
        if (a.type === 'startScenes') sceneAt = t;
        if (a.type === 'playMessage') messageAt = t;
      }
    }
  }
  return log;
}

const types = (log: Logged[]) => log.map((l) => l.type);
const fragments = (log: Logged[]) => log.filter((l) => l.type === 'fragment');

describe('voiceMix (task 3.23 calibration)', () => {
  it('builds its default parameters from the presentation config', () => {
    expect(DEFAULT_VOICE_MIX).toEqual(voiceMixParamsFrom(AUDIO));
    expect(DEFAULT_VOICE_MIX).toMatchObject({
      voiceGainMin: 0.04,
      voiceGainMax: 0.26,
      lowpassMinHz: 900,
      lowpassMaxHz: 6000,
      gainExponent: 1,
      filterExponent: 1,
      staticGainMin: 0.005,
      staticGainMax: 0.12,
      staticExponent: 1.4,
    });
  });

  it('voice gain and low-pass are linear in the clarity', () => {
    for (let i = 0; i <= 20; i += 1) {
      const c = i / 20;
      const m = voiceMix(c);
      expect(m.voiceGain).toBeCloseTo(0.04 + (0.26 - 0.04) * c, 10);
      expect(m.lowpassHz).toBeCloseTo(900 + (6000 - 900) * c, 6);
    }
    expect(voiceMix(0).voiceGain).toBeCloseTo(0.04, 10);
    expect(voiceMix(1).voiceGain).toBeCloseTo(0.26, 10);
    expect(voiceMix(0).lowpassHz).toBe(900);
    expect(voiceMix(1).lowpassHz).toBe(6000);
  });

  it('static follows min + (max - min) * (1 - c) ^ 1.4 at c = 0, 0.5 and 1', () => {
    expect(voiceMix(0).staticGain).toBeCloseTo(0.12, 10);
    expect(voiceMix(0.5).staticGain).toBeCloseTo(0.005 + (0.12 - 0.005) * Math.pow(0.5, 1.4), 10);
    expect(voiceMix(1).staticGain).toBeCloseTo(0.005, 10);
    // The exponent bends the curve below the straight line between its ends.
    expect(voiceMix(0.5).staticGain).toBeLessThan((0.12 + 0.005) / 2);
  });

  it('computes exactly the formulas from whatever parameters are passed (exponents included)', () => {
    const params: VoiceMixParams = {
      voiceGainMin: 0.1,
      voiceGainMax: 0.3,
      gainExponent: 2,
      lowpassMinHz: 1000,
      lowpassMaxHz: 3000,
      filterExponent: 0.5,
      staticGainMin: 0.01,
      staticGainMax: 0.2,
      staticExponent: 2,
    };
    const m = voiceMix(0.25, params);
    expect(m.voiceGain).toBeCloseTo(0.1 + 0.2 * 0.0625, 12);
    expect(m.lowpassHz).toBeCloseTo(1000 + 2000 * 0.5, 9);
    expect(m.staticGain).toBeCloseTo(0.01 + 0.19 * 0.5625, 12);
  });

  it('is monotonic in clarity and clamps bad input', () => {
    let prev = voiceMix(0);
    for (let i = 1; i <= 20; i += 1) {
      const m = voiceMix(i / 20);
      expect(m.voiceGain).toBeGreaterThanOrEqual(prev.voiceGain);
      expect(m.lowpassHz).toBeGreaterThanOrEqual(prev.lowpassHz);
      expect(m.staticGain).toBeLessThanOrEqual(prev.staticGain);
      prev = m;
    }
    expect(voiceMix(5)).toEqual(voiceMix(1));
    expect(voiceMix(-1)).toEqual(voiceMix(0));
    expect(voiceMix(Number.NaN)).toEqual(voiceMix(0));
  });
});

describe('fragment planner (task 3.23)', () => {
  it('is deterministic from (seed, round) and differs between rounds and seeds', () => {
    const run = (seed: number, round: number) =>
      fragments(simulate({ clip: CLIP, connectAt: null, endAt: 60000, seed, round })).map((l) => l.segment);
    expect(run(5, 2)).toEqual(run(5, 2));
    expect(run(5, 2)).not.toEqual(run(5, 3));
    expect(run(5, 2)).not.toEqual(run(6, 2));
  });

  it('starts a fragment at tuning start and alternates fragments with pauses of 2000 to 4000 ms', () => {
    const log = simulate({ clip: CLIP, connectAt: null, endAt: 90000 });
    const frags = fragments(log);
    expect(frags[0]?.t).toBe(0);
    expect(frags.length).toBeGreaterThanOrEqual(8);
    for (let i = 1; i < frags.length; i += 1) {
      const prev = frags[i - 1] as Logged;
      const fragmentEnd = prev.t + (prev.segment?.durationMs ?? 0);
      const pause = (frags[i] as Logged).t - fragmentEnd;
      // The simulation steps by 50 ms: the end of the fragment and the end of the pause are each noticed up to one step late.
      expect(pause).toBeGreaterThanOrEqual(N.fragmentPauseMinMs);
      expect(pause).toBeLessThan(N.fragmentPauseMaxMs + 100);
    }
    expect(types(log).every((t) => t === 'fragment')).toBe(true);
  });

  it('keeps every fragment inside the length range and at most 55% of the clip', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      for (const clip of [1500, 2500, 5000, 8710]) {
        const frags = fragments(simulate({ clip, connectAt: null, endAt: 40000, seed, round: (seed % 5) + 1 }));
        for (const f of frags) {
          const seg = f.segment as NarrativeSegment;
          expect(seg.durationMs).toBeLessThanOrEqual(Math.floor(clip * N.fragmentMaxRatio));
          expect(seg.durationMs).toBeLessThanOrEqual(N.fragmentMaxMs);
          expect(seg.durationMs).toBeGreaterThanOrEqual(Math.min(N.fragmentMinMs, Math.floor(clip * N.fragmentMaxRatio)));
          expect(seg.offsetMs).toBeGreaterThanOrEqual(0);
          expect(seg.offsetMs + seg.durationMs).toBeLessThanOrEqual(clip);
        }
      }
    }
  });

  it('uses the Sam range (250 to 550 ms) for the Sam line', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const frags = fragments(simulate({ clip: 5000, connectAt: null, endAt: 40000, seed, round: 4, sam: true }));
      expect(frags.length).toBeGreaterThan(3);
      for (const f of frags) {
        const d = (f.segment as NarrativeSegment).durationMs;
        expect(d).toBeGreaterThanOrEqual(N.samFragmentMinMs);
        expect(d).toBeLessThanOrEqual(N.samFragmentMaxMs);
      }
    }
  });

  it('varies the offset, avoids the clip start and never repeats the previous segment', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const frags = fragments(simulate({ clip: CLIP, connectAt: null, endAt: 120000, seed, round: 1 })).map(
        (l) => l.segment as NarrativeSegment,
      );
      const offsets = new Set(frags.map((s) => s.offsetMs));
      expect(offsets.size).toBeGreaterThan(Math.floor(frags.length / 2));
      for (let i = 0; i < frags.length; i += 1) {
        expect(frags[i]?.offsetMs).toBeGreaterThanOrEqual(Math.round(CLIP * 0.1));
        if (i > 0) {
          const a = frags[i - 1] as NarrativeSegment;
          const b = frags[i] as NarrativeSegment;
          expect(a.offsetMs === b.offsetMs && a.durationMs === b.durationMs).toBe(false);
        }
      }
    }
  });

  it('never repeats the previous segment even with a collapsed offset range', () => {
    const tight = narrativeTuningFrom({ ...N, fragmentMaxRatio: 1 }, 4000);
    let last: NarrativeSegment | null = null;
    for (let index = 0; index < 50; index += 1) {
      const seg = planFragment({ seed: 3, round: 1, sam: false, index, last }, 600, tight);
      expect(last !== null && last.offsetMs === seg.offsetMs && last.durationMs === seg.durationMs).toBe(false);
      last = seg;
    }
  });

  it('knob movement never restarts a fragment: the planner has no clarity input and a fragment plays out', () => {
    const log = simulate({ clip: CLIP, connectAt: null, endAt: 4000 });
    const frags = fragments(log);
    // No second fragment can start before the first one has ended and its pause has passed.
    const first = frags[0] as Logged;
    expect(frags[1] === undefined || (frags[1] as Logged).t >= first.t + (first.segment?.durationMs ?? 0) + N.fragmentPauseMinMs).toBe(true);
  });

  it('reports voiceActive true only while a fragment sounds, false in the pauses', () => {
    let state = createNarrativePlanner(9, 1);
    const base = { phase: 'tuning', clipDurationMs: CLIP, connectedAtMs: null, messagePlaying: false, scenePending: false, sceneActive: false };
    const first = planNarrative(state, { ...base, nowMs: 0 });
    state = first.state;
    expect(first.actions[0]?.type).toBe('fragment');
    expect(first.voiceActive).toBe(true);
    const end = (first.actions[0]?.segment as NarrativeSegment).durationMs;
    expect(narrativeVoiceActive(state, end - 1)).toBe(true);
    const after = planNarrative(state, { ...base, nowMs: end });
    expect(after.voiceActive).toBe(false);
    expect(after.state.stage).toBe('pause');
    expect(narrativeVoiceActive(after.state, end + 1000)).toBe(false);
  });

  it('is silent in other phases', () => {
    const plan = planNarrative(createNarrativePlanner(), {
      phase: 'listening', nowMs: 0, clipDurationMs: CLIP, connectedAtMs: null, messagePlaying: false, scenePending: false, sceneActive: false,
    });
    expect(plan.actions).toEqual([]);
  });
});

describe('connection sequence (task 3.23)', () => {
  it('fades the active fragment, runs scenes, plays the message once, then narrativeDone', () => {
    const log = simulate({ clip: CLIP, connectAt: 300, endAt: 20000 });
    expect(types(log)).toEqual(['fragment', 'fadeFragment', 'startScenes', 'playMessage', 'narrativeDone']);
    const [frag, fade, scenes, message, done] = log as [Logged, Logged, Logged, Logged, Logged];
    expect(fade.t).toBe(300); // The fragment (500 ms or more) was still sounding.
    expect(scenes.t).toBeGreaterThanOrEqual(fade.t + N.fragmentEdgeFadeMs); // The fade finishes first.
    expect(message.t).toBe(scenes.t);
    expect(done.t - message.t).toBeGreaterThanOrEqual(CLIP);
    expect(done.t - message.t).toBeLessThan(CLIP + 100);
    expect(frag.t).toBe(0);
  });

  it('stops the fragment planner: no fragment after the connection, even during the pause', () => {
    const log = simulate({ clip: CLIP, connectAt: 1800, endAt: 30000, seed: 4 });
    const connectIndex = log.findIndex((l) => l.type === 'startScenes' || l.type === 'fadeFragment');
    expect(connectIndex).toBeGreaterThan(0);
    expect(log.slice(connectIndex).some((l) => l.type === 'fragment')).toBe(false);
    expect(types(log).filter((t) => t === 'playMessage')).toHaveLength(1);
    expect(types(log).filter((t) => t === 'narrativeDone')).toHaveLength(1);
  });

  it('a connection in a pause has no fade and goes straight to the scenes and the message', () => {
    const log = simulate({ clip: CLIP, connectAt: 3000, endAt: 30000, seed: 2 });
    const first = log[0] as Logged;
    expect(3000).toBeGreaterThan((first.segment?.durationMs ?? 0)); // The first fragment is over by 3000 ms.
    expect(types(log)).toEqual(['fragment', 'startScenes', 'playMessage', 'narrativeDone']);
  });

  it('waits for the scene events, then plays the message, then waits for scene audio that is still sounding', () => {
    const log = simulate({ clip: CLIP, connectAt: 100, endAt: 40000, sceneStartsMs: 3000, sceneAudioMs: 12000 });
    const scenes = log.find((l) => l.type === 'startScenes') as Logged;
    const message = log.find((l) => l.type === 'playMessage') as Logged;
    const done = log.find((l) => l.type === 'narrativeDone') as Logged;
    expect(message.t - scenes.t).toBeGreaterThanOrEqual(3000);
    expect(done.t - scenes.t).toBeGreaterThanOrEqual(12000); // Breathing outlasts the message (3000 + 5000).
  });

  it('a connection before the first play goes to the message with no fragment at all', () => {
    const log = simulate({ clip: CLIP, connectAt: 0, endAt: 20000 });
    expect(types(log)).toEqual(['startScenes', 'playMessage', 'narrativeDone']);
  });

  it('is deterministic', () => {
    expect(simulate({ clip: CLIP, connectAt: 1500, endAt: 20000 })).toEqual(simulate({ clip: CLIP, connectAt: 1500, endAt: 20000 }));
  });
});

describe('without audio (Req 31.18, 33.21)', () => {
  it('shows text and finishes after the fallback duration once connected', () => {
    const log = simulate({ clip: null, connectAt: 1000, endAt: 8000 });
    expect(types(log)).toEqual(['start', 'narrativeDone']);
    expect((log[1] as Logged).t).toBeGreaterThanOrEqual(DEFAULT_NARRATIVE_TUNING.fallbackTextMs);
  });

  it('without audio and not connected: no narrativeDone', () => {
    expect(types(simulate({ clip: null, connectAt: null, endAt: 20000 }))).toEqual(['start']);
  });
});

// CHANGED (task 3.24): the hook was asserted empty for every round ("is empty until task 3.24"). It now carries the
// guaranteed scenes, so the assertions check the exact order, timing, gains, leads, gaps and ducks per round.
describe('pre-message scene hook (task 3.24)', () => {
  it('round 1 has no scene and invalid rounds are empty', () => {
    expect(preMessageScene(1)).toEqual([]);
    expect(preMessageScene(0)).toEqual([]);
    expect(preMessageScene(6)).toEqual([]);
    expect(preMessageScene(2.5)).toEqual([]);
  });

  it('R2: breathing 0-5500 ms at 0.11, the message 2000 ms in, ducking to 0.08 over 250 ms', () => {
    expect(preMessageScene(2)).toEqual([
      { atMs: 0, sfx: 'breathing', gain: 0.11, durationMs: 5500, voiceLeadMs: 2000, gainUnderVoice: 0.08, duckRampMs: 250 },
    ]);
  });

  it('R3: knocking 0-3000 ms at 0.14, then a 350 ms gap before Julian', () => {
    expect(preMessageScene(3)).toEqual([{ atMs: 0, sfx: 'knocking', gain: 0.14, durationMs: 3000, messageGapMs: 350 }]);
  });

  it('R4: footsteps 0-2500 ms at 0.23, 350 ms, the full ambient-whisper at 0.10, 350 ms, then Sam', () => {
    expect(preMessageScene(4)).toEqual([
      { atMs: 0, sfx: 'footsteps', gain: 0.23, durationMs: 2500 },
      { atMs: 0, afterPreviousMs: 350, sfx: 'ambient-whisper', gain: 0.1, messageGapMs: 350 },
    ]);
    expect(preMessageScene(4)[1].durationMs).toBeUndefined(); // durationMs 0 in the config = the full clip
  });

  it('R5: door-creak 5200/1500 at 0.28, 300 ms, entity-breathing 0-4500 at 0.12, the message 2000 ms in, ducking to 0.07', () => {
    expect(preMessageScene(5)).toEqual([
      { atMs: 0, sfx: 'door-creak', gain: 0.28, offsetMs: 5200, durationMs: 1500 },
      {
        atMs: 0,
        afterPreviousMs: 300,
        sfx: 'entity-breathing',
        gain: 0.12,
        durationMs: 4500,
        voiceLeadMs: 2000,
        gainUnderVoice: 0.07,
        duckRampMs: 250,
      },
    ]);
  });

  it('reads the scenes from the config it is given', () => {
    const cfg = { narrative: { ...DF_PRESENTATION_CONFIG.narrative, scenes: { ...DF_PRESENTATION_CONFIG.narrative.scenes, 3: [] } } };
    expect(preMessageScene(3, cfg)).toEqual([]);
  });
});
