import { CHAT_KEEP_ALIVE_RANGE, includes, isObj, QUALITY_OPTIONS, THEME_OPTIONS, VOLUME_MAX, type Settings } from '../shared/types';

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const clampInt = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export const volumeGain = ({ volume, muted }: Pick<Settings, 'volume' | 'muted'>): number => (muted ? 0 : (volume / VOLUME_MAX) ** 2);

export function sanitizeSettings(s: unknown): Partial<Settings> {
  if (!isObj(s)) return {};
  const out: Partial<Settings> = {};
  if (isInt(s.volume)) out.volume = clampInt(s.volume, 0, VOLUME_MAX);
  if (typeof s.muted === 'boolean') out.muted = s.muted;
  if (typeof s.autoDegrade === 'boolean') out.autoDegrade = s.autoDegrade;
  if (includes(QUALITY_OPTIONS, s.maxQuality)) out.maxQuality = s.maxQuality;
  if (isInt(s.chatKeepAlive)) out.chatKeepAlive = clampInt(s.chatKeepAlive, CHAT_KEEP_ALIVE_RANGE.min, CHAT_KEEP_ALIVE_RANGE.max);
  if (includes(THEME_OPTIONS, s.theme)) out.theme = s.theme;
  return out;
}
