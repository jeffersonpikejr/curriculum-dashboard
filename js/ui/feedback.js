// @ts-check
// ── SOUND AND HAPTICS ──
// Every swipe answers back. Sound is synthesized with WebAudio (no audio
// files): the tone() helper follows the house synth from deadfall
// (oscillator + exponential gain decay), tuned here to short, quiet,
// pitched blips. A run of correct answers climbs a pentatonic scale, so a
// combo is something you hear rise. Both sound and haptics are per-device
// settings (S.sound, S.haptics) and stay silent until the first touch, as
// browsers require.
import { S } from '../core/ui-state.js';

/** @type {AudioContext|null} */
let AC = null;
/** @type {GainNode|null} */
let MASTER = null;

/** Create or resume the audio context. Call from a user gesture. */
export function unlockAudio() {
  if (!S.sound) return;
  try {
    if (!AC) {
      const Ctor = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
      if (!Ctor) return;
      AC = new Ctor();
      MASTER = AC.createGain();
      MASTER.gain.value = 0.9;
      MASTER.connect(AC.destination);
    }
    if (AC.state === 'suspended') AC.resume();
  } catch (_) { AC = null; }
}

/** @param {number} f Hz @param {number} dur s @param {OscillatorType} [type] @param {number} [vol] @param {number} [slide] Hz to glide to @param {number} [delay] s */
function tone(f, dur, type, vol, slide, delay) {
  if (!AC || !MASTER || !S.sound) return;
  const t0 = AC.currentTime + (delay || 0);
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type || 'sine';
  o.frequency.setValueAtTime(f, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol || 0.08, t0 + 0.008); // soft attack: no click
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(MASTER);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

// C major pentatonic from C5, two octaves: the combo ladder.
const LADDER = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const note = step => 523.25 * Math.pow(2, LADDER[Math.max(0, Math.min(LADDER.length - 1, step))] / 12);

export const SFX = {
  flip() { tone(880, 0.05, 'triangle', 0.035, 1320); },
  tap() { tone(660, 0.035, 'triangle', 0.03); },
  /** @param {number} combo */
  good(combo) { const s = Math.max(0, combo - 1); tone(note(s), 0.11, 'sine', 0.085); tone(note(s) * 2, 0.16, 'sine', 0.03, undefined, 0.03); },
  /** @param {number} combo */
  easy(combo) { const s = Math.max(0, combo - 1); tone(note(s), 0.09, 'sine', 0.08); tone(note(s + 2), 0.16, 'sine', 0.075, undefined, 0.07); },
  /** @param {number} combo */
  hard(combo) { tone(note(Math.max(0, combo - 1)) / 2, 0.13, 'triangle', 0.07); },
  again() { tone(196, 0.2, 'triangle', 0.075, 131); },
  accept() { tone(147, 0.09, 'triangle', 0.09, 98); tone(587, 0.1, 'sine', 0.06, undefined, 0.06); tone(784, 0.16, 'sine', 0.06, undefined, 0.14); },
  defer() { tone(494, 0.14, 'sine', 0.05, 330); },
  quest() { [0, 2, 3, 5].forEach((s, i) => tone(note(s), 0.16, 'sine', 0.075, undefined, i * 0.075)); },
  goal() { [3, 5, 7].forEach((s, i) => tone(note(s), 0.26, 'sine', 0.07, undefined, i * 0.1)); },
  level() { [0, 2, 3, 5, 7].forEach((s, i) => tone(note(s), 0.22, 'triangle', 0.075, undefined, i * 0.085)); tone(note(7) * 1.5, 0.5, 'sine', 0.04, undefined, 0.45); },
  undo() { tone(440, 0.09, 'sine', 0.05, 587); },
  open() { tone(392, 0.05, 'sine', 0.025, 523); },
};

// ── HAPTICS ──
// Android: the Vibration API. iOS has none, but Safari 17.4+ gives a system
// haptic when a switch-style checkbox is toggled through its label, so a
// hidden one is clicked from inside the touch handler. Elsewhere: nothing.
/** @type {HTMLLabelElement|null} */
let _hapticLabel = null;
function hapticLabel() {
  if (_hapticLabel || typeof document === 'undefined' || !document.body) return _hapticLabel;
  try {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:fixed;left:-99px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    label.appendChild(input);
    document.body.appendChild(label);
    _hapticLabel = label;
  } catch (_) { _hapticLabel = null; }
  return _hapticLabel;
}

/** @param {'light'|'medium'|'heavy'|'success'} [kind] */
export function haptic(kind) {
  if (!S.haptics) return;
  try {
    if (navigator.vibrate) {
      navigator.vibrate(kind === 'heavy' ? 22 : kind === 'success' ? [12, 60, 18] : kind === 'medium' ? 14 : 8);
      return;
    }
    const label = hapticLabel();
    if (!label) return;
    label.click();
    if (kind === 'success' || kind === 'heavy') setTimeout(() => { try { label.click(); } catch (_) {} }, 90);
  } catch (_) {}
}
