import { describe, expect, it } from 'vitest';
import { decodeHashState, encodeHashState, MAX_TEXT_LENGTH, type ShareState } from '../src/core/hashState';

describe('hashState', () => {
  it('round-trips text, scale, and tempo losslessly including Unicode, newlines, and punctuation', () => {
    const state: ShareState = {
      text: '“Hope” is the thing with feathers —\nCafé & naïve 🎵!\nLine 3: 100% pure.',
      scale: 'f-lydian',
      tempo: 148,
    };
    const encoded = encodeHashState(state);
    expect(encoded.startsWith('#v1=')).toBe(true);
    expect(decodeHashState(encoded)).toEqual(state);
  });

  it('truncates text cleanly at 2000 characters without splitting surrogate pairs', () => {
    const longText = 'a'.repeat(MAX_TEXT_LENGTH + 350);
    const encoded = encodeHashState({ text: longText, scale: 'd-dorian', tempo: 110 });
    const decoded = decodeHashState(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded!.text.length).toBe(MAX_TEXT_LENGTH);

    // Surrogate pair boundary check: 1999 'x' + 1 emoji (2 UTF-16 code units)
    const boundaryText = 'x'.repeat(MAX_TEXT_LENGTH - 1) + '🎶';
    const encodedBoundary = encodeHashState({ text: boundaryText, scale: 'c-major-pent', tempo: 120 });
    const decodedBoundary = decodeHashState(encodedBoundary);
    expect(decodedBoundary!.text.length).toBe(MAX_TEXT_LENGTH - 1);
  });

  it('returns null safely on empty, unknown-version, or corrupted hashes without throwing', () => {
    const invalidInputs = [
      '',
      '#',
      '#v1=',
      '#v1=!!!invalid',
      '#v2=abc',
      '#v1=bm90LWpzb24', // "not-json"
      '#v1=W10', // "[]"
      '#v1=eyJ0IjoiaGkiLCJzIjoiaW52YWxpZC1zY2FsZSIsInAiOjEyMH0', // invalid scale
    ];
    for (const h of invalidInputs) {
      expect(() => decodeHashState(h)).not.toThrow();
      expect(decodeHashState(h)).toBeNull();
    }
  });
});
