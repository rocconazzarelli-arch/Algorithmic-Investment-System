import { Color } from 'three';

// Colour always means something here. Nothing is tinted for decoration.
export const C = {
  bg: '#0B0C0E',
  ink: '#F2F1EC',
  dim: '#9B9DA3',
  faint: '#54575E',
  line: '#2A2C31',
  block: '#26292F',
  data: '#3F9BDC', // prices and everything observed
  no: '#E5604D', // stopped, or at risk
  ask: '#E0AE22', // a threshold, or what you are moving
  ok: '#2BB698', // passes the check
  model: '#B48CF0', // computed or estimated: averages, probabilities
};
C.pos = C.data; C.neg = C.no;
export const SHADES = ['#F2F1EC', '#C4C3BF', '#97979A', '#6F7178']; // the titles of a portfolio, told apart by their label

const zero = new Color('#17191D'), pos = new Color(C.pos), neg = new Color(C.neg);
const posHi = new Color('#BDE2FA'), negHi = new Color('#FBCFC6');
const tmp = new Color();

// Diverging scale: red for negative, near-black for zero, blue for positive.
export function diverge(v, scale, out = tmp) {
  const t = Math.min(1, Math.abs(v) / scale);
  const base = v >= 0 ? pos : neg, hi = v >= 0 ? posHi : negHi;
  if (t < 0.75) return out.copy(zero).lerp(base, Math.pow(t / 0.75, 0.8));
  return out.copy(base).lerp(hi, ((t - 0.75) / 0.25) * 0.6);
}

const seqHi = new Color('#FFFFFF');
// Sequential scale for shares between 0 and 1: near-black to the given hue, then towards white.
export function ramp(t, hue, out = tmp) {
  t = Math.min(1, Math.max(0, t));
  out.copy(zero).lerp(hue, Math.min(1, Math.pow(t, 0.6) * 1.15));
  if (t > 0.8) out.lerp(seqHi, (t - 0.8) * 1.2);
  return out;
}

export function rms(a, from = 0, to = a.length) {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, to - from));
}
