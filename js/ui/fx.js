// @ts-check
// ── VISUAL REWARDS ──
// Things that fly: the "+12 XP" that travels from the card to the XP bar,
// and a confetti burst for a level, a met goal, a finished quest. All of it
// is skipped under prefers-reduced-motion, and the confetti has a hard
// particle cap and removes its canvas when it lands.
import { reducedMotion } from '../core/util.js';

/**
 * Fly a label from one element's centre to another's.
 * @param {string} text @param {Element|null} from @param {Element|null} to @param {string} [cls]
 * @returns {Promise<void>} resolves when it arrives
 */
export function flyLabel(text, from, to, cls) {
  return new Promise(resolve => {
    if (!from || !to || reducedMotion() || typeof document === 'undefined') { resolve(); return; }
    const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = 'fly-label ' + (cls || '');
    el.textContent = text;
    document.body.appendChild(el);
    const x0 = a.left + a.width / 2, y0 = a.top + a.height * 0.42;
    const x1 = b.left + b.width / 2, y1 = b.top + b.height / 2;
    el.style.left = x0 + 'px';
    el.style.top = y0 + 'px';
    const anim = el.animate([
      { transform: 'translate(-50%, -50%) scale(.6)', opacity: 0 },
      { transform: 'translate(-50%, -90%) scale(1.15)', opacity: 1, offset: 0.22 },
      { transform: 'translate(-50%, -110%) scale(1)', opacity: 1, offset: 0.5 },
      { transform: `translate(calc(-50% + ${x1 - x0}px), calc(-50% + ${y1 - y0}px)) scale(.45)`, opacity: 0.2 },
    ], { duration: 720, easing: 'cubic-bezier(.3,.7,.4,1)' });
    const done = () => { el.remove(); resolve(); };
    anim.onfinish = done;
    anim.oncancel = done;
  });
}

const CONFETTI_MAX = 90;
/**
 * @param {{ x?: number, y?: number, colors?: string[], count?: number, spread?: number }} [opts]
 *   x, y in viewport fractions (default: upper centre).
 */
export function confetti(opts) {
  if (reducedMotion() || typeof document === 'undefined') return;
  const o = opts || {};
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = window.innerWidth, H = window.innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  canvas.className = 'confetti';
  document.body.appendChild(canvas);
  ctx.scale(dpr, dpr);
  const colors = o.colors || ['#c8a55a', '#e9e0cc', '#b3261e', '#6fa482', '#d9bb73', '#efe6d0'];
  const n = Math.min(CONFETTI_MAX, o.count || 70);
  const ox = (o.x == null ? 0.5 : o.x) * W, oy = (o.y == null ? 0.3 : o.y) * H;
  const parts = Array.from({ length: n }, (_, i) => {
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * (o.spread || 2.4);
    const sp = 5 + Math.random() * 9;
    return { x: ox, y: oy, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 2, w: 5 + Math.random() * 5, h: 7 + Math.random() * 7, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.4, c: colors[i % colors.length], life: 1 };
  });
  let last = performance.now();
  const step = now => {
    const dt = Math.min(2.5, (now - last) / 16.67); last = now;
    ctx.clearRect(0, 0, W, H);
    let alive = 0;
    for (const p of parts) {
      p.vy += 0.32 * dt; p.vx *= Math.pow(0.985, dt); p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      p.life -= 0.011 * dt;
      if (p.life <= 0 || p.y > H + 30) continue;
      alive++;
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life * 2.2);
      ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 1.7)) + 1);
      ctx.restore();
    }
    if (alive) requestAnimationFrame(step); else canvas.remove();
  };
  requestAnimationFrame(step);
}

/**
 * Keyframes for a damped spring from 1 to 0 (multiply into any property),
 * sampled at 60 fps so the Web Animations API can run it on the compositor.
 * @param {{ stiffness?: number, damping?: number, velocity?: number }} [o] velocity in units of the full distance per second
 * @returns {{ values: number[], duration: number }}
 */
export function springCurve(o) {
  const k = (o && o.stiffness) || 320, c = (o && o.damping) || 26;
  let x = 1, v = (o && o.velocity) || 0;
  const dt = 1 / 120, values = [1];
  for (let i = 1; i < 240; i++) {
    const a = -k * x - c * v;
    v += a * dt; x += v * dt;
    if (i % 2 === 0) values.push(x);
    if (Math.abs(x) < 0.001 && Math.abs(v) < 0.02) break;
  }
  values.push(0);
  return { values, duration: Math.max(180, (values.length - 1) * (1000 / 60)) };
}
