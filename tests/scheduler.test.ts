import { describe, expect, it } from 'vitest';
import { scheduleText } from '../src/core/scheduler';

describe('scheduler', () => {
  it('produces strictly monotonic timestamps and is completely deterministic', () => {
    const text = 'The quick brown fox, jumps.\nOver a lazy dog!';
    const a = scheduleText(text, { scale: 'd-minor-pent', tempo: 120 });
    const b = scheduleText(text, { scale: 'd-minor-pent', tempo: 120 });

    expect(a.length).toBeGreaterThan(20);
    expect(a).toEqual(b);

    for (let i = 1; i < a.length; i++) {
      expect(a[i].timeSec).toBeGreaterThan(a[i - 1].timeSec);
    }
    expect(a[0].timeSec).toBeGreaterThanOrEqual(0);
  });

  it('scales duration inversely with tempo (higher tempo -> shorter total duration)', () => {
    const text = 'Four score and seven years ago our fathers brought forth.';
    const slow = scheduleText(text, { scale: 'd-dorian', tempo: 60 });
    const fast = scheduleText(text, { scale: 'd-dorian', tempo: 200 });

    const slowDur = slow[slow.length - 1].timeSec;
    const fastDur = fast[fast.length - 1].timeSec;

    expect(fastDur).toBeLessThan(slowDur * 0.5);
  });

  it('creates noticeably longer pauses after commas, periods, and newlines than between plain letters', () => {
    const text =
      'alpha, beta, gamma, delta, epsilon.\n' +
      'alpha, beta, gamma, delta, epsilon.\n' +
      'alpha, beta, gamma, delta, epsilon.\n' +
      'omega';
    const events = scheduleText(text, { scale: 'c-major-pent', tempo: 120, seed: 42 });

    const avgGapAfter = (predicate: (ch: string) => boolean): number => {
      const gaps: number[] = [];
      for (let i = 0; i < events.length - 1; i++) {
        if (!predicate(events[i].char)) continue;
        // Skip chord partner (Enter emits 2 notes with same char)
        if (events[i + 1].char === events[i].char && events[i].char === '\n') continue;
        gaps.push(events[i + 1].timeSec - events[i].timeSec);
      }
      expect(gaps.length).toBeGreaterThan(0);
      return gaps.reduce((s, g) => s + g, 0) / gaps.length;
    };

    const letterGap = avgGapAfter((c) => c >= 'a' && c <= 'z');
    const commaGap = avgGapAfter((c) => c === ',');
    const periodGap = avgGapAfter((c) => c === '.');
    const newlineGap = avgGapAfter((c) => c === '\n');

    expect(commaGap).toBeGreaterThan(letterGap * 1.8);
    expect(periodGap).toBeGreaterThan(commaGap * 1.2);
    expect(newlineGap).toBeGreaterThan(periodGap);
    expect(newlineGap).toBeGreaterThan(letterGap * 3.5);
  });

  it('clamps out-of-range tempo safely', () => {
    const tooSlow = scheduleText('hello world', { scale: 'd-minor-pent', tempo: 5 });
    const minSlow = scheduleText('hello world', { scale: 'd-minor-pent', tempo: 40 });
    expect(tooSlow).toEqual(minSlow);

    const tooFast = scheduleText('hello world', { scale: 'd-minor-pent', tempo: 999 });
    const maxFast = scheduleText('hello world', { scale: 'd-minor-pent', tempo: 240 });
    expect(tooFast).toEqual(maxFast);
  });
});
