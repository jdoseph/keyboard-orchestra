import { createPrng } from '../core/prng';

export interface SynthNote {
  freq: number;
  midi: number;
  velocity: number;
  durationSec: number;
  /** 0..1 horizontal position; used for gentle stereo placement. */
  xNorm?: number;
}

export interface SynthOptions {
  volume?: number;
  muted?: boolean;
  irSeed?: number;
}

export interface SynthGraph {
  readonly ctx: BaseAudioContext;
  triggerNote(note: SynthNote, startTime?: number): void;
  setVolume(v: number): void;
  setMuted(m: boolean): void;
  getMasterGain(): number;
  readonly volume: number;
  readonly muted: boolean;
  readonly activeVoices: number;
}

export const DEFAULT_IR_SEED = 1337;
export const IR_DURATION_SEC = 2.4;

/** Procedural stereo impulse response: decorrelated noise, polynomial decay, warm one-pole smoothing. */
export function createImpulseResponse(ctx: BaseAudioContext, seed = DEFAULT_IR_SEED, dur = IR_DURATION_SEC): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(dur * rate));
  const ir = ctx.createBuffer(2, length, rate);
  const preDelay = Math.floor(0.012 * rate);
  for (let ch = 0; ch < 2; ch++) {
    const rand = createPrng(seed + ch * 7919);
    const data = ir.getChannelData(ch);
    let y = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const env = Math.pow(1 - t / dur, 2.6);
      // Tail gets progressively darker: smoothing coefficient falls from 0.55 to 0.08.
      const a = 0.55 - 0.47 * (t / dur);
      const x = rand() * 2 - 1;
      y += a * (x - y);
      // Short fade-in avoids a hard initial transient.
      const fadeIn = i < preDelay ? 0 : Math.min(1, (i - preDelay) / (0.02 * rate));
      data[i] = y * env * fadeIn;
    }
  }
  return ir;
}

/** Gentle soft-knee curve: linear below 0.7, smoothly saturating to ±0.98. Guarantees |out| <= 1. */
function softClipCurve(n = 2048): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const knee = 0.7;
  const ceil = 0.98;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const ax = Math.abs(x);
    let y = ax;
    if (ax > knee) y = knee + (ceil - knee) * Math.tanh((ax - knee) / (ceil - knee));
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

