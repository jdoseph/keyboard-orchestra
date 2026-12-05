import { renderOffline as renderOfflineAudio, type OfflineRenderOptions, type OfflineRenderResult } from '../audio/offline';
import { createSynthGraph, type SynthGraph } from '../audio/synth';
import {
  applyVelocityBump,
  charToCode,
  resolveCode,
  shouldIgnoreEvent,
  type NoteSpec,
} from '../core/keymap';
import { DEFAULT_SCALE, isScaleId, type ScaleId } from '../core/scales';
import { clampTempo, DEFAULT_TEMPO, scheduleText, type ScheduledEvent } from '../core/scheduler';
import type { CanvasRenderer } from '../visuals/canvas';

export type NoteSource = 'keyboard' | 'performance' | 'api';

export interface PlayedNoteRecord {
  code: string;
  char: string;
  midi: number;
  freq: number;
  time: number;
  source: NoteSource;
}

export interface OrchestraDebugHook {
  readonly notesPlayed: number;
  readonly audioState: AudioContextState | 'uninitialized';
  readonly lastNotes: ReadonlyArray<PlayedNoteRecord>;
  readonly scale: ScaleId;
  readonly tempo: number;
  readonly muted: boolean;
  readonly volume: number;
  readonly isPerforming: boolean;
  readonly lastRender: OfflineRenderResult | null;

  start(): Promise<AudioContextState>;
  playKey(code: string, char?: string): boolean;
  perform(text: string): void;
  stop(): void;
  setScale(scale: ScaleId): void;
  renderOffline(
    text: string,
    seconds?: number,
    options?: { scale?: ScaleId; tempo?: number; sampleRate?: number },
  ): Promise<OfflineRenderResult>;
}

export interface ControllerInit {
  renderer: CanvasRenderer;
  initialScale?: ScaleId;
  initialTempo?: number;
  initialText?: string;
  autoPerformOnStart?: boolean;
}

export interface OrchestraController extends OrchestraDebugHook {
  readonly started: boolean;
  readonly liveNotesPlayed: number;
  readonly hasPendingShare: boolean;
  readonly editorText: string;
  readonly performanceProgress: number;

