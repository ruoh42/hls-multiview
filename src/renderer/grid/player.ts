import Hls, { type ErrorData } from 'hls.js';
import type { UiCommand } from '../../shared/ipc';
import type { StreamStatus, Tile } from '../../shared/types';
import { attachLiveCatchUp, HLS_CONFIG } from './live-sync';

interface GridOptions {
  container: HTMLElement;
  empty: HTMLElement;
  send: (cmd: UiCommand) => void;
}

const TIERS = [144, 360, 480, 720, 1080];
const TIER_BREAKPOINTS = [170, 330, 520, 760];
const RETRY_BASE_MS = 2000;
const MAX_NETWORK_RETRIES = 3;
const MAX_MEDIA_RECOVERIES = 2;
const STALL_MS = 15_000;
const MAX_STALL_RESTARTS = 2;
const SNAPSHOT_MAX_WIDTH = 480;
const FRAME_REPORT_MS = 2000;

interface FrameCounts {
  dropped: number;
  total: number;
}

function tierFor(tileHeight: number, penalty: number, max: number): number {
  const found = TIER_BREAKPOINTS.findIndex((h) => tileHeight < h);
  const base = found === -1 ? TIERS.length - 1 : found;
  const tier = TIERS[Math.max(0, base - penalty)];
  return max > 0 ? Math.min(tier, max) : tier;
}

const MESSAGE: Partial<Record<StreamStatus, string>> = {
  loading: '불러오는 중…',
  offline: '방송 중이 아닙니다',
  restricted: '시청할 수 없는 방송입니다 (로그인 · 성인 인증 필요)',
  error: '방송 정보를 가져오지 못했습니다',
  sleeping: '클릭하여 다시 재생',
};

const setText = (el: HTMLElement, text: string) => {
  if (el.textContent !== text) el.textContent = text;
};

class TilePlayer {
  readonly el = document.createElement('div');
  private video: HTMLVideoElement | null = null;
  private hls: Hls | null = null;
  private message = document.createElement('div');
  private name = document.createElement('div');
  private tile!: Tile;
  private playingKey = '';
  private retries = 0;
  private mediaRecoveries = 0;
  private retryTimer = 0;
  private stallTimer = 0;
  private stallRestarts = 0;
  private frameBase: FrameCounts = { dropped: 0, total: 0 };

