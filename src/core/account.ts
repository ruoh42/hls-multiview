import { ACCOUNT_FEEDS, type AccountFeed, type FeedStatus } from '../shared/types';
import { isChannelId } from './channel';
import type { JsonFetcher } from './live';

const FEED_URLS: Record<AccountFeed, string[]> = {
  following: ['https://api.chzzk.naver.com/service/v1/channels/followings?page=0&size=505&sortType=FOLLOW'],
  subscribed: [
    'https://api.chzzk.naver.com/commercial/v1/subscribe/channels',
    'https://api.chzzk.naver.com/commercial/v1/subscribe/channels?page=0&size=100',
  ],
};

const POLL_MS = 60_000;
const MIN_REFETCH_MS = 15_000;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const sub = (o: Obj, key: string): Obj | undefined => (isObj(o[key]) ? (o[key] as Obj) : undefined);

function channelOf(item: Obj): string | null {
  const id = item.channelId ?? sub(item, 'channel')?.channelId;
  return typeof id === 'string' && isChannelId(id) ? id.toLowerCase() : null;
}

function findList(v: unknown, depth = 0): Obj[] | null {
  if (depth > 4) return null;
  if (Array.isArray(v)) {
    const items = v.filter(isObj);
    return items.some((x) => channelOf(x)) ? items : null;
  }
  if (isObj(v)) {
    for (const value of Object.values(v)) {
      const found = findList(value, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function liveFlag(item: Obj): boolean | undefined {
  for (const v of [sub(item, 'streamer')?.openLive, sub(item, 'channel')?.openLive, item.openLive]) {
    if (typeof v === 'boolean') return v;
  }
  return undefined;
}

const viewers = (item: Obj): number => {
  const n = sub(item, 'liveInfo')?.concurrentUserCount;
  return typeof n === 'number' ? n : 0;
};

export function parseFeed(feed: AccountFeed, body: unknown): string[] {
  const items = findList(isObj(body) ? body.content : null) ?? [];
  let picked = items;
  if (feed === 'following') {
    const flags = items.map(liveFlag);
    if (flags.some((f) => f !== undefined)) picked = items.filter((_, i) => flags[i] === true);
    else if (items.length) console.warn('[account] 팔로잉 응답에서 방송 상태를 찾지 못해 전체를 표시합니다', Object.keys(items[0]));
    picked = [...picked].sort((a, b) => viewers(b) - viewers(a));
  }
  return [...new Set(picked.map(channelOf).filter((id): id is string => id !== null))];
}

export class AccountFeeds {
  readonly status: Record<AccountFeed, FeedStatus> = { following: 'idle', subscribed: 'idle' };
  private loggedIn = false;
  private lastFetch: Record<AccountFeed, number> = { following: 0, subscribed: 0 };
  private inFlight = new Set<AccountFeed>();
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private fetchJson: JsonFetcher,
    private onFeed: (feed: AccountFeed, channelIds: string[]) => void,
    private onStatus: () => void,
  ) {}

  setLoggedIn(loggedIn: boolean): void {
    if (loggedIn === this.loggedIn) return;
    this.loggedIn = loggedIn;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const feed of ACCOUNT_FEEDS) {
      this.lastFetch[feed] = 0;
      if (!loggedIn) {
        this.status[feed] = 'idle';
        this.onFeed(feed, []);
      }
    }
    if (loggedIn) {
      this.refreshAll();
      this.timer = setInterval(() => this.refreshAll(), POLL_MS);
    }
    this.onStatus();
  }

  refreshIfStale(feed: AccountFeed): void {
    if (Date.now() - this.lastFetch[feed] >= MIN_REFETCH_MS) this.refresh(feed);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private refreshAll(): void {
    for (const feed of ACCOUNT_FEEDS) this.refresh(feed);
  }

  private refresh(feed: AccountFeed): void {
    if (!this.loggedIn || this.inFlight.has(feed)) return;
    this.inFlight.add(feed);
    this.lastFetch[feed] = Date.now();
    if (this.status[feed] !== 'ready') {
      this.status[feed] = 'loading';
      this.onStatus();
    }
    void this.load(feed).finally(() => this.inFlight.delete(feed));
  }

  private async load(feed: AccountFeed): Promise<void> {
    let lastErr: unknown = null;
    for (const url of FEED_URLS[feed]) {
      try {
        const ids = parseFeed(feed, await this.fetchJson(url));
        if (!this.loggedIn) return;
        this.status[feed] = 'ready';
        this.onFeed(feed, ids);
        this.onStatus();
        return;
      } catch (err) {
        lastErr = err;
      }
    }
    console.warn('[account] 목록 조회 실패', feed, String(lastErr));
    if (!this.loggedIn) return;
    if (this.status[feed] !== 'ready') {
      this.status[feed] = 'error';
      this.onStatus();
    }
  }
}
