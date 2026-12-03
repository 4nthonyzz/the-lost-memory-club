/**
 * Pure cue and caption mapping for Dead Frequency (task 3.12). Every engine transition that
 * conveys gameplay information maps to a recipe and, when ambient, a caption (Req 6.9, 28.7,
 * 28.8, 28.10, 31.9). States come from the real engine so the mapping is checked against the
 * transitions the engine actually produces.
 */
import { describe, expect, it } from 'vitest';
import {
  CAPTION_BREATHING,
  CAPTION_CONNECTION_LOST,
  CAPTION_DIRECT_COMMUNICATION,
  CAPTION_DRIFT,
  CAPTION_GHOST_SIGNAL,
  CAPTION_LOCKED,
  CAPTION_MISMATCH,
  CAPTION_RECOVERED,
  CAPTION_SHIFTED,
  CAPTION_SIGNAL_LOST,
  CAPTION_STATIC,
  CAPTION_STORM,
  CAPTION_UNKNOWN_PRESENCE,
  CAPTION_WHISPERS,
  DF_RECIPES,
  FEEDBACK_RECIPE_IDS,
  GHOST_GAIN,
  GHOST_RECIPE_IDS,
  SIGNAL_CAPTIONS,
  SIGNAL_RECIPE_IDS,
  START_STATIC_GAIN,
  VALID_RECIPE_IDS,
  dfAmbienceFor,
  dfCuesFor,
  ghostCuePlan,
  recipeEnvelopeMs,
  staticLevel,
  staticLevelForStrength,
} from './audioCues';
import {
  DEFAULT_DEAD_FREQUENCY_CONFIG,
  SIGNAL_IDS,
  type DeadFrequencyInput,
  type DeadFrequencyState,
  type SignalId,
} from './config';
import { init, step as engineStep } from './engine';

/** DF Lost Signal (Task 3.14): the lock enters `stabilized`; this local `step` plays the controller role and forwards `narrativeDone` at once, so these post-lock tests are unchanged. */
const step: typeof engineStep = (state, input, config) => {
  const next = engineStep(state, input, config);
  return next.phase === 'stabilized' ? engineStep(next, { kind: 'narrativeDone' }, config) : next;
};
import { signalStrength } from './signal';

const CFG = DEFAULT_DEAD_FREQUENCY_CONFIG;

function playing(seed = 1): DeadFrequencyState {
  return step(init(seed), { kind: 'start' }, CFG);
}

function answering(round: 1 | 2 | 3 | 4 | 5 = 1, buffer: SignalId[] = [], seed = 1): DeadFrequencyState {
  const base = playing(seed);
  return {
    ...base,
    phase: 'answering',
    round,
    tuner: base.target,
    holdMs: CFG.lockHoldMs,
    buffer,
    playback: null,
  };
}

function litAt(base: DeadFrequencyState, cue: SignalId | null, index: number, elapsedMs: number): DeadFrequencyState {
  return { ...base, phase: 'listening', buffer: [], playback: { index, elapsedMs, cue } };
}

describe('recipes', () => {
  it('gives each signal its own distinct recipe with a matching id', () => {
    const ids = SIGNAL_IDS.map((id) => SIGNAL_RECIPE_IDS[id]);
    expect(new Set(ids).size).toBe(4);
    const shapes = ids.map((id) => JSON.stringify(DF_RECIPES[id].layers));
    expect(new Set(shapes).size).toBe(4);
    for (const id of ids) expect(DF_RECIPES[id].id).toBe(id);
  });

  it('keeps every signal recipe shorter than the cue-on time and every layer inside the cue', () => {
    for (const id of SIGNAL_IDS) {
      const recipe = DF_RECIPES[SIGNAL_RECIPE_IDS[id]];
      expect(recipe.durationMs).toBeLessThan(CFG.cueOnMs);
    }
    for (const recipe of Object.values(DF_RECIPES)) {
      for (const layer of recipe.layers) {
        expect(layer.startMs + layer.durationMs).toBeLessThanOrEqual(recipe.durationMs);
        expect(layer.peak).toBeGreaterThan(0);
        expect(layer.peak).toBeLessThanOrEqual(1);
      }
    }
  });

  it('gives each signal a distinct bracketed caption', () => {
    const captions = SIGNAL_IDS.map((id) => SIGNAL_CAPTIONS[id]);
    expect(new Set(captions).size).toBe(4);
    for (const text of captions) expect(text).toMatch(/^\[[a-z ]+\]$/);
  });
});