  constructor(
    tile: Tile,
    private opts: GridOptions,
  ) {
    this.el.className = 'tile';
    this.message.className = 'tile-message';
    this.name.className = 'tile-name';
    this.el.append(this.message, this.name);

    const send = opts.send;
    this.el.addEventListener('click', () => {
      const t = this.tile;
      if (t.status === 'sleeping') send({ type: 'stream', action: 'wake', channelId: t.channelId });
      else {
        if (t.promoteOnClick) send({ type: 'stream', action: 'promote', channelId: t.channelId });
        send({ type: 'select-chat', channelId: t.channelId, open: false });
      }
    });
    this.el.addEventListener('dblclick', () => send({ type: 'stream', action: 'toggle-single', channelId: this.tile.channelId }));
    this.el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      send({ type: 'stream', action: 'menu', channelId: this.tile.channelId });
    });
    this.update(tile);
  }

  update(tile: Tile): void {
    const prev = this.tile as Tile | undefined;
    this.tile = tile;
    if (!prev || prev.x !== tile.x || prev.y !== tile.y || prev.width !== tile.width || prev.height !== tile.height) {
      Object.assign(this.el.style, {
        left: `${tile.x}px`,
        top: `${tile.y}px`,
        width: `${tile.width}px`,
        height: `${tile.height}px`,
      });
    }
    if (prev?.status !== tile.status) this.el.dataset.status = tile.status;
    this.el.classList.toggle('is-main', tile.isMain);
    this.el.classList.toggle('audible', tile.audible);
    this.el.classList.toggle('is-tiny', tile.height < 80);
    setText(this.name, tile.name ?? '');

    const key = tile.status === 'live' && tile.url ? `${tile.url}#${tile.seq}` : '';
    if (key !== this.playingKey) {
      if (!key && prev?.status === 'live' && tile.status === 'sleeping') this.keepLastFrame();
      this.stop();
      if (key) this.start(tile.url!);
      this.playingKey = key;
    }
    if (tile.status !== 'sleeping') this.el.style.backgroundImage = '';

    setText(this.message, tile.status === 'live' ? '' : (MESSAGE[tile.status] ?? ''));
    this.applyAudio();
    this.applyQuality();
  }

  destroy(): void {
    this.stop();
    this.el.remove();
  }

  takeFrames(): FrameCounts | null {
    const video = this.video;
    if (!video) return null;
    const { droppedVideoFrames: dropped, totalVideoFrames: total } = video.getVideoPlaybackQuality();
    const base = this.frameBase;
    const reset = total < base.total || dropped < base.dropped;
    this.frameBase = { dropped, total };
    if (reset || video.paused || this.el.classList.contains('buffering')) return null;
    return { dropped: dropped - base.dropped, total: total - base.total };
  }

  private start(url: string): void {
    const video = document.createElement('video');
    video.autoplay = true;
    this.el.prepend(video);
    this.video = video;
    this.frameBase = { dropped: 0, total: 0 };
    this.applyAudio();
    this.el.classList.add('buffering');
    this.watchStall();
    video.addEventListener('playing', () => {
      this.el.classList.remove('buffering');
      clearTimeout(this.stallTimer);
      this.stallRestarts = 0;
    });
    video.addEventListener('waiting', () => {
      this.el.classList.add('buffering');
      this.watchStall();
    });

    const hls = new Hls(HLS_CONFIG);
    this.hls = hls;
    attachLiveCatchUp(hls, video);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      this.applyQuality(true);
      void video.play().catch(() => {});
    });
    hls.on(Hls.Events.FRAG_LOADED, () => {
      this.retries = 0;
    });
    hls.on(Hls.Events.ERROR, (_e, data) => this.onError(data));
    hls.loadSource(url);
    hls.attachMedia(video);
  }

  private watchStall(): void {
    clearTimeout(this.stallTimer);
    this.stallTimer = window.setTimeout(() => {
      if (!this.video || !this.tile.url) return;
      if (this.stallRestarts >= MAX_STALL_RESTARTS) {
        this.stallRestarts = 0;
        this.report();
        return;
      }
      this.stallRestarts++;
      const url = this.tile.url;
      this.stop();
      this.start(url);
    }, STALL_MS);
  }

  private stop(): void {
    clearTimeout(this.retryTimer);
    clearTimeout(this.stallTimer);
    this.hls?.destroy();
    this.hls = null;
    if (this.video) {
      this.video.removeAttribute('src');
      this.video.load();
      this.video.remove();
      this.video = null;
    }
    this.retries = 0;
    this.mediaRecoveries = 0;
    this.el.classList.remove('buffering');
  }

  private applyAudio(): void {
    const video = this.video;
    if (!video) return;
    video.muted = this.tile.muted;
    video.volume = this.tile.volume;
  }

  private applyQuality(initial = false): void {
    const hls = this.hls;
    if (!hls || hls.levels.length === 0) return;
    const want = tierFor(this.tile.height, this.tile.qualityPenalty, this.tile.maxQuality);
    let index = -1;
    hls.levels.forEach((level, i) => {
      if (level.height <= want && (index === -1 || level.height > hls.levels[index].height)) index = i;
    });
    if (index === -1) index = hls.levels.reduce((lo, l, i) => (l.height < hls.levels[lo].height ? i : lo), 0);
    if (initial) hls.currentLevel = index;
    else if (hls.nextLevel !== index && hls.currentLevel !== index) hls.nextLevel = index;
  }

  private onError(data: ErrorData): void {
    if (!data.fatal || !this.hls) return;
    const hls = this.hls;
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      const code = data.response?.code ?? 0;
      if (code === 403 || code === 404 || this.retries >= MAX_NETWORK_RETRIES) {
        this.report();
        return;
      }
      this.retries++;
      this.retryTimer = window.setTimeout(() => hls.startLoad(), RETRY_BASE_MS * 2 ** (this.retries - 1));
      return;
    }
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && this.mediaRecoveries < MAX_MEDIA_RECOVERIES) {
      if (this.mediaRecoveries++ > 0) hls.swapAudioCodec();
      hls.recoverMediaError();
      return;
    }
    this.report();
  }

  private report(): void {
    this.stop();
    this.playingKey = 'stopped';
    this.message.textContent = '다시 연결하는 중…';
    this.opts.send({ type: 'player-problem', channelId: this.tile.channelId });
  }

  private keepLastFrame(): void {
    const video = this.video;
    if (!video || !video.videoWidth) return;
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, SNAPSHOT_MAX_WIDTH / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
      this.el.style.backgroundImage = `url("${canvas.toDataURL('image/jpeg', 0.7)}")`;
    } catch {}
  }
}

export function mountGrid(opts: GridOptions): (tiles: Tile[]) => void {
  const players = new Map<string, TilePlayer>();

  setInterval(() => {
    const hidden = document.visibilityState === 'hidden';
    let dropped = 0;
    let total = 0;
    for (const player of players.values()) {
      const frames = player.takeFrames();
      if (!frames || hidden) continue;
      dropped += frames.dropped;
      total += frames.total;
    }
    if (total > 0) opts.send({ type: 'frame-stats', dropped, total });
  }, FRAME_REPORT_MS);

  return (tiles) => {
    const seen = new Set<string>();
    for (const tile of tiles) {
      seen.add(tile.channelId);
      const player = players.get(tile.channelId);
      if (player) player.update(tile);
      else {
        const p = new TilePlayer(tile, opts);
        players.set(tile.channelId, p);
        opts.container.append(p.el);
      }
    }
    for (const [id, player] of players) {
      if (!seen.has(id)) {
        player.destroy();
        players.delete(id);
      }
    }
    opts.empty.hidden = tiles.length > 0;
    opts.container.classList.toggle('framed', tiles.length > 1);
  };
}
