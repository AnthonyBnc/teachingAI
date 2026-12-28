// Measures the loudness of <audio> elements, so lips follow the real voice.
export class LoudnessMeter {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private samples: Float32Array<ArrayBuffer> | null = null;

  /** 0..1 */
  level(): number {
    if (!this.analyser || !this.samples) return 0;
    this.analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (let i = 0; i < this.samples.length; i++) sum += this.samples[i] * this.samples[i];
    const rms = Math.sqrt(sum / this.samples.length);
    // Speech RMS is roughly 0.02 (quiet) to 0.25 (loud).
    return Math.min(1, Math.max(0, (rms - 0.01) * 5));
  }

  /** Routes the audio through an analyser for lip sync, when Web Audio is allowed to run. */
  async connect(audio: HTMLAudioElement) {
    try {
      if (!this.ctx) {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        this.ctx = new Ctx();
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 1024;
        this.samples = new Float32Array(this.analyser.fftSize);
        this.analyser.connect(this.ctx.destination);
      }
      if (this.ctx.state !== "running") {
        // A suspended context would silence the audio routed through it: only connect once it runs.
        const ctx: AudioContext = this.ctx;
        await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 300))]);
        if ((ctx.state as AudioContextState) !== "running") return;
      }
      this.ctx.createMediaElementSource(audio).connect(this.analyser!);
    } catch {
      /* play the element directly; lips then follow the text */
    }
  }
}
