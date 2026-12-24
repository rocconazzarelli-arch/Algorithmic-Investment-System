// SHA-256, needed to show that the same plan always gives the same order identifier.
const K = [], H0 = [];
for (let n = 2; K.length < 64; n++) {
  let prime = true;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
  if (!prime) continue;
  if (H0.length < 8) H0.push((Math.sqrt(n) % 1) * 2 ** 32 | 0);
  K.push((Math.cbrt(n) % 1) * 2 ** 32 | 0);
}
export function sha256(text) {
  const bytes = new TextEncoder().encode(text), n = ((bytes.length + 8) >> 6) + 1, w = new Int32Array(n * 16), h = Int32Array.from(H0), s = new Int32Array(64);
  bytes.forEach((b, i) => { w[i >> 2] |= b << (24 - (i % 4) * 8); });
  w[bytes.length >> 2] |= 0x80 << (24 - (bytes.length % 4) * 8);
  w[n * 16 - 1] = bytes.length * 8;
  const r = (x, k) => (x >>> k) | (x << (32 - k));
  for (let b = 0; b < n; b++) {
    let [A, B, C, D, E, F, G, H] = h;
    for (let i = 0; i < 64; i++) {
      s[i] = i < 16 ? w[b * 16 + i] : (s[i - 16] + s[i - 7] + (r(s[i - 15], 7) ^ r(s[i - 15], 18) ^ (s[i - 15] >>> 3)) + (r(s[i - 2], 17) ^ r(s[i - 2], 19) ^ (s[i - 2] >>> 10))) | 0;
      const t1 = (H + (r(E, 6) ^ r(E, 11) ^ r(E, 25)) + ((E & F) ^ (~E & G)) + K[i] + s[i]) | 0, t2 = ((r(A, 2) ^ r(A, 13) ^ r(A, 22)) + ((A & B) ^ (A & C) ^ (B & C))) | 0;
      H = G; G = F; F = E; E = (D + t1) | 0; D = C; C = B; B = A; A = (t1 + t2) | 0;
    }
    [A, B, C, D, E, F, G, H].forEach((v, i) => { h[i] = (h[i] + v) | 0; });
  }
  return Array.from(h, (v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}
