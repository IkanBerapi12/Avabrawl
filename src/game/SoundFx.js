class SoundFxManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  unlock() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  playTone(freqStart, freqEnd, duration, type = 'sine', gainVal = 0.12) {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd), now + duration);

    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playHit(heavy = false) {
    if (heavy) {
      this.playTone(190, 48, 0.18, 'sawtooth', 0.2);
    } else {
      this.playTone(260, 90, 0.09, 'triangle', 0.14);
    }
  }

  playWallBounce() {
    this.playTone(140, 32, 0.28, 'square', 0.22);
  }

  playDash() {
    this.playTone(320, 680, 0.12, 'sine', 0.09);
  }

  playEvade() {
    this.playTone(540, 220, 0.16, 'triangle', 0.12);
  }

  playGuardBreak() {
    this.playTone(440, 65, 0.35, 'sawtooth', 0.22);
  }

  playElementSkill(elementId) {
    if (elementId === 'fire') this.playTone(240, 95, 0.22, 'sawtooth', 0.14);
    else if (elementId === 'water') this.playTone(580, 310, 0.18, 'sine', 0.12);
    else if (elementId === 'earth') this.playTone(115, 38, 0.26, 'square', 0.18);
    else if (elementId === 'wind') this.playTone(420, 860, 0.2, 'triangle', 0.11);
  }

  playKO() {
    this.playTone(330, 82, 0.55, 'sawtooth', 0.24);
  }
}

export const soundFx = new SoundFxManager();