  setTempo(tempo: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  toggleMuted(): void;
  setEditorText(text: string): void;
  playChar(ch: string, source?: NoteSource): boolean;
  handleKeyDown(e: KeyboardEvent): boolean;
  subscribe(listener: () => void): () => void;
  onKeyPulse(listener: (code: string, midi: number) => void): () => void;
  destroy(): void;
}

const MAX_LAST_NOTES = 25;
const LOOKAHEAD_INTERVAL_MS = 25;
const LOOKAHEAD_WINDOW_SEC = 0.15;

function getAudioContextCtor(): typeof AudioContext | null {
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export function createController(init: ControllerInit): OrchestraController {
  const { renderer } = init;

  let ctx: AudioContext | null = null;
  let synth: SynthGraph | null = null;

  let scale: ScaleId = init.initialScale && isScaleId(init.initialScale) ? init.initialScale : DEFAULT_SCALE;
  let tempo = clampTempo(init.initialTempo ?? DEFAULT_TEMPO);
  let volume = 0.8;
  let muted = false;

  let started = false;
  let editorText = init.initialText ?? '';
  let pendingSharedText: string | null =
    init.autoPerformOnStart && editorText.trim().length > 0 ? editorText : null;

  let notesPlayed = 0;
  let liveNotesPlayed = 0;
  const lastNotes: PlayedNoteRecord[] = [];
  let lastRender: OfflineRenderResult | null = null;

  // Performance scheduler state
  let isPerforming = false;
  let performanceProgress = 0;
  let perfTimerId: number | null = null;
  let perfEndTimeoutId: number | null = null;
  const perfVisualTimeouts = new Set<number>();

  const listeners = new Set<() => void>();
  const pulseListeners = new Set<(code: string, midi: number) => void>();

  function emit(): void {
    for (const fn of listeners) fn();
  }

  function emitPulse(code: string, midi: number): void {
    for (const fn of pulseListeners) fn(code, midi);
  }

  function ensureAudio(): AudioContext | null {
    if (ctx) return ctx;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    ctx = new Ctor();
    synth = createSynthGraph(ctx, { volume, muted });
    ctx.onstatechange = () => {
      emit();
    };
    return ctx;
  }

  function recordAndRenderVisual(
    spec: { code: string; display: string; midi: number; freq: number; row: number; col: number; velocity: number; durationSec: number; xNorm: number },
    source: NoteSource,
    timeStamp: number,
  ): void {
    notesPlayed++;
    if (source === 'keyboard') liveNotesPlayed++;

    lastNotes.push({
      code: spec.code,
      char: spec.display,
      midi: spec.midi,
      freq: spec.freq,
      time: timeStamp,
      source,
    });
    while (lastNotes.length > MAX_LAST_NOTES) {
      lastNotes.shift();
    }

    renderer.spawn({
      char: spec.display,
      midi: spec.midi,
      row: spec.row,
      col: spec.col,
      xNorm: spec.xNorm,
      velocity: spec.velocity,
      durationSec: spec.durationSec,
    });

    emitPulse(spec.code, spec.midi);
  }

  function triggerImmediateNotes(notes: NoteSpec[], source: NoteSource): void {
    const audioCtx = ensureAudio();
    if (audioCtx && audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }
    const now = audioCtx ? audioCtx.currentTime : performance.now() / 1000;
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      const offset = i * 0.014;
      if (synth && audioCtx) {
        synth.triggerNote(n, now + offset);
      }
      recordAndRenderVisual(n, source, now + offset);
    }
    emit();
  }

  async function start(): Promise<AudioContextState> {
    const audioCtx = ensureAudio();
    started = true;
    let state: AudioContextState = audioCtx ? audioCtx.state : 'running';

    if (audioCtx && audioCtx.state !== 'running') {
      try {
        await audioCtx.resume();
        state = audioCtx.state;
      } catch {
        state = audioCtx.state;
      }
    }

    const queued = pendingSharedText;
    pendingSharedText = null;
    emit();

    if (queued) {
      perform(queued);
    }

    return state;
  }

  function playKey(code: string, char?: string, source: NoteSource = 'api'): boolean {
    const displayArg = char && char.length === 1 && char !== ' ' ? char : undefined;
    const resolved = resolveCode(code, scale, displayArg);
    if (!resolved || resolved.length === 0) return false;
    const notes = char ? applyVelocityBump(resolved, char) : resolved;
    triggerImmediateNotes(notes, source);
    return true;
  }

  function playChar(ch: string, source: NoteSource = 'keyboard'): boolean {
    const mapped = charToCode(ch);
    if (!mapped) return false;
    const resolved = resolveCode(mapped.code, scale, mapped.display);
    if (!resolved || resolved.length === 0) return false;
    const notes = applyVelocityBump(resolved, ch);
    triggerImmediateNotes(notes, source);
    return true;
  }

  function clearPerformanceTimers(): void {
    if (perfTimerId !== null) {
      window.clearInterval(perfTimerId);
      perfTimerId = null;
    }
    if (perfEndTimeoutId !== null) {
      window.clearTimeout(perfEndTimeoutId);
      perfEndTimeoutId = null;
    }
    for (const id of perfVisualTimeouts) {
      window.clearTimeout(id);
    }
    perfVisualTimeouts.clear();
  }

  function stop(): void {
    clearPerformanceTimers();
    if (isPerforming || performanceProgress !== 0) {
      isPerforming = false;
      performanceProgress = 0;
      emit();
    }
  }

  function perform(text: string): void {
    stop();
    editorText = text;
    pendingSharedText = null;

    const events = scheduleText(text, { scale, tempo });
    if (events.length === 0) {
      emit();
      return;
    }

    const audioCtx = ensureAudio();
    started = true;
    if (audioCtx && audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => {});
    }

    isPerforming = true;
    performanceProgress = 0;
    emit();

    const originAudioTime = audioCtx ? audioCtx.currentTime : performance.now() / 1000;
    const totalDuration = events[events.length - 1].timeSec;
    let nextIdx = 0;

    function nowSec(): number {
      return audioCtx ? audioCtx.currentTime : performance.now() / 1000;
    }

    function scheduleVisual(ev: ScheduledEvent, delayMs: number, eventTime: number, index: number): void {
      const fire = () => {
        if (!isPerforming) return;
        const display = ev.code === 'Space' ? '·' : ev.code === 'Enter' ? '↵' : ev.char;
        recordAndRenderVisual(
          {
            code: ev.code,
            display,
            midi: ev.midi,
            freq: ev.freq,
            row: ev.row,
            col: ev.col,
            velocity: ev.velocity,
            durationSec: ev.durationSec,
            xNorm: ev.xNorm,
          },
          'performance',
          eventTime,
        );
        performanceProgress = totalDuration > 0 ? Math.min(1, (index + 1) / events.length) : 1;
        emit();
      };

      if (delayMs <= 4) {
        fire();
      } else {
        const tid = window.setTimeout(() => {
          perfVisualTimeouts.delete(tid);
          fire();
        }, delayMs);
        perfVisualTimeouts.add(tid);
      }
    }

    function tick(): void {
      if (!isPerforming) return;
      const current = nowSec();
      const horizon = current + LOOKAHEAD_WINDOW_SEC;

      while (nextIdx < events.length) {
        const ev = events[nextIdx];
        const targetTime = originAudioTime + ev.timeSec;
        if (targetTime > horizon) break;

        if (synth && audioCtx) {
          synth.triggerNote(ev, Math.max(audioCtx.currentTime, targetTime));
        }
        const delayMs = Math.max(0, (targetTime - current) * 1000);
        scheduleVisual(ev, delayMs, targetTime, nextIdx);
        nextIdx++;
      }

      if (nextIdx >= events.length) {
        if (perfTimerId !== null) {
          window.clearInterval(perfTimerId);
          perfTimerId = null;
        }
        const remainingMs = Math.max(120, (originAudioTime + totalDuration - current) * 1000 + 350);
        perfEndTimeoutId = window.setTimeout(() => {
          perfEndTimeoutId = null;
          if (!isPerforming) return;
          isPerforming = false;
          performanceProgress = 0;
          emit();
        }, remainingMs);
      }
    }

    tick();
    if (nextIdx < events.length) {
      perfTimerId = window.setInterval(tick, LOOKAHEAD_INTERVAL_MS);
    }
  }