export function createSynthGraph(ctx: BaseAudioContext, options: SynthOptions = {}): SynthGraph {
  let volume = clamp01(options.volume ?? 0.8);
  let muted = !!options.muted;
  let active = 0;

  const isOffline =
    typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;

  // ---- Master chain ----
  const voiceBus = ctx.createGain();
  voiceBus.gain.value = 1;

  // In OfflineAudioContext, Blink sums >=3 inputs to a node in pointer-hash order,
  // introducing 1-2 ULP float32 non-determinism. Keep every node's fan-in <= 2 using
  // a shallow 16-leaf binary tree of GainNodes feeding voiceBus.
  let offlineLeaves: GainNode[] | null = null;
  let offlineVoiceIdx = 0;
  if (isOffline) {
    let level: GainNode[] = [voiceBus];
    for (let depth = 0; depth < 4; depth++) {
      const next: GainNode[] = [];
      for (const parent of level) {
        const left = ctx.createGain();
        const right = ctx.createGain();
        left.connect(parent);
        right.connect(parent);
        next.push(left, right);
      }
      level = next;
    }
    offlineLeaves = level;
  }

  const dry = ctx.createGain();
  dry.gain.value = 0.72;

  // Combine dry + reverb before mixing with delay so masterGain has fan-in <= 2.
  const dryVerbMix = ctx.createGain();
  dryVerbMix.gain.value = 1;

  const masterGain = ctx.createGain();
  masterGain.gain.value = muted ? 0 : volume;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12;
  limiter.knee.value = 6;
  limiter.ratio.value = 6;
  limiter.attack.value = 0.005;
  limiter.release.value = 0.15;

  const shaper = ctx.createWaveShaper();
  shaper.curve = softClipCurve();

  voiceBus.connect(dry).connect(dryVerbMix).connect(masterGain);
  masterGain.connect(limiter).connect(shaper).connect(ctx.destination);

  // ---- Reverb ----
  const reverbSend = ctx.createGain();
  reverbSend.gain.value = 0.42;
  const convolver = ctx.createConvolver();
  convolver.buffer = createImpulseResponse(ctx, options.irSeed ?? DEFAULT_IR_SEED);
  const reverbTone = ctx.createBiquadFilter();
  reverbTone.type = 'highpass';
  reverbTone.frequency.value = 140; // keep the bass from muddying the tail
  voiceBus.connect(reverbSend).connect(reverbTone).connect(convolver).connect(dryVerbMix);

  // ---- Ping-pong feedback delay ----
  const delaySend = ctx.createGain();
  delaySend.gain.value = 1;
  const delayL = ctx.createDelay(2);
  const delayR = ctx.createDelay(2);
  delayL.delayTime.value = 0.34;
  delayR.delayTime.value = 0.34;
  const toneL = ctx.createBiquadFilter();
  const toneR = ctx.createBiquadFilter();
  for (const f of [toneL, toneR]) {
    f.type = 'lowpass';
    f.frequency.value = 2400;
    f.Q.value = 0.4;
  }
  const fbL = ctx.createGain();
  const fbR = ctx.createGain();
  fbL.gain.value = 0.34;
  fbR.gain.value = 0.34;
  // L → R → L ...
  voiceBus.connect(delaySend).connect(delayL);
  delayL.connect(toneL).connect(fbL).connect(delayR);
  delayR.connect(toneR).connect(fbR).connect(delayL);

  const merger = ctx.createChannelMerger(2);
  toneL.connect(merger, 0, 0);
  toneR.connect(merger, 0, 1);
  const delayWet = ctx.createGain();
  delayWet.gain.value = 0.28;
  merger.connect(delayWet).connect(masterGain);
  // Echoes bloom into the reverb as well, so repeats melt into the space.
  const delayToVerb = ctx.createGain();
  delayToVerb.gain.value = 0.35;
  delayWet.connect(delayToVerb).connect(reverbSend);

  function effectiveGain(): number {
    return muted ? 0 : volume;
  }

  function rampMaster(): void {
    const now = ctx.currentTime;
    const g = masterGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.setTargetAtTime(effectiveGain(), now, 0.04);
  }

  function triggerNote(note: SynthNote, startTime?: number): void {
    const t0 = Math.max(ctx.currentTime, startTime ?? ctx.currentTime);
    const freq = note.freq;
    const dur = Math.min(4, Math.max(0.3, note.durationSec));
    const vel = clamp01(note.velocity);
    const highAtten = note.midi > 80 ? Math.max(0.45, 1 - (note.midi - 80) * 0.035) : 1;
    const peak = Math.max(0.0002, vel * 0.22 * highAtten);
    const end = t0 + dur;
    const stopAt = end + 0.05;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, t0);
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq, t0);
    osc2.detune.setValueAtTime(4, t0);

    const g1 = ctx.createGain();
    g1.gain.value = 0.75;
    const g2 = ctx.createGain();
    g2.gain.value = 0.25;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.6;
    const cutoff = Math.min(4800, freq * 4.5);
    const closed = Math.max(freq * 1.4, cutoff * 0.35);
    filter.frequency.setValueAtTime(cutoff, t0);
    filter.frequency.exponentialRampToValueAtTime(closed, t0 + Math.min(dur, 1.4));

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(peak, t0 + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, end);

    const panner = ctx.createStereoPanner();
    const x = note.xNorm ?? 0.5;
    panner.pan.value = Math.max(-0.7, Math.min(0.7, (x - 0.5) * 1.3));

    osc1.connect(g1).connect(filter);
    osc2.connect(g2).connect(filter);
    filter.connect(env).connect(panner);
    if (offlineLeaves) {
      const slot = offlineVoiceIdx++ & 15;
      const target = offlineLeaves[slot];
      const nextLeaf = ctx.createGain();
      panner.connect(target);
      nextLeaf.connect(target);
      offlineLeaves[slot] = nextLeaf;
    } else {
      panner.connect(voiceBus);
    }

    osc1.start(t0);
    osc2.start(t0);
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    active++;
    if (!isOffline) {
      osc1.onended = () => {
        active = Math.max(0, active - 1);
        for (const n of [osc1, osc2, g1, g2, filter, env, panner]) n.disconnect();
      };
    }
  }

  return {
    ctx,
    triggerNote,
    setVolume(v: number) {
      volume = clamp01(v);
      rampMaster();
    },
    setMuted(m: boolean) {
      muted = m;
      rampMaster();
    },
    getMasterGain: effectiveGain,
    get volume() {
      return volume;
    },
    get muted() {
      return muted;
    },
    get activeVoices() {
      return active;
    },
  };
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}
