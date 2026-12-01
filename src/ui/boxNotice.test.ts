import { describe, expect, it } from 'vitest';
import { didUnlockSecretBox } from './boxNotice';

describe('Property 1: unlock detection fires only on the false-to-true transition', () => {
  // The input space is two booleans, so the check is exhaustive rather than sampled.
  // **Validates: Requirements 2.1, 2.2, 2.3**
  it.each([false, true])('is true iff prev is false and next is true (prev=%s)', (prev) => {
    for (const next of [false, true]) {
      expect(didUnlockSecretBox(prev, next)).toBe(prev === false && next === true);
    }
  });
});