  function setScale(nextScale: ScaleId): void {
    if (!isScaleId(nextScale)) return;
    if (scale === nextScale) return;
    scale = nextScale;
    emit();
  }

  function setTempo(nextTempo: number): void {
    const clamped = clampTempo(nextTempo);
    if (tempo === clamped) return;
    tempo = clamped;
    emit();
  }

  function setVolume(nextVol: number): void {
    const clamped = Number.isFinite(nextVol) ? Math.min(1, Math.max(0, nextVol)) : volume;
    volume = clamped;
    if (synth) synth.setVolume(volume);
    emit();
  }

  function setMuted(nextMuted: boolean): void {
    muted = Boolean(nextMuted);
    if (synth) synth.setMuted(muted);
    emit();
  }

  function toggleMuted(): void {
    setMuted(!muted);
  }

  function setEditorText(text: string): void {
    editorText = text;
  }

  function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return true;
    return target.isContentEditable;
  }

  function handleKeyDown(e: KeyboardEvent): boolean {
    if (shouldIgnoreEvent(e)) return false;

    // While the tap-to-start overlay is up, any non-modifier key unlocks audio cleanly.
    if (!started) {
      if (isEditableTarget(e.target)) return false;
      if (e.code === 'Space') e.preventDefault();
      const hadPending = pendingSharedText !== null;
      void start();
      if (hadPending) return true;
      const char = e.key && e.key.length === 1 && e.key !== ' ' ? e.key : undefined;
      return playKey(e.code, char, 'keyboard');
    }

    if (isEditableTarget(e.target)) return false;

    // Let focused buttons handle Space / Enter naturally without playing a stray note.
    if (
      e.target instanceof HTMLButtonElement &&
      (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter')
    ) {
      return false;
    }

    if (e.code === 'Space') {
      e.preventDefault();
    }

    const char = e.key && e.key.length === 1 && e.key !== ' ' ? e.key : undefined;
    return playKey(e.code, char, 'keyboard');
  }

  async function renderOffline(
    text: string,
    seconds?: number,
    options?: OfflineRenderOptions,
  ): Promise<OfflineRenderResult> {
    const result = await renderOfflineAudio(text, seconds, {
      scale: options?.scale ?? scale,
      tempo: options?.tempo ?? tempo,
      sampleRate: options?.sampleRate,
    });
    lastRender = result;
    emit();
    return result;
  }

  function destroy(): void {
    stop();
    listeners.clear();
    pulseListeners.clear();
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => {});
    }
  }

  return {
    get notesPlayed() {
      return notesPlayed;
    },
    get liveNotesPlayed() {
      return liveNotesPlayed;
    },
    get audioState(): AudioContextState | 'uninitialized' {
      return ctx ? ctx.state : 'uninitialized';
    },
    get lastNotes() {
      return lastNotes;
    },
    get scale() {
      return scale;
    },
    get tempo() {
      return tempo;
    },
    get muted() {
      return muted;
    },
    get volume() {
      return volume;
    },
    get isPerforming() {
      return isPerforming;
    },
    get lastRender() {
      return lastRender;
    },
    get started() {
      return started;
    },
    get hasPendingShare() {
      return pendingSharedText !== null;
    },
    get editorText() {
      return editorText;
    },
    get performanceProgress() {
      return performanceProgress;
    },

    start,
    playKey(code: string, char?: string) {
      return playKey(code, char, 'api');
    },
    playChar,
    perform,
    stop,
    setScale,
    setTempo,
    setVolume,
    setMuted,
    toggleMuted,
    setEditorText,
    handleKeyDown,
    renderOffline,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onKeyPulse(listener: (code: string, midi: number) => void) {
      pulseListeners.add(listener);
      return () => pulseListeners.delete(listener);
    },
    destroy,
  };
}
