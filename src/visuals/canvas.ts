import { midiToColor, type PitchColor } from '../core/scales';

export interface VisualNote {
  char: string;
  midi: number;
  row: number;
  col: number;
  xNorm: number;
  velocity: number;
  durationSec: number;
}

interface GlyphParticle {
  char: string;
  color: PitchColor;
  x: number;
  y: number;
  baseX: number;
  vy: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  age: number;
  life: number;
  size: number;
  rippleMaxRadius: number;
}

interface AmbientMote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
  phase: number;
}

export interface CanvasRenderer {
  spawn(note: VisualNote): void;
  resize(): void;
  destroy(): void;
  getParticleCount(): number;
}

const MAX_PARTICLES = 120;
const MOTE_COUNT = 28;

export function createCanvasRenderer(canvas: HTMLCanvasElement): CanvasRenderer {
  const ctx = canvas.getContext('2d');
  let width = 1;
  let height = 1;
  let dpr = 1;
  let rafId = 0;
  let lastTime = performance.now();
  let destroyed = false;

  const particles: GlyphParticle[] = [];
  const motes: AmbientMote[] = [];

  // Soft horizon glow tinted by the most recent notes.
  let horizonHue = 215;
  let horizonEnergy = 0;

  const reducedMotionQuery =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  function isReducedMotion(): boolean {
    return reducedMotionQuery ? reducedMotionQuery.matches : false;
  }

  function initMotes(): void {
    motes.length = 0;
    for (let i = 0; i < MOTE_COUNT; i++) {
      // Deterministic-ish pleasant spread using golden ratio
      const gx = ((i * 0.61803398875) % 1);
      const gy = (((i * 0.38196601125) + 0.17) % 1);
      motes.push({
        x: gx * width,
        y: gy * height,
        r: 0.7 + (i % 4) * 0.45,
        vx: ((i % 2 === 0 ? 1 : -1) * (3 + (i % 5) * 1.4)),
        vy: -(4 + (i % 3) * 2.2),
        alpha: 0.08 + (i % 5) * 0.035,
        phase: i * 1.3,
      });
    }
  }

  function resize(): void {
    dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    if (motes.length === 0) {
      initMotes();
    } else {
      for (const m of motes) {
        m.x = Math.min(width, Math.max(0, m.x));
        m.y = Math.min(height, Math.max(0, m.y));
      }
    }
  }

  function spawn(note: VisualNote): void {
    const color = midiToColor(note.midi);
    const reduced = isReducedMotion();

    // Horizontal position mapped from xNorm across 10%..90% width with subtle organic jitter.
    const marginX = width * 0.1;
    const spanX = width * 0.8;
    const jitterX = (Math.random() - 0.5) * Math.min(28, width * 0.035);
    const x = Math.min(width - 28, Math.max(28, marginX + note.xNorm * spanX + jitterX));

    // Vertical band ~56%..72% height, stratified softly by row (bass lower, high register higher).
    const rowNorm = Math.min(3, Math.max(0, note.row)) / 3;
    const baseBandY = height * (0.71 - rowNorm * 0.14);
    const jitterY = (Math.random() - 0.5) * height * 0.04;
    const y = Math.min(height * 0.78, Math.max(height * 0.44, baseBandY + jitterY));

    // Higher pitches float slightly faster.
    const pitchNorm = Math.min(1, Math.max(0, (note.midi - 36) / 60));
    const baseVy = 46 + pitchNorm * 42;
    const vy = reduced ? baseVy * 0.5 : baseVy;

    const life = Math.min(3.2, Math.max(1.8, note.durationSec * 1.05));
    const baseSize = width < 520 ? 28 : 38;
    const size = baseSize + (1 - pitchNorm) * 14 + note.velocity * 10;

    particles.push({
      char: note.char,
      color,
      x,
      y,
      baseX: x,
      vy,
      swayAmp: reduced ? 0 : 8 + (1 - pitchNorm) * 10,
      swayFreq: 1.4 + pitchNorm * 1.1,
      swayPhase: Math.random() * Math.PI * 2,
      age: 0,
      life,
      size,
      rippleMaxRadius: 48 + note.velocity * 46,
    });

    while (particles.length > MAX_PARTICLES) {
      particles.shift();
    }

    // Gently pull ambient horizon hue toward the new note.
    let dh = color.hue - horizonHue;
    if (dh > 180) dh -= 360;
    if (dh < -180) dh += 360;
    horizonHue = (horizonHue + dh * 0.28 + 360) % 360;
    horizonEnergy = Math.min(1, horizonEnergy + 0.22);
  }

  function frame(now: number): void {
    if (destroyed) return;
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    if (!ctx) return;

    // Clear with subtle transparency over CSS dark backdrop.
    ctx.clearRect(0, 0, width, height);

    // Subtle reactive ambient glow rising from the lower horizon.
    horizonEnergy = Math.max(0, horizonEnergy - dt * 0.35);
    const glowAlpha = 0.05 + horizonEnergy * 0.14;
    const horizonGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.92,
      10,
      width * 0.5,
      height * 0.85,
      Math.max(width, height) * 0.65,
    );
    horizonGrad.addColorStop(0, `hsla(${Math.round(horizonHue)}, 72%, 52%, ${glowAlpha.toFixed(3)})`);
    horizonGrad.addColorStop(0.55, `hsla(${Math.round(horizonHue)}, 60%, 35%, ${(glowAlpha * 0.3).toFixed(3)})`);
    horizonGrad.addColorStop(1, 'rgba(9, 11, 18, 0)');
    ctx.fillStyle = horizonGrad;
    ctx.fillRect(0, 0, width, height);

    // Gentle drifting ambient dust motes.
    const reduced = isReducedMotion();
    const moteSpeedScale = reduced ? 0.3 : 1;
    for (const m of motes) {
      m.x += m.vx * dt * moteSpeedScale;
      m.y += m.vy * dt * moteSpeedScale;
      m.phase += dt * 0.9;
      if (m.y < -10) {
        m.y = height + 10;
        m.x = ((m.x + width * 0.37) % width);
      }
      if (m.x < -10) m.x = width + 10;
      if (m.x > width + 10) m.x = -10;
      const pulse = 0.65 + 0.35 * Math.sin(m.phase);
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(206, 222, 255, ${(m.alpha * pulse).toFixed(3)})`;
      ctx.fill();
    }

    // Update & render floating glowing glyph particles.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        particles.splice(i, 1);
        continue;
      }

      const progress = p.age / p.life;
      p.y -= p.vy * dt * (1 - progress * 0.28);
      p.x = p.baseX + Math.sin(p.age * p.swayFreq + p.swayPhase) * p.swayAmp;

      // Smooth fade-in over 90ms, graceful exponential-feeling fade-out.
      const fadeIn = Math.min(1, p.age / 0.09);
      const fadeOut = Math.pow(1 - progress, 1.55);
      const alpha = fadeIn * fadeOut;

      const { hue, sat, light } = p.color;

      // Expanding circular ripple ring on spawn (first ~0.95s).
      const rippleDur = 0.95;
      if (p.age < rippleDur) {
        const rp = p.age / rippleDur;
        const eased = 1 - Math.pow(1 - rp, 2.5);
        const radius = 10 + eased * p.rippleMaxRadius;
        const ringAlpha = (1 - rp) * 0.42 * fadeIn;
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.strokeStyle = `hsla(${hue}, ${sat}%, ${Math.min(92, light + 12)}%, ${ringAlpha.toFixed(3)})`;
        ctx.lineWidth = Math.max(0.75, 1.8 * (1 - rp));
        ctx.stroke();
        ctx.restore();
      }

      // Soft radial aura behind the glyph.
      const auraRadius = p.size * (1.25 + progress * 0.45);
      const aura = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, auraRadius);
      aura.addColorStop(0, `hsla(${hue}, ${sat}%, ${Math.min(92, light + 10)}%, ${(alpha * 0.34).toFixed(3)})`);
      aura.addColorStop(0.5, `hsla(${hue}, ${sat}%, ${light}%, ${(alpha * 0.11).toFixed(3)})`);
      aura.addColorStop(1, `hsla(${hue}, ${sat}%, ${light}%, 0)`);
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(p.x, p.y, auraRadius, 0, Math.PI * 2);
      ctx.fill();

      // Luminous floating glyph.
      const scale = 0.88 + fadeIn * 0.16 + progress * 0.08;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(scale, scale);
      ctx.font = `500 ${Math.round(p.size)}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      ctx.shadowColor = `hsla(${hue}, ${sat}%, ${light}%, ${(alpha * 0.85).toFixed(3)})`;
      ctx.shadowBlur = 18;
      ctx.fillStyle = `hsla(${hue}, ${Math.min(100, sat + 6)}%, ${Math.min(95, light + 16)}%, ${alpha.toFixed(3)})`;
      ctx.fillText(p.char, 0, 0);
      ctx.restore();
    }
  }

  resize();
  window.addEventListener('resize', resize);
  rafId = requestAnimationFrame(frame);

  return {
    spawn,
    resize,
    destroy() {
      destroyed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      particles.length = 0;
    },
    getParticleCount() {
      return particles.length;
    },
  };
}
