// friend-dialogue task 1.1: E on a rescued friend posts that friend's line through the world message channel.
// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { FRIEND_IDS } from '../layout/friends';
import { WorldMessage } from '../overlay/WorldMessage';
import type { FriendId, InteractionTarget } from '../worldTypes';
import { initialModeState, reduceMode, type ModeEffect, type ModeState } from './inputMode';
import { initialPropState, reduceFriendInteract, reducePropInteract, reduceTargetChange, type PropState } from './propState';
import { friendLine } from './worldStrings';

afterEach(cleanup);

const LANGS = ['en', 'es'] as const;
const active = (): ModeState => reduceMode(initialModeState(), { type: 'LOCK_ACQUIRED' }).state;

const keyDown = (s: ModeState, code: 'KeyE' | 'KeyF', id: FriendId, repeat = false) =>
  reduceMode(s, {
    type: 'KEY_DOWN',
    role: code === 'KeyE' ? 'interact' : 'collect',
    code,
    repeat,
    accepted: true,
    hasTarget: true,
    targetKind: 'friend',
    targetPropId: null,
    targetFriendId: id,
    targetIsCollectible: false,
    targetIsVhsStation: false,
  });

/** Runs the effects the way WorldScene does: only FRIEND_INTERACT reaches the prop state. */
const perform = (p: PropState, effects: readonly ModeEffect[]): PropState =>
  effects.reduce((acc, e) => (e.type === 'FRIEND_INTERACT' ? reduceFriendInteract(acc, e.id) : acc), p);

const shownText = (p: PropState, language: 'en' | 'es') => {
  const { container, unmount } = render(createElement(WorldMessage, { message: p.message, language }));
  const text = container.querySelector('.world-message')?.textContent ?? null;
  unmount();
  return text;
};

describe('E on a friend', () => {
  for (const id of FRIEND_IDS) {
    it(`${id}: one FRIEND_INTERACT per fresh press and nothing else`, () => {
      const r = keyDown(active(), 'KeyE', id);
      expect(r.effects).toEqual([{ type: 'FRIEND_INTERACT', id }]);
      // No mode change, pointer lock or input clearing: the only state change is the repeat guard.
      expect(r.state).toEqual({ ...active(), eRepeatGuard: true });
    });

    it(`${id}: the line shows exactly once per press in EN and ES, and key repeat posts nothing`, () => {
      for (const language of LANGS) {
        let mode = active();
        let props = initialPropState();
        let posted = 0;
        const press = (repeat: boolean) => {
          const r = keyDown(mode, 'KeyE', id, repeat);
          posted += r.effects.filter((e) => e.type === 'FRIEND_INTERACT').length;
          mode = r.state;
          props = perform(props, r.effects);
        };
        press(false);
        expect(shownText(props, language)).toBe(friendLine(id, language));
        press(true);
        press(true);
        expect(posted).toBe(1);
        // Release, then a second fresh press may show the line again.
        mode = reduceMode(mode, { type: 'KEY_UP', role: 'interact' }).state;
        press(false);
        expect(posted).toBe(2);
        expect(shownText(props, language)).toBe(friendLine(id, language));
      }
    });
  }

  it('without a friend id does nothing', () => {
    const s = active();
    const r = reduceMode(s, { type: 'KEY_DOWN', role: 'interact', code: 'KeyE', repeat: false, accepted: true, hasTarget: true, targetKind: 'friend', targetPropId: null, targetIsCollectible: false, targetIsVhsStation: false });
    expect(r.effects).toEqual([]);
    expect(r.state).toEqual(s);
  });

  it('emits no game, inspect, camera or hand effect', () => {
    for (const id of FRIEND_IDS) {
      const types = keyDown(active(), 'KeyE', id).effects.map((e) => e.type);
      expect(types).toEqual(['FRIEND_INTERACT']);
    }
  });

  it('changes only the world message: lamps, card and read set stay untouched', () => {
    const before = initialPropState();
    const after = reduceFriendInteract(before, 'leo');
    expect(after.message).not.toBeNull();
    expect({ ...after, message: null }).toEqual({ ...before, message: null });
  });
});

describe('F on a friend', () => {
  for (const id of FRIEND_IDS) {
    it(`${id}: posts nothing and leaves the mode state unchanged`, () => {
      const s = active();
      const r = keyDown(s, 'KeyF', id);
      expect(r.effects).toEqual([]);
      expect(r.state).toEqual(s);
    });
  }
});

describe('friend message lifetime', () => {
  const friendTarget = (id: FriendId) => ({ type: 'friend', friend: { id } }) as unknown as InteractionTarget;
  it('stays while the same friend is targeted and clears on any other target', () => {
    const p = reduceFriendInteract(initialPropState(), 'sam');
    expect(reduceTargetChange(p, friendTarget('sam'))).toBe(p);
    expect(reduceTargetChange(p, friendTarget('maya')).message).toBeNull();
    expect(reduceTargetChange(p, null).message).toBeNull();
  });

  it('is replaced by a lamp message and does not disturb lamp toggling', () => {
    const p = reducePropInteract(reduceFriendInteract(initialPropState(), 'sam'), 'desk-lamp-left');
    expect(p.message?.id).toBe('desk-lamp-left');
    expect(p.lampOn['desk-lamp-left']).toBe(false);
  });
});

describe('friend lines', () => {
  // Words that only exist in English; proper nouns (Julian, SNAKE.EXE, MHz) are not in this list.
  const ENGLISH_ONLY = /\b(the|you|and|my|me|in|on|of|to|where|when|kept|stayed|went|saw|was|it|there)\b/i;
  it('are non-empty, short and distinct in both languages', () => {
    for (const language of LANGS) {
      const lines = FRIEND_IDS.map((id) => friendLine(id, language));
      for (const line of lines) {
        expect(line.trim().length).toBeGreaterThan(0);
        expect(line.length).toBeLessThanOrEqual(120);
      }
      expect(new Set(lines).size).toBe(3);
    }
    for (const id of FRIEND_IDS) expect(friendLine(id, 'es')).not.toBe(friendLine(id, 'en'));
  });

  it('Spanish lines contain no English-only words', () => {
    for (const id of FRIEND_IDS) expect(friendLine(id, 'es')).not.toMatch(ENGLISH_ONLY);
  });

  it('match the established lore', () => {
    expect(friendLine('maya', 'en')).toContain('SNAKE.EXE');
    expect(friendLine('maya', 'es')).toContain('SNAKE.EXE');
    expect(friendLine('leo', 'en')).toMatch(/key.*counter.*generator.*smoke/);
    expect(friendLine('leo', 'es')).toMatch(/llave.*mostrador.*generador.*humo/);
    expect(friendLine('sam', 'en')).toMatch(/89\.4 MHz.*generator/);
    expect(friendLine('sam', 'es')).toMatch(/89\.4 MHz.*generador/);
  });
});
