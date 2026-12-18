import { CHZZK_API } from '../shared/chzzk';
import { isObj, str, sub, type Obj } from '../shared/types';
import { isChannelId } from './channel';

export const SEARCH_QUERY_MAX = 50;
const RESULT_LIMIT = 8;

const VERIFIED_MARKS = {
  PARTNER: { url: 'https://ssl.pstatic.net/static/nng/glive/image/icon_partner_mark.png', label: '파트너 스트리머' },
  CHALLENGER: { url: 'https://ssl.pstatic.net/static/nng/glive/image/icon_challenger_mark.png', label: '챌린저 스트리머' },
  OFFICIAL: { url: 'https://ssl.pstatic.net/static/nng/glive/image/icon_official_mark.png', label: '공식 채널' },
} as const;

interface VerifiedMark {
  url: string;
  label: string;
}

export interface ChannelHit {
  channelId: string;
  name: string;
  imageUrl: string | null;
  mark: VerifiedMark | null;
  followers: number | null;
  liveTitle: string | null;
  live: boolean;
}

export const channelSearchUrl = (query: string) =>
  `${CHZZK_API}/service/v1/search/channels?${new URLSearchParams({
    keyword: query,
    offset: '0',
    size: String(RESULT_LIMIT),
    withFirstChannelContent: 'true',
  })}`;

const PHINF_HOST = /(^|[.-])phinf\.pstatic\.net$/;
const AVATAR_THUMB = 'm86_86';

function avatarUrl(v: unknown): string | null {
  const url = URL.parse(str(v) ?? '');
  if (url?.protocol !== 'https:') return null;
  if (!PHINF_HOST.test(url.hostname)) return null;
  return `${url.origin}${url.pathname}?type=${AVATAR_THUMB}`;
}

const markOf = (c: Obj): VerifiedMark | null =>
  c.verifiedMark === true && typeof c.verifiedMarkType === 'string' && Object.hasOwn(VERIFIED_MARKS, c.verifiedMarkType)
    ? VERIFIED_MARKS[c.verifiedMarkType as keyof typeof VERIFIED_MARKS]
    : null;

export function parseChannelSearch(body: unknown): ChannelHit[] {
  const data = isObj(body) ? sub(body, 'content')?.data : null;
  if (!Array.isArray(data)) return [];
  const hits: ChannelHit[] = [];
  for (const item of data) {
    if (!isObj(item)) continue;
    const c = sub(item, 'channel');
    const name = c && str(c.channelName);
    if (!c || !name || !isChannelId(c.channelId)) continue;
    const live = c.openLive === true;
    const content = sub(item, 'content');
    const liveInfo = content && sub(content, 'live');
    hits.push({
      channelId: c.channelId.toLowerCase(),
      name,
      imageUrl: avatarUrl(c.channelImageUrl),
      mark: markOf(c),
      followers: typeof c.followerCount === 'number' ? c.followerCount : null,
      liveTitle: live ? str(liveInfo?.liveTitle)?.trim() || null : null,
      live,
    });
  }
  return hits;
}

export function formatFollowers(n: number): string {
  if (n < 10_000) return n.toLocaleString('ko-KR');
  const man = n / 10_000;
  return `${man >= 100 ? Math.round(man) : man.toFixed(1).replace(/\.0$/, '')}만`;
}