describe('lit playback cue', () => {
  it.each(SIGNAL_IDS)('maps a lit %s cue to its recipe and caption', (id) => {
    const prev = answering();
    const next = litAt(prev, id, 0, 0);
    const plan = dfCuesFor(prev, next);
    expect(plan.cues).toEqual([{ recipe: SIGNAL_RECIPE_IDS[id] }]);
    expect(plan.captions).toEqual([{ id: `df-cue-${id}`, text: SIGNAL_CAPTIONS[id] }]);
  });

  it('plays the first cue of a real replay only when playback lights after the pre-roll', () => {
    const prev = answering(3);
    const next = step(prev, { kind: 'replay' }, CFG);
    expect(next.preRollRemainingMs).toBe(CFG.preRollMs);
    // Batch 05: the replay itself starts the inactive pre-roll, which maps to no signal recipe.
    expect(dfCuesFor(prev, next)).toEqual({ cues: [], captions: [] });
    let before = next;
    let after = next;
    for (let i = 0; i < CFG.preRollMs / 100; i += 1) {
      before = after;
      after = step(before, { kind: 'tick', dtMs: 100 }, CFG);
      if (after.preRollRemainingMs !== null) expect(dfCuesFor(before, after).cues).toEqual([]);
    }
    expect(after.preRollRemainingMs).toBeNull();
    const first = after.sequences[2][0];
    expect(dfCuesFor(before, after).cues).toEqual([{ recipe: SIGNAL_RECIPE_IDS[first] }]);
  });

  it('does not repeat the cue while the same entry stays lit', () => {
    const base = answering();
    const prev = litAt(base, 'bell', 0, 100);
    const next = litAt(base, 'bell', 0, 200);
    expect(dfCuesFor(prev, next)).toEqual({ cues: [], captions: [] });
  });

  it('plays nothing when the cue goes dark', () => {
    const base = answering();
    const prev = litAt(base, 'bell', 0, 440);
    const next = litAt(base, null, 0, 500);
    expect(dfCuesFor(prev, next)).toEqual({ cues: [], captions: [] });
  });

  it('plays an adjacent identical signal again after the dark gap', () => {
    const base = answering();
    const prev = litAt(base, null, 0, 690);
    const next = litAt(base, 'beep', 1, 0);
    expect(dfCuesFor(prev, next).cues).toEqual([{ recipe: 'df-beep' }]);
  });
});

describe('player press', () => {
  it('maps a pressed signal to its recipe without a caption', () => {
    const prev = answering(2);
    const next = step(prev, { kind: 'press', button: 'bell' }, CFG);
    expect(dfCuesFor(prev, next)).toEqual({ cues: [{ recipe: 'df-bell' }], captions: [] });
  });

  it('plays nothing for a press the engine ignores (listening)', () => {
    const prev = litAt(answering(), 'bell', 0, 100);
    const next = step(prev, { kind: 'press', button: 'beep' }, CFG);
    expect(next).toBe(prev);
    expect(dfCuesFor(prev, next)).toEqual({ cues: [], captions: [] });
  });

  it('plays nothing for undo or clear', () => {
    const prev = answering(3, ['bell', 'beep']);
    const undone = step(prev, { kind: 'undo' }, CFG);
    expect(dfCuesFor(prev, undone)).toEqual({ cues: [], captions: [] });
    expect(dfCuesFor(prev, step(prev, { kind: 'clear' }, CFG))).toEqual({ cues: [], captions: [] });
  });
});

