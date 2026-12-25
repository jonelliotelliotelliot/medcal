// Soft wooden and bell tones made in the browser: no sound files to download.
// Pitches stay low to middle, which older ears usually hear best.
// [pitch in Hz, start in seconds, length in seconds, loudness]
export const SOUNDS = {
  tap: [[196, 0, 0.09, 0.5], [392, 0, 0.05, 0.2]],                                  // finger down: a soft knock
  taken: [[523, 0, 0.5, 0.4], [784, 0.13, 0.8, 0.4]],                               // saved: two rising notes
  undone: [[440, 0, 0.35, 0.35], [330, 0.15, 0.5, 0.35]],                           // unchecked: two falling notes
  allDone: [[523, 0, 0.6, 0.32], [659, 0.15, 0.6, 0.32], [784, 0.3, 0.7, 0.32],     // finished: a little tune
    [1047, 0.45, 1.6, 0.34], [523, 0.75, 1.5, 0.2], [659, 0.75, 1.5, 0.18], [784, 0.75, 1.5, 0.18]],
};

export function schedule(ctx, notes, at = ctx.currentTime) {
  for (const [pitch, start, length, loud] of notes) {
    // a pure tone plus a quiet overtone gives a warm marimba-like note
    for (const [ratio, share] of [[1, 1], [4, 0.12]]) {
      const osc = ctx.createOscillator(), gain = ctx.createGain(), t = at + start;
      osc.frequency.value = pitch * ratio;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(loud * share, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + length / ratio ** 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t); osc.stop(t + length + 0.05);
    }
  }
}

let ctx;
/** Sound is a bonus: if it cannot play, the calendar must carry on as normal. */
export async function play(name) {
  try {
    if (!ctx || ctx.state === 'closed') {
      if (navigator.audioSession) navigator.audioSession.type = 'ambient'; // respects silent mode, never stops music
      ctx = new (window.AudioContext || window.webkitAudioContext)();
    }
    // iPhones pause sound when locked; the first call after that comes from a tap, which lets it restart
    if (ctx.state !== 'running') {
      await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 400))]);
      if (ctx.state !== 'running') { ctx.close().catch(() => {}); ctx = null; return; }
    }
    schedule(ctx, SOUNDS[name]);
  } catch (e) { console.warn('Sound failed', e); }
}
