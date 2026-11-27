// Unlocks speech and Web Audio inside a user gesture, so a voice chat opened by a click (or tap on iOS Safari)
// may speak its opening line once the panel loads. Tiny and dependency-free: the 3D shell calls it on select.

/** Call synchronously from a click/tap handler. */
export function unlockAudio() {
  try {
    if (typeof speechSynthesis !== 'undefined') {
      if (speechSynthesis.paused) speechSynthesis.resume();
      const silent = new SpeechSynthesisUtterance(' ');
      silent.volume = 0;
      speechSynthesis.speak(silent);
    }
  } catch {
    // no speech synthesis
  }
  try {
    const ctx = new AudioContext();
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, 1, 22050);
    source.connect(ctx.destination);
    source.start();
    void ctx.resume().catch(() => undefined);
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 1000);
  } catch {
    // no Web Audio
  }
}
