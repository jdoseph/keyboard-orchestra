import type { OfflineRenderResult } from '../audio/offline';
import { encodeHashState } from '../core/hashState';
import { defaultDisplay, KEY_ROWS } from '../core/keymap';
import { PRESETS, type PresetId } from '../core/presets';
import { degreeToMidi, midiToColor, SCALE_IDS, SCALES, type ScaleId } from '../core/scales';
import { TEMPO_MAX, TEMPO_MIN } from '../core/scheduler';
import type { OrchestraController } from './controller';

export interface OrchestraUI {
  setRenderBanner(state: 'rendering' | 'ready' | 'error', result?: OfflineRenderResult, label?: string): void;
  setDrawerOpen(open: boolean): void;
  destroy(): void;
}

const VOLUME_ON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>`;
const VOLUME_OFF_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line></svg>`;

export function mountUI(root: HTMLElement, controller: OrchestraController, canvas: HTMLCanvasElement): OrchestraUI {
  root.innerHTML = '';
  root.className = 'app-root';

  canvas.className = 'stage-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  root.appendChild(canvas);

  // ---- Top HUD Bar ----
  const hud = document.createElement('header');
  hud.className = 'hud';

  const brand = document.createElement('div');
  brand.className = 'hud-brand';
  brand.innerHTML = `<span class="brand-dot" aria-hidden="true"></span><span class="brand-name">keyboard-orchestra</span>`;

  const hudControls = document.createElement('div');
  hudControls.className = 'hud-controls';

  // Scale selector
  const scaleWrap = document.createElement('label');
  scaleWrap.className = 'control-group scale-group';
  const scaleSelect = document.createElement('select');
  scaleSelect.className = 'hud-select';
  scaleSelect.setAttribute('aria-label', 'Scale');
  for (const id of SCALE_IDS) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = SCALES[id].name;
    scaleSelect.appendChild(opt);
  }
  scaleWrap.appendChild(scaleSelect);

  // Mute + Volume
  const audioGroup = document.createElement('div');
  audioGroup.className = 'control-group audio-group';

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'icon-btn';
  muteBtn.setAttribute('aria-label', 'Mute audio');
  muteBtn.setAttribute('aria-pressed', 'false');
  muteBtn.innerHTML = VOLUME_ON_SVG;

  const volSlider = document.createElement('input');
  volSlider.type = 'range';
  volSlider.className = 'hud-range';
  volSlider.min = '0';
  volSlider.max = '100';
  volSlider.step = '1';
  volSlider.setAttribute('aria-label', 'Volume');

  audioGroup.append(muteBtn, volSlider);

  // Perform / Paste drawer toggle
  const drawerToggle = document.createElement('button');
  drawerToggle.type = 'button';
  drawerToggle.className = 'hud-btn';
  drawerToggle.textContent = 'Perform / Paste';
  drawerToggle.setAttribute('aria-expanded', 'false');
  drawerToggle.setAttribute('aria-controls', 'perform-drawer');

  hudControls.append(scaleWrap, audioGroup, drawerToggle);
  hud.append(brand, hudControls);
  root.appendChild(hud);

  // ---- Offline Render Banner (hidden unless ?render= is used) ----
  const renderBanner = document.createElement('div');
  renderBanner.className = 'render-banner hidden';
  renderBanner.setAttribute('role', 'status');
  const renderStatus = document.createElement('span');
  renderStatus.className = 'render-status';
  const renderAudio = document.createElement('audio');
  renderAudio.controls = true;
  renderAudio.className = 'render-audio hidden';
  const renderDownload = document.createElement('a');
  renderDownload.className = 'hud-btn small hidden';
  renderDownload.textContent = 'Download WAV';
  renderDownload.download = 'keyboard-orchestra.wav';
  renderBanner.append(renderStatus, renderAudio, renderDownload);
  root.appendChild(renderBanner);

  // ---- On-Screen Hint & Subtle Keyboard Map ----
  const hintLayer = document.createElement('div');
  hintLayer.className = 'hint-layer';

  const hintText = document.createElement('p');
  hintText.className = 'hint-text';
  hintText.textContent = 'Type anywhere to play · Rows = octaves · Columns = scale notes';

  const miniKeyboard = document.createElement('div');
  miniKeyboard.className = 'mini-keyboard';
  miniKeyboard.setAttribute('aria-label', 'Interactive scale keyboard guide');

  const keyEls = new Map<string, HTMLButtonElement>();
  const keyPulseTimers = new Map<string, number>();

  // Render rows from top (row 3: high shimmer) down to bottom (row 0: bass)
  const rowLabels = ['High', 'Upper', 'Mid', 'Bass'];
  for (let displayIdx = 0; displayIdx < 4; displayIdx++) {
    const row = 3 - displayIdx;
    const codes = KEY_ROWS[row];
    const rowEl = document.createElement('div');
    rowEl.className = `kb-row kb-row-${row}`;
    rowEl.dataset.rowLabel = rowLabels[displayIdx];

    for (let col = 0; col < codes.length; col++) {
      const code = codes[col];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'kb-key';
      btn.dataset.code = code;
      btn.dataset.row = String(row);
      btn.dataset.col = String(col);
      btn.textContent = defaultDisplay(code);
      btn.tabIndex = -1;
      btn.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        if (!controller.started) void controller.start();
        controller.playKey(code, defaultDisplay(code));
      });
      keyEls.set(code, btn);
      rowEl.appendChild(btn);
    }
    miniKeyboard.appendChild(rowEl);
  }

  // Space bar row
  const spaceRow = document.createElement('div');
  spaceRow.className = 'kb-row kb-row-space';
  const spaceBtn = document.createElement('button');
  spaceBtn.type = 'button';
  spaceBtn.className = 'kb-key kb-space';
  spaceBtn.dataset.code = 'Space';
  spaceBtn.textContent = 'space · bass root';
  spaceBtn.tabIndex = -1;
  spaceBtn.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (!controller.started) void controller.start();
    controller.playKey('Space');
  });
  keyEls.set('Space', spaceBtn);
  spaceRow.appendChild(spaceBtn);
  miniKeyboard.appendChild(spaceRow);

  hintLayer.append(hintText, miniKeyboard);
  root.appendChild(hintLayer);

  // ---- Mobile "Tap to type" bar ----
  const mobileBar = document.createElement('div');
  mobileBar.className = 'mobile-bar';
  const mobileInput = document.createElement('input');
  mobileInput.type = 'text';
  mobileInput.className = 'mobile-input';
  mobileInput.placeholder = 'Tap to type & play…';
  mobileInput.setAttribute('aria-label', 'Tap to type');
  mobileInput.setAttribute('autocomplete', 'off');
  mobileInput.setAttribute('autocorrect', 'off');
  mobileInput.setAttribute('autocapitalize', 'off');
  mobileInput.spellcheck = false;
  mobileBar.appendChild(mobileInput);
  root.appendChild(mobileBar);

  // ---- Performance / Paste Drawer ----
  const drawer = document.createElement('aside');
  drawer.id = 'perform-drawer';
  drawer.className = 'drawer';
  drawer.setAttribute('aria-label', 'Performance and paste drawer');
  drawer.setAttribute('aria-hidden', 'true');

  const drawerHead = document.createElement('div');
  drawerHead.className = 'drawer-head';
  const drawerTitle = document.createElement('h2');
  drawerTitle.className = 'drawer-title';
  drawerTitle.textContent = 'Perform Text';
  const drawerClose = document.createElement('button');
  drawerClose.type = 'button';
  drawerClose.className = 'icon-btn small';
  drawerClose.setAttribute('aria-label', 'Close drawer');
  drawerClose.textContent = '×';
  drawerHead.append(drawerTitle, drawerClose);

  // Presets row
  const presetRow = document.createElement('div');
  presetRow.className = 'preset-row';
  const presetShortNames: Record<PresetId, string> = {
    gettysburg: 'Gettysburg',
    pangram: 'Pangram',
    dickinson: 'Dickinson',
  };
  const presetButtons = new Map<PresetId, HTMLButtonElement>();
  for (const preset of PRESETS) {
    const pbtn = document.createElement('button');
    pbtn.type = 'button';
    pbtn.className = 'pill-btn';
    pbtn.dataset.preset = preset.id;
    pbtn.textContent = presetShortNames[preset.id];
    pbtn.title = `${preset.title} — ${preset.author}`;
    presetButtons.set(preset.id, pbtn);
    presetRow.appendChild(pbtn);
  }

  // Textarea
  const textarea = document.createElement('textarea');
  textarea.className = 'drawer-textarea';
  textarea.rows = 5;
  textarea.placeholder = 'Paste or write text here, or pick a preset above…';
  textarea.setAttribute('aria-label', 'Text to perform');
  textarea.value = controller.editorText || PRESETS[1].text;
  if (!controller.editorText) {
    controller.setEditorText(textarea.value);
  }

  // Progress bar
  const progressTrack = document.createElement('div');
  progressTrack.className = 'progress-track';
  const progressFill = document.createElement('div');
  progressFill.className = 'progress-fill';
  progressTrack.appendChild(progressFill);

  // Tempo control
  const tempoRow = document.createElement('div');
  tempoRow.className = 'tempo-row';
  const tempoLabel = document.createElement('label');
  tempoLabel.className = 'tempo-label';
  tempoLabel.htmlFor = 'tempo-slider';
  tempoLabel.textContent = 'Tempo';
  const tempoSlider = document.createElement('input');
  tempoSlider.id = 'tempo-slider';
  tempoSlider.type = 'range';
  tempoSlider.className = 'hud-range tempo-range';
  tempoSlider.min = String(TEMPO_MIN);
  tempoSlider.max = String(TEMPO_MAX);
  tempoSlider.step = '2';
  tempoSlider.setAttribute('aria-label', 'Tempo');
  const tempoValue = document.createElement('span');
  tempoValue.className = 'tempo-value';
  tempoRow.append(tempoLabel, tempoSlider, tempoValue);

  // Action buttons
  const actionRow = document.createElement('div');
  actionRow.className = 'action-row';

  const playBtn = document.createElement('button');
  playBtn.type = 'button';
  playBtn.className = 'action-btn primary';
  playBtn.textContent = 'Play';

  const stopBtn = document.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'action-btn';
  stopBtn.textContent = 'Stop';

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.className = 'action-btn';
  shareBtn.textContent = 'Copy Share Link';

  const wavBtn = document.createElement('button');
  wavBtn.type = 'button';
  wavBtn.className = 'action-btn';
  wavBtn.textContent = 'Export WAV';

  actionRow.append(playBtn, stopBtn, shareBtn, wavBtn);

  drawer.append(drawerHead, presetRow, textarea, progressTrack, tempoRow, actionRow);
  root.appendChild(drawer);

  // ---- Tap-to-Start Overlay ----
  const overlay = document.createElement('div');
  overlay.className = 'start-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Start keyboard orchestra');

  const overlayCard = document.createElement('div');
  overlayCard.className = 'start-card';
  overlayCard.innerHTML = `
    <div class="start-orb" aria-hidden="true"></div>
    <h1 class="start-title">keyboard-orchestra</h1>
    <p class="start-sub">Every key plays a harmonious note. Type freely, or perform a passage.</p>
    <button type="button" class="start-cta"></button>
  `;
  const startCta = overlayCard.querySelector('.start-cta') as HTMLButtonElement;
  startCta.textContent = controller.hasPendingShare
    ? 'Tap to play shared piece'
    : 'Tap or press any key to start';
  overlay.appendChild(overlayCard);
  root.appendChild(overlay);

  // ---- State & Helper Logic ----
  let drawerOpen = false;
  let shareTimerId: number | null = null;
  let activeRenderObjectUrl: string | null = null;
  let activePresetId: PresetId | null = null;

  function setDrawerOpen(open: boolean): void {
    drawerOpen = open;
    root.classList.toggle('drawer-open', open);
    drawer.classList.toggle('open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    drawerToggle.setAttribute('aria-expanded', String(open));
    drawerToggle.classList.toggle('active', open);
  }

  function updateMiniKeyboardColors(): void {
    const sc = controller.scale;
    for (const [code, el] of keyEls) {
      if (code === 'Space') {
        const c = midiToColor(degreeToMidi(sc, 0, 0));
        el.style.setProperty('--key-accent', c.css);
        continue;
      }
      const row = Number(el.dataset.row ?? 0);
      const col = Number(el.dataset.col ?? 0);
      const c = midiToColor(degreeToMidi(sc, row, col));
      el.style.setProperty('--key-accent', c.css);
    }
  }

  function pulseKeyVisual(code: string, midi: number): void {
    const el = keyEls.get(code);
    if (!el) return;
    const color = midiToColor(midi);
    el.style.setProperty('--key-accent', color.css);
    el.classList.add('lit');
    const prev = keyPulseTimers.get(code);
    if (prev !== undefined) window.clearTimeout(prev);
    const tid = window.setTimeout(() => {
      el.classList.remove('lit');
      keyPulseTimers.delete(code);
    }, 360);
    keyPulseTimers.set(code, tid);
  }

  function syncUI(): void {
    scaleSelect.value = controller.scale;
    volSlider.value = String(Math.round(controller.volume * 100));
    muteBtn.setAttribute('aria-pressed', String(controller.muted));
    muteBtn.setAttribute('aria-label', controller.muted ? 'Unmute audio' : 'Mute audio');
    muteBtn.innerHTML = controller.muted ? VOLUME_OFF_SVG : VOLUME_ON_SVG;
    muteBtn.classList.toggle('muted', controller.muted);

    tempoSlider.value = String(controller.tempo);
    tempoValue.textContent = String(controller.tempo);

    playBtn.disabled = false;
    playBtn.textContent = controller.isPerforming ? 'Restart' : 'Play';
    stopBtn.disabled = !controller.isPerforming;
    progressFill.style.transform = `scaleX(${controller.isPerforming ? controller.performanceProgress : 0})`;
    progressTrack.classList.toggle('active', controller.isPerforming);

    // Overlay visibility
    const showOverlay = !controller.started;
    overlay.classList.toggle('hidden', !showOverlay);

    // On-screen hint fades gently after 3+ notes played
    const fadeHint = controller.liveNotesPlayed >= 3 || (controller.notesPlayed >= 3 && !controller.isPerforming);
    hintText.classList.toggle('faded', fadeHint);

    // Sync active preset highlight
    for (const [pid, btn] of presetButtons) {
      btn.classList.toggle('active', pid === activePresetId);
    }

    updateMiniKeyboardColors();
  }

  // ---- Event Wiring ----
  const onOverlayPointer = () => {
    if (!controller.started) {
      void controller.start();
    }
  };
  overlay.addEventListener('click', onOverlayPointer);

  scaleSelect.addEventListener('change', () => {
    controller.setScale(scaleSelect.value as ScaleId);
    scaleSelect.blur();
  });

  muteBtn.addEventListener('click', () => {
    controller.toggleMuted();
    muteBtn.blur();
  });

  volSlider.addEventListener('input', () => {
    const v = Number(volSlider.value) / 100;
    if (controller.muted && v > 0) controller.setMuted(false);
    controller.setVolume(v);
  });
  volSlider.addEventListener('change', () => {
    volSlider.blur();
  });

  drawerToggle.addEventListener('click', () => {
    setDrawerOpen(!drawerOpen);
    drawerToggle.blur();
  });

  drawerClose.addEventListener('click', () => {
    setDrawerOpen(false);
    drawerClose.blur();
  });

  textarea.addEventListener('input', () => {
    activePresetId = null;
    controller.setEditorText(textarea.value);
    for (const btn of presetButtons.values()) btn.classList.remove('active');
  });

  for (const preset of PRESETS) {
    const btn = presetButtons.get(preset.id)!;
    btn.addEventListener('click', () => {
      activePresetId = preset.id;
      textarea.value = preset.text;
      controller.setEditorText(preset.text);
      if (!controller.started) void controller.start();
      controller.perform(preset.text);
      btn.blur();
    });
  }

  tempoSlider.addEventListener('input', () => {
    controller.setTempo(Number(tempoSlider.value));
  });
  tempoSlider.addEventListener('change', () => {
    tempoSlider.blur();
  });

  playBtn.addEventListener('click', () => {
    const text = textarea.value;
    if (!text.trim()) return;
    if (!controller.started) void controller.start();
    controller.perform(text);
    playBtn.blur();
  });

  stopBtn.addEventListener('click', () => {
    controller.stop();
    stopBtn.blur();
  });

  shareBtn.addEventListener('click', async () => {
    const hash = encodeHashState({
      text: textarea.value,
      scale: controller.scale,
      tempo: controller.tempo,
    });
    window.location.hash = hash;
    const shareUrl = window.location.href;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(shareUrl);
      }
    } catch {
      // Clipboard may be unavailable in non-secure / headless contexts; hash is still updated.
    }
    shareBtn.textContent = 'Copied!';
    shareBtn.classList.add('success');
    if (shareTimerId !== null) window.clearTimeout(shareTimerId);
    shareTimerId = window.setTimeout(() => {
      shareBtn.textContent = 'Copy Share Link';
      shareBtn.classList.remove('success');
      shareTimerId = null;
    }, 1800);
    shareBtn.blur();
  });

  wavBtn.addEventListener('click', async () => {
    const text = textarea.value;
    if (!text.trim()) return;
    wavBtn.disabled = true;
    wavBtn.textContent = 'Rendering…';
    try {
      const res = await controller.renderOffline(text);
      const url = URL.createObjectURL(res.wavBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `keyboard-orchestra-${controller.scale}.wav`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } finally {
      wavBtn.disabled = false;
      wavBtn.textContent = 'Export WAV';
      wavBtn.blur();
    }
  });

  // Mobile soft-keyboard input fallback
  mobileInput.addEventListener('input', () => {
    const val = mobileInput.value;
    if (!val) return;
    if (!controller.started) void controller.start();
    for (const ch of Array.from(val)) {
      controller.playChar(ch, 'keyboard');
    }
    mobileInput.value = '';
  });

  mobileInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      if (!controller.started) void controller.start();
      controller.playKey('Enter');
    } else if (ev.key === 'Backspace' && mobileInput.value === '') {
      if (!controller.started) void controller.start();
      controller.playKey('Backspace');
    }
  });

  // Global keyboard listener
  const onWindowKeyDown = (e: KeyboardEvent) => {
    controller.handleKeyDown(e);
  };
  window.addEventListener('keydown', onWindowKeyDown);

  const unsubState = controller.subscribe(syncUI);
  const unsubPulse = controller.onKeyPulse(pulseKeyVisual);

  syncUI();

  return {
    setRenderBanner(state, result, label) {
      renderBanner.classList.remove('hidden');
      if (state === 'rendering') {
        renderStatus.textContent = label ? `Rendering ${label}…` : 'Rendering offline audio…';
        renderAudio.classList.add('hidden');
        renderDownload.classList.add('hidden');
      } else if (state === 'ready' && result) {
        if (activeRenderObjectUrl) URL.revokeObjectURL(activeRenderObjectUrl);
        activeRenderObjectUrl = URL.createObjectURL(result.wavBlob);
        renderStatus.textContent = `${label ?? 'Audio'} ready · ${result.durationSec.toFixed(1)}s (${result.eventCount} notes)`;
        renderAudio.src = activeRenderObjectUrl;
        renderAudio.classList.remove('hidden');
        renderDownload.href = activeRenderObjectUrl;
        renderDownload.classList.remove('hidden');
      } else {
        renderStatus.textContent = 'Offline render failed.';
        renderAudio.classList.add('hidden');
        renderDownload.classList.add('hidden');
      }
    },
    setDrawerOpen,
    destroy() {
      window.removeEventListener('keydown', onWindowKeyDown);
      overlay.removeEventListener('click', onOverlayPointer);
      unsubState();
      unsubPulse();
      if (shareTimerId !== null) window.clearTimeout(shareTimerId);
      for (const tid of keyPulseTimers.values()) window.clearTimeout(tid);
      keyPulseTimers.clear();
      if (activeRenderObjectUrl) URL.revokeObjectURL(activeRenderObjectUrl);
    },
  };
}
