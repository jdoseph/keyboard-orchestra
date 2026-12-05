import { SCALES, degreeToMidi, midiToFreq, type ScaleId } from './scales';

export interface NoteSpec {
  code: string;
  display: string;
  row: number;
  col: number;
  midi: number;
  freq: number;
  velocity: number;
  durationSec: number;
  /** 0..1 horizontal position derived from column. */
  xNorm: number;
}

export const KEY_ROWS: ReadonlyArray<ReadonlyArray<string>> = [
  ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote'],
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight'],
  ['Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'],
];

/** Default US-QWERTY glyphs for each physical code (used for display when no char is supplied). */
export const CODE_DISPLAY: Readonly<Record<string, string>> = {
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'",
  BracketLeft: '[', BracketRight: ']', Backquote: '`', Minus: '-', Equal: '=',
  Space: '·', Enter: '↵', Backspace: '⌫', Backslash: '\\',
};

const CODE_POS = new Map<string, { row: number; col: number }>();
KEY_ROWS.forEach((codes, row) => codes.forEach((code, col) => CODE_POS.set(code, { row, col })));

const MAX_COLS = 13;

export function codePosition(code: string): { row: number; col: number } | null {
  return CODE_POS.get(code) ?? null;
}

const IGNORED_PREFIXES = ['Shift', 'Control', 'Alt', 'Meta', 'OS'];
const IGNORED_EXACT = new Set(['CapsLock', 'Tab', 'Escape', 'ContextMenu', 'Fn', 'FnLock', 'NumLock', 'ScrollLock']);

export function isIgnoredCode(code: string): boolean {
  if (IGNORED_EXACT.has(code)) return true;
  if (IGNORED_PREFIXES.some((p) => code.startsWith(p))) return true;
  if (/^F\d{1,2}$/.test(code)) return true;
  return false;
}

/** Whether a keydown-like event should be ignored entirely (shortcuts, repeats, modifiers). */
export function shouldIgnoreEvent(e: {
  code: string;
  repeat?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}): boolean {
  if (e.repeat) return true;
  if (e.ctrlKey || e.metaKey || e.altKey) return true;
  return isIgnoredCode(e.code);
}

export function xNormForCol(row: number, col: number): number {
  // Stagger rows like a real keyboard so columns line up visually.
  const stagger = [0.55, 0.3, 0.05, -0.2][row] ?? 0;
  return Math.min(1, Math.max(0, (col + stagger + 0.5) / MAX_COLS));
}

function makeNote(
  code: string,
  scaleId: ScaleId,
  row: number,
  col: number,
  velocity: number,
  durationSec: number,
  display: string,
): NoteSpec {
  const midi = degreeToMidi(scaleId, row, col);
  return {
    code,
    display,
    row,
    col,
    midi,
    freq: midiToFreq(midi),
    velocity,
    durationSec,
    xNorm: xNormForCol(row, col),
  };
}

/**
 * Resolve a physical key code into the note(s) it should play.
 * Returns null for ignored or unmapped keys.
 */
export function resolveCode(code: string, scaleId: ScaleId, displayChar?: string): NoteSpec[] | null {
  if (isIgnoredCode(code)) return null;
  switch (code) {
    case 'Space':
      return [makeNote(code, scaleId, 0, 0, 0.45, 2.4, '·')];
    case 'Enter':
    case 'NumpadEnter': {
      // Root + fifth in row 1. The fifth is the scale degree whose interval is 7 semitones.
      const fifthCol = fifthColumn(scaleId);
      return [
        makeNote('Enter', scaleId, 1, 0, 0.5, 2.6, '↵'),
        makeNote('Enter', scaleId, 1, fifthCol, 0.5, 2.6, '↵'),
      ];
    }
    case 'Backspace':
      return [makeNote(code, scaleId, 0, 2, 0.35, 0.8, '⌫')];
  }
  const pos = CODE_POS.get(code);
  if (!pos) return null;
  const { row, col } = pos;
  // Low rows ring longer, high shimmer rows are shorter & softer.
  const durationSec = [2.6, 2.3, 2.0, 1.7][row];
  const velocity = [0.72, 0.68, 0.62, 0.55][row];
  const display = displayChar && displayChar.length > 0 ? displayChar : defaultDisplay(code);
  return [makeNote(code, scaleId, row, col, velocity, durationSec, display)];
}