describe('mismatch and lock', () => {
  function wrongRound1(errors: number): { prev: DeadFrequencyState; next: DeadFrequencyState } {
    const base = answering(1);
    const wrong = SIGNAL_IDS.find((id) => id !== base.sequences[0][0]) as SignalId;
    const prev: DeadFrequencyState = { ...base, buffer: [wrong], errors };
    return { prev, next: step(prev, { kind: 'confirm' }, CFG) };
  }

  it('maps a first mismatch to the error cue and caption alone (the replayed first cue waits for the pre-roll)', () => {
    const { prev, next } = wrongRound1(0);
    expect(next.errors).toBe(1);
    expect(next.preRollRemainingMs).toBe(CFG.preRollMs);
    const plan = dfCuesFor(prev, next);
    // Batch 05: previously this plan also contained the replayed first cue (length 2).
    expect(plan.cues).toEqual([{ recipe: 'df-error' }]);
    expect(plan.captions.map((c) => c.text)).toContain(CAPTION_MISMATCH);
  });

  it('maps the third error to the error cue alone (no replay)', () => {
    const { prev, next } = wrongRound1(2);
    expect(next.session).toBe('lost');
    const plan = dfCuesFor(prev, next);
    expect(plan.cues).toEqual([{ recipe: 'df-error' }]);
    expect(plan.captions).toEqual([{ id: 'df-mismatch', text: CAPTION_MISMATCH }]);
  });

  it('maps a correct answer to no error cue', () => {
    const base = answering(1);
    const prev: DeadFrequencyState = { ...base, buffer: [...base.sequences[0]] };
    const next = step(prev, { kind: 'confirm' }, CFG);
    // Batch 06: a correct answer enters the dialogue gate (roundComplete); it used to be round 2.
    expect(next.phase).toBe('roundComplete');
    expect(next.round).toBe(1);
    expect(dfCuesFor(prev, next).cues.map((c) => c.recipe)).not.toContain('df-error');
  });

  it('maps the tuning lock to the lock cue and caption', () => {
    const base = playing();
    const prev: DeadFrequencyState = { ...base, tuner: base.target, holdMs: CFG.lockHoldMs - 50 };
    const next = step(prev, { kind: 'tick', dtMs: 50 }, CFG);
    expect(next.phase).toBe('listening');
    const plan = dfCuesFor(prev, next);
    expect(plan.cues.map((c) => c.recipe)).toContain('df-lock');
    expect(plan.captions.map((c) => c.text)).toContain(CAPTION_LOCKED);
    // The lock enters the pre-roll, so no signal recipe is mapped on this tick.
    expect(next.preRollRemainingMs).toBe(CFG.preRollMs);
    expect(plan.cues.map((c) => c.recipe)).toEqual(['df-lock']);
  });
});

describe('feedback sounds finish inside the pre-roll (Req 29.17, cross-module)', () => {
  it('has a default preRollMs at least as long as the full envelope of every feedback recipe', () => {
    expect(FEEDBACK_RECIPE_IDS).toEqual(['df-lock', 'df-error', 'static']);
    for (const id of FEEDBACK_RECIPE_IDS) {
      const recipe = DF_RECIPES[id];
      // Full envelope: attack + sustain + release of each layer ends at startMs + durationMs.
      const envelopeEnd = Math.max(
        ...recipe.layers.map((layer) => {
          const attack = Math.min(layer.attackMs, layer.durationMs / 2);
          const release = Math.min(layer.releaseMs, layer.durationMs / 2);
          const sustain = layer.durationMs - attack - release;
          expect(sustain).toBeGreaterThanOrEqual(0);
          return layer.startMs + attack + sustain + release;
        }),
      );
      expect(recipeEnvelopeMs(recipe)).toBeGreaterThanOrEqual(envelopeEnd);
      expect(CFG.preRollMs).toBeGreaterThanOrEqual(recipeEnvelopeMs(recipe));
    }
  });

  it('measures the envelope end as the latest layer end, or the declared duration if longer', () => {
    const layer = (startMs: number, durationMs: number) =>
      ({
        kind: 'tone',
        wave: 'sine',
        startHz: 440,
        endHz: 440,
        startMs,
        durationMs,
        peak: 0.5,
        attackMs: 10,
        releaseMs: 20,
      }) as const;
    expect(recipeEnvelopeMs({ id: 'x', durationMs: 100, layers: [layer(0, 100), layer(150, 350)] })).toBe(500);
    expect(recipeEnvelopeMs({ id: 'y', durationMs: 600, layers: [layer(0, 100)] })).toBe(600);
    expect(Math.max(...FEEDBACK_RECIPE_IDS.map((id) => recipeEnvelopeMs(DF_RECIPES[id])))).toBeGreaterThan(0);
  });

  it('maps the start static, lock and error feedback with no signal recipe until the first cue lights', () => {
    const signalRecipes = new Set<string>(SIGNAL_IDS.map((id) => SIGNAL_RECIPE_IDS[id]));
    // Start static.
    const ready = init(1);
    const started = step(ready, { kind: 'start' }, CFG);
    expect(dfCuesFor(ready, started).cues.map((c) => c.recipe)).toEqual(['static']);
    // Lock into the pre-roll, then every pre-roll tick, then the first lit cue.
    let prev: DeadFrequencyState = { ...started, tuner: started.target, holdMs: CFG.lockHoldMs - 50 };
    let next = step(prev, { kind: 'tick', dtMs: 50 }, CFG);
    expect(dfCuesFor(prev, next).cues.map((c) => c.recipe)).toEqual(['df-lock']);
    let litTicks = 0;
    for (let i = 0; i < 20 && next.phase === 'listening' && next.playback === null; i += 1) {
      prev = next;
      next = step(prev, { kind: 'tick', dtMs: 100 }, CFG);
      const recipes = dfCuesFor(prev, next).cues.map((c) => c.recipe);
      if (next.preRollRemainingMs !== null) {
        expect(recipes.some((r) => signalRecipes.has(r))).toBe(false);
      } else {
        litTicks += 1;
        expect(recipes).toEqual([SIGNAL_RECIPE_IDS[next.sequences[0][0]]]);
      }
    }
    expect(litTicks).toBe(1);
  });
});

