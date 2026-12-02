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

const CATCH_UP_RATE = 1.03;
const SLOW_DOWN_BUFFER = 2;
const SPEED_UP_BUFFER = 4;
const LIVE_RANGE = 20;
const HOLD_MS = 3000;
const UNHEALTHY_MS = 30_000;
const LOAD_FACTOR = 3;
const LOAD_FACTOR_BUFFER_LOW = 2;
const LOAD_FACTOR_AFTER_STALL = 1.5;
const BUFFER_LOW = 1;
const MIN_SAMPLES = 5;
const STALL_THRESHOLD = 3;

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
    const catchingUp = video.playbackRate === CATCH_UP_RATE;
    const { seekable } = video;
    const inLiveRange = seekable.length === 0 || seekable.end(seekable.length - 1) - video.currentTime < LIVE_RANGE;
    if (now < skipUntil || !inLiveRange) {
      if (catchingUp) setRate(1);
      return;
    }
    if (now - changedAt <= HOLD_MS) return;
    const buffer = forwardBuffer();
    if (!catchingUp && buffer > SPEED_UP_BUFFER) setRate(CATCH_UP_RATE);
    else if (catchingUp && buffer <= SLOW_DOWN_BUFFER) setRate(1);
  });

  hls.on(Hls.Events.ERROR, (_e, data) => {
    if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) stalls.push(performance.now());
  });

  hls.on(Hls.Events.FRAG_LOADED, (_e, { frag, part }) => {
    const now = performance.now();
    stalls = stalls.filter((t) => now - t < UNHEALTHY_MS);
    const { loading } = (part ?? frag).stats;
    const loadTime = loading.end - loading.start;
    const buffer = forwardBuffer();
    const partIndex = part?.index ?? 0;

    let factor = LOAD_FACTOR;
    if (buffer < BUFFER_LOW) factor = LOAD_FACTOR_BUFFER_LOW;
    if (stalls.length > 0) factor = LOAD_FACTOR_AFTER_STALL;

    let level = emas.get(frag.level);
    if (!level) emas.set(frag.level, (level = { samples: 0, sn: null, parts: new Map() }));
    let entry = level.parts.get(partIndex);
    if (!entry) level.parts.set(partIndex, (entry = { ema: 0, count: 0 }));
    const alpha = buffer < BUFFER_LOW ? 0.4 : 0.2;
    entry.ema = entry.count === 0 ? loadTime : alpha * loadTime + (1 - alpha) * entry.ema;
    entry.count++;
    if (partIndex === 0 && frag.sn !== 'initSegment' && frag.sn !== level.sn) {
      level.sn = frag.sn;
      level.samples++;
    }

    const slow = level.samples >= MIN_SAMPLES && loadTime >= entry.ema * factor;
    if (slow || stalls.length > STALL_THRESHOLD) skipUntil = now + UNHEALTHY_MS;
  });
}