function fifthColumn(scaleId: ScaleId): number {
  const idx = SCALES[scaleId].intervals.indexOf(7);
  return idx >= 0 ? idx : 2;
}

export function defaultDisplay(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return CODE_DISPLAY[code] ?? '•';
}

// ---- Character → physical code (canonical US-QWERTY) ----

const CHAR_TO_CODE = new Map<string, string>();
(function buildCharMap() {
  for (let i = 0; i < 26; i++) {
    const lower = String.fromCharCode(97 + i);
    CHAR_TO_CODE.set(lower, 'Key' + lower.toUpperCase());
  }
  for (let d = 0; d <= 9; d++) CHAR_TO_CODE.set(String(d), 'Digit' + d);
  const pairs: Array<[string, string]> = [
    [' ', 'Space'], ['\n', 'Enter'], ['\r', 'Enter'],
    [',', 'Comma'], ['<', 'Comma'], ['.', 'Period'], ['>', 'Period'], ['/', 'Slash'], ['?', 'Slash'],
    [';', 'Semicolon'], [':', 'Semicolon'], ["'", 'Quote'], ['"', 'Quote'],
    ['[', 'BracketLeft'], ['{', 'BracketLeft'], [']', 'BracketRight'], ['}', 'BracketRight'],
    ['`', 'Backquote'], ['~', 'Backquote'], ['-', 'Minus'], ['_', 'Minus'], ['=', 'Equal'], ['+', 'Equal'],
    ['!', 'Digit1'], ['@', 'Digit2'], ['#', 'Digit3'], ['$', 'Digit4'], ['%', 'Digit5'],
    ['^', 'Digit6'], ['&', 'Digit7'], ['*', 'Digit8'], ['(', 'Digit9'], [')', 'Digit0'],
    // Typographic punctuation folds onto its plain cousin.
    ['—', 'Minus'], ['–', 'Minus'], ['‘', 'Quote'], ['’', 'Quote'], ['“', 'Quote'], ['”', 'Quote'],
    ['…', 'Period'], ['\t', 'Space'], [' ', 'Space'],
  ];
  for (const [ch, code] of pairs) CHAR_TO_CODE.set(ch, code);
})();

/** Fold accented Latin letters (é → e) so they still land on a key. */
function foldAccent(ch: string): string {
  return ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function charToCode(ch: string): { code: string; display: string } | null {
  if (!ch) return null;
  const direct = CHAR_TO_CODE.get(ch) ?? CHAR_TO_CODE.get(ch.toLowerCase());
  if (direct) {
    const display = direct === 'Space' ? '·' : direct === 'Enter' ? '↵' : ch;
    return { code: direct, display };
  }
  const folded = foldAccent(ch);
  if (folded !== ch && folded.length === 1) {
    const code = CHAR_TO_CODE.get(folded.toLowerCase());
    if (code) return { code, display: ch };
  }
  return null;
}

/** Uppercase letters get a slight velocity bump. */
export function charVelocityBump(ch: string): number {
  return ch.length === 1 && ch !== ch.toLowerCase() && ch === ch.toUpperCase() ? 0.1 : 0;
}

export function applyVelocityBump(notes: NoteSpec[], ch: string): NoteSpec[] {
  const bump = charVelocityBump(ch);
  if (!bump) return notes;
  return notes.map((n) => ({ ...n, velocity: Math.min(1, n.velocity + bump) }));
}
