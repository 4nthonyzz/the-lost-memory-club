import { describe, expect, it } from 'vitest';
import { UO_PRESENTATION_CONFIG } from './presentationConfig';
import {
  HOLD_DARKEN,
  MAX_DEFEAT_CORRUPTION,
  MAX_VICTORY_DARKEN,
  MAX_VICTORY_DISTORT,
  REDUCED_MOTION_STEP_MS,
  defeatTimeline,
  rewardView,
  victorySequenceMs,
  victoryTimeline,
  type PresentationFlags,
} from './victoryPresentation';

const NORMAL: PresentationFlags = { skipped: false, reducedMotion: false, reducedDistortion: false };
const CFG = UO_PRESENTATION_CONFIG.victory;
const TOTAL = CFG.distortMs + CFG.photoFadeMs;
const STAGE_ORDER = { distort: 0, photo: 1, hold: 2 } as const;

function sample(): number[] {
  const out: number[] = [];
  for (let t = 0; t <= TOTAL + 3000; t += 25) out.push(t);
  return out;
}

describe('victoryTimeline', () => {
  it('runs distort, photo, hold in order with the right text', () => {
    expect(victoryTimeline(0, NORMAL).stage).toBe('distort');
    expect(victoryTimeline(CFG.distortMs - 1, NORMAL).stage).toBe('distort');
    expect(victoryTimeline(CFG.distortMs, NORMAL).stage).toBe('photo');
    expect(victoryTimeline(TOTAL - 1, NORMAL).stage).toBe('photo');
    expect(victoryTimeline(TOTAL, NORMAL).stage).toBe('hold');
    const hold = victoryTimeline(TOTAL + 10, NORMAL);
    expect(hold.text).toBe('MEMORY RECOVERED');
    expect(hold.textVisible).toBe(true);
    expect(hold.photoAlpha).toBe(1);
    expect(hold.darken).toBeCloseTo(HOLD_DARKEN);
  });

  it('has a short total duration', () => {
    expect(victorySequenceMs()).toBe(TOTAL);
    expect(TOTAL).toBeLessThanOrEqual(3000);
  });

  it('never moves backward and keeps amounts bounded, for every flag combination', () => {
    for (const skipped of [false, true]) {
      for (const reducedMotion of [false, true]) {
        for (const reducedDistortion of [false, true]) {
          const flags = { skipped, reducedMotion, reducedDistortion };
          let stage = -1;
          let alpha = -1;
          for (const t of sample()) {
            const r = victoryTimeline(t, flags);
            expect(STAGE_ORDER[r.stage]).toBeGreaterThanOrEqual(stage);
            expect(r.photoAlpha).toBeGreaterThanOrEqual(alpha);
            stage = STAGE_ORDER[r.stage];
            alpha = r.photoAlpha;
            expect(r.distortAmount).toBeGreaterThanOrEqual(0);
            expect(r.distortAmount).toBeLessThanOrEqual(MAX_VICTORY_DISTORT);
            expect(r.darken).toBeGreaterThanOrEqual(0);
            expect(r.darken).toBeLessThanOrEqual(MAX_VICTORY_DARKEN);
            expect(r.photoAlpha).toBeLessThanOrEqual(1);
            expect(r.actions).toEqual(['return']);
            if (reducedDistortion) expect(r.distortAmount).toBe(0);
          }
        }
      }
    }
  });

  it('distorts briefly in the normal sequence and not after it', () => {
    const mid = victoryTimeline(CFG.distortMs / 2, NORMAL);
    expect(mid.distortAmount).toBeGreaterThan(0);
    expect(victoryTimeline(CFG.distortMs, NORMAL).distortAmount).toBe(0);
    expect(victoryTimeline(CFG.distortMs / 2, { ...NORMAL, reducedDistortion: true }).distortAmount).toBe(0);
  });

  it('offers skip after the first frame and hides it in the hold', () => {
    expect(victoryTimeline(0, NORMAL).skipAvailable).toBe(false);
    expect(victoryTimeline(16, NORMAL).skipAvailable).toBe(true);
    expect(victoryTimeline(16, NORMAL).canSkip).toBe(true);
    expect(victoryTimeline(TOTAL + 1, NORMAL).canSkip).toBe(false);
  });

  it('jumps to a fully visible hold when skipped', () => {
    for (const t of [0, 100, CFG.distortMs, TOTAL - 1]) {
      const r = victoryTimeline(t, { ...NORMAL, skipped: true });
      expect(r.stage).toBe('hold');
      expect(r.photoAlpha).toBe(1);
      expect(r.textVisible).toBe(true);
      expect(r.distortAmount).toBe(0);
      expect(r.actions).toEqual(['return']);
    }
  });

  it('shows the photograph without fades under reduced motion', () => {
    const flags = { ...NORMAL, reducedMotion: true };
    const early = victoryTimeline(10, flags);
    expect(early.photoAlpha).toBe(0);
    const after = victoryTimeline(REDUCED_MOTION_STEP_MS, flags);
    expect(after.photoAlpha).toBe(1);
    expect(after.stage).toBe('hold');
    for (const t of sample()) {
      const a = victoryTimeline(t, flags).photoAlpha;
      expect(a === 0 || a === 1).toBe(true);
    }
  });

  it('allows dismissal only after the minimum hold, and always offers return', () => {
    expect(victoryTimeline(TOTAL, NORMAL).canDismiss).toBe(false);
    expect(victoryTimeline(TOTAL + CFG.minHoldMs, NORMAL).canDismiss).toBe(true);
    expect(victoryTimeline(0, NORMAL).actions).toEqual(['return']);
  });

  it('treats invalid elapsed values as zero', () => {
    expect(victoryTimeline(Number.NaN, NORMAL).stage).toBe('distort');
    expect(victoryTimeline(-50, NORMAL).photoAlpha).toBe(0);
  });
});