describe('tuning and start', () => {
  it('maps the run start to a short static with the [static] caption', () => {
    const prev = init(1);
    const next = step(prev, { kind: 'start' }, CFG);
    expect(dfCuesFor(prev, next)).toEqual({
      cues: [{ recipe: 'static', gain: START_STATIC_GAIN }],
      captions: [{ id: 'df-static', text: CAPTION_STATIC }],
    });
  });

  it('maps a tuner change to no one-shot cue: the tuning static is a continuous level now', () => {
    // Batch 06: this used to be a one-shot static whose gain grew with the distance.
    const base = playing();
    const far: DeadFrequencyState = { ...base, tuner: 10 };
    const farNext = step(far, { kind: 'tune', delta: 1 }, CFG);
    expect(farNext.tuner).toBe(11);
    expect(dfCuesFor(far, farNext)).toEqual({ cues: [], captions: [] });
    expect(staticLevel(farNext)).toBeGreaterThan(0);
  });
});

describe('no cue when nothing audible changes', () => {
  it('returns an empty plan for identical states', () => {
    const s = answering(2, ['bell']);
    expect(dfCuesFor(s, s)).toEqual({ cues: [], captions: [] });
  });

  it('returns an empty plan for a hold-timer-only tick', () => {
    const base = playing();
    const prev: DeadFrequencyState = { ...base, tuner: base.target };
    const next = step(prev, { kind: 'tick', dtMs: 50 }, CFG);
    expect(next.holdMs).toBe(50);
    expect(dfCuesFor(prev, next)).toEqual({ cues: [], captions: [] });
  });

  it('returns an empty plan for the win transition', () => {
    const base = answering(5);
    const prev: DeadFrequencyState = { ...base, buffer: [...base.sequences[4]] };
    const next = step(prev, { kind: 'confirm' }, CFG);
    expect(next.session).toBe('won');
    expect(dfCuesFor(prev, next)).toEqual({ cues: [], captions: [] });
  });
});

// ---------------------------------------------------------------------------
// Batch 06: stabilization, connection failure, dialogue gate, ghost, ambience
// ---------------------------------------------------------------------------

const SETTINGS = { reducedMotion: false, reducedDistortion: false } as const;
const REDUCED = { reducedMotion: false, reducedDistortion: true } as const;

