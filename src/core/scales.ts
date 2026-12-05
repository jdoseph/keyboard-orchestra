export type ScaleId = 'd-minor-pent' | 'f-lydian' | 'd-dorian' | 'c-major-pent';

export interface ScaleDef {
  id: ScaleId;
  name: string;
  rootMidi: number;
  intervals: readonly number[];
}

export const DEFAULT_SCALE: ScaleId = 'd-minor-pent';
export const MIDI_MIN = 36;
export const MIDI_MAX = 96;

export const SCALES: Readonly<Record<ScaleId, ScaleDef>> = {
  'd-minor-pent': { id: 'd-minor-pent', name: 'D Minor Pentatonic', rootMidi: 38, intervals: [0, 3, 5, 7, 10] },
  'f-lydian': { id: 'f-lydian', name: 'F Lydian', rootMidi: 41, intervals: [0, 2, 4, 6, 7, 9, 11] },
  'd-dorian': { id: 'd-dorian', name: 'D Dorian', rootMidi: 38, intervals: [0, 2, 3, 5, 7, 9, 10] },
  'c-major-pent': { id: 'c-major-pent', name: 'C Major Pentatonic', rootMidi: 36, intervals: [0, 2, 4, 7, 9] },
};

export const SCALE_IDS = Object.keys(SCALES) as ScaleId[];

export function isScaleId(v: unknown): v is ScaleId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(SCALES, v);
}

export function degreeToMidi(scaleId: ScaleId, row: number, col: number): number {
  const scale = SCALES[scaleId] ?? SCALES[DEFAULT_SCALE];
  const len = scale.intervals.length;
  const r = Math.max(0, Math.floor(row));
  const c = Math.max(0, Math.floor(col));
  const midi = scale.rootMidi + r * 12 + Math.floor(c / len) * 12 + scale.intervals[c % len];
  return Math.min(MIDI_MAX, Math.max(MIDI_MIN, midi));
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export interface PitchColor {
  hue: number;
  sat: number;
  light: number;
  css: string;
}

// Gradient stops across the register: amber → coral → emerald → cyan → lavender → ice blue.
const COLOR_STOPS: ReadonlyArray<[number, number, number, number]> = [
  // [t, hue, sat, light]
  [0.0, 34, 92, 62],
  [0.18, 12, 88, 68],
  [0.4, 152, 64, 60],
  [0.6, 186, 78, 62],
  [0.8, 262, 80, 76],
  [1.0, 206, 92, 86],
];

export function midiToColor(midi: number): PitchColor {
  const t = Math.min(1, Math.max(0, (midi - MIDI_MIN) / (MIDI_MAX - MIDI_MIN)));
  let i = 0;
  while (i < COLOR_STOPS.length - 2 && t > COLOR_STOPS[i + 1][0]) i++;
  const [t0, h0, s0, l0] = COLOR_STOPS[i];
  const [t1, h1, s1, l1] = COLOR_STOPS[i + 1];
  const k = (t - t0) / (t1 - t0);
  // Interpolate hue along the shorter arc.
  let dh = h1 - h0;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  const hue = Math.round((((h0 + dh * k) % 360) + 360) % 360);
  const sat = Math.round(s0 + (s1 - s0) * k);
  const light = Math.round(l0 + (l1 - l0) * k);
  return { hue, sat, light, css: `hsl(${hue}, ${sat}%, ${light}%)` };
}
