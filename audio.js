/* ============================================================================
   LegalTech — Procedural Web Audio Engine (Zero external MP3s)
   Classy, tactile game-feel sounds: wax stamp, coin chime, tick, fanfare, pop
   ============================================================================ */
(function () {
  let ctx = null;
  let enabled = true;

  function ensureContext() {
    if (!enabled) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone(freq, duration, type, volume, delay, freqEnd) {
    const c = ensureContext();
    if (!c) return;
    const now = c.currentTime + (delay || 0);
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume || 0.08, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playNoiseBurst(duration, volume, delay) {
    const c = ensureContext();
    if (!c) return;
    const sampleCount = Math.floor(c.sampleRate * duration);
    const buffer = c.createBuffer(1, sampleCount, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.28));
    }
    const src = c.createBufferSource();
    src.buffer = buffer;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 900;
    const gain = c.createGain();
    const now = c.currentTime + (delay || 0);
    gain.gain.setValueAtTime(volume || 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(c.destination);
    src.start(now);
  }

  window.LexAudio = {
    setEnabled(val) {
      enabled = !!val;
    },
    isEnabled() {
      return enabled;
    },
    // Soft tactile click for checklist / tabs
    tick() {
      playTone(620, 0.045, "triangle", 0.045, 0, 380);
    },
    // Subtle pop when creating/saving an item
    pop() {
      playTone(420, 0.09, "sine", 0.06, 0, 680);
    },
    // Satisfying wax-seal stamp thump + crisp harmonic ring
    stamp() {
      playTone(135, 0.16, "sine", 0.16, 0, 52);
      playNoiseBurst(0.11, 0.09, 0);
      playTone(587.33, 0.22, "triangle", 0.055, 0.09); // D5
      playTone(880, 0.34, "sine", 0.05, 0.15); // A5
    },
    // Warm golden chime when paid / honorarios marked
    coin() {
      playTone(987.77, 0.14, "sine", 0.06, 0); // B5
      playTone(1318.51, 0.36, "sine", 0.065, 0.075); // E6
    },
    // Classy triad chord for goal reached / badge unlocked
    fanfare() {
      playTone(523.25, 0.35, "triangle", 0.06, 0);    // C5
      playTone(659.25, 0.38, "triangle", 0.055, 0.08); // E5
      playTone(783.99, 0.42, "triangle", 0.055, 0.16); // G5
      playTone(1046.5, 0.65, "sine", 0.07, 0.24);      // C6
    },
    // Soft undo / delete tone
    softDown() {
      playTone(360, 0.12, "sine", 0.05, 0, 220);
    }
  };
})();
