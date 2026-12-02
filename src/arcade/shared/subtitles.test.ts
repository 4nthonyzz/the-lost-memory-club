import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SUBTITLE_DURATION_MS,
  MAX_SUBTITLE_LINES,
  MIN_VOICE_SUBTITLE_MS,
  createSubtitleQueue,
  voiceSubtitle,
  type SubtitleLine,
} from './subtitles';

const ON = { ambientCaptions: true };
const OFF = { ambientCaptions: false };

function line(partial: Partial<SubtitleLine> & { id: string }): SubtitleLine {
  return { text: `text ${partial.id}`, kind: 'ambient', minDurationMs: 1000, ...partial };
}

describe('subtitle visibility rules', () => {
  it('shows voice lines even when ambient captions are off', () => {
    const q = createSubtitleQueue();
    q.enqueue(line({ id: 'v', kind: 'voice' }));
    expect(q.visible(OFF).map((l) => l.id)).toEqual(['v']);
    expect(q.visible(ON).map((l) => l.id)).toEqual(['v']);
  });

  it('shows ambient lines only when the toggle is on, and keeps them queued while hidden', () => {
    const q = createSubtitleQueue();
    q.enqueue(line({ id: 'a' }));
    expect(q.visible(OFF)).toEqual([]);
    expect(q.size()).toBe(1);
    expect(q.visible(ON).map((l) => l.id)).toEqual(['a']);
  });

  it('mixes voice and ambient lines in arrival order', () => {
    const q = createSubtitleQueue();
    q.enqueue(line({ id: 'a' }));
    q.enqueue(line({ id: 'v', kind: 'voice' }));
    expect(q.visible(ON).map((l) => l.id)).toEqual(['a', 'v']);
    expect(q.visible(OFF).map((l) => l.id)).toEqual(['v']);
  });
});

describe('subtitle expiry and dedupe', () => {
  it('keeps a line for its minimum duration and then removes it', () => {
    const q = createSubtitleQueue();
    q.enqueue(line({ id: 'a', minDurationMs: 1000 }));
    q.advance(999);
    expect(q.visible(ON)).toHaveLength(1);
    q.advance(1);
    expect(q.visible(ON)).toEqual([]);
    expect(q.size()).toBe(0);
  });

  it('ages hidden ambient lines too', () => {
    const q = createSubtitleQueue();
    q.enqueue(line({ id: 'a', minDurationMs: 500 }));
    q.advance(600);
    expect(q.visible(ON)).toEqual([]);
  });

  it('dedupes by id while visible and extends the time only when longer', () => {
    const q = createSubtitleQueue();
    q.enqueue(line({ id: 'a', minDurationMs: 1000 }));
    q.advance(600);
    q.enqueue(line({ id: 'a', minDurationMs: 300 }));
    expect(q.size()).toBe(1);
    q.advance(400);
    expect(q.size()).toBe(0);

    q.enqueue(line({ id: 'b', minDurationMs: 1000 }));
    q.advance(600);
    q.enqueue(line({ id: 'b', minDurationMs: 1000 }));
    q.advance(600);
    expect(q.size()).toBe(1);
  });

  it('accepts the same id again after it expired', () => {
    const q = createSubtitleQueue();
    q.enqueue(line({ id: 'a', minDurationMs: 100 }));
    q.advance(100);
    q.enqueue(line({ id: 'a', minDurationMs: 100 }));
    expect(q.visible(ON)).toHaveLength(1);
  });

  it('falls back to the default duration for invalid values', () => {
    const q = createSubtitleQueue();
    q.enqueue(line({ id: 'a', minDurationMs: Number.NaN }));
    q.advance(DEFAULT_SUBTITLE_DURATION_MS - 1);
    expect(q.size()).toBe(1);
    q.advance(1);
    expect(q.size()).toBe(0);
  });

  it('ignores invalid advance values and clear empties the queue', () => {
    const q = createSubtitleQueue();
    q.enqueue(line({ id: 'a', minDurationMs: 100 }));
    q.advance(Number.NaN);
    q.advance(-50);
    expect(q.size()).toBe(1);
    q.clear();
    expect(q.size()).toBe(0);
  });

  it('keeps at most the newest MAX_SUBTITLE_LINES lines', () => {
    const q = createSubtitleQueue();
    for (let i = 0; i < MAX_SUBTITLE_LINES + 2; i += 1) q.enqueue(line({ id: `l${i}` }));
    const ids = q.visible(ON).map((l) => l.id);
    expect(ids).toHaveLength(MAX_SUBTITLE_LINES);
    expect(ids[ids.length - 1]).toBe(`l${MAX_SUBTITLE_LINES + 1}`);
  });
});

describe('voice subtitle extensions (Batch 06)', () => {
  it('voiceSubtitle builds a voice line with at least the minimum readable duration', () => {
    const short = voiceSubtitle('v1', 'Hello', { minDurationMs: 100 });
    expect(short).toMatchObject({ id: 'v1', text: 'Hello', kind: 'voice', minDurationMs: MIN_VOICE_SUBTITLE_MS });
    expect(voiceSubtitle('v2', 'Hello').minDurationMs).toBe(MIN_VOICE_SUBTITLE_MS);
    expect(voiceSubtitle('v3', 'Hello', { minDurationMs: 9000 }).minDurationMs).toBe(9000);
    expect(voiceSubtitle('v4', 'Hello', { minDurationMs: Number.NaN }).minDurationMs).toBe(MIN_VOICE_SUBTITLE_MS);
  });

  it('keeps a voice line visible for its full minimum duration, with the toggle off', () => {
    const q = createSubtitleQueue();
    q.enqueue(voiceSubtitle('v', 'Find archive 09.', { lang: 'en' }));
    q.advance(MIN_VOICE_SUBTITLE_MS - 1);
    expect(q.visible(OFF).map((l) => l.id)).toEqual(['v']);
    q.advance(1);
    expect(q.visible(OFF)).toEqual([]);
  });

  it('passes the speaker and language through, and omits them when absent', () => {
    const q = createSubtitleQueue();
    q.enqueue(voiceSubtitle('a', 'text', { speaker: 'First Contact', lang: 'es' }));
    q.enqueue(line({ id: 'b', kind: 'voice' }));
    const [a, b] = q.visible(OFF);
    expect(a).toEqual({ id: 'a', text: 'text', kind: 'voice', speaker: 'First Contact', lang: 'es' });
    expect(b).toEqual({ id: 'b', text: 'text b', kind: 'voice' });
    expect('speaker' in b).toBe(false);
    expect('lang' in b).toBe(false);
  });

  it('dismiss removes one line by id and dismissVoice removes only voice lines', () => {
    const q = createSubtitleQueue();
    q.enqueue(line({ id: 'amb' }));
    q.enqueue(line({ id: 'v1', kind: 'voice' }));
    q.enqueue(line({ id: 'v2', kind: 'voice' }));
    expect(q.dismiss('missing')).toBe(false);
    expect(q.dismiss('v1')).toBe(true);
    expect(q.dismissVoice()).toBe(1);
    expect(q.visible(ON).map((l) => l.id)).toEqual(['amb']);
  });
});