describe('defeatTimeline', () => {
  it('shows MEMORY LOST, GAME OVER, the score, and retry and exit', () => {
    const r = defeatTimeline(0, NORMAL);
    expect(r.message).toBe('MEMORY LOST');
    expect(r.subMessage).toBe('GAME OVER');
    expect(r.showScore).toBe(true);
    expect(r.actions).toEqual(['retry', 'exit']);
  });

  it('keeps corruption brief and bounded, and zero under reduced distortion', () => {
    const window = UO_PRESENTATION_CONFIG.defeat.corruptionMs;
    expect(defeatTimeline(window / 2, NORMAL).corruptionAmount).toBeGreaterThan(0);
    expect(defeatTimeline(window, NORMAL).corruptionAmount).toBe(0);
    for (let t = 0; t <= window + 500; t += 20) {
      const c = defeatTimeline(t, NORMAL).corruptionAmount;
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(MAX_DEFEAT_CORRUPTION);
      expect(defeatTimeline(t, { ...NORMAL, reducedDistortion: true }).corruptionAmount).toBe(0);
    }
  });
});

describe('rewardView', () => {
  const CLUE = '104.9 MHz (provisional clue, pending approval)';

  it('uses a configured photograph', () => {
    const r = rewardView({ standalone: false, devMode: false, configuredPhotographSrc: '/p.png' });
    expect(r.kind).toBe('configured');
    expect(r.src).toBe('/p.png');
    expect(r.devOnlyLabel).toBeNull();
    expect(r.clue).toBeNull();
  });

  it('draws a labelled procedural placeholder in development or standalone', () => {
    for (const input of [
      { standalone: true, devMode: false },
      { standalone: false, devMode: true },
    ]) {
      const r = rewardView({ ...input, configuredPhotographSrc: null });
      expect(r.kind).toBe('procedural-placeholder');
      expect(r.devOnlyLabel).toBe('DEVELOPMENT PLACEHOLDER');
      expect(r.caption).toBe(UO_PRESENTATION_CONFIG.provisionalReward.caption);
    }
  });

  it('is unavailable in production without a configured photograph', () => {
    for (const src of [null, undefined, '']) {
      const r = rewardView({ standalone: false, devMode: false, configuredPhotographSrc: src });
      expect(r.kind).toBe('unavailable');
      expect(r.devOnlyLabel).toBeNull();
      expect(r.clue).toBeNull();
    }
  });

  it('shows the clue only in development or standalone, labelled provisional', () => {
    expect(rewardView({ standalone: true, devMode: false }).clue).toEqual({ text: CLUE, provisional: true });
    expect(rewardView({ standalone: false, devMode: true, configuredPhotographSrc: '/p.png' }).clue?.text).toBe(CLUE);
    expect(rewardView({ standalone: false, devMode: false }).clue).toBeNull();
    expect(rewardView({ standalone: false, devMode: false, configuredPhotographSrc: '/p.png' }).clue).toBeNull();
  });

  it('carries no unlock data and never mentions the secret character', () => {
    for (const standalone of [true, false]) {
      for (const devMode of [true, false]) {
        const r = rewardView({ standalone, devMode, configuredPhotographSrc: standalone ? null : '/p.png' });
        expect(Object.keys(r).sort()).toEqual(['caption', 'clue', 'devOnlyLabel', 'kind', 'src']);
        expect(JSON.stringify(r)).not.toMatch(/archivist|unlock|tape|radio/i);
      }
    }
  });
});
