/**
 * Procedural Arabian/fairytale Web Audio synthesizer + reliable decoded Web Audio MP3 voice system.
 */
export class ProceduralAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private ambientTimer: number | null = null;
  private voiceEl: HTMLAudioElement | null = null;
  private voiceSource: AudioBufferSourceNode | null = null;
  private voiceBuffers = new Map<string, AudioBuffer>();
  private voiceInflight = new Map<string, Promise<AudioBuffer | null>>();
  private voiceToken = 0;
  private voiceActive = false;

  constructor() {
    const autoUnlock = () => {
      if (!this.muted) this.unlock();
    };
    window.addEventListener('pointerdown', autoUnlock, { passive: true });
    window.addEventListener('touchstart', autoUnlock, { passive: true });
    window.addEventListener('keydown', autoUnlock, { passive: true });
  }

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
    this.voiceToken += 1;
    if (this.voiceSource) {
      try {
        this.voiceSource.onended = null;
        this.voiceSource.stop();
        this.voiceSource.disconnect();
      } catch {
        // Ignore already-stopped source
      }
      this.voiceSource = null;
    }
    if (this.voiceEl) {
      this.voiceEl.pause();
      this.voiceEl.src = '';
      this.voiceEl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore speech synthesis errors
      }
    }
    this.voiceActive = false;
  }

  private async loadVoiceBuffer(voiceId: string): Promise<AudioBuffer | null> {
    const hit = this.voiceBuffers.get(voiceId);
    if (hit) return hit;
    const inflight = this.voiceInflight.get(voiceId);
    if (inflight) return inflight;

    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        if (!this.ctx) this.unlock();
        const ctx = this.ctx;
        if (!ctx) return null;
        const resp = await fetch(`./audio/voices/${voiceId}.mp3`);
        if (!resp.ok) return null;
        const arr = await resp.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.voiceBuffers.set(voiceId, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.voiceInflight.delete(voiceId);
      }
    })();

    this.voiceInflight.set(voiceId, promise);
    return promise;
  }

  public playVoice(voiceId: string, fallbackText?: string): void {
    this.stopVoice();
    if (this.muted || (!voiceId && !fallbackText)) return;
    this.unlock();
    const token = this.voiceToken;

    const playFallbackElementOrTTS = () => {
      if (this.muted || token !== this.voiceToken) return;
      if (voiceId) {
        try {
          const el = new Audio(`./audio/voices/${voiceId}.mp3`);
          el.volume = 0.96;
          this.voiceEl = el;
          this.voiceActive = true;
          const done = () => {
            if (this.voiceEl === el) {
              this.voiceActive = false;
              this.voiceEl = null;
            }
          };
          el.addEventListener('ended', done, { once: true });
          el.addEventListener('error', () => {
            done();
            this.speakFallbackText(fallbackText, token);
          }, { once: true });
          void el.play().catch(() => {
            done();
            this.speakFallbackText(fallbackText, token);
          });
          return;
        } catch {
          // Fall through to speech synthesis
        }
      }
      this.speakFallbackText(fallbackText, token);
    };

    if (voiceId && this.ctx) {
      void this.loadVoiceBuffer(voiceId).then(async (buf) => {
        if (this.muted || token !== this.voiceToken) return;
        const ctx = this.ctx;
        if (!ctx || !buf) {
          playFallbackElementOrTTS();
          return;
        }
        if (ctx.state === 'suspended') {
          try {
            await ctx.resume();
          } catch {
            // Ignore resume error
          }
        }
        if (this.muted || token !== this.voiceToken) return;
        try {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          const gain = ctx.createGain();
          gain.gain.value = 0.98;
          src.connect(gain);
          gain.connect(ctx.destination);
          this.voiceSource = src;
          this.voiceActive = true;
          src.onended = () => {
            if (this.voiceSource === src) {
              this.voiceSource = null;
              this.voiceActive = false;
            }
          };
          src.start(0);
        } catch {
          playFallbackElementOrTTS();
        }
      });
      return;
    }

    playFallbackElementOrTTS();
  }

  private speakFallbackText(text: string | undefined, token: number): void {
    if (!text || this.muted || token !== this.voiceToken) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const clean = text.replace(/[✦✧✔●\[\]【】「」"]/g, '').trim();
      if (!clean) return;
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = 'zh-CN';
      utter.rate = 1.04;
      utter.volume = 0.85;
      this.voiceActive = true;
      utter.onend = () => {
        if (token === this.voiceToken) this.voiceActive = false;
      };
      utter.onerror = () => {
        if (token === this.voiceToken) this.voiceActive = false;
      };
      window.speechSynthesis.speak(utter);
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

  public playSwordSlash(comboStep = 1): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const base = comboStep === 3 ? 620 : comboStep === 2 ? 520 : 440;
    this.playSweep(base * 1.4, base * 0.45, 'triangle', 0.09, 0.16);
    this.playTone(base * 1.5, 'sine', 0.05, 0.18);
  }

  public playPunchImpact(heavy = false): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    this.playSweep(heavy ? 185 : 145, 48, 'sine', heavy ? 0.16 : 0.12, 0.14);
    this.playTone(heavy ? 320 : 240, 'triangle', 0.06, 0.08);
  }

  public playMagicCast(nova = false): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const notes = nova ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 880, 1174.66];
    notes.forEach((f, idx) => {
      window.setTimeout(() => this.playTone(f, 'sine', nova ? 0.085 : 0.06, 0.34), idx * 45);
    });
  }

  public playEnemyHit(crit = false): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    this.playSweep(crit ? 260 : 190, 62, 'sawtooth', crit ? 0.12 : 0.085, 0.11);
    if (crit) {
      window.setTimeout(() => this.playTone(880, 'sine', 0.07, 0.18), 30);
    }
  }

  public playPlayerHurt(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    this.playSweep(180, 72, 'sawtooth', 0.13, 0.24);
  }

  public playVictoryFanfare(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    [392.0, 493.88, 587.33, 783.99, 987.77].forEach((f, i) => {
      window.setTimeout(() => this.playTone(f, 'triangle', 0.09, 0.55), i * 80);
    });
  }

  public playTelegraphAlert(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    this.playTone(880, 'triangle', 0.075, 0.14);
    window.setTimeout(() => this.playTone(1174.66, 'triangle', 0.08, 0.16), 70);
  }

  public playDisengageRelief(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    this.playTone(523.25, 'sine', 0.055, 0.28);
    window.setTimeout(() => this.playTone(659.25, 'sine', 0.055, 0.36), 110);
  }

  private playSweep(startFreq: number, endFreq: number, type: OscillatorType, gainPeak: number, duration: number): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.04);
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