describe('drift warning, displacement and connection failure one-shots', () => {
  function tuningPair(patch: Partial<DeadFrequencyState>): { prev: DeadFrequencyState; next: DeadFrequencyState } {
    const prev: DeadFrequencyState = { ...playing(), round: 2, driftWarning: null };
    return { prev, next: { ...prev, ...patch } };
  }

  it('maps the start of a drift warning to the subtle drift cue and caption, once', () => {
    const { prev, next } = tuningPair({ driftWarning: { remainingMs: 1000 } });
    expect(dfCuesFor(prev, next)).toEqual({
      cues: [{ recipe: 'df-drift' }],
      captions: [{ id: 'df-drift', text: CAPTION_DRIFT }],
    });
    const later: DeadFrequencyState = { ...next, driftWarning: { remainingMs: 900 } };
    expect(dfCuesFor(next, later)).toEqual({ cues: [], captions: [] });
  });

  it('keeps the drift cue quieter than every valid recipe and non-noisy', () => {
    const drift = DF_RECIPES['df-drift'];
    expect(drift.layers.every((l) => l.kind === 'tone')).toBe(true);
    const driftPeak = Math.max(...drift.layers.map((l) => l.peak));
    for (const id of VALID_RECIPE_IDS) {
      expect(driftPeak).toBeLessThan(Math.max(...DF_RECIPES[id].layers.map((l) => l.peak)));
    }
  });

  it('maps an applied displacement to the crackle, or the soft blip in reduced distortion', () => {
    const { prev, next } = tuningPair({ displacementsApplied: 1 });
    expect(dfCuesFor(prev, next)).toEqual({
      cues: [{ recipe: 'df-displace' }],
      captions: [{ id: 'df-displace', text: CAPTION_SHIFTED }],
    });
    const soft = dfCuesFor(prev, next, { reducedDistortion: true });
    expect(soft.cues).toEqual([{ recipe: 'df-displace-soft' }]);
    expect(DF_RECIPES['df-displace-soft'].layers.every((l) => l.kind === 'tone')).toBe(true);
  });

  it('maps connection failures 1 and 2 to the connection-lost cue and caption', () => {
    const { prev, next } = tuningPair({ errors: 1, connectionFailure: 1, stability: 100 });
    expect(dfCuesFor(prev, next)).toEqual({
      cues: [{ recipe: 'df-connection-lost' }],
      captions: [{ id: 'df-connection-lost', text: CAPTION_CONNECTION_LOST }],
    });
  });

  it('maps the third connection failure to the terminated static (tonal in reduced distortion)', () => {
    const { prev, next } = tuningPair({ errors: 3, connectionFailure: 3, session: 'lost', phase: 'ended' });
    const plan = dfCuesFor({ ...prev, errors: 2 }, next);
    expect(plan.cues).toEqual([{ recipe: 'df-terminated' }]);
    expect(plan.captions).toEqual([{ id: 'df-signal-lost', text: CAPTION_SIGNAL_LOST }]);
    expect(DF_RECIPES['df-terminated'].layers.some((l) => l.kind === 'noise')).toBe(true);
    expect(dfCuesFor({ ...prev, errors: 2 }, next, { reducedDistortion: true }).cues).toEqual([
      { recipe: 'df-connection-lost' },
    ]);
  });

  it('maps a real wrong confirmation to the error cue, not to a connection cue', () => {
    const base = answering(2);
    const wrong = SIGNAL_IDS.find((id) => id !== base.sequences[1][0]) as SignalId;
    const prev: DeadFrequencyState = { ...base, buffer: [wrong, base.sequences[1][1]] };
    const plan = dfCuesFor(prev, step(prev, { kind: 'confirm' }, CFG));
    expect(plan.cues.map((c) => c.recipe)).toEqual(['df-error']);
  });

  it('maps entering the dialogue gate to the message-recovered cue and caption', () => {
    const base = answering(3);
    const prev: DeadFrequencyState = { ...base, buffer: [...base.sequences[2]] };
    const next = step(prev, { kind: 'confirm' }, CFG);
    expect(next.phase).toBe('roundComplete');
    expect(dfCuesFor(prev, next)).toEqual({
      cues: [{ recipe: 'df-recovered' }],
      captions: [{ id: 'df-recovered', text: CAPTION_RECOVERED }],
    });
    expect(dfCuesFor(next, step(next, { kind: 'tick', dtMs: 100 }, CFG))).toEqual({ cues: [], captions: [] });
  });
});

