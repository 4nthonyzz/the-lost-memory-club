/**
 * True only when the FOR J. box goes from unavailable to available between two renders. A first render, a reload of
 * a save where the box is already available, and the collection of the box (true -> false) never count.
 */
export function didUnlockSecretBox(prev: boolean, next: boolean): boolean {
  return !prev && next;
}
