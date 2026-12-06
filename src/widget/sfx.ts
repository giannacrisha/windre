/* Windre sound effects. Synthesized with Web Audio, so there are no audio files to load.
   The AudioContext is created on the first sound, which always follows a click or key press. */

export interface Sfx {
  /** On the click itself, so the press is heard before the page has started moving. */
  open(): void;
  /** When the shrinking page comes to rest in its frame. */
  settle(): void;
  close(): void;
  /** One detent of the ruler. `major` is a version tick. */
  tick(major: boolean, soft?: boolean): void;
  /** A run of `count` detents spread over `ms`, easing out like the handle does. */
  ratchet(count: number, ms: number): void;
  /** Settling on version `i` of `n`. Older versions sit lower in pitch. */
  land(i: number, n: number): void;
  muted: boolean;
}

const KEY = "windre-sound";

export function createSfx(): Sfx {
  let ctx: AudioContext | null = null;
  let out: GainNode;
  let noise: AudioBuffer;
  let lastTick = 0;
  let muted = false;
  try { muted = localStorage.getItem(KEY) === "off"; } catch { /* storage blocked */ }

  function ac(): AudioContext | null {
    if (muted) return null;
    if (!ctx) {
      const C = window.AudioContext || (window as any).webkitAudioContext;
      if (!C) return null;
      ctx = new C() as AudioContext;
      out = ctx.createGain();
      out.gain.value = 0.9;
      // A gentle limiter, not the default -24dB squash, so quiet details survive.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -8;
      comp.knee.value = 6;
      comp.ratio.value = 4;
      out.connect(comp).connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  }

  /** A gain envelope: fast attack, exponential decay. */
  function env(c: AudioContext, t: number, peak: number, attack: number, decay: number) {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(out);
    return g;
  }

  /** Filtered noise. The band sweeps from f0 to f1, which reads as air moving. */
  function air(c: AudioContext, t: number, f0: number, f1: number, dur: number, peak: number, q = 1.2) {
    const src = c.createBufferSource();
    src.buffer = noise;
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    src.connect(bp).connect(env(c, t, peak, dur * 0.35, dur * 0.65));
    src.start(t, Math.random() * 0.4);
    src.stop(t + dur + 0.02);
  }

  function tone(c: AudioContext, t: number, f0: number, f1: number, dur: number, peak: number, type: OscillatorType = "sine") {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o.connect(env(c, t, peak, 0.004, dur));
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** A mechanical detent: a very short, bright noise burst plus a tiny pitched body. */
  function detent(c: AudioContext, t: number, major: boolean, gain: number) {
    air(c, t, major ? 2600 : 4200, major ? 1900 : 3400, major ? 0.03 : 0.016, gain, major ? 4 : 7);
    tone(c, t, major ? 1250 : 2100, major ? 900 : 1700, major ? 0.045 : 0.02, gain * (major ? 0.55 : 0.3), "triangle");
  }

  return {
    get muted() { return muted; },
    set muted(v: boolean) {
      muted = v;
      try { v ? localStorage.setItem(KEY, "off") : localStorage.removeItem(KEY); } catch { /* storage blocked */ }
    },
    open() {
      const c = ac(); if (!c) return;
      const t = c.currentTime;
      detent(c, t, true, 0.2);            // the press
      air(c, t, 5200, 420, 0.62, 0.4);    // the page pulling back
    },
    settle() {
      const c = ac(); if (!c) return;
      const t = c.currentTime;
      tone(c, t, 150, 70, 0.32, 0.75);
      detent(c, t, true, 0.17);
    },
    close() {
      const c = ac(); if (!c) return;
      const t = c.currentTime;
      air(c, t, 380, 4600, 0.42, 0.26);
      tone(c, t + 0.4, 95, 140, 0.14, 0.24);
    },
    tick(major, soft = false) {
      const c = ac(); if (!c) return;
      const now = performance.now();
      if (now - lastTick < 22) return; // fast drags would otherwise buzz
      lastTick = now;
      detent(c, c.currentTime, major, (major ? 0.95 : 1) * (soft ? 0.45 : 1));
    },
    ratchet(count, ms) {
      const c = ac(); if (!c || count < 1) return;
      const t = c.currentTime;
      const n = Math.min(count, 24);
      for (let k = 1; k <= n; k++) {
        // invert the handle's ease-out so the clicks bunch up at the start, like the motion
        const x = k / (n + 1);
        detent(c, t + (1 - Math.pow(1 - x, 1 / 3)) * (ms / 1000) * 0.9, false, 0.21);
      }
    },
    land(i, n) {
      const c = ac(); if (!c) return;
      const t = c.currentTime;
      const f = 392 * Math.pow(2, ((i - (n - 1)) * 3) / 12); // a minor third lower per step back
      detent(c, t, true, 0.5);
      tone(c, t, f, f * 0.998, 0.38, 0.5);
      tone(c, t, f * 2, f * 2, 0.16, 0.13);
      if ("vibrate" in navigator && matchMedia("(pointer: coarse)").matches) navigator.vibrate(8);
    },
  };
}
