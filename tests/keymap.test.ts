import { describe, expect, it } from 'vitest';
import {
  applyVelocityBump,
  charToCode,
  codePosition,
  isIgnoredCode,
  KEY_ROWS,
  resolveCode,
  shouldIgnoreEvent,
} from '../src/core/keymap';

describe('keymap', () => {
  it('maps physical KeyboardEvent.code across all 4 rows with ascending octaves and scale columns', () => {
    expect(KEY_ROWS).toHaveLength(4);
    expect(codePosition('KeyZ')).toEqual({ row: 0, col: 0 });
    expect(codePosition('KeyA')).toEqual({ row: 1, col: 0 });
    expect(codePosition('KeyQ')).toEqual({ row: 2, col: 0 });
    expect(codePosition('Backquote')).toEqual({ row: 3, col: 0 });
    expect(codePosition('Digit1')).toEqual({ row: 3, col: 1 });

    const z = resolveCode('KeyZ', 'd-minor-pent')!;
    const a = resolveCode('KeyA', 'd-minor-pent')!;
    const q = resolveCode('KeyQ', 'd-minor-pent')!;
    const bq = resolveCode('Backquote', 'd-minor-pent')!;
    expect(z).toHaveLength(1);
    expect(a[0].midi - z[0].midi).toBe(12);
    expect(q[0].midi - a[0].midi).toBe(12);
    expect(bq[0].midi - q[0].midi).toBe(12);

    // Ascending across columns in row 1
    const s = resolveCode('KeyS', 'd-minor-pent')!;
    const d = resolveCode('KeyD', 'd-minor-pent')!;
    expect(s[0].midi).toBeGreaterThan(a[0].midi);
    expect(d[0].midi).toBeGreaterThan(s[0].midi);
  });

  it('handles Space, Enter (two-note swell), and Backspace specially', () => {
    const space = resolveCode('Space', 'd-minor-pent')!;
    expect(space).toHaveLength(1);
    expect(space[0].row).toBe(0);
    expect(space[0].col).toBe(0);
    expect(space[0].display).toBe('·');
    expect(space[0].velocity).toBeCloseTo(0.45, 5);

    const enter = resolveCode('Enter', 'd-minor-pent')!;
    expect(enter).toHaveLength(2);
    expect(enter[0].display).toBe('↵');
    expect(enter[1].display).toBe('↵');
    expect(enter[1].midi - enter[0].midi).toBe(7); // root + fifth

    const bs = resolveCode('Backspace', 'd-minor-pent')!;
    expect(bs).toHaveLength(1);
    expect(bs[0].row).toBe(0);
    expect(bs[0].col).toBe(2);
    expect(bs[0].display).toBe('⌫');
    expect(bs[0].durationSec).toBeCloseTo(0.8, 5);
  });

  it('ignores modifier keys, function keys, repeats, and shortcut chords', () => {
    for (const code of ['ShiftLeft', 'ShiftRight', 'ControlLeft', 'AltRight', 'MetaLeft', 'CapsLock', 'Tab', 'Escape', 'F1', 'F12']) {
      expect(isIgnoredCode(code)).toBe(true);
      expect(resolveCode(code, 'd-minor-pent')).toBeNull();
    }

    expect(shouldIgnoreEvent({ code: 'KeyA', repeat: true })).toBe(true);
    expect(shouldIgnoreEvent({ code: 'KeyC', ctrlKey: true })).toBe(true);
    expect(shouldIgnoreEvent({ code: 'KeyR', metaKey: true })).toBe(true);
    expect(shouldIgnoreEvent({ code: 'KeyA', altKey: true })).toBe(true);
    expect(shouldIgnoreEvent({ code: 'KeyA' })).toBe(false);
  });

  it('maps a-z, A-Z, 0-9, punctuation, space, and newline via charToCode', () => {
    for (let i = 0; i < 26; i++) {
      const lower = String.fromCharCode(97 + i);
      const upper = String.fromCharCode(65 + i);
      expect(charToCode(lower)?.code).toBe(`Key${upper}`);
      expect(charToCode(upper)?.code).toBe(`Key${upper}`);
    }
    for (let d = 0; d <= 9; d++) {
      expect(charToCode(String(d))?.code).toBe(`Digit${d}`);
    }
    expect(charToCode(' ')).toEqual({ code: 'Space', display: '·' });
    expect(charToCode('\n')).toEqual({ code: 'Enter', display: '↵' });

    for (const punct of [',', '.', '/', ';', "'", '[', ']', '-', '=', '!', '?', ':', '—']) {
      const mapped = charToCode(punct);
      expect(mapped).not.toBeNull();
      expect(resolveCode(mapped!.code, 'f-lydian')).not.toBeNull();
    }

    // Unsupported control character returns null gracefully
    expect(charToCode('\u0007')).toBeNull();

    // Uppercase velocity bump
    const base = resolveCode('KeyA', 'd-minor-pent')!;
    const bumped = applyVelocityBump(base, 'A');
    expect(bumped[0].velocity).toBeCloseTo(Math.min(1, base[0].velocity + 0.1), 6);
  });
});
