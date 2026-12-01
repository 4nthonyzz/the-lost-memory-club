/**
 * Polaroid slot rule for the member card (friend-art-upgrade 4.1). Slot N belongs to friend N and to tape N
 * (Tape 01 / Maya, 02 / Leo, 03 / Sam), the same order as ACT_LINKS.
 *
 * - `rescued`: the friend is rescued (their cabinet is in completedArcades). Shows the pixel portrait and name.
 * - `developed`: the tape's Polaroid was captured but the friend is not rescued yet. Shows a developed photo
 *   with a faded silhouette (no portrait, no name).
 * - `empty`: neither. Shows the existing empty amber box look.
 *
 * Rescued wins over captured: a rescued friend always shows the portrait. The "Polaroids n/3" counter is still
 * driven by `polaroidCount` (captured photos) and is not affected by this rule.
 */
export const POLAROID_FRIEND_IDS = ['maya', 'leo', 'sam'] as const;

export type PolaroidFriendId = (typeof POLAROID_FRIEND_IDS)[number];

export type PolaroidSlotState = 'rescued' | 'developed' | 'empty';

export interface PolaroidSlot {
  friend: PolaroidFriendId;
  state: PolaroidSlotState;
}

export type FriendFlags = { readonly [K in PolaroidFriendId]: boolean };

export function derivePolaroidSlots(rescued: FriendFlags, photoCaptured: FriendFlags): readonly PolaroidSlot[] {
  return POLAROID_FRIEND_IDS.map((friend) => ({
    friend,
    state: rescued[friend] ? 'rescued' : photoCaptured[friend] ? 'developed' : 'empty',
  }));
}
