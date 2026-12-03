import type { StreamStatus, Tile } from '../shared/types';
import type { Rect } from './layout';
import { LiveInfoService, type JsonFetcher } from './live';

interface StreamEntry {
  channelId: string;
  rect: Rect | null;
  sleeping: boolean;
  pinned: boolean;
  seq: number;
}

interface TileContext {
  origin: { x: number; y: number };
  mainChannel: string | null;
  audioChannel: string | null;
  focusLayout: boolean;
  showAudioRing: boolean;
  qualityPenalty: number;
  maxQuality: number;
  volume: number;
}

export class StreamManager {
  private entries = new Map<string, StreamEntry>();
  private live: LiveInfoService;

  constructor(
    fetchJson: JsonFetcher,
    private onChange: () => void,
  ) {
    this.live = new LiveInfoService(fetchJson, () => this.onChange());
  }

  stop(): void {
    this.live.stop();
  }

  sync(channelIds: string[]): void {
    const keep = new Set(channelIds);
    for (const id of [...this.entries.keys()]) if (!keep.has(id)) this.entries.delete(id);
    for (const channelId of channelIds) {
      if (!this.entries.has(channelId)) {
        this.entries.set(channelId, { channelId, rect: null, sleeping: false, pinned: false, seq: 0 });
      }
    }
    this.live.track(channelIds);
  }

  layout(channelIds: string[], rects: Rect[]): void {
    channelIds.forEach((id, i) => {
      const entry = this.entries.get(id);
      if (entry) entry.rect = rects[i] ?? null;
    });
  }

  info(channelId: string) {
    const entry = this.entries.get(channelId);
    const live = this.live.get(channelId);
    return {
      name: live?.name ?? null,
      title: live?.title ?? null,
      viewers: live?.viewers ?? null,
      status: entry ? this.statusOf(entry) : ('loading' as const),
    };
  }

  tiles(order: string[], ctx: TileContext): Tile[] {
    const tiles: Tile[] = [];
    for (const channelId of order) {
      const entry = this.entries.get(channelId);
      if (!entry?.rect) continue;
      const live = this.live.get(channelId);
      const status = this.statusOf(entry);
      const isMain = channelId === ctx.mainChannel;
      tiles.push({
        channelId,
        x: entry.rect.x - ctx.origin.x,
        y: entry.rect.y - ctx.origin.y,
        width: entry.rect.width,
        height: entry.rect.height,
        name: live?.name ?? null,
        status,
        url: status === 'live' ? live!.url : null,
        seq: entry.seq,
        muted: channelId !== ctx.audioChannel,
        volume: ctx.volume,
        isMain,
        audible: ctx.showAudioRing && channelId === ctx.audioChannel,
        promoteOnClick: ctx.focusLayout && !isMain,
        qualityPenalty: isMain ? 0 : ctx.qualityPenalty,
        maxQuality: ctx.maxQuality,
      });
    }
    return tiles;
  }

  reload(channelId: string): void {
    const entry = this.entries.get(channelId);
    if (!entry) return;
    if (entry.sleeping) return this.wake(channelId);
    entry.seq++;
    this.live.refresh(channelId);
    this.onChange();
  }

  refreshAll(): void {
    this.live.refreshAll();
  }

  playerProblem(channelId: string): void {
    if (!this.entries.has(channelId)) return;
    this.live.refresh(channelId);
  }

  wake(channelId: string): void {
    const entry = this.entries.get(channelId);
    if (!entry?.sleeping) return;
    entry.sleeping = false;
    entry.pinned = true;
    this.onChange();
  }

  sleepOne(protect: Set<string>, order: string[]): void {
    const target = this.pick(
      order,
      (e) => !e.sleeping && !e.pinned && !protect.has(e.channelId) && this.live.get(e.channelId)?.state === 'live',
      -1,
    );
    if (target) this.setSleeping(target, true);
  }

  wakeOne(order: string[]): boolean {
    const target = this.pick(order, (e) => e.sleeping, 1);
    if (target) this.setSleeping(target, false);
    return !!target;
  }

  private pick(order: string[], match: (e: StreamEntry) => boolean, dir: 1 | -1): StreamEntry | undefined {
    const rank = (e: StreamEntry) => order.indexOf(e.channelId);
    return [...this.entries.values()]
      .filter((e) => e.rect && match(e))
      .sort((a, b) => dir * (area(b) - area(a)) || dir * (rank(a) - rank(b)))[0];
  }

  private setSleeping(entry: StreamEntry, sleeping: boolean): void {
    entry.sleeping = sleeping;
    this.onChange();
  }

  sleepingCount(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.sleeping) n++;
    return n;
  }

  private statusOf(entry: StreamEntry): StreamStatus {
    const live = this.live.get(entry.channelId);
    if (!live) return 'loading';
    if (live.state === 'live' && entry.sleeping) return 'sleeping';
    return live.state;
  }
}

const area = (e: StreamEntry) => (e.rect ? e.rect.width * e.rect.height : 0);
