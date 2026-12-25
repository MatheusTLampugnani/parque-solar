class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private pathPitchStep = 0;
  private musicStarted = false;
  private musicTimer: number | null = null;
  private musicGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;
  private busContext: AudioContext | null = null;
  private musicStep = 0;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    // iOS/Safari pode fechar ou interromper o contexto (ligação, troca de
    // app, rota de áudio). Contexto closed/interrupted nunca volta sozinho:
    // descarta os nós antigos e recria, senão o jogo fica mudo até recarregar.
    const state = this.ctx?.state as string | undefined;
    if (this.ctx && (state === 'closed' || state === 'interrupted')) {
      const old = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      this.masterCompressor = null;
      this.musicGain = null;
      this.musicFilter = null;
      this.busContext = null;
      old.close().catch(() => {});
    }
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Cadeia master única: música e SFX passam por masterGain -> compressor
   * -> destination. O compressor segura picos quando vários sons tocam
   * juntos (construir + moeda + nível) sem distorcer.
   */
  private ensureMasterBus(ctx: AudioContext): GainNode {
    if (this.busContext !== ctx || !this.masterGain || !this.masterCompressor) {
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 24;
      compressor.ratio.value = 8;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.24;
      compressor.connect(ctx.destination);

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.9;
      master.connect(compressor);

      this.masterCompressor = compressor;
      this.masterGain = master;
      this.busContext = ctx;
      // Nós de música do contexto anterior não servem mais.
      this.musicGain = null;
      this.musicFilter = null;
    }
    return this.masterGain;
  }

  private sfxDestination(ctx: AudioContext): AudioNode {
    return this.ensureMasterBus(ctx);
  }

  private ensureMusicBus(ctx: AudioContext): GainNode {
    if (!this.musicGain || !this.musicFilter) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1150;
      filter.Q.value = 0.7;

      const gain = ctx.createGain();
      gain.gain.value = this.muted ? 0 : 0.75;

      filter.connect(gain);
      gain.connect(this.ensureMasterBus(ctx));
      this.musicFilter = filter;
      this.musicGain = gain;
    }
    return this.musicFilter as unknown as GainNode;
  }

  public startMusic(): void {
    if (typeof window === 'undefined') return;
    this.musicStarted = true;
    if (this.muted) return;

    const ctx = this.ensureContext();
    if (!ctx) return;
    this.ensureMusicBus(ctx);

    if (this.musicGain) {
      this.musicGain.gain.setTargetAtTime(0.75, ctx.currentTime, 0.25);
    }

    if (this.musicTimer !== null) return;

    // Gentle 4-chord sunny park progression (C -> Fmaj7 -> Am7 -> G6), 8 steps per chord
    const chords: number[][] = [
      [261.63, 329.63, 392.0], // C4, E4, G4
      [174.61, 261.63, 329.63], // F3, C4, E4
      [220.0, 261.63, 329.63], // A3, C4, E4
      [196.0, 246.94, 329.63], // G3, B3, E4
    ];
    // Delicate pentatonic melody pattern (null = peaceful rest)
    const melodyPattern: Array<number | null> = [
      523.25, null, 659.25, 587.33, null, 523.25, 392.0, null,
      440.0, null, 523.25, null, 659.25, 587.33, null, null,
      523.25, 659.25, null, 783.99, null, 659.25, 523.25, null,
      587.33, null, 493.88, null, 392.0, null, null, null,
    ];

    const tick = () => {
      if (!this.musicStarted || this.muted || (typeof document !== 'undefined' && document.hidden)) {
        return;
      }
      const c = this.ensureContext();
      if (!c || c.state !== 'running') return;
      this.ensureMusicBus(c);
      if (!this.musicFilter) return;

      const now = c.currentTime;
      const step = this.musicStep % 32;

      // Play warm pad chord at the start of each 8-step bar
      if (step % 8 === 0) {
        const chord = chords[Math.floor(step / 8) % chords.length];
        for (const freq of chord) {
          const osc = c.createOscillator();
          const gain = c.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.linearRampToValueAtTime(0.022, now + 0.7);
          gain.gain.exponentialRampToValueAtTime(0.0008, now + 4.4);
          osc.connect(gain);
          gain.connect(this.musicFilter);
          osc.start(now);
          osc.stop(now + 4.5);
        }
      }

      // Soft marimba-like melody note
      const noteFreq = melodyPattern[step];
      if (noteFreq) {
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(noteFreq, now);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.028, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + 1.05);
        osc.connect(gain);
        gain.connect(this.musicFilter);
        osc.start(now);
        osc.stop(now + 1.1);
      }

      this.musicStep = (this.musicStep + 1) % 32;
    };

    tick();
    this.musicTimer = window.setInterval(tick, 620);
  }

  public stopMusic(): void {
    this.musicStarted = false;
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.ctx && this.ctx.state !== 'closed' && this.musicGain) {
      try {
        this.musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
      } catch {
        /* contexto encerrando: nada a silenciar */
      }
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      if (this.ctx && this.ctx.state !== 'closed') {
        try {
          this.masterGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
          this.musicGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
        } catch {
          /* contexto encerrando */
        }
      }
      return;
    }
    // Desmutar precisa retomar de verdade: recria contexto morto, religa o
    // master e volta a música se ela estava tocando antes do mute.
    const ctx = this.ensureContext();
    if (ctx) {
      const master = this.ensureMasterBus(ctx);
      master.gain.setTargetAtTime(0.9, ctx.currentTime, 0.1);
      if (this.musicStarted) {
        this.startMusic();
      }
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.playClick();
    }
    return this.muted;
  }

  public playClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.045);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.sfxDestination(ctx));
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playPlacePath(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pentatonic = [261.63, 293.66, 329.63, 392.0, 440.0];
    const freq = pentatonic[this.pathPitchStep % pentatonic.length];
    this.pathPitchStep++;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + 0.06);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.sfxDestination(ctx));
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playBuildStructure(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [392.0, 493.88, 587.33]; // G4, B4, D5 cheerful triad
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + idx * 0.055;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain);
      gain.connect(this.sfxDestination(ctx));
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  public playDemolish(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.14);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.sfxDestination(ctx));
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playCoin(): void {
    // Disabled: frequent high-pitched coin chime during park simulation
  }

  public playLevelUp(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + idx * 0.085;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain);
      gain.connect(this.sfxDestination(ctx));
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playError(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.setValueAtTime(130, now + 0.06);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.sfxDestination(ctx));
    osc.start(now);
    osc.stop(now + 0.15);
  }
}

export const sound = new SoundEngine();
