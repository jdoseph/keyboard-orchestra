import { scheduleText, DEFAULT_TEMPO } from '../core/scheduler';
import { DEFAULT_SCALE, type ScaleId } from '../core/scales';
import { encodeWavBlob } from '../core/wav';
import { createSynthGraph } from './synth';

export interface OfflineRenderResult {
  samples: Float32Array;
  channels: Float32Array[];
  sampleRate: number;
  durationSec: number;
  eventCount: number;
  peak: number;
  rms: number;
  wavBlob: Blob;
}

export interface OfflineRenderOptions {
  scale?: ScaleId;
  tempo?: number;
  sampleRate?: number;
}

export async function renderOffline(
  text: string,
  seconds?: number,
  options: OfflineRenderOptions = {},
): Promise<OfflineRenderResult> {
  const scale = options.scale ?? DEFAULT_SCALE;
  const tempo = options.tempo ?? DEFAULT_TEMPO;
  const sampleRate = options.sampleRate ?? 44100;
  const events = scheduleText(text, { scale, tempo });
  const last = events[events.length - 1];
  const requested =
    typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
      ? seconds
      : Math.min(60, (last?.timeSec ?? 0) + 3.0);
  const durationSec = Math.max(1.0, Math.min(600, requested));

  const OfflineCtor: typeof OfflineAudioContext =
    window.OfflineAudioContext ??
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  const ctx = new OfflineCtor(2, Math.ceil(durationSec * sampleRate), sampleRate);
  const synth = createSynthGraph(ctx);
  let eventCount = 0;
  for (const ev of events) {
    if (ev.timeSec >= durationSec) break;
    synth.triggerNote(ev, ev.timeSec);
    eventCount++;
  }
  const buffer = await ctx.startRendering();
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(new Float32Array(buffer.getChannelData(c)));
  const L = channels[0];
  const R = channels[1] ?? L;
  const samples = new Float32Array(L.length);
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < L.length; i++) {
    const m = (L[i] + R[i]) * 0.5;
    samples[i] = m;
    const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (a > peak) peak = a;
    sumSq += m * m;
  }
  const rms = L.length ? Math.sqrt(sumSq / L.length) : 0;
  return {
    samples,
    channels,
    sampleRate,
    durationSec,
    eventCount,
    peak,
    rms,
    wavBlob: encodeWavBlob(channels, sampleRate),
  };
}
