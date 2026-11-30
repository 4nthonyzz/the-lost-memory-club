// E on a world-local prop (task 23.2): handled inside the world, never suspends world input.
import { describe, expect, it } from 'vitest';
import type { PropInteractableId } from '../worldTypes';
import { initialModeState, reduceMode, type ModeEffect, type ModeEvent, type ModeState } from './inputMode';

const propE = (id: PropInteractableId = 'desk-lamp-left', o: Partial<Extract<ModeEvent, { type: 'KEY_DOWN' }>> = {}): ModeEvent => ({
  type: 'KEY_DOWN',
  role: 'interact',
  code: 'KeyE',
  repeat: false,
  accepted: true,
  hasTarget: true,
  targetKind: 'prop',
  targetPropId: id,
  ...o,
});
const keyUpE: ModeEvent = { type: 'KEY_UP', role: 'interact' };
const stationE: ModeEvent = { type: 'KEY_DOWN', role: 'interact', code: 'KeyE', repeat: false, accepted: true, hasTarget: true, targetKind: 'station' };

function run(s: ModeState, events: ModeEvent[]) {
  const all: ModeEffect[] = [];
  let state = s;
  for (const ev of events) {
    const r = reduceMode(state, ev);
    state = r.state;
    all.push(...r.effects);
  }
  return { state, effects: all };
}

const variants: Array<[string, boolean | undefined]> = [
  ['prop absent', undefined],
  ['supplied true', true],
];

describe.each(variants)('E on a prop (%s)', (_label, enabled) => {
  const pending = () => initialModeState(enabled);
  const active = () => reduceMode(pending(), { type: 'LOCK_ACQUIRED' }).state;

  it.each([
    ['active', active],
    ['capturePending', pending],
  ] as const)('in %s emits only PROP_INTERACT and keeps the mode and the pointer lock', (_m, make) => {
    const s = make();
    const r = reduceMode(s, propE('manual-maze'));
    expect(r.effects).toEqual([{ type: 'PROP_INTERACT', id: 'manual-maze' }]);
    expect(r.state.mode).toBe(s.mode);
    expect(r.state.pointerLocked).toBe(s.pointerLocked);
    expect(r.state.eRepeatGuard).toBe(true);
  });

  it('emits exactly one PROP_INTERACT per key press, and none of CALL_ON_INSPECT, RELEASE_POINTER_LOCK or CLEAR_INPUT', () => {
    const { state, effects } = run(active(), [
      propE(),
      propE('desk-lamp-left', { repeat: true }),
      propE(),
      keyUpE,
      propE(),
      keyUpE,
    ]);
    const kinds = effects.map((e) => e.type);
    expect(kinds).toEqual(['PROP_INTERACT', 'PROP_INTERACT']);
    expect(state.mode).toBe('active');
    expect(state.eRepeatGuard).toBe(false);
  });

  it('a station E right after a prop E is still guarded until the key is released, then inspects as before', () => {
    const { effects } = run(active(), [propE(), stationE, keyUpE, stationE]);
    expect(effects.map((e) => e.type)).toEqual(['PROP_INTERACT', 'CALL_ON_INSPECT', 'RELEASE_POINTER_LOCK', 'CLEAR_INPUT']);
  });

  it('is ignored while inspecting (E resumes instead)', () => {
    const inspecting = reduceMode(active(), stationE).state;
    expect(inspecting.mode).toBe(enabled === undefined ? 'inspecting' : 'capturePending');
    if (inspecting.mode !== 'inspecting') return;
    const r = reduceMode({ ...inspecting, eRepeatGuard: false }, propE());
    expect(r.effects.some((e) => e.type === 'PROP_INTERACT')).toBe(false);
  });
});

describe('E on a prop while suspended by inputEnabled=false', () => {
  it('does nothing', () => {
    const s = initialModeState(false);
    const r = reduceMode(s, propE());
    expect(r.effects).toEqual([]);
    expect(r.state).toBe(s);
  });
});