describe('ghost sound', () => {
  it('uses a recipe distinct from every valid recipe, at a lower level, captioned [ghost signal]', () => {
    for (const id of SIGNAL_IDS) {
      const ghostId = GHOST_RECIPE_IDS[id];
      const ghost = DF_RECIPES[ghostId];
      const valid = DF_RECIPES[SIGNAL_RECIPE_IDS[id]];
      expect(VALID_RECIPE_IDS).not.toContain(ghostId);
      expect(ghost.id).toBe(ghostId);
      expect(JSON.stringify(ghost.layers)).not.toBe(JSON.stringify(valid.layers));
      expect(ghost.layers.some((l) => l.kind === 'noise')).toBe(true);
      expect(Math.max(...ghost.layers.map((l) => l.peak))).toBeLessThan(Math.max(...valid.layers.map((l) => l.peak)));
      for (const layer of ghost.layers) expect(layer.startMs + layer.durationMs).toBeLessThanOrEqual(ghost.durationMs);
      expect(ghostCuePlan(id)).toEqual({
        cues: [{ recipe: ghostId, gain: GHOST_GAIN }],
        captions: [{ id: 'df-ghost', text: CAPTION_GHOST_SIGNAL }],
      });
    }
    expect(GHOST_GAIN).toBeLessThan(1);
    expect(new Set(SIGNAL_IDS.map((id) => GHOST_RECIPE_IDS[id])).size).toBe(4);
  });
});

describe('continuous tuning static', () => {
  function tuningAt(strength: number): DeadFrequencyState {
    // Target 100 makes the strength equal to the tuner value.
    return { ...playing(), phase: 'tuning', target: 100, tuner: strength };
  }

  it('strictly decreases as the signal strength improves, from 1 at 0 to 0 at 100', () => {
    let last = Infinity;
    for (let strength = 0; strength <= 100; strength += 1) {
      const state = tuningAt(strength);
      expect(signalStrength(state.tuner, state.target)).toBe(strength);
      const level = staticLevel(state);
      expect(level).toBeLessThan(last);
      expect(level).toBeGreaterThanOrEqual(0);
      expect(level).toBeLessThanOrEqual(1);
      expect(level).toBe(staticLevelForStrength(strength));
      last = level;
    }
    expect(staticLevelForStrength(0)).toBe(1);
    expect(staticLevelForStrength(100)).toBe(0);
    expect(staticLevelForStrength(Number.NaN)).toBe(1);
  });

  it('is 0 outside tuning and before the run starts', () => {
    const far = tuningAt(0);
    expect(staticLevel(far)).toBe(1);
    expect(staticLevel({ ...far, session: 'ready' })).toBe(0);
    expect(staticLevel({ ...far, session: 'won' })).toBe(0);
    for (const phase of ['listening', 'interference', 'answering', 'roundComplete', 'finalTransmission', 'ended'] as const) {
      expect(staticLevel({ ...far, phase })).toBe(0);
    }
    expect(staticLevel({ ...far, phase: 'listening', preRollRemainingMs: 200 })).toBe(0);
    expect(staticLevel({ ...far, phase: 'listening', playback: { index: 0, elapsedMs: 0, cue: 'bell' } })).toBe(0);
  });
});

