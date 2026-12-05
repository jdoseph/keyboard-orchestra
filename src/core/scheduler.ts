import { applyVelocityBump, charToCode, resolveCode } from './keymap';
import { createPrng, hashString } from './prng';
import type { ScaleId } from './scales';

export interface ScheduledEvent {
  index: number;
  timeSec: number;
  char: string;
  code: string;
  midi: number;
  freq: number;
  row: number;
  col: number;
  velocity: number;
  durationSec: number;
  xNorm: number;
}

export interface ScheduleOptions {
  scale: ScaleId;
  tempo: number;
  seed?: number;
}

export const TEMPO_MIN = 40;
export const TEMPO_MAX = 240;
export const DEFAULT_TEMPO = 120;
export const LEAD_IN_SEC = 0.05;

export function clampTempo(tempo: unknown): number {
  const n = typeof tempo === 'number' && Number.isFinite(tempo) ? tempo : DEFAULT_TEMPO;
  return Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, Math.round(n)));
}

function pauseMultiplier(ch: string): number {
  if (ch === '\n') return 4.6;
  if (ch === '.' || ch === '!' || ch === '?' || ch === '…') return 3.8;
  if (ch === ',' || ch === ';' || ch === ':' || ch === '—' || ch === '–' || ch === '-') return 2.4;
  if (ch === ' ' || ch === '\t') return 1.4;
  return 1;
}

const isLowerLetter = (ch: string) => ch.length === 1 && ch !== ch.toUpperCase() && ch === ch.toLowerCase();

/** Convert text into deterministic, naturally-phrased timed note events. */
export function scheduleText(text: string, options: ScheduleOptions): ScheduledEvent[] {
  const tempo = clampTempo(options.tempo);
  const base = 60 / (tempo * 2.8);
  const rand = createPrng(options.seed ?? hashString(text));
  const events: ScheduledEvent[] = [];
  const chars = Array.from(text.replace(/\r\n?/g, '\n'));
  let t = LEAD_IN_SEC;
  let prev = '';
  for (const ch of chars) {
    const jitter = 0.75 + rand() * 0.55; // [0.75, 1.30)
    const mapped = charToCode(ch);
    if (mapped) {
      const notes = resolveCode(mapped.code, options.scale, mapped.display);
      if (notes) {
        for (const n of applyVelocityBump(notes, ch)) {
          events.push({
            index: events.length,
            timeSec: t,
            char: ch,
            code: n.code,
            midi: n.midi,
            freq: n.freq,
            row: n.row,
            col: n.col,
            velocity: n.velocity,
            durationSec: n.durationSec,
            xNorm: n.xNorm,
          });
        }
      }
    }
    let step = base * jitter;
    if (isLowerLetter(ch) && isLowerLetter(prev)) step *= 0.9;
    step *= pauseMultiplier(ch);
    t += step;
    prev = ch;
  }
  // Two-note chords (Enter) share a timestamp; nudge the second slightly so timeSec is strictly monotonic.
  for (let i = 1; i < events.length; i++) {
    if (events[i].timeSec <= events[i - 1].timeSec) events[i].timeSec = events[i - 1].timeSec + 0.012;
  }
  return events;
}