describe('chained interactions never leave E stuck down (task 37.1)', () => {
  it('a token pickup followed by the App closing a modal (EXTERNAL_ENABLED false then true) releases the guard, so the very next E on a different prop still fires', () => {
    const active = reduceMode(initialModeState(true), { type: 'LOCK_ACQUIRED' }).state;
    // E on the token is pressed, but its KEY_UP never arrives: focus moved to an overlay (e.g. the tape
    // shelf opened right after the pickup), which is exactly what EXTERNAL_ENABLED(false) models.
    const picked = reduceMode(active, propE('token-couch')).state;
    expect(picked.eRepeatGuard).toBe(true);
    const closed = reduceMode(picked, { type: 'EXTERNAL_ENABLED', value: false } as ModeEvent).state;
    const reopened = reduceMode(closed, { type: 'EXTERNAL_ENABLED', value: true } as ModeEvent).state;
    expect(reopened.eRepeatGuard).toBe(false);
    // E on a completely different prop (the VCR tape) now fires on the very first press, not swallowed
    // by a guard left over from the token pickup.
    const r = reduceMode(reopened, propE(FIRST_TAPE_ID_FOR_TEST));
    expect(r.effects).toEqual([{ type: 'PROP_INTERACT', id: FIRST_TAPE_ID_FOR_TEST }]);
  });

  it('a prop pickup followed by a lost pointer lock (Esc, alt-tab) releases the guard before the player can press E again', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    const picked = reduceMode(active, propE('filing-cabinet-a')).state;
    expect(picked.eRepeatGuard).toBe(true);
    const lost = reduceMode(picked, { type: 'LOCK_LOST' }).state;
    expect(lost.eRepeatGuard).toBe(false);
    const r = reduceMode(lost, propE('filing-cabinet-b'));
    expect(r.effects).toEqual([{ type: 'PROP_INTERACT', id: 'filing-cabinet-b' }]);
  });

  it('a prop pickup followed by a window blur (tab switch) releases the guard, so a station E right after still inspects', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    const picked = reduceMode(active, propE('couch')).state;
    const blurred = reduceMode(picked, { type: 'WINDOW_BLUR_OR_HIDDEN' }).state;
    expect(blurred.eRepeatGuard).toBe(false);
    const r = reduceMode(blurred, stationE);
    expect(r.effects.map((e) => e.type)).toEqual(['CALL_ON_INSPECT', 'RELEASE_POINTER_LOCK', 'CLEAR_INPUT']);
  });
});

/** Any WorldTapeId works here; the guard-release path does not care which prop it targets. */
const FIRST_TAPE_ID_FOR_TEST = 'tape-001' as PropInteractableId;

