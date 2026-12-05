import { isScaleId, type ScaleId } from './scales';
import { clampTempo } from './scheduler';

export interface ShareState {
  text: string;
  scale: ScaleId;
  tempo: number;
}

export const MAX_TEXT_LENGTH = 2000;
const PREFIX = '#v1=';

/** Truncate to at most `max` UTF-16 units without splitting a surrogate pair. */
export function truncateText(text: string, max = MAX_TEXT_LENGTH): string {
  if (text.length <= max) return text;
  let cut = max;
  const code = text.charCodeAt(cut - 1);
  if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
  return text.slice(0, cut);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  try {
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function encodeHashState(state: ShareState): string {
  const payload = {
    t: truncateText(String(state.text ?? '')),
    s: isScaleId(state.scale) ? state.scale : 'd-minor-pent',
    p: clampTempo(state.tempo),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  return PREFIX + bytesToBase64Url(bytes);
}

export function decodeHashState(hash: string): ShareState | null {
  if (typeof hash !== 'string') return null;
  const h = hash.startsWith('#') ? hash : '#' + hash;
  if (!h.startsWith(PREFIX)) return null;
  const body = h.slice(PREFIX.length);
  if (!body) return null;
  const bytes = base64UrlToBytes(body);
  if (!bytes) return null;
  let parsed: unknown;
  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.t !== 'string') return null;
  if (!isScaleId(obj.s)) return null;
  return {
    text: truncateText(obj.t),
    scale: obj.s,
    tempo: clampTempo(typeof obj.p === 'number' ? obj.p : Number(obj.p)),
  };
}
