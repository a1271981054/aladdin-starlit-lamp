/**
 * Procedural Arabian/fairytale Web Audio synthesizer (zero external audio files required).
 */
export class ProceduralAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private ambientTimer: number | null = null;
  private voiceEl: HTMLAudioElement | null = null;
  private voiceActive = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopAmbient();
      this.stopVoice();
    }
    return this.muted;
  }

  public stopVoice(): void {
    if (this.voiceEl) {
      this.voiceEl.pause();
      this.voiceEl.src = '';
      this.voiceEl = null;
    }
    this.voiceActive = false;
  }

  public playVoice(voiceId: string): void {
    this.stopVoice();
    if (this.muted || !voiceId) return;
    try {
      const el = new Audio(`./audio/voices/${voiceId}.mp3`);
      el.volume = 0.95;
      this.voiceEl = el;
      this.voiceActive = true;
      const done = () => {
        if (this.voiceEl === el) {
          this.voiceActive = false;
          this.voiceEl = null;
        }
      };
      el.addEventListener('ended', done, { once: true });
      el.addEventListener('error', done, { once: true });
      void el.play().catch(done);
    } catch {
      this.voiceActive = false;
    }
  }

  public startAmbient(mode: 'warm' | 'mystic' | 'flight' | 'dawn'): void {
    this.stopAmbient();
    if (this.muted) return;

    // Hijaz / dreamy fairytale intervals in Hz
    const scales: Record<typeof mode, number[]> = {
      warm: [293.66, 311.13, 369.99, 392.0, 440.0, 466.16],
      mystic: [220.0, 233.08, 277.18, 293.66, 329.63, 392.0],
      flight: [261.63, 329.63, 392.0, 493.88, 523.25, 659.25],
      dawn: [293.66, 369.99, 440.0, 554.37, 587.33, 739.99]
    };

    const notes = scales[mode];
    let step = 0;
    this.ambientTimer = window.setInterval(() => {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const freq = notes[(step * 3 + Math.floor(Math.random() * 2)) % notes.length];
      step += 1;
      const duck = this.voiceActive ? 0.35 : 1.0;
      this.playTone(freq, mode === 'flight' ? 'sine' : 'triangle', 0.032 * duck, 1.45);
    }, mode === 'flight' ? 950 : 1250);
  }

  public stopAmbient(): void {
    if (this.ambientTimer !== null) {
      window.clearInterval(this.ambientTimer);
      this.ambientTimer = null;
    }
  }

  public playChime(pitchBoost = 0): void {
    if (this.muted || !this.ctx) return;
    const base = 523.25 + pitchBoost * 240;
    this.playTone(base, 'sine', 0.08, 0.35);
    window.setTimeout(() => this.playTone(base * 1.25, 'sine', 0.06, 0.4), 70);
  }

  public playSummon(): void {
    if (this.muted || !this.ctx) return;
    [329.63, 440.0, 554.37, 659.25, 880.0].forEach((freq, i) => {
      window.setTimeout(() => this.playTone(freq, 'triangle', 0.09, 0.9), i * 85);
    });
  }

  public playRumble(): void {
    if (this.muted || !this.ctx) return;
    this.playTone(74, 'sawtooth', 0.09, 0.55);
  }

  public playWindChime(): void {
    if (this.muted || !this.ctx) return;
    [1046.5, 1318.5, 1567.98, 2093.0, 2637.02].forEach((freq, i) => {
      window.setTimeout(() => this.playTone(freq, 'sine', 0.065, 0.95), i * 95);
    });
  }

  public playMirrorLock(): void {
    if (this.muted || !this.ctx) return;
    this.playTone(392.0, 'triangle', 0.09, 0.55);
    window.setTimeout(() => this.playTone(587.33, 'sine', 0.08, 0.8), 110);
  }

  private playTone(freq: number, type: OscillatorType, gainPeak: number, duration: number): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.05);
  }
}