describe('F: dedicated pickup key for collectibles (task 40.2)', () => {
  const collectF = (id: PropInteractableId, o: Partial<Extract<ModeEvent, { type: 'KEY_DOWN' }>> = {}): ModeEvent => ({
    type: 'KEY_DOWN',
    role: 'collect',
    code: 'KeyF',
    repeat: false,
    accepted: true,
    hasTarget: true,
    targetKind: 'prop',
    targetPropId: id,
    targetIsCollectible: true,
    ...o,
  });
  const keyUpF: ModeEvent = { type: 'KEY_UP', role: 'collect' };

  it.each(['tape-001', 'tape-002', 'tape-003', 'julian-maya-box', 'token-filing-a', 'token-couch'] as const)(
    'collects %s directly in active mode with no CALL_ON_INSPECT, RELEASE_POINTER_LOCK or CLEAR_INPUT',
    (id) => {
      const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
      const r = reduceMode(active, collectF(id));
      expect(r.effects).toEqual([{ type: 'COLLECT_NEARBY', id }]);
      expect(r.state.mode).toBe('active');
      expect(r.state.pointerLocked).toBe(true);
    },
  );

  it('also fires in capturePending, with the pointer not locked: F never depends on the pointer lock', () => {
    const pending = initialModeState();
    const r = reduceMode(pending, collectF('tape-002'));
    expect(r.effects).toEqual([{ type: 'COLLECT_NEARBY', id: 'tape-002' }]);
    expect(r.state.mode).toBe('capturePending');
  });

  it('is inert on a non-collectible prop target (a lamp, a manual, the turntable), even with hasTarget and targetKind prop', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    for (const id of ['desk-lamp-left', 'manual-maze', 'record-player', 'filing-cabinet-a'] as const) {
      const r = reduceMode(active, collectF(id, { targetIsCollectible: false }));
      expect(r.effects, id).toEqual([]);
    }
  });

  it('is inert on a Station target and on no target at all', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    const onStation = reduceMode(active, collectF('tape-001', { targetKind: 'station', targetIsCollectible: false }));
    expect(onStation.effects).toEqual([]);
    const onNothing = reduceMode(active, collectF('tape-001', { hasTarget: false, targetIsCollectible: false }));
    expect(onNothing.effects).toEqual([]);
  });

  it('never opens or closes an Archive Document Card, unlike E', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    const r = reduceMode(active, collectF('tape-003', { cardOpen: true }));
    expect(r.effects).toEqual([{ type: 'COLLECT_NEARBY', id: 'tape-003' }]);
  });

  it('is guarded by its own fRepeatGuard, independent of eRepeatGuard: holding F fires once, releasing it allows the next press', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    const { state, effects } = run(active, [
      collectF('token-filing-b'),
      collectF('token-filing-b', { repeat: true }),
      collectF('token-filing-b'),
      keyUpF,
      collectF('token-filing-b'),
    ]);
    expect(effects.map((e) => e.type)).toEqual(['COLLECT_NEARBY', 'COLLECT_NEARBY']);
    expect(state.fRepeatGuard).toBe(true);
  });

  it('F held down does not block E, and E held down does not block F: the two keys never share a guard', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    // Press and hold F on a token: it is guarded, but E on a different (lamp) prop still fires.
    const afterF = reduceMode(active, collectF('token-filing-a')).state;
    expect(afterF.fRepeatGuard).toBe(true);
    const eStillWorks = reduceMode(afterF, propE('desk-lamp-right'));
    expect(eStillWorks.effects).toEqual([{ type: 'PROP_INTERACT', id: 'desk-lamp-right' }]);
    // Press and hold E on a prop: it is guarded, but F on a collectible target still fires.
    const afterE = reduceMode(active, propE('desk-lamp-left')).state;
    expect(afterE.eRepeatGuard).toBe(true);
    const fStillWorks = reduceMode(afterE, collectF('tape-001'));
    expect(fStillWorks.effects).toEqual([{ type: 'COLLECT_NEARBY', id: 'tape-001' }]);
  });

  it('does nothing while inspecting, and nothing while suspended by inputEnabled=false', () => {
    const inspectingNoProp = initialModeState(false);
    expect(reduceMode(inspectingNoProp, collectF('tape-001')).effects).toEqual([]);
    const cardInspecting = { ...reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state, mode: 'inspecting' as const };
    expect(reduceMode(cardInspecting, collectF('tape-001')).effects).toEqual([]);
  });

  it('is released by LOCK_LOST and WINDOW_BLUR_OR_HIDDEN, same as eRepeatGuard, so a browser-swallowed KEY_UP never leaves F stuck', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    const picked = reduceMode(active, collectF('tape-002')).state;
    expect(picked.fRepeatGuard).toBe(true);
    expect(reduceMode(picked, { type: 'LOCK_LOST' }).state.fRepeatGuard).toBe(false);
    const pickedAgain = reduceMode(active, collectF('tape-002')).state;
    expect(reduceMode(pickedAgain, { type: 'WINDOW_BLUR_OR_HIDDEN' }).state.fRepeatGuard).toBe(false);
  });
});

