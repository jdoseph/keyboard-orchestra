import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SCALE,
  degreeToMidi,
  isScaleId,
  MIDI_MAX,
  MIDI_MIN,
  midiToColor,
  midiToFreq,
  SCALE_IDS,
  SCALES,
} from '../src/core/scales';

describe('scales', () => {
  it('defines all 4 required scales with d-minor-pent as default', () => {
    expect(DEFAULT_SCALE).toBe('d-minor-pent');
    expect(SCALE_IDS).toEqual(['d-minor-pent', 'f-lydian', 'd-dorian', 'c-major-pent']);
    expect(SCALES['d-minor-pent'].rootMidi).toBe(38);
    expect(SCALES['f-lydian'].rootMidi).toBe(41);
    expect(SCALES['d-dorian'].rootMidi).toBe(38);
    expect(SCALES['c-major-pent'].rootMidi).toBe(36);
    expect(isScaleId('f-lydian')).toBe(true);
    expect(isScaleId('unknown-scale')).toBe(false);
  });

  it('produces valid MIDI values clamped to [36, 96] across all 4 scales', () => {
    for (const scaleId of SCALE_IDS) {
      for (let row = 0; row <= 5; row++) {
        for (let col = 0; col <= 20; col++) {
          const midi = degreeToMidi(scaleId, row, col);
          expect(Number.isInteger(midi)).toBe(true);
          expect(midi).toBeGreaterThanOrEqual(MIDI_MIN);
          expect(midi).toBeLessThanOrEqual(MIDI_MAX);
        }
      }
    }
  });

  it('increases pitch monotonically across columns and rows until clamp', () => {
    for (const scaleId of SCALE_IDS) {
      // Across columns on row 0
      for (let col = 0; col < 10; col++) {
        const a = degreeToMidi(scaleId, 0, col);
        const b = degreeToMidi(scaleId, 0, col + 1);
        expect(b).toBeGreaterThan(a);
      }
      // Across rows for col 0 (octave jumps)
      for (let row = 0; row < 3; row++) {
        const low = degreeToMidi(scaleId, row, 0);
        const high = degreeToMidi(scaleId, row + 1, 0);
        expect(high - low).toBe(12);
      }
    }
  });

  it('computes accurate equal-temperament frequencies including A4 = 440 Hz', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 6);
    expect(midiToFreq(81)).toBeCloseTo(880, 6);
    expect(midiToFreq(57)).toBeCloseTo(220, 6);
    expect(midiToFreq(60)).toBeCloseTo(261.625565, 4);
  });

  it('maps pitches to distinct deterministic HSL colors across the register', () => {
    const low = midiToColor(36);
    const mid = midiToColor(66);
    const high = midiToColor(96);

    expect(low.css).toMatch(/^hsl\(\d+, \d+%, \d+%\)$/);
    expect(mid.css).toMatch(/^hsl\(\d+, \d+%, \d+%\)$/);
    expect(high.css).toMatch(/^hsl\(\d+, \d+%, \d+%\)$/);

    expect(low.css).not.toBe(mid.css);
    expect(mid.css).not.toBe(high.css);
    expect(low.css).not.toBe(high.css);
    // Deterministic
    expect(midiToColor(66)).toEqual(mid);
  });
});
