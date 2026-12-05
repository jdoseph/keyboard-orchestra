import { describe, expect, it } from 'vitest';
import { encodeWav, encodeWavBlob } from '../src/core/wav';

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += String.fromCharCode(view.getUint8(offset + i));
  return out;
}

describe('wav', () => {
  it('writes valid RIFF/WAVE headers and exact byte length for stereo and mono PCM', () => {
    const sampleRate = 44100;
    const frames = 256;
    const left = new Float32Array(frames);
    const right = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      left[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
      right[i] = Math.cos((2 * Math.PI * 440 * i) / sampleRate) * 0.5;
    }

    const stereoBuf = encodeWav([left, right], sampleRate);
    expect(stereoBuf.byteLength).toBe(44 + frames * 2 * 2);

    const view = new DataView(stereoBuf);
    expect(readAscii(view, 0, 4)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + frames * 4);
    expect(readAscii(view, 8, 4)).toBe('WAVE');
    expect(readAscii(view, 12, 4)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // stereo
    expect(view.getUint32(24, true)).toBe(sampleRate);
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
    expect(readAscii(view, 36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(frames * 4);

    // Mono check
    const monoBuf = encodeWav([left], 22050);
    expect(monoBuf.byteLength).toBe(44 + frames * 1 * 2);
    const monoView = new DataView(monoBuf);
    expect(monoView.getUint16(22, true)).toBe(1);
    expect(monoView.getUint32(24, true)).toBe(22050);
  });

  it('hard-clamps out-of-range floats and guards NaN samples', () => {
    const ch = new Float32Array([-2.5, -1, 0, 1, 3.7, Number.NaN]);
    const buf = encodeWav([ch], 44100);
    const view = new DataView(buf);

    expect(view.getInt16(44 + 0, true)).toBe(-32768);
    expect(view.getInt16(44 + 2, true)).toBe(-32768);
    expect(view.getInt16(44 + 4, true)).toBe(0);
    expect(view.getInt16(44 + 6, true)).toBe(32767);
    expect(view.getInt16(44 + 8, true)).toBe(32767);
    expect(view.getInt16(44 + 10, true)).toBe(0);
  });

  it('returns an audio/wav Blob from encodeWavBlob', () => {
    const ch = new Float32Array(16);
    const blob = encodeWavBlob([ch, ch], 44100);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + 16 * 2 * 2);
  });
});