describe('E and F are fully separated (task 43)', () => {
  const down = (role: 'interact' | 'collect', o: Partial<Extract<ModeEvent, { type: 'KEY_DOWN' }>>): ModeEvent => ({
    type: 'KEY_DOWN',
    role,
    code: role === 'interact' ? 'KeyE' : 'KeyF',
    repeat: false,
    accepted: true,
    hasTarget: true,
    ...o,
  });
  const collectible = { targetKind: 'prop', targetPropId: 'tape-001', targetIsCollectible: true } as const;
  const vhs = { targetKind: 'station', targetIsVhsStation: true } as const;
  const modes: Array<[string, ModeState]> = [
    ['active', reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state],
    ['capturePending', initialModeState()],
  ];

  it.each(modes)('E is fully inert on a collectible prop in %s: no effect, no guard, no pointer-lock request', (_n, s) => {
    const r = reduceMode(s, down('interact', collectible));
    expect(r.effects).toEqual([]);
    expect(r.state).toEqual(s);
  });

  // Feature: premerge-polish, Property 16: E and F each open the VHS Station exactly once per press, independently
  // Validates: Requirements 5.5, 5.6, 5.7 (exhaustive over modes, inputEnabled and which key is pressed first).
  const keys = ['interact', 'collect'] as const;
  const guardOf = { interact: 'eRepeatGuard', collect: 'fRepeatGuard' } as const;
  const starts: Array<[string, ModeState]> = [
    ['active', reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state],
    ['capturePending', initialModeState()],
    ['active, supplied inputEnabled', reduceMode(initialModeState(true), { type: 'CANVAS_CLICK' }).state],
  ];
  const countInspect = (effects: ModeEffect[]) => effects.filter((x) => x.type === 'CALL_ON_INSPECT').length;

  describe.each(starts)('Property 16 from %s', (_n, s) => {
    it.each(keys)('%s opens the VHS Station exactly once per press, with only its own guard', (key) => {
      const other = key === 'interact' ? 'collect' : 'interact';
      const first = reduceMode(s, down(key, vhs));
      expect(countInspect(first.effects)).toBe(1);
      expect(first.state[guardOf[key]]).toBe(true);
      expect(first.state[guardOf[other]]).toBe(s[guardOf[other]]);
      // Key repeat of the same key: nothing more.
      expect(reduceMode(first.state, { ...down(key, vhs), repeat: true } as ModeEvent).effects).toEqual([]);
      // Re-press before KEY_UP: still guarded.
      expect(countInspect(reduceMode(first.state, down(key, vhs)).effects)).toBe(0);
      // After KEY_UP the next press opens once more.
      // (With the prop absent the first press leaves the world 'inspecting' until the Station closes; model
      // that return by restoring the starting mode.)
      const released = { ...reduceMode(first.state, { type: 'KEY_UP', role: key }).state, mode: s.mode };
      expect(released[guardOf[key]]).toBe(false);
      expect(countInspect(reduceMode(released, down(key, vhs)).effects)).toBe(1);
    });

    it.each(keys)('the other key still opens after %s was consumed (independent guards)', (key) => {
      const other = key === 'interact' ? 'collect' : 'interact';
      // Model the Station staying "not suspended" (supplied prop) or a resumed world: guard of `key` is set,
      // and the other key is pressed in a non-inspecting mode.
      const guarded: ModeState = { ...s, mode: s.mode === 'inspecting' ? 'active' : s.mode, [guardOf[key]]: true };
      const r = reduceMode(guarded, down(other, vhs));
      expect(countInspect(r.effects)).toBe(1);
      expect(r.state[guardOf[other]]).toBe(true);
    });
  });

  it.each(modes)('E opens the VHS Station in %s without any collect effect', (_n, s) => {
    const r = reduceMode(s, down('interact', vhs));
    expect(r.effects.map((e) => e.type)).toEqual(['CALL_ON_INSPECT', 'RELEASE_POINTER_LOCK', 'CLEAR_INPUT']);
    expect(r.effects.some((e) => e.type === 'COLLECT_NEARBY' || e.type === 'PROP_INTERACT')).toBe(false);
  });

  it('E still opens a non-VHS Station and a non-collectible prop', () => {
    const s = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    expect(reduceMode(s, down('interact', { targetKind: 'station', targetIsVhsStation: false })).effects.map((e) => e.type)).toEqual([
      'CALL_ON_INSPECT',
      'RELEASE_POINTER_LOCK',
      'CLEAR_INPUT',
    ]);
    expect(reduceMode(s, down('interact', { targetKind: 'prop', targetPropId: 'desk-lamp-left', targetIsCollectible: false })).effects).toEqual([
      { type: 'PROP_INTERACT', id: 'desk-lamp-left' },
    ]);
  });

  it('F opens the VHS Station like a station inspection and sets only fRepeatGuard', () => {
    const s = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    const r = reduceMode(s, down('collect', vhs));
    expect(r.effects.map((e) => e.type)).toEqual(['CALL_ON_INSPECT', 'RELEASE_POINTER_LOCK', 'CLEAR_INPUT']);
    expect(r.state.mode).toBe('inspecting');
    expect(r.state.fRepeatGuard).toBe(true);
    expect(r.state.eRepeatGuard).toBe(false);
  });

  it('F is inert on the arcade Station (VHS flag false)', () => {
    const s = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    expect(reduceMode(s, down('collect', { targetKind: 'station', targetIsVhsStation: false })).effects).toEqual([]);
  });

  it('F on the VHS Station is guarded against key repeat and released by KEY_UP of F', () => {
    const s = initialModeState(true);
    const opened = reduceMode(s, down('collect', vhs));
    expect(opened.state.mode).toBe('capturePending'); // supplied prop: the prop alone decides suspension
    expect(reduceMode(opened.state, down('collect', vhs)).effects).toEqual([]);
    const released = reduceMode(opened.state, { type: 'KEY_UP', role: 'collect' }).state;
    expect(released.fRepeatGuard).toBe(false);
    expect(reduceMode(released, down('collect', vhs)).effects.map((e) => e.type)).toContain('CALL_ON_INSPECT');
  });

  it('F never leaves a guard or the pointer lock stuck: EXTERNAL_ENABLED and LOCK_LOST release fRepeatGuard', () => {
    const s = reduceMode(initialModeState(true), down('collect', vhs)).state;
    expect(s.fRepeatGuard).toBe(true);
    expect(reduceMode(s, { type: 'EXTERNAL_ENABLED', value: false }).state.fRepeatGuard).toBe(false);
  });
});

