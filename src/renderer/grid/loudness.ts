const TARGET_DB = -20;
const MAX_BOOST_DB = 12;
const MAX_CUT_DB = -20;
const GATE_POWER = 10 ** (-50 / 10);
const TICK_MS = 100;
const SETTLE_BLOCKS = 40;
const GAIN_SMOOTH_S = 0.5;
const MUTE_SMOOTH_S = 0.02;

const dbToGain = (db: number) => 10 ** (db / 20);
const powerToDb = (p: number) => 10 * Math.log10(p);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

let ctx: AudioContext | null = null;
let timer = 0;
const active = new Set<Leveler>();

function audioContext(): AudioContext {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tickAll(): void {
  for (const leveler of active) leveler.tick();
}

export class Leveler {
  private readonly nodes: AudioNode[];
  private readonly analyser: AnalyserNode;
  private readonly level: GainNode;
  private readonly output: GainNode;
  private readonly buf: Float32Array<ArrayBuffer>;
  private power = 0;
  private blocks = 0;
  private enabled = true;
  private muted = true;

  constructor(media: HTMLMediaElement) {
    const ac = audioContext();
    const source = ac.createMediaElementSource(media);
    const highpass = new BiquadFilterNode(ac, { type: 'highpass', frequency: 38 });
    const shelf = new BiquadFilterNode(ac, { type: 'highshelf', frequency: 1680, gain: 4 });
    this.analyser = new AnalyserNode(ac, { fftSize: 4096 });
    this.level = new GainNode(ac);
    const limiter = new DynamicsCompressorNode(ac, { threshold: -1, knee: 0, ratio: 20, attack: 0.002, release: 0.1 });
    this.output = new GainNode(ac, { gain: 0 });

    source.connect(highpass).connect(shelf).connect(this.analyser);
    source.connect(this.level).connect(limiter).connect(this.output).connect(ac.destination);
    this.nodes = [source, highpass, shelf, this.analyser, this.level, limiter, this.output];
    this.buf = new Float32Array(this.analyser.fftSize);

    active.add(this);
    timer ||= window.setInterval(tickAll, TICK_MS);
  }

  setMuted(muted: boolean): void {
    if (muted === this.muted) return;
    this.muted = muted;
    this.output.gain.setTargetAtTime(muted ? 0 : 1, this.output.context.currentTime, MUTE_SMOOTH_S);
  }

  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.applyGain();
  }

  tick(): void {
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (const s of this.buf) sum += s * s;
    const power = sum / this.buf.length;
    if (power < GATE_POWER) return;
    this.blocks++;
    this.power += (power - this.power) / Math.min(this.blocks, SETTLE_BLOCKS);
    this.applyGain();
  }

  dispose(): void {
    for (const node of this.nodes) node.disconnect();
    active.delete(this);
    if (active.size === 0) {
      clearInterval(timer);
      timer = 0;
    }
  }

  private applyGain(): void {
    const db = this.enabled && this.blocks > 0 ? clamp(TARGET_DB - powerToDb(this.power), MAX_CUT_DB, MAX_BOOST_DB) : 0;
    this.level.gain.setTargetAtTime(dbToGain(db), this.level.context.currentTime, GAIN_SMOOTH_S);
  }
}
