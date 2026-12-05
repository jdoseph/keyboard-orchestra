import './style.css';
import { createController, type OrchestraDebugHook } from './app/controller';
import { mountUI } from './app/ui';
import { decodeHashState } from './core/hashState';
import { getPreset, PRESETS } from './core/presets';
import { createCanvasRenderer } from './visuals/canvas';

declare global {
  interface Window {
    __orchestra: OrchestraDebugHook;
  }
}

function bootstrap(): void {
  const root = document.getElementById('app');
  if (!root) return;

  const canvas = document.createElement('canvas');
  const renderer = createCanvasRenderer(canvas);

  const hashState = decodeHashState(window.location.hash);

  const controller = createController({
    renderer,
    initialScale: hashState?.scale,
    initialTempo: hashState?.tempo,
    initialText: hashState?.text,
    autoPerformOnStart: Boolean(hashState && hashState.text.trim().length > 0),
  });

  const ui = mountUI(root, controller, canvas);

  // Expose deterministic debug / verification hook on window.
  window.__orchestra = {
    get notesPlayed() {
      return controller.notesPlayed;
    },
    get audioState() {
      return controller.audioState;
    },
    get lastNotes() {
      return controller.lastNotes;
    },
    get scale() {
      return controller.scale;
    },
    get tempo() {
      return controller.tempo;
    },
    get muted() {
      return controller.muted;
    },
    get volume() {
      return controller.volume;
    },
    get isPerforming() {
      return controller.isPerforming;
    },
    get lastRender() {
      return controller.lastRender;
    },
    start: () => controller.start(),
    playKey: (code, char) => controller.playKey(code, char),
    perform: (text) => controller.perform(text),
    stop: () => controller.stop(),
    setScale: (scale) => controller.setScale(scale),
    renderOffline: (text, seconds, options) => controller.renderOffline(text, seconds, options),
  };

  // Optional headless / direct offline render query parameter: ?render=<presetId>&seconds=<optional>
  const params = new URLSearchParams(window.location.search);
  if (params.has('render')) {
    const rawTarget = (params.get('render') ?? '').trim();
    const matchedPreset = getPreset(rawTarget);
    const text = matchedPreset ? matchedPreset.text : rawTarget || PRESETS[0].text;
    const label = matchedPreset ? matchedPreset.title : 'Custom Passage';
    const rawSeconds = params.get('seconds');
    const parsedSeconds = rawSeconds !== null && rawSeconds.trim() !== '' ? Number(rawSeconds) : undefined;
    const seconds =
      typeof parsedSeconds === 'number' && Number.isFinite(parsedSeconds) && parsedSeconds > 0
        ? parsedSeconds
        : undefined;

    document.body.dataset.renderState = 'rendering';
    ui.setRenderBanner('rendering', undefined, label);

    void controller
      .renderOffline(text, seconds)
      .then((result) => {
        document.body.dataset.renderState = 'ready';
        ui.setRenderBanner('ready', result, label);
      })
      .catch(() => {
        document.body.dataset.renderState = 'error';
        ui.setRenderBanner('error');
      });
  }
}

bootstrap();