describe('station E is unchanged when targetKind is supplied', () => {
  it('matches the event without targetKind', () => {
    const s = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    const legacy: ModeEvent = { type: 'KEY_DOWN', role: 'interact', code: 'KeyE', repeat: false, accepted: true, hasTarget: true };
    expect(reduceMode(s, stationE)).toEqual(reduceMode(s, legacy));
  });
});

describe('E with no target while an Archive Document Card is open (task 24.2)', () => {
  const noTargetE = (o: Partial<Extract<ModeEvent, { type: 'KEY_DOWN' }>> = {}): ModeEvent => ({
    type: 'KEY_DOWN',
    role: 'interact',
    code: 'KeyE',
    repeat: false,
    accepted: true,
    hasTarget: false,
    cardOpen: true,
    ...o,
  });

  it.each([undefined, true])('emits CLOSE_CARD only, once per press, in active mode (inputEnabled %s)', (enabled) => {
    const active = reduceMode(initialModeState(enabled), { type: 'LOCK_ACQUIRED' }).state;
    const { state, effects } = run(active, [noTargetE(), noTargetE({ repeat: true }), noTargetE(), keyUpE, noTargetE(), keyUpE]);
    expect(effects).toEqual([{ type: 'CLOSE_CARD' }, { type: 'CLOSE_CARD' }]);
    expect(state.mode).toBe('active');
    expect(state.pointerLocked).toBe(true);
  });

  it('closes instead of requesting pointer lock when the mode is capturePending', () => {
    const r = reduceMode(initialModeState(), noTargetE());
    expect(r.effects).toEqual([{ type: 'CLOSE_CARD' }]);
  });

  it('does nothing without an open card (unchanged behaviour)', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    expect(reduceMode(active, noTargetE({ cardOpen: false })).effects).toEqual([]);
  });

  it('a station target still inspects while a card is open', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    const r = reduceMode(active, { ...stationE, cardOpen: true } as ModeEvent);
    expect(r.effects.map((e) => e.type)).toEqual(['CALL_ON_INSPECT', 'RELEASE_POINTER_LOCK', 'CLEAR_INPUT']);
  });
});

