// Tiny animation clock. Everything that moves registers here; when nothing moves, nothing is drawn.

export const ease = {
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  out: (t) => 1 - (1 - t) ** 3,
  linear: (t) => t,
};

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class Clock {
  constructor() { this.jobs = new Set(); this.now = 0; this.speed = 1; }

  // run(k, rawK) is called every frame with eased progress 0..1
  play({ dur = 0.8, delay = 0, ease: e = ease.inOut, run, done, owner }) {
    const job = { t: -delay, dur: Math.max(dur, 1e-4), e, run, done, owner };
    this.jobs.add(job);
    return job;
  }

  cancel(job) { this.jobs.delete(job); }
  cancelOwner(owner) { for (const j of this.jobs) if (j.owner === owner) this.jobs.delete(j); }

  // Jump everything to its end state.
  finish(owner) {
    for (let guard = 0; guard < 50; guard++) {
      const due = [...this.jobs].filter((j) => owner === undefined || j.owner === owner);
      if (!due.length) return;
      for (const j of due) { this.jobs.delete(j); j.run?.(1); j.done?.(); }
    }
  }

  tick(dt) {
    this.now += dt;
    for (const j of [...this.jobs]) {
      if (!this.jobs.has(j)) continue;
      j.t += dt * this.speed;
      if (j.t < 0) continue;
      const k = Math.min(1, j.t / j.dur);
      j.run?.(j.e(k));
      if (k >= 1) { this.jobs.delete(j); j.done?.(); }
    }
    return this.jobs.size > 0;
  }
}