describe('horror ambience levels', () => {
  function inAnswering(round: 1 | 2 | 3 | 4 | 5): DeadFrequencyState {
    return { ...playing(), phase: 'answering', round, tuner: 62, target: 62 };
  }

  it('adds layers by round: static R2+, breathing, whispers and storm R3+, unknown presence R4+, direct R5', () => {
    const levels = ([1, 2, 3, 4, 5] as const).map((r) => dfAmbienceFor(inAnswering(r), SETTINGS));
    expect(levels.map((l) => l.staticBed > 0)).toEqual([false, true, true, true, true]);
    expect(levels.map((l) => l.breathing > 0)).toEqual([false, false, true, true, true]);
    expect(levels.map((l) => l.whispers > 0)).toEqual([false, false, true, true, true]);
    expect(levels.map((l) => l.storm > 0)).toEqual([false, false, true, true, true]);
    expect(levels.map((l) => l.unknownPresence > 0)).toEqual([false, false, false, true, true]);
    expect(levels.map((l) => l.directCommunication > 0)).toEqual([false, false, false, false, true]);
    expect(levels[0].captions).toEqual([]);
    expect(levels[1].captions).toEqual([CAPTION_STATIC]);
    expect(levels[2].captions).toEqual([CAPTION_STATIC, CAPTION_BREATHING, CAPTION_WHISPERS, CAPTION_STORM]);
    expect(levels[3].captions).toContain(CAPTION_UNKNOWN_PRESENCE);
    expect(levels[4].captions).toContain(CAPTION_DIRECT_COMMUNICATION);
    for (const l of levels) {
      expect(l.ducked).toBe(false);
      for (const v of [l.staticBed, l.breathing, l.whispers, l.storm, l.unknownPresence, l.directCommunication]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('ducks every layer to 0 during playback, the pre-roll, the interference replay and the dialogue', () => {
    const base = inAnswering(5);
    const ducked: DeadFrequencyState[] = [
      { ...base, phase: 'listening', preRollRemainingMs: 300 },
      { ...base, phase: 'listening', playback: { index: 0, elapsedMs: 0, cue: 'bell' } },
      { ...base, phase: 'listening', playback: { index: 0, elapsedMs: 500, cue: null } },
      { ...base, phase: 'interference', preRollRemainingMs: 300 },
      { ...base, round: 3, phase: 'roundComplete', dialogue: { round: 3, elapsedMs: 0 } },
    ];
    for (const state of ducked) {
      const a = dfAmbienceFor(state, SETTINGS);
      expect(a.ducked).toBe(true);
      expect([a.tuningStatic, a.staticBed, a.breathing, a.whispers, a.storm, a.unknownPresence, a.directCommunication]).toEqual(
        [0, 0, 0, 0, 0, 0, 0],
      );
      expect(a.captions).toEqual([]);
    }
  });

  it('keeps the horror beat of the manifestation window audible and never in a pre-roll', () => {
    const base = inAnswering(4);
    const window: DeadFrequencyState = { ...base, phase: 'listening', manifestation: { round: 4, remainingMs: 800 } };
    expect(dfAmbienceFor(window, SETTINGS).ducked).toBe(false);
    expect(dfAmbienceFor(window, SETTINGS).unknownPresence).toBeGreaterThan(0);
  });

  it('removes breathing, whispers and storm audio in reduced distortion and keeps their captions', () => {
    const a = dfAmbienceFor(inAnswering(5), REDUCED);
    expect([a.breathing, a.whispers, a.storm]).toEqual([0, 0, 0]);
    expect(a.captions).toEqual(expect.arrayContaining([CAPTION_BREATHING, CAPTION_WHISPERS, CAPTION_STORM]));
    expect(a.staticBed).toBeGreaterThan(0);
  });

  it('carries the tuning static level and its caption while tuning', () => {
    const tuning: DeadFrequencyState = { ...playing(), tuner: 0, target: 100 };
    const a = dfAmbienceFor(tuning, SETTINGS);
    expect(a.tuningStatic).toBe(staticLevel(tuning));
    expect(a.captions).toContain(CAPTION_STATIC);
  });
});

describe('sampled engine runs (100 seeds): feedback never coincides with a lit Valid_Cue', () => {
  const FEEDBACK = new Set<string>([
    'static',
    'df-lock',
    'df-error',
    'df-drift',
    'df-displace',
    'df-displace-soft',
    'df-connection-lost',
    'df-terminated',
    'df-recovered',
  ]);
  const VALID = new Set<string>(VALID_RECIPE_IDS);

  /** Plays one run with a bot and calls `visit` for every engine transition. */
  function runBot(seed: number, visit: (prev: DeadFrequencyState, next: DeadFrequencyState) => void): DeadFrequencyState {
    const wrongRound = seed % 3 === 0 ? 2 : 0; // round of one deliberate wrong confirm (0 = none)
    const idleRound2 = seed % 5 === 0; // lets round 2 drain into a connection failure once
    let wrongDone = false;
    let replayed = false;
    let s = init(seed, CFG);
    const apply = (input: DeadFrequencyInput): void => {
      const n = step(s, input, CFG);
      visit(s, n);
      s = n;
    };
    apply({ kind: 'start' });
    for (let i = 0; i < 20000 && s.session === 'playing'; i += 1) {
      if (s.phase === 'tuning') {
        const idle = idleRound2 && s.round === 2 && s.connectionFailure === null;
        const delta = Math.max(-10, Math.min(10, s.target - s.tuner));
        if (!idle && delta !== 0) apply({ kind: 'tune', delta });
        apply({ kind: 'tick', dtMs: 100 });
      } else if (s.phase === 'listening' || s.phase === 'interference') {
        apply({ kind: 'tick', dtMs: 100 });
      } else if (s.phase === 'answering') {
        const sequence = s.sequences[s.round - 1];
        if (!replayed && seed % 2 === 0 && s.round === 3 && s.buffer.length === 0) {
          replayed = true;
          apply({ kind: 'replay' });
          continue;
        }
        const wrong = s.round === wrongRound && !wrongDone;
        if (wrong) wrongDone = true;
        const first = wrong ? (SIGNAL_IDS.find((id) => id !== sequence[0]) as SignalId) : sequence[0];
        for (const button of [first, ...sequence.slice(1)]) apply({ kind: 'press', button });
        apply({ kind: 'confirm' });
      } else if (s.phase === 'roundComplete') {
        if (s.dialogue !== null && s.dialogue.elapsedMs >= CFG.dialogueMinMs) apply({ kind: 'advance' });
        else apply({ kind: 'tick', dtMs: 100 });
      } else {
        break;
      }
    }
    return s;
  }

  it('schedules no feedback or ambience on a lit-cue tick, and keeps ambience and static off during playback', () => {
    const violations: string[] = [];
    const seen = { lit: 0, lock: 0, error: 0, drift: 0, displace: 0, connectionLost: 0, recovered: 0 };
    for (let n = 0; n < 100; n += 1) {
      const seed = 1 + n * 7919;
      const reduced = n % 2 === 0;
      const settings = { reducedMotion: false, reducedDistortion: reduced };
      const final = runBot(seed, (prev, next) => {
        const plan = dfCuesFor(prev, next, { reducedDistortion: reduced });
        const recipes = plan.cues.map((c) => c.recipe);
        const where = `seed ${seed} round ${next.round} ${prev.phase}->${next.phase}`;
        const lit = next.playback !== null ? next.playback.cue : null;
        const litNow =
          lit !== null &&
          (prev.playback === null || prev.playback.cue !== lit || prev.playback.index !== next.playback!.index);
        if (litNow) {
          seen.lit += 1;
          if (recipes.length !== 1 || recipes[0] !== SIGNAL_RECIPE_IDS[lit]) violations.push(`${where}: lit tick has ${recipes.join()}`);
          if (plan.captions.length !== 1) violations.push(`${where}: lit tick has extra captions`);
        }
        if (recipes.some((r) => FEEDBACK.has(r)) && next.playback !== null && next.playback.cue !== null) {
          violations.push(`${where}: feedback while a cue is lit`);
        }
        if (next.preRollRemainingMs !== null && recipes.some((r) => VALID.has(r))) {
          violations.push(`${where}: valid recipe during the pre-roll`);
        }
        if (recipes.includes('df-lock')) seen.lock += 1;
        if (recipes.includes('df-error')) seen.error += 1;
        if (recipes.includes('df-drift')) seen.drift += 1;
        if (recipes.includes('df-displace') || recipes.includes('df-displace-soft')) seen.displace += 1;
        if (recipes.includes('df-connection-lost')) seen.connectionLost += 1;
        if (recipes.includes('df-recovered')) seen.recovered += 1;
        // Continuous levels: nothing under a lit cue, the pre-roll, playback or the dialogue.
        const priority = next.playback !== null || next.preRollRemainingMs !== null || next.phase === 'roundComplete';
        const a = dfAmbienceFor(next, settings);
        if (priority && (!a.ducked || a.staticBed + a.breathing + a.whispers + a.storm + a.unknownPresence + a.tuningStatic !== 0)) {
          violations.push(`${where}: ambience not ducked`);
        }
        if (next.phase !== 'tuning' && staticLevel(next) !== 0) violations.push(`${where}: static outside tuning`);
      });
      expect(final.session === 'won' || final.session === 'lost').toBe(true);
    }
    expect(violations).toEqual([]);
    for (const [name, count] of Object.entries(seen)) expect([name, count > 0]).toEqual([name, true]);
    // Bounded workload (100 seeded full runs with per-transition mapping); local timeout only.
  }, 30000);
});