describe('keys 1 and 2 while an Archive Document Card is open (task 27.2)', () => {
  const pageKey = (role: 'page1' | 'page2', o: Partial<Extract<ModeEvent, { type: 'KEY_DOWN' }>> = {}): ModeEvent => ({
    type: 'KEY_DOWN',
    role,
    code: role === 'page1' ? 'Digit1' : 'Digit2',
    repeat: false,
    accepted: true,
    hasTarget: false,
    cardOpen: true,
    ...o,
  });

  it.each([undefined, true])('emits only CARD_PAGE and changes no mode state (inputEnabled %s)', (enabled) => {
    const active = reduceMode(initialModeState(enabled), { type: 'LOCK_ACQUIRED' }).state;
    const one = reduceMode(active, pageKey('page1'));
    const two = reduceMode(active, pageKey('page2'));
    expect(one.effects).toEqual([{ type: 'CARD_PAGE', page: 1 }]);
    expect(two.effects).toEqual([{ type: 'CARD_PAGE', page: 2 }]);
    // No RELEASE_POINTER_LOCK, CLEAR_INPUT or CALL_ON_INSPECT, and the state is untouched.
    expect(one.state).toBe(active);
    expect(two.state).toBe(active);
    expect(two.state.pointerLocked).toBe(true);
  });

  it('also works while the pointer is not locked (capturePending) and with a station or prop target', () => {
    const pending = initialModeState();
    expect(reduceMode(pending, pageKey('page2')).effects).toEqual([{ type: 'CARD_PAGE', page: 2 }]);
    expect(reduceMode(pending, pageKey('page1', { hasTarget: true, targetKind: 'station' })).effects).toEqual([{ type: 'CARD_PAGE', page: 1 }]);
  });

  it('does nothing without an open card, on a key repeat-free reject, or while inspecting', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    expect(reduceMode(active, pageKey('page1', { cardOpen: false })).effects).toEqual([]);
    expect(reduceMode(active, pageKey('page1', { cardOpen: undefined })).effects).toEqual([]);
    expect(reduceMode(active, pageKey('page2', { accepted: false })).effects).toEqual([]);
    expect(reduceMode(active, pageKey('page2', { repeat: true })).effects).toEqual([]);
    const inspecting = initialModeState(false);
    expect(reduceMode(inspecting, pageKey('page2')).effects).toEqual([]);
  });

  it('does not touch the E repeat guard', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    const { state, effects } = run(active, [propE('manual-maze'), pageKey('page2'), keyUpE]);
    expect(effects.map((e) => e.type)).toEqual(['PROP_INTERACT', 'CARD_PAGE']);
    expect(state.eRepeatGuard).toBe(false);
  });
});

describe('keys 3, 4 and 5 while a card is open (task 33.3)', () => {
  const trackKey = (role: 'track3' | 'track4' | 'track5', o: Partial<Extract<ModeEvent, { type: 'KEY_DOWN' }>> = {}): ModeEvent => ({
    type: 'KEY_DOWN',
    role,
    code: role === 'track3' ? 'Digit3' : role === 'track4' ? 'Digit4' : 'Digit5',
    repeat: false,
    accepted: true,
    hasTarget: false,
    cardOpen: true,
    ...o,
  });

  it('emit only CARD_TRACK 2..4 and leave the mode state untouched, locked or not', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    for (const [role, index] of [['track3', 2], ['track4', 3], ['track5', 4]] as const) {
      const r = reduceMode(active, trackKey(role));
      expect(r.effects).toEqual([{ type: 'CARD_TRACK', index }]);
      expect(r.state).toBe(active);
    }
    const pending = initialModeState();
    expect(reduceMode(pending, trackKey('track4')).effects).toEqual([{ type: 'CARD_TRACK', index: 3 }]);
  });

  it('do nothing without an open card, on repeat, when not accepted or while inspecting', () => {
    const active = reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;
    expect(reduceMode(active, trackKey('track3', { cardOpen: false })).effects).toEqual([]);
    expect(reduceMode(active, trackKey('track3', { cardOpen: undefined })).effects).toEqual([]);
    expect(reduceMode(active, trackKey('track3', { repeat: true })).effects).toEqual([]);
    expect(reduceMode(active, trackKey('track3', { accepted: false })).effects).toEqual([]);
    expect(reduceMode(initialModeState(false), trackKey('track5')).effects).toEqual([]);
  });
});