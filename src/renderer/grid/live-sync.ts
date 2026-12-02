import Hls from 'hls.js';

export const HLS_CONFIG = {
  enableWorker: false,
  maxBufferLength: 6,
  maxMaxBufferLength: 10,
  backBufferLength: 0,
  lowLatencyMode: true,
  startFragPrefetch: true,
  liveSyncDuration: 2,
  maxLiveSyncPlaybackRate: 1,
} as const;

const CATCH_UP = { rate: 1.03, minBuffer: 2, maxBuffer: 4, liveRange: 20, holdMs: 3000 } as const;

const HEALTH = {
  windowMs: 30_000,
  loadFactor: 3,
  loadFactorBufferLow: 2,
  loadFactorAfterStall: 1.5,
  bufferLow: 1,
  minSamples: 5,
  maxStalls: 3,
} as const;

interface LevelEma {
  samples: number;
  sn: number | string | null;
  parts: Map<number, { ema: number; count: number }>;
}

export function attachLiveCatchUp(hls: Hls, video: HTMLVideoElement): void {
  let changedAt = 0;
  let skipUntil = 0;
  let stalls: number[] = [];
  const emas = new Map<number, LevelEma>();

  const forwardBuffer = () => {
    const { buffered, currentTime } = video;
    return buffered.length ? buffered.end(buffered.length - 1) - currentTime : 0;
  };

  const setRate = (rate: number) => {
    video.playbackRate = rate;
    changedAt = performance.now();
  };

  video.addEventListener('timeupdate', () => {
    if (video.paused || video.seeking) return;
    const now = performance.now();
    const catchingUp = video.playbackRate === CATCH_UP.rate;
    const { seekable } = video;
    const inLiveRange = seekable.length === 0 || seekable.end(seekable.length - 1) - video.currentTime < CATCH_UP.liveRange;
    if (now < skipUntil || !inLiveRange) {
      if (catchingUp) setRate(1);
      return;
    }
    if (now - changedAt <= CATCH_UP.holdMs) return;
    const buffer = forwardBuffer();
    if (!catchingUp && buffer > CATCH_UP.maxBuffer) setRate(CATCH_UP.rate);
    else if (catchingUp && buffer <= CATCH_UP.minBuffer) setRate(1);
  });

  hls.on(Hls.Events.ERROR, (_e, data) => {
    if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) stalls.push(performance.now());
  });

  hls.on(Hls.Events.FRAG_LOADED, (_e, { frag, part }) => {
    const now = performance.now();
    stalls = stalls.filter((t) => now - t < HEALTH.windowMs);
    const { loading } = (part ?? frag).stats;
    const loadTime = loading.end - loading.start;
    const buffer = forwardBuffer();
    const partIndex = part?.index ?? 0;

    const factor =
      stalls.length > 0 ? HEALTH.loadFactorAfterStall : buffer < HEALTH.bufferLow ? HEALTH.loadFactorBufferLow : HEALTH.loadFactor;

    let level = emas.get(frag.level);
    if (!level) emas.set(frag.level, (level = { samples: 0, sn: null, parts: new Map() }));
    let entry = level.parts.get(partIndex);
    if (!entry) level.parts.set(partIndex, (entry = { ema: 0, count: 0 }));
    const alpha = buffer < HEALTH.bufferLow ? 0.4 : 0.2;
    entry.ema = entry.count === 0 ? loadTime : alpha * loadTime + (1 - alpha) * entry.ema;
    entry.count++;
    if (partIndex === 0 && frag.sn !== 'initSegment' && frag.sn !== level.sn) {
      level.sn = frag.sn;
      level.samples++;
    }

    const slow = level.samples >= HEALTH.minSamples && loadTime >= entry.ema * factor;
    if (slow || stalls.length > HEALTH.maxStalls) skipUntil = now + HEALTH.windowMs;
  });
}
