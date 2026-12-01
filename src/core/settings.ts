import { CHAT_KEEP_ALIVE_RANGE, includes, QUALITY_OPTIONS, THEME_OPTIONS, type Settings } from '../shared/types';

export function sanitizeSettings(v: unknown): Partial<Settings> {
  if (typeof v !== 'object' || v === null) return {};
  const s = v as Record<string, unknown>;
  const out: Partial<Settings> = {};
  if (typeof s.audioFollowsChat === 'boolean') out.audioFollowsChat = s.audioFollowsChat;
  if (typeof s.autoDegrade === 'boolean') out.autoDegrade = s.autoDegrade;
  if (includes(QUALITY_OPTIONS, s.maxQuality)) out.maxQuality = s.maxQuality;
  if (typeof s.chatKeepAlive === 'number' && Number.isInteger(s.chatKeepAlive)) {
    out.chatKeepAlive = Math.min(CHAT_KEEP_ALIVE_RANGE.max, Math.max(CHAT_KEEP_ALIVE_RANGE.min, s.chatKeepAlive));
  }
  if (includes(THEME_OPTIONS, s.theme)) out.theme = s.theme;
  return out;
}
