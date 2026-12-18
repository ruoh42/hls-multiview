export const LAYOUT_MODES = ['grid', 'focus', 'single'] as const;
export type LayoutMode = (typeof LAYOUT_MODES)[number];
export type FocusStrip = 'right' | 'bottom';

export const PANEL_TABS = ['list', 'chat'] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

export const THEME_OPTIONS = ['system', 'light', 'dark'] as const;
export type ThemeMode = (typeof THEME_OPTIONS)[number];

export const WINDOW_ACTIONS = ['fullscreen', 'exit-fullscreen'] as const;
export type WindowAction = (typeof WINDOW_ACTIONS)[number];

export const STREAM_ACTIONS = ['promote', 'toggle-single', 'reload', 'remove', 'wake', 'menu'] as const;
export type StreamAction = (typeof STREAM_ACTIONS)[number];

export const RESIZE_PHASES = ['start', 'move', 'end'] as const;
export type ResizePhase = (typeof RESIZE_PHASES)[number];

export const QUALITY_OPTIONS = [0, 1080, 720, 480, 360] as const;
export type MaxQuality = (typeof QUALITY_OPTIONS)[number];

export const CHAT_SCALE_RANGE = { min: 100, max: 170, step: 10 } as const;
export const VOLUME_MAX = 100;
export const GROUP_NAME_MAX = 30;

export interface Settings {
  volume: number;
  muted: boolean;
  autoDegrade: boolean;
  maxQuality: MaxQuality;
  chatScale: number;
  cleanBot: boolean;
  theme: ThemeMode;
}

export const DEFAULT_SETTINGS: Settings = {
  volume: VOLUME_MAX,
  muted: false,
  autoDegrade: true,
  maxQuality: 0,
  chatScale: 100,
  cleanBot: true,
  theme: 'system',
};

export interface Group {
  id: string;
  name: string;
  channelIds: string[];
}

export const FIXED_SCOPES = ['recent', 'following', 'subscribed'] as const;
export type FixedScope = (typeof FIXED_SCOPES)[number];
export type AccountFeed = Exclude<FixedScope, 'recent'>;
export const ACCOUNT_FEEDS: readonly AccountFeed[] = ['following', 'subscribed'];

export type ViewScope = { kind: FixedScope } | { kind: 'groups'; groupIds: string[] };

export type FeedStatus = 'idle' | 'loading' | 'ready' | 'error';

export type StreamStatus = 'loading' | 'live' | 'offline' | 'restricted' | 'error' | 'sleeping';

export interface StreamInfo {
  channelId: string;
  name: string | null;
  title: string | null;
  viewers: number | null;
  status: StreamStatus;
  isMain: boolean;
}

export interface Tile {
  channelId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  name: string | null;
  status: StreamStatus;
  url: string | null;
  seq: number;
  muted: boolean;
  volume: number;
  isMain: boolean;
  audible: boolean;
  promoteOnClick: boolean;
  qualityPenalty: number;
  maxQuality: number;
}

export const includes = <T>(list: readonly T[], v: unknown): v is T => list.includes(v as T);

export type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export const sub = (o: Obj, key: string): Obj | undefined => (isObj(o[key]) ? o[key] : undefined);

export interface Account {
  nickname: string | null;
  profileImageUrl: string | null;
}
