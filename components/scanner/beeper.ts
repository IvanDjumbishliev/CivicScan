"use client";

/**
 * Short audio cue (plus vibration where supported) for a possible barrier. Browsers only allow audio
 * after a user gesture, so call `unlock()` from a click handler before the first `alert()`.
 * Every cue is paired with visible status text, so sound is never the only signal.
 */
type Cue = "barrier" | "clear";

let context: AudioContext | null = null;

function audio() {
  if (typeof window === "undefined") return null;
  if (!context) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try { context = new Ctor(); } catch { return null; }
  }
  return context;
}

export function unlockBeeper() {
  const ctx = audio();
  if (ctx?.state === "suspended") void ctx.resume().catch(() => undefined);
}

/** Barrier: three rising beeps. Clear: one low beep. */
export function beep(cue: Cue) {
  const ctx = audio();
  if (ctx) {
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    const tones = cue === "barrier" ? [880, 990, 1100] : [440];
    tones.forEach((frequency, index) => {
      const start = ctx.currentTime + index * 0.18;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.15);
    });
  }
  try { navigator.vibrate?.(cue === "barrier" ? [120, 60, 120, 60, 120] : 80); } catch { /* unsupported */ }
}
